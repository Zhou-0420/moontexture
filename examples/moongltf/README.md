# Use MoonTexture with moongltf 0.2.2

This downstream example decodes a glTF base-color texture through [KHR_texture_basisu](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_texture_basisu). It uses the **unmodified** [moongltf 0.2.2](https://mooncakes.io/docs/moonbitstack/moongltf@0.2.2) release. The projects have no upstream integration agreement. The example is separate from the MoonTexture module so neither library needs a new dependency.

For a host already using the [0.3.0 API](../moongltf03/README.md), use the separate typed bridge. This compatibility example retains the 0.6.0 registry baseline. The new consumer adds GLB, multiple material roles and cache reuse without a second JSON parse.

## Run from the repository root

Use Node 24 and the MoonBit toolchain. The script creates a disposable local workspace, copies MoonTexture source into it and resolves the other dependencies through Mooncakes. The first run needs access to the registry.

```sh
node examples/moongltf/check.mjs
```

Expect seven MoonBit tests, then a byte-for-byte digest check of 11 ETC1S levels using the [grille fixture](../lab/README.md). Add `--all` to run the seven tests on JS, Wasm, Wasm GC and native. The final fixture check uses the compiled JS host.

## Verify the released libraries

```sh
node examples/moongltf/check.mjs --registry --all
```

This mode copies only the consumer to a temporary project. It checks `moon tree --json` for the registry source and the versions of MoonTexture, moongltf and moonjson in [moon.mod](moon.mod). An existing MoonBit cache can supply the downloads. The client has no local workspace override. Run this check alongside the checkout test to catch differences between the released module and the working tree.

## Follow one texture

1. [adapter.mbt](adapter.mbt) parses the JSON with `@gltf.load_json` and reads `textures[]` separately because the 0.2.2 model exposes materials and images but omits that table.
2. A material selects a texture slot. `extensions.KHR_texture_basisu.source` in that slot selects an image. The two indices can differ. The FlightHelmet sample maps texture 0 to image 2.
3. A data URI or a bounded buffer view supplies embedded bytes. For external images the host resolves one known URI to bytes. The adapter performs no I/O.
4. The adapter checks the supported base-color layout, chooses an existing mip and decodes it to straight RGBA8. Use `prefer_core=true` to request a PNG/JPEG fallback for an optional extension. `Raster(index)` returns control to the host. Unknown required extensions, missing sources, corrupt data and oversized levels fail explicitly.

The example takes glTF JSON and an optional pre-resolved primary binary buffer. It does not read GLB framing, load arbitrary external buffers, validate the entire glTF spec or render a PBR material. It only handles the metallic-roughness base-color slot. The JS test host returns an empty buffer on failure. MoonBit callers receive structured errors.

## Repeat the three-model comparison

Use a local checkout of [glTF-Sample-Assets at 6927e3f](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/6927e3f720516e33929f0361d564a2c075f4b3d2). The command reads only local sample files after dependency resolution. Point it to the directory containing `Models`.

```sh
node examples/moongltf/check.mjs --all --models /path/to/glTF-Sample-Assets
node examples/moongltf/check.mjs --registry --all --models /path/to/glTF-Sample-Assets
```

The test supplies each model's .bin file as the primary buffer and removes just that buffer's URI before parsing. It matches all 15 textured base-color material slots to the ten distinct source images in [models.json](models.json). It compares 29 outputs with reference RGBA digests, including repeated material bindings. These are 29 comparisons across three models.

| Model | Slots | Pixel checks | What to look for |
| --- | ---: | ---: | --- |
| StainedGlassLamp | 8 | 16 | Shared sources and a separate alpha plane |
| AnisotropyBarnLamp | 1 | 1 | A single 2048² mip works at full size. The 128 px request is rejected separately. |
| FlightHelmet | 6 | 12 | Texture and image indices differ |

The reference uses [Basis Universal RGBA32 at c9891ef](https://github.com/BinomialLLC/basis_universal/tree/c9891ef68870d5e9e46b4ba73a9d7be960e2a019). The three model directories stay outside the repository. StainedGlassLamp and AnisotropyBarnLamp are by Eric Chadwick, © 2021 and 2023 Wayfair, LLC, respectively, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). FlightHelmet was converted from Maya by Gary Hsu, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). See the [samples](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/6927e3f720516e33929f0361d564a2c075f4b3d2/Models) and [notices](../../THIRD_PARTY_NOTICES.md).
