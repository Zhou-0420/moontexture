// MIT · Zhou-0420. Decode off the UI thread and transfer only the requested pixels.
import * as decoder from './decoder.mjs'
import { TextureLoader, blobSource, httpSource } from './loader.mjs'

let item, expected, start, loader, controller
const hex = data => Array.from(new Uint8Array(data), b => b.toString(16).padStart(2, '0')).join('')
self.onmessage = async ({ data: request }) => {
  const { serial, init, level, reset } = request
  controller?.abort()
  const ctrl = controller = new AbortController()
  const signal = ctrl.signal
  try {
    if (init) {
      loader?.clear()
      loader = undefined
      item = undefined
      expected = null
      if (init.file) {
        item = blobSource('local', 'revision-' + serial, init.file)
        start = null
      } else {
        const response = await fetch('/' + init.id + '.json', { signal })
        if (!response.ok) throw Error('Could not open sample metadata')
        const meta = await response.json()
        if (signal.aborted) return
        item = httpSource('/' + init.id + '.ktx2', meta.size, meta.etag, init.id,
          { readAheadByLevel: meta.readAheadByLevel, timeoutMs: 10000 })
        expected = meta.rgba
        start = meta.previewLevel
      }
    }
    if (!item) throw Error('Open a KTX2 file or select the sample.')
    if (!loader || reset) {
      loader?.clear()
      loader = new TextureLoader(decoder, {
        maxBytes: 1024 * 1024, maxEncodedBytes: 1024 * 1024
      })
    }
    const before = loader.stats()
    const t = performance.now()
    let index = level ?? start
    if (index == null) {
      const info = await loader.inspect(item, { signal })
      index = (info.levels.find(l => Math.max(l.width, l.height) <= 128) ?? info.levels.at(-1)).index
    }
    const image = await loader.load(item, index, { signal })
    const ms = performance.now() - t
    const after = loader.stats()
    let verified = false
    if (expected) {
      const digest = hex(await crypto.subtle.digest('SHA-256', image.pixels))
      if (digest !== expected[index]) throw Error('Sample differs from the reference decode.')
      verified = true
    }
    if (signal.aborted) return
    self.postMessage({
      serial, image, verified, ms, total: item.size,
      reads: after.reads - before.reads, bytes: after.readBytes - before.readBytes
    }, [image.pixels.buffer])
  } catch (error) {
    if (!signal.aborted) self.postMessage({ serial, error: error.message || String(error) })
  }
}
