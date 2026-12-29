// MIT · Zhou-0420. The MoonBit planner selects levels. This optional JS
// adapter owns the lifetime of one GPU image per immutable texture snapshot.
const MiB = 1048576
const int = (x, lo, hi, name) => {
  if (!Number.isSafeInteger(x) || x < lo || x > hi) throw RangeError(name)
  return x
}
const checkSignal = s => {
  if (s?.aborted) throw s.reason ?? new DOMException('cancelled', 'AbortError')
}
const cancelled = () => new DOMException('superseded', 'AbortError')
const identity = view => {
  const { source: s } = view
  if (!s || typeof s.id !== 'string' || !s.id) throw TypeError('missing source id')
  const revision = s.revision ?? s.etag
  if (typeof revision !== 'string' || !revision) throw TypeError('missing immutable revision')
  const size = int(s.size ?? s.blob?.size, 80, 128 * MiB, 'invalid source size')
  if ((s.blob && s.blob.size !== size) || (s.etag != null && s.etag !== revision))
    throw TypeError('inconsistent source identity')
  const width = int(view.width, 1, 4096, 'invalid width')
  const height = int(view.height, 1, 4096, 'invalid height')
  const levels = int(view.levels, 1, 32 - Math.clz32(Math.max(width, height)), 'invalid chain')
  return { id: s.id, revision, size, width, height, levels }
}
const same = (a, b) => !!a && a.id === b.id && a.revision === b.revision &&
  a.size === b.size && a.width === b.width && a.height === b.height && a.levels === b.levels

function normalize(views) {
  if (!Array.isArray(views) || views.length > 65536) throw RangeError('invalid view list')
  const map = new Map()
  for (const v of views) {
    const key = identity(v)
    const pixels = int(v.pixels, 0, 0x7fffffff, 'invalid screen size')
    const priority = int(v.priority ?? 1, 1, 255, 'invalid priority')
    const old = map.get(key.id)
    if (old && !same(old.key, key)) throw TypeError('conflicting versions or dimensions for ' + key.id)
    if (!old) {
      if (map.size >= 4096) throw RangeError('too many unique textures')
      map.set(key.id, { key, pixels, priority: pixels ? priority : 1, source: v.source })
    } else if (pixels) {
      old.pixels = Math.max(old.pixels, pixels)
      old.priority = Math.max(old.priority, priority)
    }
  }
  return [...map.values()].sort((a,b) => a.key.id < b.key.id ? -1 : a.key.id > b.key.id ? 1 : 0)
}
function record(key, index) {
  const w = Math.max(1, key.width >> index), h = Math.max(1, key.height >> index)
  return Object.freeze({ ...key, index, w, h, bytes: w * h * 4 })
}
function partitions(jobs, bytes) {
  const parts = []
  let part = [], used = 0
  for (const job of jobs) {
    const n = job.entry.bytes
    if (n > bytes) throw RangeError('upload exceeds batch limit')
    if (used + n > bytes || part.length === 256) {
      parts.push(part); part = []; used = 0
    }
    part.push(job); used += n
  }
  if (part.length) parts.push(part)
  return parts
}

// Map an in-thread TextureLoader to the exact mip batch API.
export function loaderReader(loader) {
  return (jobs, signal) => Promise.all(jobs.map(({source, entry}) =>
    loader.load(source, entry.index, { maxBytes: entry.bytes, signal })))
}

// A dedicated worker per manager. Pass plain Blob or HTTP descriptors, not
// functions; the worker revalidates every requested level's output budget.
export function workerReader(worker) {
  let serial = 0
  return (jobs, signal) => new Promise((resolve, reject) => {
    checkSignal(signal)
    const id = ++serial
    const items = jobs.map(({ source: s, entry: e }) => ({
      ...(s.blob ? { blob:s.blob, revision:e.revision } :
        { url:s.url, etag:s.etag, size:e.size, readAheadBytes:s.readAheadBytes,
          readAheadByLevel:s.readAheadByLevel, timeoutMs:s.timeoutMs, retries:s.retries }),
      id:e.id, index:e.index, bytes:e.bytes
    }))
    function detach() {
      signal.removeEventListener('abort', abort)
      worker.removeEventListener('error', error)
      worker.removeEventListener('messageerror', error)
      worker.removeEventListener('message', message)
    }
    function error(e) { detach(); reject(Error(e.message || 'worker error')) }
    function message({data:m}) {
      if (m.id !== id || (m.type !== 'images' && m.type !== 'error')) return
      detach()
      if (m.type === 'error') reject(Error(m.message))
      else resolve(m.batch)
    }
    function abort() {
      detach()
      try { worker.postMessage({type:'cancel', id}) } finally { reject(signal.reason) }
    }
    signal.addEventListener('abort', abort, { once:true })
    worker.addEventListener('error', error)
    worker.addEventListener('messageerror', error)
    worker.addEventListener('message', message)
    try { worker.postMessage({type:'levels', id, items}) }
    catch (e) { detach(); reject(e) }
  })
}

