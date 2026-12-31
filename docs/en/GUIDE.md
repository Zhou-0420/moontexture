# Integrate MoonTexture

Start with the [two-module workspace](../../PACKAGE.md). In a new app, decode one known file before adding a network source, cache or renderer. Each section below is independent. The MoonBit snippets use `@mt`, `@cache` and, for the planner, `"Zhou-0420/moontexture/residency"`.

## Choose the right operation

| Input | Operation | Result |
| --- | --- | --- |
| Complete KTX2 | `@mt.inspect(file)` | Inspect dimensions, levels, codec, color descriptors and alpha |
| Complete KTX2 | `@mt.decode(file, 0)` | Original image as RGBA8 |
| Trusted file size and exact slices | `@mt.open_prefix` then `decode_level` | Pixels from one selected mip |
| Raw UASTC LDR blocks | `@uastc.decode(blocks, width, height)` | Pixels cropped at block edges |
| Recurring views | `@cache.Cache::load` or `preview` | Reuse a prior decode or avoid a repeated source read |

For the raw-block path import `"Zhou-0420/moontexture/uastc"`. A 4 × 4 block uses 16 bytes. `@mt.read_blocks` removes the container and any outer compression. ETC1S requires shared codebooks and cannot use that operation.

## Read a mip from a range source

The callback below must return exactly the requested length from one immutable file. Offsets are unsigned 64-bit values. A production callback should propagate I/O failures. The simple callback here assumes successful I/O.

```moonbit
pub fn fetch_preview(
  size : UInt64,
  read : (UInt64, Int32) -> Bytes,
) -> @mt.Image raise @mt.TextureError {
  let head = read(0UL, 80)
  let n = @mt.prefix_size(head[:], size)
  let prefix = head + read(80UL, n - 80)
  let t = @mt.open_prefix(prefix[:], size)
  let l = t.preview(256)
  let bytes = read(l.offset, l.length)
  t.decode_level(l.index, bytes[:], max_bytes=256 * 256 * 4)
}
```

Mip 0 is full size. Larger indices yield smaller images. `preview` falls back to the smallest existing level if nothing fits. Check the selected dimensions and `rgba_bytes` before reading the payload when your limits are strict. The decoder does not resize pixels. A 2048² single-level file still needs 16 MiB for the output.

To compute an initial read hint in a build pipeline, inspect the complete file once. A hint can combine a prefix and nearby payload without transferring an arbitrarily large gap.

```moonbit
pub fn first_read(file : Bytes) -> Int32 raise @mt.TextureError {
  let t = @mt.inspect(file)
  let level = t.preview(128)
  t.prefetch_size(level.index, max_bytes=65536, max_extra=2048)
}
```

Use [structured errors](../../src/pkg.generated.mbti) to distinguish unsupported layouts, invalid data, incorrect lengths, failed outer decompression, invalid block coordinates, missing levels and budget limits. Retrying a malformed file without changing the input will not repair it. Output rows start at the top. Apply the material's color and alpha conventions in the host.

## Reuse a texture safely

Keep one cache per asset manager. The following example uses slices of an in-memory file to simulate a disk reader.

```moonbit
pub fn cached_preview(
  cache : @cache.Cache,
  name : String,
  revision : String,
  file : Bytes,
) -> @mt.Image raise @mt.TextureError {
  let key : @cache.Asset = { id: name, revision, size: file.length().to_uint64() }
  fn read(offset : UInt64, n : Int32) -> Bytes raise @mt.TextureError {
    guard offset <= key.size && n >= 0 && n.to_uint64() <= key.size - offset else {
      raise @mt.ByteCount(n, 0)
    }
    let i = offset.to_int()
    file[i:i + n].to_owned()
  }
  cache.preview(key, 256, read, max_bytes=256 * 256 * 4)
}
```

The key is a unique asset ID, immutable revision and byte size. Replacing bytes under the same key risks stale pixels. Change the revision whenever contents change, even if the length stays the same.

- **Decoded pixels.** The default is 32 MiB, up to 256 levels. Frequent requests have priority over a one-time scan. Choose `policy=@cache.Lru` for strict recency. Oversized images can be returned without being kept.
- **Encoded levels.** The default is zero. With `@cache.Cache::new(max_bytes=16777216, max_encoded_bytes=50331648)`, 16 MiB stores pixels and 48 MiB stores encoded payloads. Encoded hits save I/O but require decoding again.
- **Plans.** The default is 16 metadata entries. A lost plan may require reading the prefix again even when a level was cached. Budget for metadata, temporary decode buffers and your own copies separately.

Inspect `stats()` for pixel and encoded hits, decodes and evictions. Measure a cold route and a return visit separately. A larger encoded cache can slow a CPU-bound application. See the [cache interface](../../src/cache/pkg.generated.mbti).

### Browse before expanding ETC1S tables

Use `@mt.index_prefix(prefix, size)` or `cache.index(asset, prefix)` for a catalog that shows only a subset of its textures. The latter reuses an existing plan for the same immutable asset. Both check the container and slice boundaries immediately. They keep copies of the three packed streams and expand them once, on the first decode that passes the size and payload checks. Table errors are reported then and remembered for that plan. Change the revision when any source byte changes. For eager validation or when all images are needed, keep using `open_prefix` or `cache.prepare`.

