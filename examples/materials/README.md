# Which cache helps when a user revisits a material?

Run `node examples/materials/check.mjs` from the repository root with MoonBit (tested with moonc 1.0.0-rc3) and Node 24. The first run needs registry access. No renderer, local clone of a dependency or npm install is required.

The example resolves **published** packages and verifies their origins and versions. It selects MipRelay 0.6.1 explicitly to test a downstream dependency upgrade while the main library retains 0.6.0.

1. [moongltf 0.4.0](https://github.com/moonbitstack/moongltf/tree/6b1a7ad7e40601c26aef9b9b3b619227b52b6d9b) parses a small glTF document. [The consumer](view.mbt) follows each material through its texture slot to the KHR_texture_basisu image URI. A fallback image occupies index 0. Both image URIs map to local files. The test reverses material order in an extra run.
2. [MipRelay](https://github.com/JQ-ai-nb/miprelay) handles KTX2 indexing and outer decompression. [MoonTexture 0.6.0](https://mooncakes.io/docs/Zhou-0420/moontexture@0.6.0) converts UASTC LDR and static ETC1S to RGBA8 in MoonBit. It chooses detail for two surfaces sharing a 320 KiB visible-pixel budget and reuses either encoded data or decoded pixels.
3. [Node](check.mjs) checks the selected levels, memory limits and each output against [Basis Universal reference digests](../lab/rgba.json). The two textures are the existing [CC BY 4.0 samples](../../THIRD_PARTY_NOTICES.md). The glass texture is used as a test color input here. This is a synthetic two-material document, not a render of the original lamp.

## What to look for

Move with 64-texel previews, inspect glass, inspect the grille, return to glass, then repeat. The two close views demand 512 and 128 texels, with the larger request on the nearer surface. At rest, the cap reduces the 512 request to 256 for this pair. Every strategy produces the same pixels for the same surface and view.

| Cache | Source bytes across five views | Decodes | Source bytes on return | Decodes on return |
|---|---:|---:|---:|---:|
| Disabled | 245,805 | 10 | 58,170 | 2 |
| 96 KiB encoded | 82,269 | 10 | 0 | 2 |
| 96 KiB pixels | 143,551 | 8 | 30,641 | 1 |
| 512 KiB pixels | 82,269 | 6 | 0 | 0 |

At the same 96 KiB cache limit, keeping compressed data avoids re-reading bytes on return. Keeping pixels saves a decode. With 512 KiB the six decoded levels all fit. The final check validates **50 outputs** across five runs of five two-surface views, including the remapping test. These are repeated checks of six distinct texture levels.

Both files are already in memory. Initial catalog inspection, host I/O and validation are outside the counters. Counts include the cache's source callbacks, including prefix reads. With both data caches disabled the library also drops parsed plans. The visible-pixel limit and cache capacities are separate. Neither represents total process memory. The example measures no frame time, GPU transfers or network latency. This is a compatibility test maintained here. It implies no upstream dependency on MoonTexture.
