# Replay the same texture requests under two memory limits

Can a simple choice of image size do just as well? Run this test in a checkout with MoonBit and Node 24. It does not need a 3D scene, texture downloads, an npm install or a GPU.

```sh
moon build --target js --release --deny-warn
node examples/budget/replay.mjs
```

The test replays the twelve camera views in order for each of four policies at two budgets. It runs the compiled MoonBit planner and the actual JS residency manager. A simulated store checks the byte count after **every upload**, checks every visible texture is present at the end of each view and checks all resources are released at shutdown. The replay compares resident bytes, peak logical bytes and upload counts against the original run. It makes no timing claims. Pixel errors and transfer totals below are **archived** measurements from the WebGL 2 run, not new observations from the simulated store.

## Same mips, different choices

We prepared smaller levels offline. Every policy uses the same 207 available textures, visibility, preview pass and per-view byte limit. A fixed route includes 12 views and a cold start per policy. There is no network shaping in this comparison.

| Policy | 32 MiB error ↓ | Uploads | Read MiB | 128 MiB error ↓ | Uploads | Read MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| uniform | 3.491 | 902 | 13.86 | 2.494 | 902 | 43.50 |
| scale | 3.066 | 896 | 28.84 | 2.017 | 1,000 | 64.32 |
| plan | 2.774 | 917 | 31.14 | 1.967 | 995 | 67.98 |
| standard | 2.746 | 870 | 30.53 | 2.049 | 789 | 66.20 |

- **uniform** picks the largest common power-of-two edge that fits, up to the source size.
- **scale** uses visible size, picking the highest shared multiplier between 0 and 1 that fits. A visible texture always gets at least one pixel. The multiplier has 20 fractional bits.
- **plan** allocates individual levels by cost, size and priority. All three of these policies disable hysteresis and standby.
- **standard** is the demo configuration. It adds 12% hysteresis and up to 4 MiB of hidden textures in spare space. Library defaults leave standby off.

At 32 MiB, standard had lower mean absolute RGB error than scale in 11 views and tied once. It read 5.9% more data. At 128 MiB, standard had **higher** mean error than scale (2.049 vs 2.017) but needed 211 fewer uploads. The simplest uniform policy read the fewest bytes at both limits. Choose based on the bottleneck. An upload count does not measure frame time.

## How much does a stop cost?

Run `node examples/budget/motion.mjs` after the same build. It compares settling every view directly with requesting a 256-texel preview in motion and settling only at designated stops. Both paths use 4 MiB standby and zero hysteresis at rest. A check compares the exact visible indices at every stop. Each request finishes before the next one begins, so these are logical GPU upload bytes including previews. They do not predict elapsed time or network traffic.

| Route and stop interval | 32 MiB direct → preview + settle | 128 MiB direct → preview + settle |
| --- | ---: | ---: |
| Forward, every fourth view | 300.22 → 150.03 MiB | 887.34 → 255.15 MiB |
| Reverse, every third view | 299.78 → 177.32 MiB | 885.84 → 329.02 MiB |
| Forward, every view | 300.22 → 375.08 MiB | 887.34 → 902.84 MiB |

The intermediate views may be less detailed. With a 128 MiB budget, 269 of 1,090 visible texture requests on the forward route were below full demand before settling, compared with 14 on the direct path. Going straight to the final levels is cheaper for isolated still views.

## What the files contain

[View trace](bistro.json) lists square texture widths in stable slot order. Each has a full chain down to 1×1. Each view lists visible triples of slot, requested long edge in texels and priority. Requests use 1.48× projected demand rounded up, with a small floor for items only found in a full-resolution visibility pass. The trace has no images, geometry, or paths to the original data.

[Per-view measurements](reference.csv) include end-of-view bytes, peak bytes during the transition, upload count and mean absolute RGB error (0–255). Each view used a 1280×720 framebuffer with the same camera and lighting as the full-resolution reference. The center crop covers half the width and half the height. Reported means weight each view equally. The 32 and 128 MiB standard outputs also correspond to the lean and detail rows in [the earlier comparison](../../docs/results/quality.csv).

[Read totals](transport.csv) count texture response bodies over the full route, including previews. The WebGL app used 16 MiB of decoded cache, 80 MiB of encoded cache, 128-texel previews, 16 MiB upload batches and per-level read hints. The reference and all eight runs were made once on a single Windows machine. These observations do not cover continuous motion, other renderers or other hardware. Repeating the rendered comparison requires the full scene and renderer, which are outside this checkout.

Derived from [Amazon Lumberyard Bistro](https://developer.nvidia.com/orca/amazon-lumberyard-bistro), Amazon Lumberyard, July 2017, [converted by qian-o](https://github.com/qian-o/GLTF-Assets/tree/816a1d6533c55787b3fabc9b75660c0d0c57ebc6/Bistro). Geometry was regrouped, lighting and cameras changed, and mip levels prepared for the simplified renderer. The numeric trace and recorded tables are supplied under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The replay code is MIT.