In JS, create `new TextureLoader(decoder, { deferEtc1s: true, maxPlans: 64 })`. Call `inspect` on the candidate sources, then `load` on the visible subset. A worker can use `?deferEtc1s=1&maxPlans=64` and accept an `inspect` message with a unique id and 1–256 source items. Wait for a `metadata` reply with ordered `infos` before sending the next request. Only unexpanded streams in retained plans count toward `pendingTableBytes` or `cache.pending_bytes()`. Expanded tables have separate costs. Stay within the plan count and use one owner per cache.

When space is tight, the default reuse policy may return a first-touch level without storing it. This protects smaller entries. A cold level of at least 64 KiB must need an eviction and consume at least half the pixel budget, or at least an eighth and eight times the budget per current image. Its next request while remembered can enter. Newly decoded levels that fit age older entries after two cache volumes, with a 1 MiB minimum. The existing access-based aging cycle also resets this counter. Strict LRU remains available for workloads that immediately revisit most large images.

## Fit a view into memory

A 1024 × 1024 image needs 4 MiB of RGBA8. If it covers about 200 pixels on screen, a 256 × 256 level may suffice. The example selects level 2 and uses 262,144 bytes.

```moonbit
pub fn choose_texture() -> @residency.Plan raise @residency.PlanError {
  let px = @residency.projected(1.0, 4.0, 800.0)
  let entry : @residency.Demand = {
    width: 1024, height: 1024, levels: 11,
    pixels: px, current: -1, priority: 1,
  }
  @residency.plan([entry], max_bytes=262144)
}
```

Submit each visible texture once, merging duplicate instances by maximum demand. Use `current=-1` until upload succeeds. Zero projected pixels means hidden. Priority runs from 1 through 255. The planner fits small levels first, then promotes textures by demand, priority and incremental cost. Hysteresis defaults to 12% to reduce rapid switches near a boundary.

A returned index of `-1` means skip or release. Draw a fallback if a visible item was skipped. A limited item has an image below the desired resolution. Count the selected pixels separately from geometry, driver memory, framebuffers and CPU caches. Validate text, cutout edges and repeating materials with your own camera. See the [planner interface](../../src/residency/pkg.generated.mbti).

### While the camera is moving

When new levels are unlikely to stay on screen, call `@residency.plan_preview(demands, max_bytes=budget, moving_edge=256)`. This favors coverage. It stops at a level no wider or taller than 256 texels, or the smallest available level if the chain ends early. It may retain an existing sharper texture if that costs no upload and fits the remaining budget. A short chain can exceed the preview edge. Set `max_level_bytes` for a hard per-level bound. A texture with no usable level may be skipped.

After motion stops, call `@residency.plan(demands, max_bytes=budget, hysteresis=0)` to reach the same visible levels regardless of earlier views. A preview's `desired` indices still describe the full request. Use the existing `plan` defaults for a camera that jitters slightly but rarely travels.

The JS equivalent on a `TextureResidency` instance is `await manager.update(views, { movingEdge: 256 })`, then `await manager.update(views, { movingEdge: 0 })` at rest. A positive edge bypasses the usual two-pass upload for new images. Omitting the option keeps the original behavior, including the configured hysteresis. Update the JS decoder and adapter together. An isolated still view should go straight to the settled request. Uploading an intermediate image before every still can increase total work.

### Let a camera choose when to settle

For an event-driven viewer, copy `js/camera.mjs` with the other adapters. Wrap a fresh `TextureResidency` instance once. Send a complete snapshot on camera changes. Do not block input on the returned promise.

```js
import { CameraStream } from './camera.mjs'

export function follow(manager, draw, report) {
  const stream = new CameraStream(manager)
  const onPreview = () => draw()
  return {
    move(views, motion = 'auto') {
      stream.update(views, { motion, onPreview }).then(() => draw()).catch(error => {
        if (error.name !== 'AbortError') report(error)
      })
    },
    close() { stream.close() }
  }
}
```

The first event after a pause goes straight to full demand. Events less than 180 ms apart use a 256-texel moving target, then settle after the last event and the active preview. Pass `motion: 'moving'` for a known drag or `'still'` for an isolated jump. The moving target falls to 128 after an update with uploads taking at least 120 ms. Two nonempty updates under 60 ms restore it. This includes decoding, upload and host callbacks, so a slow device can trigger the same behavior as a slow connection. Override with `settleMs`, `movingEdge`, `reducedEdge` or `slowMs`.

Keep the same ordered texture inventory and set invisible entries to zero pixels. The current preview can then complete while newer demands replace one waiting snapshot. This avoids continuously restarting slow reads. A changed texture revision or cancellation signal cannot wait behind that preview. Keep sources immutable and set timeouts on remote reads. Identical pending calls with the same options share a promise. Superseded calls reject with `AbortError`. The winning call resolves to `{ preview, final }`. Preview may be absent. Use `stream.cancel()` to interrupt pending work without freeing committed levels. After `stream.close()`, make a fresh manager and stream.

