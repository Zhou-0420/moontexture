# Changelog

[中文](CHANGELOG.zh-CN.md) · [Local snapshot history](docs/en/HISTORY.md)

These entries track local development. The first five prototypes predate the first Git commit.

## 0.7.0-rc.1 · local release candidate

- Add opt-in deferred ETC1S tables via `index_prefix`, `Cache::index`, `deferEtc1s` and a worker catalog request. Eager opening remains available and is still the default. Rebuild the JS decoder together with the adapters.
- Adjust the default reuse policy for large first-touch levels and age protected images by decoded volume as well as access count. Strict LRU is unchanged.
- Add a separate example for unmodified moongltf 0.3.0 and moonimage 0.5.0. It consumes an existing document, selects five material map roles, handles GLB and external images, hands core images back to the host and checks pixel and encoded cache reuse. The example adds no library dependency. The 0.2.2 example stays available for compatibility.
- Extend the corpus and lab checks with deferred decoding, low-budget admissions and a replay of catalog and focus workloads.

## 0.6.0

- Use `residency.plan_preview` to limit newly requested detail while retaining sharper resident levels in spare space. Request zero hysteresis at rest for a reproducible final view.
- The JS residency adapter accepts `movingEdge`. The optional `CameraStream` handles camera events, slow reads, cancellation and automatic refinement. Rebuild the JS module together with its adapters.
- The Git checkout includes a 12-view budget replay and a motion comparison. The isolated archive test now builds the JS package and exercises a four-target consumer, including camera motion.

## 0.5.0 · Preview

- Plan the initial read with `Texture::prefetch_size` and per-level hints from `js/hints.mjs`.
- Set a separate cache budget for encoded levels with `max_encoded_bytes`. Use `resize_encoded` and `restore` to change capacity or reuse validated bytes. Five `encoded_` counters record this work.
- In JS, use `maxEncodedBytes` and `resizeEncoded`. A pixel hit sets `hit`. Decoding locally retained bytes sets `restored`.
- HTTP sources accept `readAheadBytes`, `readAheadByLevel`, `timeoutMs` and `retries`. The adapter still checks range, length and version. Use `fetchVerifiedBlob` in `js/whole.mjs` for an explicit whole-file download.
- These options are off by default. Update the compiled module, worker, loader and residency adapter together. Review any strict type bindings to statistics or function signatures.
- The Git checkout adds a runnable preview, a browser lab, independent texture comparisons and a glTF consumer example.

## 0.4.0 · Prototype

Select one mip per visible texture from projected size and a byte budget. Added an asynchronous residency manager and WebGL 2 storage.

## 0.3.0 · Prototype

The default cache protects repeatedly used pixels. Choose `@cache.Lru` for strict recency ordering. JS streams can set `batchBytes` to bound each upload batch.

## 0.2.0 · Prototype

Added the shared cache and static ETC1S with BasisLZ. Handle the new compression case in exhaustive matches. Read ETC1S with `decode` or `decode_level`. The raw-block path only accepts UASTC LDR.

## 0.1.0 · Prototype

Read static 2D KTX2 files, select a mip and unpack UASTC LDR blocks.
