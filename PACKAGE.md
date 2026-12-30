# MoonTexture

[简体中文](README.zh-CN.md) · [Integration guide](docs/en/GUIDE.md) · [Measurements](docs/en/BENCHMARKS.md) · [Changes](CHANGELOG.md)

Read one mip of a KTX2 texture in MoonBit. Decode UASTC LDR or static ETC1S to RGBA8, keep frequently used pixels and optionally cache encoded levels to save repeat reads. The library targets JS, Wasm, Wasm GC and native. Browser adapters add a worker and WebGL 2 uploads.

**0.7.0-rc.1** · Release candidate for local workspaces. [0.6.0](https://mooncakes.io/docs/Zhou-0420/moontexture@0.6.0) is the published baseline. The optional glTF bridge is separate from the package. The decoder requires no native transcoder or external process. [MipRelay](https://github.com/JQ-ai-nb/miprelay/tree/1f310531686582b4da52b5aeb24d652166d375ed) handles KTX2 indexing and outer decompression.

For catalogs, `index_prefix` and `Cache::index` postpone ETC1S table expansion until a mip is actually decoded. A successful index can still fail on a corrupt payload at decode time. Use `open_prefix` or `prepare` to expand the tables immediately. Rebuild any JS decoder together with its adapters.

## Run the preview

From the module root, run `moon run src/cmd/preview --target js`. The initial build resolves dependencies. The program reads an 8 × 8 mip from an embedded 622-byte texture. The first request reads 378 bytes in three calls. The next request returns identical pixels with no reads. These are callback counts on local data.

## Import from a local workspace

Place the extracted module in `MoonTexture/`, create a sibling `app/` directory and put this `moon.work` in their parent directory.

```toml
members = ["./MoonTexture", "./app"]
```

```moonbit
// app/moon.mod
name = "demo/reader"
import { "Zhou-0420/moontexture@0.7.0-rc.1", }
```

```moonbit
// app/moon.pkg
import {
  "Zhou-0420/moontexture" @mt,
  "Zhou-0420/moontexture/cache",
}

supported_targets = "js + native + wasm + wasm-gc"
```

Save the next two functions in `app/main.mbt`. Run `moon check app --target js` from the workspace root.

```moonbit
pub fn preview(file : Bytes) -> @mt.Image raise @mt.TextureError {
  let t = @mt.inspect(file)
  let l = t.preview(256)
  let start = l.offset.to_int()
  t.decode_level(l.index, file[start:start + l.length], max_bytes=256 * 256 * 4)
}

///|
pub fn load_original(
  cache : @cache.Cache,
  key : @cache.Asset,
  read : (UInt64, Int32) -> Bytes raise @mt.TextureError,
) -> @mt.Image raise @mt.TextureError {
  cache.load(key, 0, read)
}
```

`preview` selects an existing mip with a longest side of at most 256 pixels when one is available. If every mip is larger, it tries the smallest. The output cap checks the byte count. For a hard side limit, also check `l.width` and `l.height` before decoding. Use `@mt.decode(file, 0)` for the original level.

Call `load_original` with a persistent `@cache.Cache::new()`. Identify your asset by `id`, immutable `revision` and byte `size`. The callback must return exactly the requested bytes from that version. See the [guide](docs/en/GUIDE.md) for a range reader and a rendering example.

## Scope

- Static 2D, single-face, non-array KTX2. UASTC LDR 4 × 4 with raw, Zstd or Zlib storage. ETC1S with embedded BasisLZ tables, RGB, separate alpha or RRR.
- Up to 4096 pixels on each side, 1 MiB of prefix data and 24 MiB of encoded data per mip. The default RGBA8 output limit per level is 64 MiB.
- A file with only one level cannot supply a smaller preview. Unsupported inputs include HDR, video, arrays, cubemaps, external codebooks, ETC1S RRR+GGG, non-`rd` orientation and channel swizzles.
- Output is raw RGBA8. The host handles color space, material interpretation and alpha conventions. The package does not encode textures or transcode for GPU block formats.

## Verification and licensing

Run `./verify.ps1 -WithJS` in PowerShell with MoonBit and Node 24 to exercise all four targets and the JS adapters. The Git checkout contains additional examples. Neither the command nor the preview publishes anything.

[MIT](LICENSE) © 2026 Zhou-0420. Third-party terms remain in the [notices](THIRD_PARTY_NOTICES.md). [Development history and AI assistance](docs/en/HISTORY.md).
