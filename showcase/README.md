# Bistro at two texture budgets

These are captured WebGL 2 frames. The first pair uses the same viewpoint, lighting and 128 MiB logical texture limit. The source files originally had one level. We generated the smaller mips offline.

| Single-level files, 8 of 158 visible textures covered | Precomputed mips, 158 of 158 covered |
| --- | --- |
| ![Bistro street with missing surfaces](capped-0.png) | ![The same street with lower-resolution textures](detail-0.png) |

## Inspect the cost of reduced detail

The second pair compares the high-budget reference with the standard 128 MiB policy. Open each frame at its original size and look at the window trim and table settings.

| Originals with a 2,047 MiB limit | Mips with a 128 MiB limit |
| --- | --- |
| ![High-budget window reference](source-4.png) | ![Same window with the standard policy](detail-4.png) |

The 12-view mean absolute difference was 2.05 per RGB channel on a 0–255 scale. The smaller texture budget also increased the sampled private working set in a separate run. See [measurements and caveats](../docs/en/BENCHMARKS.md).

Try the [local viewer](../examples/lab/README.md) with a real KTX2 file or [load a material with moongltf](../examples/moongltf/README.md). The viewer and scene screenshots use different assets.

[Amazon Lumberyard Bistro, ORCA](https://developer.nvidia.com/orca/amazon-lumberyard-bistro), Amazon Lumberyard, July 2017. [glTF conversion by qian-o](https://github.com/qian-o/GLTF-Assets/tree/816a1d6533c55787b3fabc9b75660c0d0c57ebc6/Bistro), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The demonstration regroups geometry and adds vertex occlusion, offline mips, camera views, lighting and simplified materials.
