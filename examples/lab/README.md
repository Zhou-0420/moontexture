# Texture preview and cache replay

Run both commands from the repository root after `moon build --target js --release`. Node 24 is sufficient. Neither command installs packages.

```sh
node examples/lab/replay.mjs
node examples/lab/serve.mjs
```

## Check the output

The replay works offline. It verifies the source digest and the RGBA8 result for every mip of both samples, twice per policy. The 22 expected pixel digests in [rgba.json](rgba.json) came from Basis Universal at [c9891ef](https://github.com/BinomialLLC/basis_universal/tree/c9891ef68870d5e9e46b4ba73a9d7be960e2a019). Each pass requests all levels from smallest to largest. The table shows the second pass.

| Sample | 1 MiB pixel cache | 1 MiB encoded cache |
| --- | ---: | ---: |
| Glass, UASTC | 382,875 bytes read, 10 pixel hits | 0 bytes read, 11 new decodes |
| Grille, ETC1S with alpha | 194,070 bytes read, 0 pixel hits | 0 bytes read, 11 new decodes |

The file bytes sit in a Blob. These numbers count bytes requested through the loader callback. They do not measure network speed. Keeping pixels avoids more CPU work when the working set fits. The encoded cache fits both individual files, but every restored mip must be decoded again. Metadata and temporary outputs use additional memory.

## Try one request at a time

Open the printed loopback URL. Select **Glass** or **Grille**, drag the resolution slider and click **Load again**. The viewer requests real HTTP byte ranges for the samples. It verifies every displayed level against its digest. It keeps 1 MiB each for decoded pixels and encoded levels. The displayed time includes reads and loading, excluding the digest check and presentation.

**Open my KTX2** uses a browser File in a worker. Local files have no reference digest. The 2D canvas shows raw channels with alpha, without applying glTF materials or a color-space transform. Use trusted assets within the supported subset.

Stop the loopback server with Ctrl+C. It serves a fixed list of demo files, accepts no uploads and does not require a remote service.

## Credits

The sample files are renamed copies of the emissive glass texture and the grille base-color texture from [StainedGlassLamp](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/6927e3f720516e33929f0361d564a2c075f4b3d2/Models/StainedGlassLamp/glTF-KTX-BasisU) by Eric Chadwick, © 2021 Wayfair, LLC, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [third-party notices](../../THIRD_PARTY_NOTICES.md) list the original filenames and the implementation references.
