# Verify 604 texture levels against Basis Universal

This optional test uses Node 24 and local files. The repository contains a [manifest](references.json) of file and RGBA8 hashes. You supply the public assets and, if desired, a separate reference decoder. Both checks are read-only. A Git LFS pointer, changed line endings in the reference tool or a different file revision will fail the digest check.

## Compare catalog and cache behavior

After building JS, run `node examples/corpus/catalog.mjs /path/to/glTF-Sample-Assets`. An optional second argument selects another built checkout. The script uses the public loader over in-memory range copies. It compares eager and deferred access to 24 ETC1S files with 0, 6, 12 or 24 previews. Two warmups precede twelve paired measurements in alternating order. It also checks hashes, cache limits and source reads for scans and three focus orders at 1, 2, 4 and 8 MiB. This is a workload test without network or rendering. Timings vary by system. An older decoder without `cacheIndex` runs only the eager path.

## Check the reference independently

Use [Khronos glTF-Sample-Assets at 6927e3f](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/6927e3f720516e33929f0361d564a2c075f4b3d2/Models). Only the 60 KTX2 files named in the manifest are needed. Preserve the paths under `Models/`.

Use `basis_transcoder.js` and `basis_transcoder.wasm` from [Basis Universal at c9891ef](https://github.com/BinomialLLC/basis_universal/tree/c9891ef68870d5e9e46b4ba73a9d7be960e2a019/webgl/transcoder/build). Keep both unmodified files together in a directory where Node treats `.js` as CommonJS.

```sh
node examples/corpus/reference.mjs /path/to/glTF-Sample-Assets /path/to/basis_universal/webgl/transcoder/build
```

This script imports no MoonTexture code. It checks both tool digests before loading the reference, reads the KTX2 level offsets directly and matches the reference RGBA32 pixels against all 604 expected SHA-256 values.

## Check MoonTexture

From the repository root, build the JS target and point the script at the same sample directory. The reference tool is optional for this step.

```sh
moon build --target js --release --deny-warn
node examples/corpus/check.mjs /path/to/glTF-Sample-Assets
```

The check compares whole-file, eager range and deferred range results, plus the separate raw-block path for UASTC. It verifies level dimensions, byte ranges, a one-byte-short output budget and a truncated payload. Expected totals are 341 UASTC levels and 263 ETC1S levels, covering 141,714,770 pixels. These are 60 files across five models. Levels from one image are correlated, and the set does not cover every legal or malformed KTX2 file.

| Asset | Files | Levels | Credit |
| --- | ---: | ---: | --- |
| StainedGlassLamp | 19 | 204 | © 2021 Wayfair, LLC. Eric Chadwick. CC BY 4.0 |
| FlightHelmet | 15 | 177 | Converted from Maya by Gary Hsu, 2018. CC0 1.0 |
| CarConcept | 14 | 132 | © 2024 Darmstadt Graphics Group GmbH. Eric Chadwick. CC BY 4.0 |
| ChronographWatch | 8 | 87 | © 2025 Darmstadt Graphics Group GmbH. Eric Chadwick. Based on [Chronograph Watch Mudmaster](https://skfb.ly/oAsPA) by graphiccompressor. CC BY 4.0 |
| AnisotropyBarnLamp | 4 | 4 | © 2023 Wayfair, LLC. Eric Chadwick. CC BY 4.0 |

Respect the individual [attribution](https://creativecommons.org/licenses/by/4.0/) and [public domain](https://creativecommons.org/publicdomain/zero/1.0/) terms and each model's README. The reference decoder belongs to Binomial LLC and contributors, Apache-2.0. [Third-party notices](../../THIRD_PARTY_NOTICES.md).