## Serve JS modules

Build with `moon build --target js --release`. Copy `_build/js/release/build/js/js.js` to your web directory as `decoder.mjs`. Copy `loader.mjs` from `js/` alongside it. For a render worker also copy `worker.mjs`, `residency.mjs` and `webgl.mjs`. Serve them as JavaScript modules over HTTP. Keep all files from the same build.

For a small local File or Blob, this module decodes the original level. Use a worker for large images so that synchronous decoding does not block the UI.

```js
import * as decoder from './decoder.mjs'
import { TextureLoader, blobSource } from './loader.mjs'

const textures = new TextureLoader(decoder, { maxBytes: 32 * 1024 * 1024 })
export async function texture(file, version, signal) {
  const asset = blobSource('environment/stone', version, file)
  const rgba = await textures.load(asset, 0, { signal })
  return { width: rgba.width, height: rgba.height, pixels: rgba.pixels }
}
```

The loader shares pending work on identical keys. A caller's AbortSignal can stop waiting without cancelling other callers. A synchronous decode already in progress runs to completion. Discard late results after the view changes.

## Fetch a versioned range

In Node 24, after building the JS target, run `node js/hints.mjs ./textures 128 65536 8192 > hints.json` on a directory of KTX2 files. The arguments specify a 128-pixel preview, 65,536-byte cap and up to 8,192 extra gap bytes. The hints depend on file layout. Regenerate them when assets change. Supply a separate strong, quoted ETag from deployment for each resource.

The following module expects `meta` to be the entry for a single file. Always use the same immutable object for its URL, size, hints and revision.

```js
import * as decoder from './decoder.mjs'
import { TextureLoader, httpSource } from './loader.mjs'

const loader = new TextureLoader(decoder, {
  maxBytes: 16 * 1048576,
  maxEncodedBytes: 24 * 1048576,
  maxPlans: 64,
  concurrency: 4
})

export async function preview(id, url, etag, meta, signal) {
  const source = httpSource(url, meta.size, etag, id, {
    readAheadBytes: meta.readAheadBytes,
    readAheadByLevel: meta.readAheadByLevel,
    timeoutMs: 15000,
    retries: 1
  })
  const image = await loader.load(source, meta.previewLevel, {
    signal, maxBytes: 16 * 1048576
  })
  return { image, stats: loader.stats() }
}
```

The browser adapter accepts files from 80 bytes to 128 MiB. It requires a 206 response with a matching ETag, Content-Range, byte count and unmodified bytes. Disable automatic content encoding. Allow the requesting origin, GET, OPTIONS, Range and If-Range. Expose ETag, Content-Range, Content-Length, Content-Encoding and Retry-After to the browser. Check this in the actual browser. A passing command-line test cannot establish that cross-origin headers are visible.

The adapter uses no credentials or redirects. It rejects full-body fallbacks. For a trusted manifest and a small object, explicitly choose `fetchVerifiedBlob` in [whole.mjs](../../js/whole.mjs) to check length and SHA-256 before local reads. On a stale ETag invalidate the old key and refresh the manifest. Retry only transient failures.

## Upload from a worker

Use a fresh WebGL 2 context or a separate upload phase with no outstanding errors. Put this module next to the worker and adapters.

```js
import * as decoder from './decoder.mjs'
import { TextureResidency, workerReader } from './residency.mjs'
import { webglStore } from './webgl.mjs'

export function createTextures(gl) {
  const worker = new Worker(new URL('./worker.mjs?maxPlans=64', import.meta.url),
    { type: 'module' })
  const store = webglStore(gl)
  const textures = new TextureResidency(decoder, {
    read: workerReader(worker),
    upload: store.upload, release: store.release,
    maxBytes: 128 * 1048576, batchBytes: 16 * 1048576
  })
  return {
    textures,
    get: store.get,
    close() { try { textures.clear() } finally { worker.terminate() } }
  }
}

export async function showOne(app, blob, revision, width, height, levels, pixels) {
  const result = await app.textures.update([{
    source: { id: 'main', revision, blob },
    width, height, levels, pixels, priority: 1
  }])
  return { handle: app.get('main'), result }
}
```

Create the manager once. Pass the file's actual dimensions and level count. For multiple textures, send the full current list to each `update`. Missing entries are released. Use the returned `missing` list to draw placeholders. Drop stale handles and handle `AbortError` on superseded updates. Call `app.close()` when done. On context loss stop drawing, clear resources and upload the current view after recreating the graphics state.

Here the retained texture payload is limited to 128 MiB. Each batch is limited to 16 MiB and a level cannot be split across batches. One 4096² mip needs at least 64 MiB in a batch. The batch limit alone cannot guarantee frame time. For timing and memory measurements see [benchmarks](BENCHMARKS.md).

Additional Chinese references cover [the bitstream and range API](../API.md), [the asynchronous loader](../CACHE.md), [retries and header requirements](../NETWORK.md) and [renderer lifecycle](../RESIDENCY.md).
