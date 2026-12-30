// MIT · Zhou-0420. Reuse one worker across scene changes.
// Run ids must be unique. Acknowledge each stage after uploading the pixels.
import * as decoder from './decoder.mjs'
import { TextureLoader, blobSource, httpSource } from './loader.mjs'

// A fresh worker may select strict LRU with the module query ?policy=lru.
const params = new URL(self.location.href).searchParams
const policy = params.get('policy') || 'reuse'
const maxPlans = Number(params.get('maxPlans') ?? 16)
const maxEncodedBytes = Number(params.get('maxEncodedBytes') ?? 0)
const deferEtc1s = params.get('deferEtc1s') === '1'
const loader = new TextureLoader(decoder, { policy, maxPlans, maxEncodedBytes, deferEtc1s })
let running
function stop() {
  if (running) {
    running.ctrl.abort()
    running.resume?.()
    running = undefined
  }
}
function unpack(item) {
  return item.blob ? blobSource(item.id, item.revision, item.blob) :
    httpSource(item.url, item.size, item.etag, item.id, item)
}
self.onmessage = async ({ data: msg }) => {
  const { type, id } = msg
  try {
    if (type === 'ack') {
      if (running?.id === id && running.step === msg.step) running.resume?.()
      return
    }
    if (type === 'cancel') { if (running?.id === id) stop(); return }
    if (type === 'clear') { stop(); loader.clear(); return }
    if (type === 'invalidate') { stop(); loader.invalidate(msg.asset); return }
    if (type === 'resize') { loader.resize(msg.maxBytes); return }
    if (type === 'resizeEncoded') { loader.resizeEncoded(msg.maxBytes); return }
    if (type === 'stats') { self.postMessage({ type, id, stats: loader.stats() }); return }
    if (!['start', 'levels', 'inspect'].includes(type)) throw Error('unknown worker request')
    stop()
    const ctrl = new AbortController(), current = { ctrl, id, step: 0 }
    running = current
    try {
      if (type === 'inspect') {
        if (!Array.isArray(msg.items) || !msg.items.length || msg.items.length > 256)
          throw RangeError('invalid inspect batch')
        const infos = await Promise.all(msg.items.map(x => loader.inspect(unpack(x), {signal:ctrl.signal})))
        if (running === current) self.postMessage({type:'metadata', id, infos, stats:loader.stats()})
        return
      }
      // Exact mip reads for the optional view-dependent residency manager.
      if (type === 'levels') {
        if (!Array.isArray(msg.items) || !msg.items.length || msg.items.length > 256)
          throw RangeError('invalid level batch')
        let left = 0x7fffffff
        for (const x of msg.items) {
          if (!Number.isSafeInteger(x.bytes) || x.bytes < 4 || x.bytes > 67108864 ||
            x.bytes > left || !Number.isInteger(x.index) || x.index < 0 || x.index > 12)
            throw RangeError('invalid level or byte count')
          left -= x.bytes
        }
        const batch = await Promise.all(msg.items.map(x =>
          loader.load(unpack(x), x.index, {maxBytes:x.bytes, signal:ctrl.signal})))
        if (running === current) self.postMessage({ type:'images', id, batch },
          batch.map(p => p.pixels.buffer))
        return
      }
      const before = loader.stats()
      const stats = await loader.stream(msg.items.map(unpack), { ...msg.options, signal: ctrl.signal },
        stage => new Promise(resolve => {
          const step = ++current.step
          current.resume = () => { current.resume = undefined; resolve() }
          self.postMessage({ type: 'stage', id, step, before, ...stage },
            stage.batch.map(p => p.pixels.buffer))
        }))
      if (current === running) self.postMessage({ type: 'end', id, stats, before })
    } catch (err) {
      if (!ctrl.signal.aborted) throw err
    } finally {
      if (type !== 'start') ctrl.abort()
      if (current === running) running = undefined
    }
  } catch (err) {
    self.postMessage({ type: 'error', id, message: String(err.message || err) })
  }
}