export class TextureResidency {
  #decoder
  #read
  #upload
  #release
  #after
  #limit
  #batch
  #preview
  #standby
  #band
  #current = new Map()
  #bytes = 0
  #active
  #locked = false
  constructor(decoder, { read, upload, release, afterBatch, maxBytes = 128 * MiB,
    batchBytes = 16 * MiB, preview = 128, hysteresis = 12, standbyBytes = 0 } = {}) {
    if (![decoder?.planResidency, read, upload, release].every(f => typeof f === 'function') ||
      (afterBatch !== undefined && typeof afterBatch !== 'function'))
      throw TypeError('planner, reader, synchronous upload and release callbacks required')
    this.#decoder = decoder
    this.#read = read; this.#upload = upload; this.#release = release; this.#after = afterBatch
    this.#limit = int(maxBytes, 0, 0x7fffffff, 'invalid GPU budget')
    this.#batch = int(batchBytes, 1, 0x7fffffff, 'invalid batch limit')
    this.#band = int(hysteresis, 0, 40, 'invalid hysteresis')
    this.#standby = int(standbyBytes, 0, 0x7fffffff, 'invalid standby limit')
    this.#preview = int(preview, 0, 4096, 'invalid preview size')
  }
  get bytes() { return this.#bytes }
  get entries() { return [...this.#current.values()] }
  get(id) { return this.#current.get(id) }
  #commit(fn, ...args) {
    this.#locked = true
    try {
      const result = fn(...args)
      if (result && typeof result.then === 'function')
        throw TypeError('upload and release must be synchronous')
    } finally { this.#locked = false }
  }
  #remove(entry) {
    this.#commit(this.#release, entry)
    this.#current.delete(entry.id)
    this.#bytes -= entry.bytes
  }
  cancel() {
    if (this.#locked) throw Error('mutation during GPU commit')
    const old = this.#active
    this.#active = undefined
    old?.ctrl.abort(cancelled())
  }
  clear() {
    this.cancel()
    for (const e of this.entries) this.#remove(e)
  }
  // A call describes the entire visible set, including all shared instances.
  // New views supersede old reads. Identical in-flight plans share one promise.
  // movingEdge > 0 defers detail while the camera moves. An explicit zero
  // restores full demand without hysteresis. Omit for normal operation.
  update(views, { signal, movingEdge } = {}) {
    try {
      if (this.#locked) throw Error('mutation during GPU commit')
      checkSignal(signal)
      if (movingEdge !== undefined) int(movingEdge, 0, 4096, 'invalid moving edge')
      if (movingEdge && typeof this.#decoder.planPreview !== 'function')
        throw TypeError('moving previews require a decoder with planPreview')
      const list = normalize(views)
      const req = new Int32Array(list.length * 6)
      for (const [i, { key:k, pixels, priority }] of list.entries()) {
        const prev = this.#current.get(k.id)
        const j = 6 * i
        req[j] = k.width; req[j+1] = k.height; req[j+2] = k.levels
        req[j+3] = pixels; req[j+4] = same(prev,k) ? prev.index : -1; req[j+5] = priority
      }
      const plan = movingEdge
        ? this.#decoder.planPreview(req, this.#limit, this.#batch, movingEdge)
        : this.#decoder.planResidency(req, this.#limit, this.#batch, movingEdge === 0 ? 0 : this.#band)
      if (plan.length !== 4 + 2 * list.length) throw Error('invalid residency plan')
      const targets = new Map(), shrink = [], first = [], improve = []
      const missing = [], limited = []
      for (const [i, v] of list.entries()) {
        const k = v.key, index = plan[4 + 2*i]
        if (index === -1) { if (v.pixels) missing.push(k.id); continue }
        if (index > plan[5 + 2*i]) limited.push(k.id)
        const entry = record(k, index), old = this.#current.get(k.id)
        targets.set(k.id, entry)
        const job = { entry, source:v.source, score:v.priority * v.pixels * v.pixels }
        if (same(old,k)) {
          if (old.index > index) improve.push(job)
          else if (old.index < index) shrink.push(job)
        } else {
          let start = index
          if (this.#preview && !movingEdge) {
            while (start + 1 < k.levels && (Math.max(k.width, k.height) >> start) > this.#preview) start++
          }
          if (start !== index) {
            first.push({ ...job, entry:record(k,start) })
            improve.push(job)
          } else first.push(job)
        }
      }
      // Only explicitly listed, currently hidden assets may use spare capacity.
      // Never displace visible quality for them, and never keep a stale version.
      let standby = 0
      if (this.#standby && targets.size) {
        const room = Math.min(this.#standby, this.#limit - plan[0])
        const pool = list.filter(v => !v.pixels && same(this.get(v.key.id), v.key))
          .map(v => this.get(v.key.id)).sort((a, b) => a.bytes - b.bytes)
        for (const e of pool) {
          if (standby + e.bytes > room) break
          targets.set(e.id, e)
          standby += e.bytes
        }
      }
      const fingerprint = JSON.stringify([[...targets.values()], missing, limited, standby])
      const prev = this.#active
      if (prev && prev.fingerprint === fingerprint && prev.signal === signal && !prev.ctrl.signal.aborted)
        return prev.promise
      const sort = (a,b) => b.score - a.score
      const tasks = [shrink, first, improve].flatMap(jobs => partitions(jobs.sort(sort),this.#batch))
      this.cancel()
      const ctrl = new AbortController()
      const abort = () => ctrl.abort(signal.reason)
      signal?.addEventListener('abort', abort, {once:true})
      const run = { ctrl, fingerprint, signal }
      this.#active = run
      run.promise = Promise.resolve().then(async () => {
        const s = ctrl.signal
        checkSignal(s)
        let released = 0, uploaded = 0, uploadBytes = 0, reused = 0, peak = this.#bytes
        for (const e of this.entries) {
          const next = targets.get(e.id)
          if (!next || !same(next,e)) { this.#remove(e); released++ }
          else if (e.index === next.index) reused++
        }
        for (const jobs of tasks) {
          checkSignal(s)
          const images = await this.#read(jobs,s)
          checkSignal(s)
          if (!Array.isArray(images) || images.length !== jobs.length) throw Error('invalid image count')
          // Validate every result in a batch before mutating GPU state.
          for (const [i, {entry:e}] of jobs.entries()) {
            const img = images[i]
            if (img?.id !== e.id || img.revision !== e.revision || img.index !== e.index ||
              img.width !== e.w || img.height !== e.h || !(img.pixels instanceof Uint8Array) ||
              img.pixels.byteLength !== e.bytes) throw Error('invalid mip result for ' + e.id)
          }
          let bytes = 0
          for (const [i, {entry:e}] of jobs.entries()) {
            checkSignal(s)
            const old = this.#current.get(e.id)
            const next = this.#bytes - (old?.bytes ?? 0) + e.bytes
            if (next > this.#limit) throw Error('residency overflow')
            this.#commit(this.#upload, e, images[i], old)
            this.#current.set(e.id, e); this.#bytes = next
            peak = Math.max(peak, next); bytes += e.bytes; uploaded++
          }
          uploadBytes += bytes
          if (this.#after) await this.#after({ bytes, residentBytes:this.#bytes, count:jobs.length, signal:s })
        }
        checkSignal(s)
        if (this.#bytes !== plan[0] + standby) throw Error('incorrect final byte count')
        return { bytes:this.#bytes, standby, peak, count:this.#current.size, released, reused,
          uploaded, uploadBytes, batches:tasks.length, missing, limited }
      }).finally(() => {
        signal?.removeEventListener('abort', abort)
        if (this.#active === run) this.#active = undefined
        ctrl.abort()
      })
      return run.promise
    } catch (e) { return Promise.reject(e) }
  }
}
