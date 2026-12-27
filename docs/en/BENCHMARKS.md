# Measurements and limits

The tables describe a Windows test on 27 December 2026 with one NVIDIA GeForce RTX 5070 Ti. The rendering comparisons used Edge, WebGL 2 and 1280 × 720 frames. They describe specific assets and policies. Timing and pixel validation ran separately.

Run `node docs/results/check.mjs` to check the arithmetic and expected values against the saved CSVs. This command does not time your hardware. For a fresh small replay, run `node examples/lab/replay.mjs` from a JS release build of the Git checkout. The separate glTF example verifies real material bindings using locally supplied models.

## What fits in 128 MiB?

Bistro starts with single-level KTX2 files. We generated lower-resolution UASTC mips offline and loaded one resolution per texture. The scene uses 207 base-color and emissive textures. The full geometry, offline assets and renderer are separate from this package.

| Opening view | Visible textures covered | Logical RGBA8 payload |
| --- | ---: | ---: |
| Single-level originals, 128 MiB cap | 8 of 158 | 128 MiB |
| Precomputed mips, 128 MiB cap | 158 of 158 | 66.20 MiB |

Across all 12 views, the standard policy kept every visible texture present. Mean absolute RGB error against the high-budget reference was 2.05 on a scale of 0–255. The capped originals averaged 18.32. This is a pixel difference, not a percentage of perceived quality. Inspect text, fine detail and transparent edges before choosing a policy.

[Quality measurements](../results/quality.csv) use `source` for the high-budget originals, `capped` for originals under the cap and `detail` for the standard policy. `miss` counts missing visible textures and `amount` is the RGBA8 footprint in MiB. `sharp`, `lean` and `offline` are other presets.

## What happens on a return visit?

The same 12 viewpoints were visited three times per run. Geometry and visibility data were already available. Both configurations had a 128 MiB texture limit, 96 MiB of CPU cache capacity and a simulated 40 Mbit/s link with 35–45 ms added delay per response. The route includes waits for frame updates. Each value below is the median of three independent runs.

| CPU cache allocation | First view | 36 views | Range reads | Payload |
| --- | ---: | ---: | ---: | ---: |
| 96 MiB pixels | 4.70 s | 85.06 s | 1,986 | 257.46 MiB |
| 16 MiB pixels + 80 MiB encoded | 4.72 s | 35.66 s | 500 | 66.20 MiB |

The split saved 74.3% of the transferred texture bytes over this route. First-view times were essentially equal. The split trades more decode work for fewer repeated transfers. The experiment compares two MoonTexture cache settings and does not measure a speedup over another library.

[Route runs](../results/routes.csv) are labeled `netA` and `netB`. A numeric suffix denotes an independent repeat. Network shaping used a loopback service with a shared byte queue. It does not emulate an entire public network.

## Does a smaller GPU budget also save system RAM?

In a separate 12-view comparison, both policies used a 64 MiB pixel cache, no encoded cache and no simulated network delay. We sampled the browser, GPU and renderer processes approximately every 20 ms after setup. Medians of three sampled peaks follow.

| Assets and policy | Dedicated GPU memory | Private working set |
| --- | ---: | ---: |
| Single-level originals, 2,047 MiB limit | 2,845 MiB | 978 MiB |
| Precomputed mips, 128 MiB limit | 396 MiB | 1,086 MiB |

Dedicated GPU memory fell while the private working set rose by about 108 MiB. Both asset layout and policy changed. The samples can miss brief peaks. Process counters include driver and rendering costs beyond the selected pixels. See `source` and `normal` in the [route runs](../results/routes.csv).

## What does read-ahead cost?

A separate cold-start test used the opening view and a simulated 12 Mbit/s connection with 80–100 ms added per response. Each policy ran six times in alternating orders.

| Strategy | Reads | Payload bytes | All previews present | Target levels ready |
| --- | ---: | ---: | ---: | ---: |
| Exact reads | 543 | 11,551,614 | 11.44 s | 19.17 s |
| Per-level hints | 227 | 12,004,834 | 4.11 s | 11.81 s |

The faster preview cost 3.9% more bytes. [Network summaries](../results/networks.csv) give medians for each condition. Use the `bistro` rows with `mbps=12` and policies `exact` and `target`. Times omit page navigation and geometry loading.

Public HTTPS was less reliable. Node completed 22 of 25 six-file batches, with retries enabled. [All attempts](../results/public.csv) include failures. In Edge and Firefox the public test host did not expose both headers needed for verified browser ranges. Full-file verification was tested separately. No public browser Range service or second physical machine has been validated.

## Sources

- [Amazon Lumberyard Bistro, ORCA](https://developer.nvidia.com/orca/amazon-lumberyard-bistro), Amazon Lumberyard, July 2017. [glTF conversion by qian-o](https://github.com/qian-o/GLTF-Assets/tree/816a1d6533c55787b3fabc9b75660c0d0c57ebc6/Bistro), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Changes include regrouped geometry, baked vertex occlusion, new lighting, cameras, approximate transparency and additional offline mips. This is a simplified renderer. It does not implement the complete glTF material model.
- See the [notices](../../THIRD_PARTY_NOTICES.md) for assets and reference software. No endorsement is implied.
