// MIT · Zhou-0420. No DOM, engine or sample asset dependency.
// The supplied module is the ESM output of the MoonTexture JS target.
const MiB = 1024 * 1024
const checked = (n, min, max, name) => {
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new RangeError(name)
  return n
}
const budget = n => checked(n, 0, 0x7fffffff, 'invalid byte budget')
const active = signal => {
  if (signal?.aborted) throw signal.reason ?? new DOMException('cancelled', 'AbortError')
}
const identity = s => [s.id, s.revision, s.size]
const source = s => {
  const { id, revision, size } = s
  if (typeof id !== 'string' || !id || typeof revision !== 'string' || !revision ||
      typeof s.read !== 'function') throw new TypeError('id, revision and read are required')
  checked(size, 80, 128 * MiB, 'invalid file size')
  const { readAheadBytes = 0 } = s
  if (readAheadBytes !== 0) checked(readAheadBytes, 80, 65536, 'invalid read-ahead size')
  let readAheadByLevel
  if (s.readAheadByLevel !== undefined) {
    if (!Array.isArray(s.readAheadByLevel) || !s.readAheadByLevel.length || s.readAheadByLevel.length > 13)
      throw new TypeError('invalid read-ahead table')
    readAheadByLevel = Object.freeze(Array.from(s.readAheadByLevel, n =>
      n === 0 ? 0 : checked(n, 80, 65536, 'invalid read-ahead size')))
  }
  return { id, revision, size, readAheadBytes, readAheadByLevel, read: s.read.bind(s) }
}

export function blobSource(id, revision, blob) {
  return source({ id, revision, size: blob.size, async read(start, length, signal) {
    active(signal)
    return new Uint8Array(await blob.slice(start, start + length).arrayBuffer())
  } })
}

// A strong validator includes the quotes. Never accept a 200 fallback or
// mix two revisions. A retry only replays the same public, idempotent range.
class TemporaryRangeError extends Error {}
function waitForRetry(ms, signal) {
  active(signal)
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', abort, { once:true })
  })
}

export function httpSource(url, size, etag, id = String(url),
  { readAheadBytes = 0, readAheadByLevel, timeoutMs = 0, retries = 0 } = {}) {
  if (typeof etag !== 'string' || !/^"[\x21\x23-\x7e\x80-\xff]*"$/.test(etag))
    throw new TypeError('strong ETag required')
  checked(timeoutMs, 0, 120000, 'invalid range timeout')
  checked(retries, 0, 3, 'invalid retry count')
  const target = String(url)
  async function transfer(start, length, signal) {
    const end = start + length - 1
    const r = await fetch(target, { signal, cache: 'no-store', redirect: 'error', credentials: 'omit',
      headers: { Range: 'bytes=' + start + '-' + end, 'If-Range': etag } })
    const h = r.headers
    if (r.status !== 206 || h.get('content-range') !== 'bytes ' + start + '-' + end + '/' + size ||
        h.get('etag') !== etag || (h.has('content-length') && h.get('content-length') !== String(length)) ||
        (h.has('content-encoding') && h.get('content-encoding') !== 'identity') || !r.body) {
      try { await r.body?.cancel() } catch { /* reject a bad response even if cleanup fails */ }
      // Leave server-directed delays and throttling to the application.
      if ([408, 500, 502, 503, 504].includes(r.status) && !h.has('retry-after'))
        throw new TemporaryRangeError('temporary range failure ' + r.status)
      throw Error('range or version mismatch')
    }
    const reader = r.body.getReader(), out = new Uint8Array(length)
    let cursor = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (value.length > length - cursor) {
          try { await reader.cancel() } catch { /* reject overlong bodies */ }
          throw Error('range too long')
        }
        out.set(value, cursor)
        cursor += value.length
      }
      if (cursor !== length) throw Error('short range')
      return out
    } finally { reader.releaseLock() }
  }
  return source({ id, revision: etag, size, readAheadBytes, readAheadByLevel, async read(start, length, signal) {
    checked(start, 0, size, 'invalid offset')
    checked(length, 1, size - start, 'invalid range length')
    for (let attempt = 0; ; ++attempt) {
      active(signal)
      const ctrl = timeoutMs ? new AbortController() : null
      const cancel = () => ctrl.abort(signal.reason)
      const timer = ctrl && setTimeout(() => ctrl.abort(new DOMException('range timed out', 'TimeoutError')), timeoutMs)
      if (ctrl) signal?.addEventListener('abort', cancel, { once:true })
      try {
        const data = await transfer(start, length, ctrl?.signal ?? signal)
        active(ctrl?.signal ?? signal)
        return data
      } catch (error) {
        active(signal)
        const timedOut = ctrl?.signal.aborted
        if (attempt >= retries || !(timedOut || error instanceof TemporaryRangeError || error instanceof TypeError))
          throw timedOut ? ctrl.signal.reason : error
      } finally {
        if (ctrl) {
          clearTimeout(timer)
          signal?.removeEventListener('abort', cancel)
        }
      }
      await waitForRetry(100 * (2 ** attempt), signal)
    }
  } })
}

