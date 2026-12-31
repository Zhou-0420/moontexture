# MoonTexture · 中文快速验证

[项目首页](../README.md) · [完整中文说明](../README.zh-CN.md) · [许可与来源](../THIRD_PARTY_NOTICES.md)

MoonTexture 可以从一张 KTX2 纹理里先读小图，镜头靠近时再解出细节。它把解码后的像素和压缩数据分开缓存，让开发者自己决定内存优先用来省解码，还是省重复读取。

**稳定版 0.6.0** · [运行与复现](#复现稳定版) · [Mooncakes](https://mooncakes.io/docs/Zhou-0420/moontexture@0.6.0) · [主分支自动检查](https://github.com/Zhou-0420/moontexture/actions/workflows/check.yml?query=branch%3Amain)

**同样的内存，应该存压缩数据还是像素？** 在仓库根目录用 MoonBit 和 Node 24 运行 `node examples/materials/check.mjs`。首次需要联网安装已发布的包。这个[双材质示例](materials/README.md)用 moongltf 0.4.0 读取材质，MipRelay 0.6.1 处理容器，MoonTexture 0.6.0 选清晰度、解码并缓存。三个库都从 Mooncakes 安装，无需修改上游。

先看彩玻，再看格栅，然后回到彩玻。同为 96 KiB 缓存，存压缩数据时回看无需重读，但要解码两次。存像素时需重读 30,641 字节，只解码一次。像素缓存放宽到 512 KiB 后，回看两项都为零。脚本核对 50 次输出，覆盖 6 个不同的纹理层及材质顺序调换。统计的是内存中文件的读取回调，未测网络或帧率。

**候选版 0.7.0-rc.1** · [在线旋转彩玻台灯](https://zhou-0420.github.io/moontexture/) · [本地试用自己的 GLB](https://github.com/Zhou-0420/moontexture/releases/tag/v0.7.0-rc.1) · [试用反馈](https://github.com/Zhou-0420/moontexture/issues/2)

在演示页选 128，等校验完成后点「再加载一次」。默认缓存下应复用 8 张贴图，取图和解码均为 0。改成「不缓存」再试。网页内嵌了模型，使用候选版的 moongltf 0.3.0 示例。下文命令针对稳定版。

## 先运行一个例子

在完整仓库根目录执行 `moon run src/cmd/preview --target js`。示例从 622 字节的真实 KTX2 纹理读取 8 × 8 预览图，三次共读取 378 字节。相同版本第二次读取命中像素缓存，额外读取 0 字节。源数据已经内嵌，计数来自分段读取回调。首次构建需要解析依赖。

## 复现稳定版

现有 MoonBit 工程可以执行 `moon add Zhou-0420/moontexture@0.6.0` 安装库。要复现仓库示例，请在 `main` 分支的根目录使用 MoonBit（实测 `moonc` 1.0.0-rc3）与 Node 24。首次构建需访问包仓库，CI 使用 `MOON_REGISTRY_API=1`。

```sh
moon check --target js --deny-warn
moon test --target js --deny-warn
moon build --target js --release --deny-warn
node examples/lab/replay.mjs
node examples/budget/motion.mjs
node examples/budget/replay.mjs
node examples/moongltf/check.mjs --registry
```

- **解码和缓存**。贴图示例用参考像素摘要逐层核对两张纹理各 11 层。彩玻使用 UASTC LDR，格栅使用带独立透明度数据的 ETC1S。[核心测试](../src)还覆盖数据截断和缓存上限。
- **渐进加载和预算**。移动回放检查镜头停止后能否恢复细节。预算回放用记录的视角，在 32 和 128 MiB 下核对 96 次选择。预算只统计贴图数据量，标作 Archived 的耗时来自历史实测。
- **独立项目接入**。最后一条命令从 Mooncakes 取回 MoonTexture 0.6.0 和 moongltf 0.2.2，在独立工程中核对基础色贴图的 11 层。[自动检查](../.github/workflows/check.yml)还在 JS、Wasm、Wasm GC 和 Native 上运行核心测试和预览示例。
