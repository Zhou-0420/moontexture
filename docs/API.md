# 文件、分层与图块接口

## 一次读取

`@mt.inspect(file)` 解析元数据和 ETC1S 共享码表，不解压像素。返回 `Texture` 的 `info` 包含`codec`（ETC1S 或 UASTC）、`alpha`（文件描述的透明度信息）、基础尺寸、层数、外层压缩、DFD 原色、传递函数、标志、通道及前缀长度。`@mt.decode(file, index)` 使用从零开始的层号，返回 `Image`，其中 `pixels.length() == width * height * 4`。

## 分段读取

下例由调用者提供同步的区间读取函数。也可在宿主中执行异步 I/O，再将相同字节传给这四步。偏移使用 UInt64。务必保证各段来自同一文件版本。HTTP 客户端应校验区间响应和资源版本。

```moonbit
pub fn fetch_preview(
  size : UInt64,
  read : (UInt64, Int32) -> Bytes,
) -> @mt.Image raise @mt.TextureError {
  let head = read(0UL, 80)
  let n = @mt.prefix_size(head[:], size)
  let prefix = head + read(80UL, n - 80)
  let t = @mt.open_prefix(prefix[:], size)
  let l = t.preview(256)
  let bytes = read(l.offset, l.length)
  t.decode_level(l.index, bytes[:], max_bytes=256 * 256 * 4)
}
```

`preview` 选择最长边不大于目标值的最高分辨率，若全部过大则用最小现有层。它不创建新图。对大文件，调用者可以先检查 `l.rgba_bytes`，避免读入超过自身内存预算的层。

## 原始数据

`read_blocks(file, index)` 只接受 UASTC LDR，对 ETC1S 返回 `Unsupported`。它去除容器和外层压缩。将得到的图块传给 `@uastc.decode(data,w,h)`。每个 4×4 图块为 16 字节，按行排列，最后一行或列的边缘会被裁掉。输出首行位于顶部，图块坐标和 mip 编号均从零开始。低级接口按输入颜色通道解码，不猜测材质语义。

## 失败返回

| TextureError | 含义 |
|---|---|
| InvalidContainer | 文件头、描述符、索引、布局或 ETC1S 数据错误 |
| Unsupported | 编码、维度、方向或通道重排不在支持范围 |
| Limit | 读取或输出预算不足，或参数不满足限制 |
| InvalidLevel | 层号不存在 |
| ByteCount | 长度不相符，依次给出期望值与实际值 |
| Compression | 外层解压失败 |
| InvalidBlock | 图块编码错误，给出层号及图块横纵坐标 |

低级 `BlockError` 区分尺寸、字节数和损坏图块。仅希望用空字节串表示失败时，调用 `@uastc.unpack`。完整接口见 [主包](../src/pkg.generated.mbti) 与 [图块包](../src/uastc/pkg.generated.mbti)。

## JS

`src/js` 提供 ESM 导出。`inspect(Uint8Array)` 返回 JSON 文本或含 error 的 JSON 对象。`decode(file,mip)`、`readBlocks(file,mip)`、`unpack(blocks,w,h)` 返回 Uint8Array，出现错误时返回零长度结果。JS 入口要求传入非负整数层号和有效的整数尺寸。需要精确错误位置时使用 MoonBit 主包。

分段 API 依次调用 `prefixSize(header, total)`、`prepare(prefix, total)`、`JSON.parse(info(ticket))`、`decodeLevel(ticket, index, encoded, byteLimit)`。用 `error(result)` 和 `pixels(result)` 获取错误代码和拥有所有权的像素。前缀长度返回 0 代表文件头未被接受。低级 JS 导出的偏移和总长应落在非负的有符号 32 位整数范围内。

如需加载队列、复用或中断，请使用 [TextureLoader](CACHE.md)。`createCache`、`cache*` 是低级桥接函数，句柄须留在原模块实例中。异步封装对外返回独立的可转移像素缓冲。原始图块、容器和位流解码代码都在 MoonBit 内。
