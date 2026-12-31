# MoonTexture

**Show the room first. Load fine detail as the camera moves closer.**

MoonTexture is a MoonBit library for reading KTX2 textures. It decodes UASTC LDR and static ETC1S into RGBA8. An engine can request a single mip, reuse compressed bytes or pixels, and choose which levels fit in memory.

[简体中文](README.zh-CN.md) · [中文快速验证](examples/VERIFY.zh-CN.md) · [在线演示](https://zhou-0420.github.io/moontexture/) · [Use in a project](PACKAGE.md) · [Integration guide](docs/en/GUIDE.md) · [Measurements](docs/en/BENCHMARKS.md) · [Changes](CHANGELOG.md)

**Stable 0.6.0** · [Verify the library](#verify-060) · [Mooncakes](https://mooncakes.io/docs/Zhou-0420/moontexture@0.6.0) · [CI](https://github.com/Zhou-0420/moontexture/actions/workflows/check.yml?query=branch%3Amain)

**Preview 0.7.0-rc.1** · [Rotate the lamp](https://zhou-0420.github.io/moontexture/?lang=en) · [Try your own GLB locally](https://github.com/Zhou-0420/moontexture/releases/tag/v0.7.0-rc.1) · [Give feedback](https://github.com/Zhou-0420/moontexture/issues/2)

Select **128**, then **Load again**. The default cache should reuse all eight maps. Switch it off and repeat. The page uses an embedded model and the candidate's moongltf 0.3.0 example. The commands below use stable 0.6.0.

| Original files under a 128 MiB limit | Prepared mips under the same limit |
| --- | --- |
| ![Bistro street with missing surfaces when only full textures fit](showcase/capped-0.png) | ![Same view with visible surfaces filled by selecting smaller mips](showcase/detail-0.png) |
| 8 of 158 visible textures present | 158 of 158 present · 66.20 MiB of RGBA8 |

These are two captures from the same camera in Amazon Lumberyard Bistro. The original files each have one level. We prepared smaller levels offline, then let MoonTexture choose one per texture at runtime. The limit counts selected pixels. Total GPU memory also includes geometry, framebuffers and driver allocations. [Scene credits and detail comparison](showcase/README.md) · [Saved results](docs/results/quality.csv)

**What if all methods have the same mips?** [Replay 96 budget decisions without a GPU](examples/budget/README.md). At 32 MiB our standard demo produced lower mean RGB error than a shared scale in 11 of 12 views and tied once. At 128 MiB it made fewer uploads but had slightly higher mean error.

## Try 0.7.0-rc.1 locally

This checkout is a **release candidate**. Use the [local workspace](PACKAGE.md) for deferred ETC1S decoding. The separate [moongltf 0.3.0 bridge](examples/moongltf03/README.md) uses the loader’s typed texture table and accepts an existing document. With Node 24 and MoonBit, run the following from this checkout. Use a new path for the output folder.

```sh
node examples/moongltf03/check.mjs --out trial-output
```

Open either PNG to inspect a selected level. `checks.json` records four cache traces. A GLB with two test materials is included in the output. Compiling the bridge resolves its own dependencies and leaves MoonTexture’s dependencies unchanged.

## Install the published baseline from Mooncakes

From an existing MoonBit project, add [MoonTexture 0.6.0](https://mooncakes.io/docs/Zhou-0420/moontexture@0.6.0).

```sh
moon add Zhou-0420/moontexture@0.6.0
```

Import `"Zhou-0420/moontexture" @mt` in the consuming package's `moon.pkg`. A reader with a complete file can select a level before decoding it.

```moonbit
///|
pub fn preview(file : Bytes) -> @mt.Image raise @mt.TextureError {
  let texture = @mt.inspect(file)
  let level = texture.preview(256)
  @mt.decode(file, level.index, max_bytes=256 * 256 * 4)
}
```

The limit applies to the decoded RGBA8 image. If the file lacks a suitable mip, handle the error or raise the limit. For partial files, start with the [range reader](docs/en/GUIDE.md#read-a-mip-from-a-range-source).

## Run a preview

From the repository root, try the embedded texture. The first MoonBit build resolves dependencies.

```sh
moon run src/cmd/preview --target js
```

The program requests an 8 × 8 preview from an embedded 622-byte file. The first request reads 378 bytes in three calls. The second returns identical pixels with zero source reads.

To run a separate glTF consumer against **both published libraries**, use `node examples/moongltf/check.mjs --registry`. It checks the dependency sources, runs seven tests and validates 11 decoded texture levels. [Repeat with three real models](examples/moongltf/README.md#repeat-the-three-model-comparison).

## See the trade-off in a browser

Use MoonBit and Node 24. The local demo includes one glass texture and one metal grille with a separate alpha plane. No npm install is required.

```sh
moon build --target js --release --deny-warn
node examples/lab/replay.mjs
node examples/lab/serve.mjs
```

Open the printed loopback URL. Switch samples and choose a resolution. Click **Load again** to see whether the loader reused pixels, decoded cached bytes or read the source. Each sample has 11 levels with independent pixel digests. [How the replay works](examples/lab/README.md)

## Verify 0.6.0

Use a checkout of `main`, MoonBit (`moonc` 1.0.0-rc3 as tested) and Node 24. Run from the repository root. The first build needs registry access. CI sets `MOON_REGISTRY_API=1`.

```sh
moon check --target js --deny-warn
moon test --target js --deny-warn
moon build --target js --release --deny-warn
node examples/lab/replay.mjs
node examples/budget/motion.mjs
node examples/budget/replay.mjs
node examples/moongltf/check.mjs --registry
```

- **Pixels and cache.** The lab compares all 11 levels of both the UASTC LDR glass and the ETC1S grille with reference hashes. [Core tests](src) also cover truncated inputs and cache limits.
- **Motion and memory.** The motion replay checks how the planner restores detail at rest. The budget replay checks 96 decisions against recorded views at 32 and 128 MiB. The limit applies to texture payloads. Timings labelled “Archived” come from earlier runs.
- **Downstream use.** The last command resolves MoonTexture 0.6.0 and moongltf 0.2.2 from Mooncakes in a separate project and checks 11 base-color levels. [CI steps](.github/workflows/check.yml) also run core tests and the preview on JS, Wasm, Wasm GC and native.

## Pick an entry point

| Your task | Start here |
| --- | --- |
| Decode one image in a MoonBit program | [Local workspace and two functions](PACKAGE.md) |
| Read a slice from disk or a server | [Range reads and validation](docs/en/GUIDE.md#read-a-mip-from-a-range-source) |
| Limit memory as a camera moves | [Residency and WebGL 2](docs/en/GUIDE.md#fit-a-view-into-memory) |
| Show previews while moving and refine after a pause | [CameraStream](docs/en/GUIDE.md#let-a-camera-choose-when-to-settle) · [Stop and network costs](examples/budget/README.md#how-much-does-a-stop-cost) |
| Follow glTF and GLB materials to cached KTX2 levels | [moongltf 0.3.0 bridge](examples/moongltf03/README.md) · [0.2.2 compatibility example](examples/moongltf/README.md) |
| Check pixel output on five public models | [604 levels and two independent scripts](examples/corpus/README.md) |
| Inspect route timings or network overhead | [Raw data, calculations and limits](docs/en/BENCHMARKS.md) |

## Where it fits

- The core is MoonBit and runs on JS, Wasm, Wasm GC and native. It uses [MipRelay 0.6.0](https://github.com/JQ-ai-nb/miprelay/tree/1f310531686582b4da52b5aeb24d652166d375ed) for KTX2 indexing and outer decompression. The pixel decoders do not invoke an external transcoder.
- Visibility comes from your engine. The optional JS modules handle asynchronous reads, cancellation, worker decoding and WebGL 2 uploads. You can also use the planner with your own renderer.
- Textures need existing mips for progressive loading. The decoder supports static 2D files up to 4096 pixels per side. It does not generate mips, implement a full glTF renderer, convert HDR or produce GPU block formats. [Supported file layouts and limits](PACKAGE.md#scope)

## Check a change

PowerShell users can run `./verify.ps1 -WithJS`. The [contribution guide](CONTRIBUTING.md) lists individual commands. The [workflow](.github/workflows/check.yml) checks builds, tests, sample pixels and a consumer. See [development history](docs/en/HISTORY.md) for the local prototypes and the role of OpenAI Codex.

[MIT](LICENSE) © 2026 Zhou-0420. Assets and dependencies retain their own [licenses and credits](THIRD_PARTY_NOTICES.md).