// Concurrency is bounded at the reader, never while waiting for a dependent
// job. A queue can therefore make progress with a concurrency limit of one.
class ReadPool {
  #slots
  #waiting = new Set()
  constructor(n) { this.#slots = checked(n, 1, 64, 'invalid read concurrency') }
  async run(signal, read) {
    active(signal)
    if (this.#slots) this.#slots--
    else await new Promise((resolve, reject) => {
      const abort = () => { this.#waiting.delete(resume); reject(signal.reason) }
      const resume = () => { signal.removeEventListener('abort', abort); resolve() }
      this.#waiting.add(resume)
      signal.addEventListener('abort', abort, { once: true })
    })
    try { active(signal); return await read() }
    finally {
      const next = this.#waiting.values().next().value
      if (next) { this.#waiting.delete(next); next() }
      else this.#slots++
    }
  }
}

export class TextureLoader {
  #d
  #c
  #pool
  #deferEtc1s
  #encoded = 0
  #jobs = new Map()
  #runs = new Set()
  #metrics = { reads: 0, readBytes: 0, joined: 0, decodeMs: 0,
    aheadBytes: 0, coveredBytes: 0, readsSaved: 0 }
  constructor(decoder, { maxBytes = 32 * MiB, maxEncodedBytes = 0, maxImages = 256, maxPlans = 16, concurrency = 4,
    policy = 'reuse', deferEtc1s = false } = {}) {
    this.#pool = new ReadPool(concurrency)
    this.#d = decoder
    if (typeof deferEtc1s !== 'boolean') throw new TypeError('deferEtc1s must be boolean')
    if (deferEtc1s && (!decoder.cacheIndex || !decoder.cachePendingBytes))
      throw new TypeError('deferred ETC1S requires a matching decoder build')
    this.#deferEtc1s = deferEtc1s
    if (!['reuse', 'lru'].includes(policy)) throw new RangeError('invalid cache policy')
    const create = policy === 'lru' ? decoder.createLruCache : decoder.createCache
    this.#c = create(budget(maxBytes),
      checked(maxImages, 0, 65536, 'invalid image count'), checked(maxPlans, 0, 65536, 'invalid plan count'))
    if (maxEncodedBytes !== 0) this.resizeEncoded(maxEncodedBytes)
  }
  stats() {
    return { ...JSON.parse(this.#d.cacheStats(this.#c)), ...this.#metrics, pending: this.#jobs.size,
      pendingTableBytes: this.#deferEtc1s ? this.#d.cachePendingBytes(this.#c) : 0 }
  }
  resize(n) { this.#d.cacheResize(this.#c, budget(n)) }
  resizeEncoded(n) {
    budget(n)
    this.#d.cacheResizeEncoded(this.#c, n)
    this.#encoded = n
  }
  #abort(id) {
    for (const run of Array.from(this.#runs))
      if (id === undefined || run.ids.has(id)) run.ctrl.abort()
  }
  clear() { this.#abort(); this.#d.cacheClear(this.#c) }
  invalidate(id) {
    if (typeof id !== 'string' || !id) throw new TypeError('invalid id')
    this.#abort(id)
    this.#d.cacheInvalidate(this.#c, id)
  }
  // One operation may use multiple shared jobs or pause in an upload callback.
  // Keep the operation cancellable until the last stage is complete.
  async #run(items, signal, execute) {
    active(signal)
    const ctrl = new AbortController(), run = { ids: new Set(items.map(s => s.id)), ctrl }
    const cancel = () => ctrl.abort(signal.reason)
    signal?.addEventListener('abort', cancel, { once: true })
    this.#runs.add(run)
    try {
      const result = await execute(ctrl.signal)
      active(ctrl.signal)
      return result
    } finally {
      this.#runs.delete(run)
      signal?.removeEventListener('abort', cancel)
      ctrl.abort()
    }
  }
  // Share one physical read/decode. Drop the underlying job only after
  // its last subscriber leaves. Each subscriber gets independent pixels.
  #join(s, level, signal, exec) {
    active(signal)
    const key = JSON.stringify([...identity(s), level])
    let job = this.#jobs.get(key)
    if (!job) {
      const ctrl = new AbortController()
      job = { ctrl, waiters: new Set() }
      const finish = (ok, value) => {
        if (this.#jobs.get(key) === job) this.#jobs.delete(key)
        for (const w of job.waiters) {
          w.unlink()
          job.waiters.delete(w)
          if (ok) w.resolve(level !== null && job.waiters.size ?
            { ...value, pixels: value.pixels.slice() } : value)
          else w.reject(value)
        }
      }
      this.#jobs.set(key, job)
      Promise.resolve().then(() => { active(ctrl.signal); return exec(ctrl.signal) })
        .then(v => finish(true, v), e => finish(false, e))
    } else this.#metrics.joined++
    return new Promise((resolve, reject) => {
      const w = { resolve, reject, unlink: () => signal.removeEventListener('abort', cancel) }
      const cancel = () => {
        job.waiters.delete(w)
        reject(signal.reason)
        if (!job.waiters.size) {
          if (this.#jobs.get(key) === job) this.#jobs.delete(key)
          job.ctrl.abort()
        }
      }
      job.waiters.add(w)
      signal.addEventListener('abort', cancel, { once: true })
    })
  }
  async #read(s, offset, length, signal) {
    checked(offset, 0, s.size, 'invalid offset')
    checked(length, 1, s.size - offset, 'invalid range length')
    return this.#pool.run(signal, async () => {
      const data = await s.read(offset, length, signal)
      active(signal)
      if (!(data instanceof Uint8Array) || data.length !== length) throw Error('invalid range response')
      this.#metrics.reads++
      this.#metrics.readBytes += length
      return data
    })
  }
  #open(s, signal) {
    return this.#join(s, null, signal, async inner => {
      const d = this.#d, c = this.#c, key = identity(s)
      let ticket = d.cacheFind(c, ...key), info = JSON.parse(d.cacheInfo(ticket))
      let prefix
      if (info.error === 'miss') {
        // The surplus is scoped to this shared open. It is never put in a
        // per-source or global map, so invalidation cannot leave stale bytes.
        const first = await this.#read(s, 0, Math.min(s.size, s.readAheadBytes || 80), inner)
        const n = checked(d.prefixSize(first.subarray(0, 80), s.size), 81, Math.min(MiB, s.size), 'invalid KTX2 prefix')
        let bytes
        if (first.length < n) {
          bytes = new Uint8Array(n)
          bytes.set(first)
          bytes.set(await this.#read(s, first.length, n - first.length, inner), first.length)
        } else {
          bytes = first.subarray(0, n)
          this.#metrics.readsSaved++
          this.#metrics.aheadBytes += first.length - n
          if (first.length > n) prefix = first
        }
        active(inner)
        ticket = this.#deferEtc1s ? d.cacheIndex(c, ...key, bytes) : d.cachePrepare(c, ...key, bytes)
        info = JSON.parse(d.cacheInfo(ticket))
      }
      if (info.error || !info.levels?.length) throw Error(info.error || 'invalid metadata')
      for (const l of info.levels) Object.freeze(l)
      Object.freeze(info.levels)
      return { ticket, info: Object.freeze(info), prefix }
    })
  }
  #level(s, file, index, maxBytes, signal) {
    const { ticket, info } = file, l = info.levels[index]
    if (!l) throw new RangeError('level does not exist')
    const bytes = l.width * l.height * 4
    if (bytes > maxBytes) throw new RangeError('image exceeds output budget')
    return this.#join(s, index, signal, async inner => {
      const d = this.#d
      let result = d.cacheGet(this.#c, ...identity(s), index, bytes)
      const hit = d.error(result) === ''
      if (!hit && this.#encoded && d.error(result) === 'miss') {
        const t = performance.now()
        result = d.cacheRestore(this.#c, ticket, index, bytes)
        this.#metrics.decodeMs += performance.now() - t
      }
      const restored = !hit && d.error(result) === ''
      if (d.error(result) === 'miss') {
        const covered = Math.min(l.length, Math.max(0, (file.prefix?.length ?? 0) - l.offset))
        let data
        if (!covered) data = await this.#read(s, l.offset, l.length, inner)
        else if (covered === l.length) {
          data = file.prefix.subarray(l.offset, l.offset + l.length)
          this.#metrics.readsSaved++
        } else {
          data = new Uint8Array(l.length)
          data.set(file.prefix.subarray(l.offset))
          data.set(await this.#read(s, l.offset + covered, l.length - covered, inner), covered)
        }
        this.#metrics.coveredBytes += covered
        active(inner)
        const t = performance.now()
        result = d.cacheFill(this.#c, ticket, index, data, bytes)
        this.#metrics.decodeMs += performance.now() - t
      }
      if (d.error(result)) throw Error(d.error(result))
      const pixels = d.pixels(result)
      if (pixels.length !== bytes) throw Error('unexpected output size')
      return { id: s.id, revision: s.revision, index, width: l.width, height: l.height,
        codec: info.codec, info, hit, restored, pixels }
    })
  }
  async inspect(item, { signal } = {}) {
    const s = source(item)
    return this.#run([s], signal, async inner => (await this.#open(s, inner)).info)
  }
  async load(item, index = 0, { signal, maxBytes = 64 * MiB } = {}) {
    const s = source(item)
    checked(index, 0, 31, 'invalid level')
    s.readAheadBytes = s.readAheadByLevel?.[index] ?? s.readAheadBytes
    budget(maxBytes)
    return this.#run([s], signal, async inner =>
      this.#level(s, await this.#open(s, inner), index, maxBytes, inner))
  }
  async stream(items, { signal, sides = [128, 512], mode = 'staged', maxBytes = 64 * MiB, batchBytes } = {}, commit) {
    if (!['preview', 'direct', 'staged'].includes(mode) || typeof commit !== 'function')
      throw new TypeError('invalid stream mode or callback')
    if (!Array.isArray(items) || !items.length || items.length > 256) throw new RangeError('invalid batch size')
    if (!Array.isArray(sides) || sides.length > 32 || (mode === 'preview' && !sides.length))
      throw new RangeError('invalid preview levels')
    sides.forEach((v, i) => checked(v, i ? sides[i - 1] + 1 : 1, 4096, 'invalid preview order'))
    budget(maxBytes)
    const chunk = batchBytes === undefined ? maxBytes :
      checked(batchBytes, 1, maxBytes, 'invalid batch budget')
    const steps = mode === 'direct' ? [0] : mode === 'preview' ? [sides[0]] : [...sides, 0]
    const sources = items.map(source)
    return this.#run(sources, signal, async inner => {
      const states = await Promise.all(sources.map(async (s, slot) =>
        ({ s, slot, file: await this.#open(s, inner), shown: Infinity })))
      for (const side of steps) {
        active(inner)
        let total = 0
        // Preflight every output before fetching this stage. Batch memory
        // and the total output limit are independent, including on hits.
        let bytes = 0
        const chunks = []
        let jobs = []
        for (const state of states) {
          const { file, s, shown } = state, a = file.info.levels
          let level = side ? (a.find(l => Math.max(l.width, l.height) <= side) || a.at(-1)) : a[0]
          if (mode === 'staged' && this.#d.cacheContains(this.#c, ...identity(s), 0)) level = a[0]
          if (level.index >= shown) continue
          const size = 4 * level.width * level.height
          total += size
          if (total > maxBytes) throw new RangeError('stage exceeds output budget')
          if (size > chunk) throw new RangeError('level exceeds batch budget')
          if (size + bytes > chunk) { jobs = []; bytes = 0 }
          if (!jobs.length) chunks.push(jobs)
          jobs.push({ state, level })
          bytes += size
        }
        for (let i = 0; i < chunks.length; ++i) {
          active(inner)
          const batch = await Promise.all(chunks[i].map(async ({ state, level }) => {
            const image = await this.#level(state.s, state.file, level.index, maxBytes, inner)
            state.shown = level.index
            return { ...image, slot: state.slot }
          }))
          active(inner)
          const lastInStage = i + 1 === chunks.length
          const complete = lastInStage && states.every(x => x.shown === 0)
          await commit({ side: complete ? 0 : side, batch, complete, lastInStage, stats: this.stats() })
          if (complete) return this.stats()
        }
      }
      return this.stats()
    })
  }
}
