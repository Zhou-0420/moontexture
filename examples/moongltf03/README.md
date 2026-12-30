# Read a KTX2 map from an existing moongltf document

Use `moongltf 0.3.0` to load a glTF or GLB once. Hand the resulting `Gltf` and your resolver to [the bridge](bridge.mbt). Ask for a material, a map role and a maximum side. You get either an existing mip as straight RGBA8, or a core image index to pass back to your raster path.

This is a downstream example. It uses the public [texture resolver](https://github.com/moonbitstack/moongltf/blob/4f2dd641b32725e293f521b3a938576a6c9be7c0/src/buffer/uri.mbt#L127-L146) without a fork, patches or a second JSON parse. The optional example is separate from the MoonTexture module. Upstream integration and endorsement have not been requested.

## Run from a source checkout

Use Node 24 and MoonBit. The first build needs access to Mooncakes for the published dependencies. The runner copies this checkout's MoonTexture sources into an isolated workspace. The local release candidate does not need a registry entry. No npm install is needed.

```sh
node examples/moongltf03/check.mjs --out trial-output
```

Use a new output folder. Check `grille-128.png` and `lamp-128.png`. The command runs 15 bridge tests, a three-request MoonBit program, 44 reference pixel comparisons and four cache replays. It also tries a CLI export and checks that a repeated export cannot overwrite it. `checks.json` lists the dependency versions and output hashes. Add `--all` to test the MoonBit bridge and preview program on JS, Wasm, Wasm GC and native. The browser and CLI use the JS build.

## Try your own asset without a compiler

In the generated folder keep `engine.mjs`, `try.mjs` and `NOTICES.txt` together. These commands use Node only. The first reads the supplied two-material test fixture. Pass a different GLB to try your own embedded map.

```sh
node try.mjs --model materials.glb --material 1 --role emissive --side 128 --out my-glass.png
node try.mjs --model lamp.gltf --asset lamp.bin --asset textures/paint.ktx2=./paint.ktx2 --material 0 --role baseColor --side 256 --out paint.png
```

The second command illustrates a user-supplied glTF. Supply every external geometry buffer and the requested external image explicitly. By default each `--asset` uses the filename as its key. Use `relative/uri=local-path` for an alias. The resolver never follows document paths to disk or the network. Use trusted local files. The CLI limits the sum of supplied file sizes to 256 MiB. That limit does not bound decoding memory. The output must be a new PNG file. Material indices start at zero. Role names are `baseColor`, `emissive`, `normal`, `metallicRoughness` and `occlusion`. Output includes the chosen image index, mip and a digest of the unmodified RGBA8 bytes. Data maps are exported as raw channels.

## Integrate with a host

Use [demo/main.mbt](demo/main.mbt) as a complete example. The [module](moon.mod) pins `moonbitstack/moongltf@0.3.0` and `moonbitstack/moonimage@0.5.0`. It resolves `Zhou-0420/moontexture@0.7.0-rc.1` from the workspace. To integrate, add this module and the candidate library as workspace members, and import `"demo/basisu_bridge" @bridge` in the consuming package. Alternatively copy `bridge.mbt`, its package imports and the MIT notice into a downstream package. The JS host and the lamp geometry reader are optional.

```moonbit
fn color_png(
  s : @bridge.Session,
  material : Int32,
) -> Bytes? raise @gltf.GltfError {
  match s.load(material, BaseColor, max_side=256) {
    Core(_) => None
    Pixels(_, _, image) => Some(@png.encode(@bridge.raster(image)))
  }
}
```

Use `@gltf` for `moonbitstack/moongltf` and `@png` for `moonbitstack/moonimage/png`. Create one `@bridge.Session::new(model, resolver=assets)` per immutable document revision. Supply the same resolver you used when loading its buffers. Embedded GLB images and data URIs work with the default resolver. Keep resolver bytes immutable, including same-sized assets. Start a fresh session when anything changes. JS callers must also treat supplied byte arrays and returned pixels as read-only.

1. `s.inspect(0, BaseColor)` returns the image index and metadata. The first visit extracts the complete image. ETC1S table streams remain compact until decode. A corrupt table can fail on first use. Skip the inspect call when you already know what to load.
2. `s.load(0, BaseColor, max_side=128)` chooses the largest existing level that fits. Ask for a larger side to refine. The error path covers missing levels, unsupported inputs and failed decodes. The bridge never synthesizes a missing mip.
3. `s.stats()` reports the two caches. A pixel hit avoids resolution and decoding. An encoded hit saves the level read but still decodes. If the plan is gone, an encoded restore can first require another file resolution. A pixel hit works even after plan eviction.
4. `s.resolutions()` counts successful whole-image resolutions and the bytes returned by moongltf. These are in-memory counts. The bridge makes no HTTP range requests. For byte-range access use MoonTexture's separate range reader.
5. `s.clear()` drops pixels, encoded levels, per-image descriptors and decode plans. Lifetime counters continue. The default pixel budget is 4 MiB. Encoded caching defaults to zero and at most 16 decode plans are retained. The document, one small descriptor per inspected image, plans, intermediate data and live output images use additional memory.

## Interpretation

- `BaseColor` and `Emissive` require sRGB transfer and BT.709 primaries. `Normal`, `MetallicRoughness` and `Occlusion` require linear transfer and unspecified primaries. Use `allow_bt709_data=true` or CLI `--allow-bt709-data` only to accept a known linear data map with a BT.709 tag. This never accepts sRGB transfer for a data map and never changes pixel values.
- This subset uses straight RGB(A), 2D static KTX2 and [KHR_texture_basisu](https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_texture_basisu/README.md) restrictions. It excludes red-only, two-channel and Zlib images. The host handles material factors, UVs, normal interpretation and GPU color formats. Maximum side is 4096.
- A core result hands the raster image index back to the host. It does not validate or decode that image. Use `prefer_core=true` to select a declared core fallback when the extension is optional. A required BasisU source takes precedence. A selected KTX2 failure propagates to the host.
- This bridge consumes the typed document, not a second copy of its JSON. The parser can discard malformed or unknown fields, including an extension object without a source. Validate the original asset separately when input conformance matters.

## Reproduce the three-model check

Supply a local [glTF-Sample-Assets checkout at 6927e3f](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/6927e3f720516e33929f0361d564a2c075f4b3d2/Models). The tool reads the `glTF-KTX-BasisU` variants of StainedGlassLamp, FlightHelmet and AnisotropyBarnLamp. It checks document, geometry and image digests, uses original external assets and independently builds an embedded GLB. It never downloads the models.

```sh
node examples/moongltf03/check.mjs --all --models /path/to/glTF-Sample-Assets --viewer --out lamp-trial
```

| Model | Material map uses | Distinct images | Strict matches per representation | Extra compatibility matches |
| --- | ---: | ---: | ---: | ---: |
| StainedGlassLamp | 39 | 18 | 419 | 0 |
| FlightHelmet | 24 | 15 | 284 | 0 |
| AnisotropyBarnLamp | 4 | 3 | 1 | 3 |

The 707 comparisons per representation cover 372 distinct image levels, including repeated use by several material slots. The references were computed independently with [Basis Universal](https://github.com/BinomialLLC/basis_universal/tree/c9891ef68870d5e9e46b4ba73a9d7be960e2a019). Three linear slots on the barn lamp have BT.709 primaries. The test first checks strict rejection and then opts in explicitly for those three slots. A separate replay scans 18 previews at 64 pixels through 16 decode plans. The second and third passes should have 18 pixel hits each and zero resolutions.

With `--viewer` open `MoonTexture.html` directly. It embeds the repacked lamp, MoonBit JS build, reference hashes and notices. Rotate the lamp, select 128 and load again. All eight maps should reuse pixels. Select Full twice to observe the pressure on the smaller cache. The viewer uses simplified shading with base color and emissive maps. It keeps display frames outside the reported caches. A browser without WebGL 2 can still show and export raw maps.

## Credits

The two renamed KTX2 fixtures, derived previews and optional lamp model use [StainedGlassLamp](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/6927e3f720516e33929f0361d564a2c075f4b3d2/Models/StainedGlassLamp), by Eric Chadwick, © 2021 Wayfair, LLC, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The viewer repacks images into GLB and simplifies lighting and materials. Other models are used only from a caller-provided checkout. Original example code is MIT. Keep the generated notices with compiled output.
