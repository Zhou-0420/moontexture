// MIT · Zhou-0420. Explicit, bounded whole-file transport for public objects.
// Never called by httpSource, including after a rejected range. The expected
// byte count and SHA-256 come from the caller's trusted build manifest.
const MiB = 1048576
function count(n, lo, hi, label) {
  if (!Number.isSafeInteger(n) || n < lo || n > hi) throw new RangeError(label)
}

// Returns a structured-cloneable descriptor for a Worker. For an in-thread
// loader, pass its id, revision and blob to blobSource().
export async function fetchVerifiedBlob(url, {
  id = String(url), size, sha256, signal, maxBytes = 8 * MiB, timeoutMs = 15000
} = {}) {
  count(maxBytes, 80, 128 * MiB, 'invalid file budget')
  count(size, 80, maxBytes, 'file exceeds budget or has invalid size')
  count(timeoutMs, 1, 120000, 'invalid timeout')
  if (typeof id !== 'string' || !id) throw TypeError('asset id required')
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(sha256))
    throw TypeError('expected SHA-256 hex digest required')
  if (!(url instanceof URL) && (typeof url !== 'string' || !url.trim()))
    throw TypeError('public HTTP(S) URL required')
  const target = new URL(url, globalThis.location?.href)
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password)
    throw TypeError('public HTTP(S) URL required')
  if (!globalThis.crypto?.subtle) throw Error('Web Crypto requires a secure context')
  if (signal?.aborted) throw signal.reason
  const ctrl = new AbortController()
  const cancel = () => ctrl.abort(signal.reason)
  const check = () => { if (ctrl.signal.aborted) throw ctrl.signal.reason }
  signal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(() => ctrl.abort(new DOMException('file timed out','TimeoutError')), timeoutMs)
  try {
    const response = await fetch(target, {
      signal: ctrl.signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
      referrerPolicy: 'no-referrer'
    })
    const h = response.headers
    // Never turn a partial object into a whole-file cache entry.
    if (response.status !== 200 || !response.body || h.has('content-range') ||
        (h.has('content-length') && h.get('content-length') !== String(size)) ||
        (h.has('content-encoding') && h.get('content-encoding') !== 'identity')) {
      try { await response.body?.cancel() } catch { /* preserve rejection */ }
      throw Error('invalid whole-file response')
    }
    const reader = response.body.getReader(), data = new Uint8Array(size)
    let cursor = 0
    try {
      for (;;) {
        const { value, done } = await reader.read()
        check()
        if (done) break
        if (value.length > size - cursor) {
          try { await reader.cancel() } catch { /* preserve rejection */ }
          throw Error('whole file too long')
        }
        data.set(value,cursor)
        cursor += value.length
      }
    } finally { reader.releaseLock() }
    if (cursor !== size) throw Error('short whole file')
    const bytes = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', data))
    check()
    const hex = Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('')
    if (hex !== sha256.toLowerCase()) throw Error('whole-file digest mismatch')
    return Object.freeze({ id, revision:'sha256:' + hex, size, blob:new Blob([data], { type:'image/ktx2' }) })
  } catch (e) {
    check()
    throw e
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort',cancel)
  }
}
