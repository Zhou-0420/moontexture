# MoonTexture

[English](README.md) · [实测条件与数据](docs/en/BENCHMARKS.md) · [开发记录](docs/en/HISTORY.md)

MoonTexture 可以从一张 KTX2 纹理里先读小图，镜头靠近时再解出细节。它把解码后的像素和压缩数据分开缓存，让开发者自己决定内存优先用来省解码，还是省重复读取。

**稳定版 0.6.0** · [运行与复现](#复现稳定版) · [Mooncakes](https://mooncakes.io/docs/Zhou-0420/moontexture@0.6.0) · [主分支自动检查](https://github.com/Zhou-0420/moontexture/actions/workflows/check.yml?query=branch%3Amain)

**候选版 0.7.0-rc.1** · [在线旋转彩玻台灯](https://zhou-0420.github.io/moontexture/) · [本地试用自己的 GLB](https://github.com/Zhou-0420/moontexture/releases/tag/v0.7.0-rc.1) · [试用反馈](https://github.com/Zhou-0420/moontexture/issues/2)

在演示页选 128，等校验完成后点「再加载一次」。默认缓存下应复用 8 张贴图，取图和解码均为 0。改成「不缓存」再试。网页内嵌了模型，使用候选版的 moongltf 0.3.0 示例。下文命令针对稳定版。

**0.6.0**　[源码与示例](https://github.com/Zhou-0420/moontexture)提供完整工作区。支持 JS、Wasm、Wasm GC 和 Native。核心解码、缓存和视距选层都使用 MoonBit，无需外部转码程序。浏览器端另有可选的异步加载器、Worker 和 WebGL 2 适配器。

[文件与分段读取](docs/API.md) · [加载与缓存](docs/CACHE.md) · [联网预读与重试](docs/NETWORK.md) · [按视距选层与显存预算](docs/RESIDENCY.md) · [验证](docs/TESTING.md) · [第三方声明](THIRD_PARTY_NOTICES.md)

如果文件带有预先生成的低分辨率图层，可以先显示小图，再按镜头需要补齐细节。只有一层的文件仍能读取，但无法仅靠运行时选层节省这一层的解码开销。

## 先运行一个例子

在仓库或解压的源码包根目录执行 `moon run src/cmd/preview --target js`。示例从 622 字节的真实 KTX2 纹理读取 8 × 8 预览图，三次共读取 378 字节。相同版本第二次读取命中像素缓存，额外读取 0 字节。源数据已经内嵌，计数来自分段读取回调。首次构建需要解析依赖。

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

- **解码和缓存**。贴图示例用参考像素摘要逐层核对两张 ETC1S 纹理，每张 11 层。[核心测试](src)还覆盖 UASTC LDR、数据截断和缓存上限。
- **渐进加载和预算**。移动回放检查镜头停止后能否恢复细节。预算回放用记录的视角，在 32 和 128 MiB 下核对 96 次选择。预算只统计贴图数据量，标作 Archived 的耗时来自历史实测。
- **独立项目接入**。最后一条命令从 Mooncakes 取回 MoonTexture 0.6.0 和 moongltf 0.2.2，在独立工程中核对基础色贴图的 11 层。[自动检查](.github/workflows/check.yml)还在 JS、Wasm、Wasm GC 和 Native 上运行核心测试和预览示例。

## 从本地工程使用

把解压后的模块放入 `MoonTexture` 目录，在同级创建 `app`，父目录放一个 `moon.work`。

```toml
members = ["./MoonTexture", "./app"]
```

```moonbit
// app/moon.mod
name = "demo/reader"
import { "Zhou-0420/moontexture@0.6.0", }
```

```moonbit
// app/moon.pkg
import {
  "Zhou-0420/moontexture" @mt,
  "Zhou-0420/moontexture/cache",
}

supported_targets = "js + native + wasm + wasm-gc"
```

一次性读取可以用 `@mt.decode(file, 0)`。下面的第一个函数只解出已有的预览层。第二个函数展示如何在两次打开之间复用数据。调用方持有一个 `@cache.Cache::new()` 实例并重复传入它。读取回调应返回指定长度的文件片段。

```moonbit
pub fn preview(file : Bytes) -> @mt.Image raise @mt.TextureError {
  let t = @mt.inspect(file)
  let l = t.preview(256)
  let start = l.offset.to_int()
  t.decode_level(l.index, file[start:start + l.length], max_bytes=256 * 256 * 4)
}

///|
pub fn load_original(
  cache : @cache.Cache,
  key : @cache.Asset,
  read : (UInt64, Int32) -> Bytes raise @mt.TextureError,
) -> @mt.Image raise @mt.TextureError {
  cache.load(key, 0, read)
}
```

`preview` 会选择文件中已有的图层。如果最小层的输出仍超过预算，上例会拒绝这次请求。若对长边有硬性要求，还要在解码前判断 `l.width` 和 `l.height`。按需读取可进一步减少磁盘和网络流量。[分段示例](docs/API.md)

## 适用范围

- 二维静态、单面、非数组 KTX2。UASTC LDR 4×4 支持 Raw、Zstd、Zlib。ETC1S 支持 BasisLZ 的 RGB、独立透明度平面和 RRR。会读取内置码表并保留颜色描述符。glTF 材质对颜色和压缩方式有额外限制，由上层校验。
- 每边最大 4096 像素。默认最多 64 MiB 的单层 RGBA 输出。元数据前缀上限为 1 MiB，单层编码数据上限为 24 MiB。像素缓存默认 32 MiB，单独限制元数据数量。大图可按次解码而不驻留。
- `Zhou-0420/moontexture/uastc` 只处理原始 UASTC LDR 图块，只依赖 MoonBit 标准库。KTX2 容器路径依赖 MipRelay 0.6.0。
- 暂不覆盖 UASTC HDR、ETC1S 双通道 RRR+GGG、外部码表、视频、数组、立方体、非 rd 方向和通道重排。无编码、颜色空间转换、预乘或 GPU 压缩格式转码。预算按一张贴图保留一层 RGBA8 计算，不限制驱动和整个进程的内存。缓存仅在内存中保留本次运行用到的元数据、像素与可选压缩数据，普通 PNG、JPEG 可交给现有引擎处理。

## 从 0.5.0 升级

原有调用方式继续有效。镜头快速移动时可用 `@residency.plan_preview`，停下后再恢复细节。浏览器项目可选 [CameraStream 自动调节](docs/RESIDENCY.md#自动判断移动和停稳)。移动时少传高清图可能使一部分物体暂时模糊，单张静态图直接按目标清晰度加载就好。

## 从 0.4.0 升级

保留原来的调用方式。新增 `Texture::prefetch_size` 计算首次区间建议值，`Cache::new(max_encoded_bytes=...)` 可以把压缩图层保留在另一块有限内存里。已有像素命中可跳过解码，压缩缓存命中只跳过数据读取。浏览器加载器支持每层预读、请求超时和有限重试，均需显式启用。只提供完整文件的主机可以选用 `js/whole.mjs`，对照构建清单校验大小与 SHA-256 后再读本地 Blob。

- 只有本地文件或单张图片时，继续使用 `decode` 与 `cache` 即可。
- 联网加载时，先用 [Node 脚本生成提示](docs/NETWORK.md)，再让加载器校验分段响应与版本。每张贴图在一次更新里只保留一个目标图层。
- [变更记录](CHANGELOG.md)列出各版本的接口、兼容性及范围。

## 从 0.3.0 升级

原有接口继续可用。新增可选的 `Zhou-0420/moontexture/residency`。引擎提供物体在屏幕上的大小和重要程度，由库决定每张纹理该取哪一层。想要接入移动镜头，先读[最小示例、预算与失败处理](docs/RESIDENCY.md)。只做静态加载时可以继续使用 `decode` 或 `cache`。

## 从 0.2.0 升级

缓存默认优先保留近期反复访问的图层。每个新图层第一次可能只返回给调用方，是否留在缓存内可用 `contains` 检查。若需要原有的严格按访问时间淘汰行为，可传 `@cache.Cache::new(policy=@cache.Lru)` 或 JS 的 `policy: 'lru'`。同步读取、解码和原有的加载函数签名继续可用。

JS 的 `stream` 新增可选 `batchBytes`。它控制单次交给渲染器的像素量，未指定时仍按整档提交。单次纹理大于批次预算会报错。大场景需要同时考虑总输出检查、单批上传预算和驻留量，详见[大场景示例](docs/CACHE.md#大场景分批上传)。

## 从 0.1.0 升级

原有整文件、区间和 UASTC 图块调用均保留。`Info` 新增 `codec` 和 `alpha`。穷举匹配 `Compression` 时要增加 `BasisLZ` 分支。ETC1S 需要共享码表，不能通过 `read_blocks` 获取独立的 UASTC 图块，应调用 `decode` 或 `decode_level`。

## 构建

测试环境为 MoonBit 1.0 RC3。首次构建需要解析依赖。当前工具链使用 `MOON_REGISTRY_API=1`。

```powershell
$env:MOON_REGISTRY_API='1'
moon check --target js --deny-warn
moon test --target js --deny-warn
moon build --target js --release --deny-warn
```

运行 `./verify.ps1` 可在本地验证四个后端并生成源码压缩包。加 `-WithJS` 使用 Node 24 测试异步加载器、预读、重试和视距管理器。此脚本没有发布步骤。完整 Git 仓库另有 `examples/lab` 交互演示、`examples/moongltf` 接入示例和 `examples/corpus` 的 604 层对照流程，三者独立于精简源码包。

## 许可

新增实现与说明使用 [MIT](LICENSE)，© 2026 Zhou-0420。测试素材、依赖和参考资料保留各自许可。项目方向、范围与优先级由维护者决定，OpenAI Codex 深度参与了实现、测试、文档和仓库整理。
