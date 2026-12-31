# 按需加载与缓存

建议每个资源管理器持有一个缓存，切换场景时继续使用。相同文件和层级可以直接复用解码后的像素。缓存不会跨进程或页面刷新保存。

## MoonBit 同步与分段读取

导入 `"Zhou-0420/moontexture" @mt` 和 `"Zhou-0420/moontexture/cache"`。下面用内存片段替代文件读取。接磁盘时，将读取回调改成定位和定长读取即可。

```moonbit
pub fn cached_preview(
  cache : @cache.Cache,
  name : String,
  revision : String,
  file : Bytes,
) -> @mt.Image raise @mt.TextureError {
  let key : @cache.Asset = { id: name, revision, size: file.length().to_uint64() }
  fn read(offset : UInt64, n : Int32) -> Bytes raise @mt.TextureError {
    guard offset <= key.size && n >= 0 && n.to_uint64() <= key.size - offset else {
      raise @mt.ByteCount(n, 0)
    }
    let i = offset.to_int()
    file[i:i + n].to_owned()
  }
  cache.preview(key, 256, read, max_bytes=256 * 256 * 4)
}
```

- `@cache.Cache::new()` 默认保留 32 MiB 的 RGBA 像素、最多 256 个图层和 16 份文件索引及共享码表。`max_bytes`、`max_images`、`max_plans` 可独立配置。未启用压缩缓存时，像素字节预算设为 0 也会关闭元数据存储。不同缓存不共享数据。
- `id` 是稳定的逻辑资源名，`revision` 标识这份内容，`size` 为完整文件字节数。替换内容时必须更新版本，即使长度不变。不同工程或不同用户的私有资源请隔离命名空间。缓存不会根据路径自动检测文件变化。
- `load(key, index, read)` 先查像素，命中时不需要读取文件。`preview(key, side, read)` 先获取索引，再选择现有层级。读取回调接收绝对起点和长度，必须来自同一快照，返回长度不符会得到 `ByteCount`。调用方可以让回调抛出 `@mt.TextureError`。
- 异步宿主可使用 `get` 查像素，`find` 查文件索引，缺失时用 `prepare` 注册前缀，按 `file.texture.level` 读取目标层并调用 `fill`。`contains` 不会改变淘汰顺序。由宿主负责取消过期请求，避免把已经失效的旧句柄再交给 `fill`。
- `resize` 立即缩减驻留量，默认按复用等级和最近使用顺序淘汰。超大的单层在每次请求时仍可正常解出，跳过缓存，不挤走其他图层。`clear` 清空内容，`invalidate(id)` 清除同名资源的所有版本。两者保留累计统计。`stats()` 中 `bytes` 是已保留像素的字节数，`hits` 为命中次数，`decodes` 为成功解码次数，`evictions` 为容量淘汰次数，`bypasses` 为解出后未保留的次数。
- 像素预算只涵盖缓存持有的解码后像素。正在处理的请求、调用方保留的图像、元数据、内存分配开销和显存需另行预算。单次的 `max_bytes` 约束输出大小，命中时也检查。每个实例限一个所有者，跨线程请通过消息队列调度。

## 先列目录，再准备 ETC1S 解码表

当场景需要列出许多候选贴图，但镜头只能看见一小部分时，可以延后展开 ETC1S 共享码表。文件头、索引、切片范围、图层格式和大小仍在打开时检查。记录只保留三段独立的压缩表数据。第一次解码时先核对单层输出预算和载荷长度，再展开码表。同一份索引的所有分辨率层共享这次展开的结果。UASTC 仍走原路径。

- MoonBit 直接使用 `@mt.index_prefix(prefix, size)`，或用 `cache.index(asset, prefix)` 登记目录。已有同标识、版本和长度的索引会直接复用。之后调用 `load`、`preview` 或 `fill` 即可。切换文件内容必须更改版本。
- JS 使用 `new TextureLoader(decoder, { deferEtc1s: true, maxPlans: 64 })`。先逐个 `await loader.inspect(source)`，再按需 `await loader.load(source, index)`。索引上限应覆盖希望保留的候选集。缓存关闭时不会保留目录。加载器和解码器须来自同一次构建。
- `texture.pending_bytes()`、`cache.pending_bytes()` 和 JS 的 `stats().pendingTableBytes` 只计尚未展开的压缩码表字节。缓存统计按当前保留的索引求和，不涵盖加载中的临时索引、已展开码表、容器元数据或进程总内存。
- 延迟模式会把部分码表内容错误推迟到首次解码，同一索引会记住这个错误。修正数据后应换用新版本，或在重新读取前失效旧条目。要在打开时检查码表，继续使用 `open_prefix`、`inspect`、`cache.prepare` 或 JS 默认模式。预计马上显示全部图像时，默认模式还能减少额外复制。

## 淘汰与保留

默认 `@cache.Reuse` 把像素分成新读入、近期用过两次、频繁使用三组。每次有效复用可提升一组。每组按最近访问顺序排列，空间不足时先从较少复用的一组移除。文件索引和码表仍有独立的数量上限，发生图层复用时也会优先保留对应索引。只查询元数据和 `contains` 不会提高图层的优先级。

- 已淘汰的图层只记下键与上次等级，最多 `min(max_images, 64)` 条记录，既不持有像素也不持有码表。再次请求同一文件版本和层级时可恢复优先级。
- 首次出现的图层若必须挤掉频繁访问的图层才放得下，会把结果直接交给调用方，跳过本次存储。该键仍在历史记录内时，下一次请求可以进入缓存。已经放不下的超大图层直接跳过存储。失败的读取和解码不会创建成功记录。
- 首次请求一张大图也可能跳过存储。仅当它至少为 64 KiB 且必须挤掉其他像素才会触发这条规则。阈值为占用至少一半预算，或同时占用至少八分之一预算且达到平均槽位预算的八倍。平均槽位预算按像素预算除以当前驻留图层数计算。空余容量够用时直接存储。若接下来立刻重看被跳过的大图，首次跳过可能导致多读一次。
- 每累计解码两倍像素缓存容量的数据量（最低 1 MiB），将已有图层下调一级，继续保留最近的淘汰记录。该计数只包含成功解码且尺寸放得下的图层。原有的访问次数周期仍生效，等于 `max_images` 限在 64 到 256 之间的值。到达该周期时下调一级、重置流量计数并清掉淘汰记录。关闭、清空和失效操作同时移除相应的历史记录。
- 统计中 `protected_images` 是两个高优先级组的图层总数，`frequent_bytes` 只计最高组，`history` 是仅保留键的条数，`admission_skips` 统计为防止批量挤出或保留常用图而暂不缓存的次数，已包含在 `bypasses` 中。
- 如需以前的严格 LRU 行为，使用 `@cache.Cache::new(policy=@cache.Lru)`、`new TextureLoader(decoder, { policy: 'lru' })` 或在独立 Worker 模块 URL 末尾加 `?policy=lru`。严格 LRU 下，放得下的图像一律按访问顺序替换。

## 反复经过同一区域时保留压缩图层

`max_bytes` 只限制解码后的 RGBA8 像素。`max_encoded_bytes` 是独立的压缩数据上限，默认为 0。可以用 `@cache.Cache::new(max_bytes=16777216, max_encoded_bytes=50331648)` 将 64 MiB 分为 16 MiB 像素与 48 MiB 压缩数据。元数据数量仍由 `max_plans` 控制。两个字节预算都为零时连元数据也不保留。

- `load` 和 `preview` 先找像素。如果没有，再查已经校验过的压缩图层。如果文件元数据已被淘汰，仍需重读索引和共享码表。手工分段接入按 `get`、取得 `File`、`restore`、缺失时 `fill` 的顺序进行。`contains` 只检查像素。
- 每份压缩数据使用资源标识、版本、文件大小和层号区分。解码成功才进入缓存。压缩缓存最多 1,024 个图层，64 KiB 以内的小图与大图各自按最近使用顺序淘汰。两类都存在时优先给小图留约三分之一容量，单一类型可以使用全部容量。单层超过容量则跳过。
- `resize_encoded` 可以缩放压缩缓存。`resize` 调整像素预算。`clear` 和 `invalidate` 同时清除两个缓存中的相应内容，保留累计统计。
- `encoded_capacity`、`encoded_bytes`、`encoded_levels` 是该缓存的上限、当前字节数与图层数。`encoded_hits` 与 `encoded_evictions` 为累计命中与淘汰。命中后仍需解码，因此 `decodes` 仍会增长。更适合网络传输昂贵或反复访问的场景。只读本地文件时，额外保留一份数据可能不划算。

## 可选的 JS 异步加载器

与上述两个预算对应的 JS 选项为 `maxBytes` 和 `maxEncodedBytes`。调用 `resizeEncoded(bytes)` 调整压缩缓存。加载结果的 `hit` 指像素命中，`restored` 指从已缓存的压缩图层重新解码。读取清单、超时与跨域配置见[联网示例](NETWORK.md)。

构建 JS release 后，将 `_build/js/release/build/js/js.js` 复制为 `decoder.mjs`，与 `js/loader.mjs`、`js/worker.mjs` 放到同一个目录。开发包内三份文件已就绪。下面的 `file` 是浏览器 File 或 Blob，`version` 必须在内容变化后更新。

```js
import * as decoder from './decoder.mjs'
import { TextureLoader, blobSource } from './loader.mjs'

const textures = new TextureLoader(decoder, { maxBytes: 32 * 1024 * 1024 })
export async function texture(file, version, signal) {
  const asset = blobSource('environment/stone', version, file)
  const rgba = await textures.load(asset, 0, { signal })
  return { width: rgba.width, height: rgba.height, pixels: rgba.pixels }
}
```

- `inspect(source)` 返回格式和层级描述。`load(source, level, options)` 加载一个层级。`stream(sources, options, commit)` 依次提交多张贴图。每批 `batch` 的 `slot` 指向输入位置。相同图层不会在一次渐进加载中重复提交。
- 默认 `mode: 'staged'`，按 `sides: [128, 512]` 选择已有预览层，最后提交原图。如果原图已在缓存内，就跳过这张图的低清阶段。`'direct'` 直接加载原图，`'preview'` 仅加载第一档预览。`side` 为该批目标，实际尺寸及层号见每项的 `width`、`height`、`index`。某个源缺少预览层时会用最小可用层，可能等于原图。`info` 包含原始颜色描述，材质适配交给宿主。
- 构造器的 `maxBytes` 为驻留上限，`load` 与 `stream` 的同名选项分别限制单层和整档的总输出，默认 64 MiB。一次流式调用至多 256 个源。同步回调或异步 `commit` 均可，上传处理返回后才进入下一阶段。`maxPlans` 过小会让仍有像素的文件重读前缀。每个返回值都使用独立像素缓冲，可修改或移交给另一个线程。
- 同时请求同一资源的相同层级会共享读取和解码。`concurrency` 默认 4，限制同时进行的读取次数。每个调用可传独立 `AbortSignal`，最后一个等待者离开才取消共享读取。`invalidate(id)` 取消涉及该资源的整次流式操作，`clear()` 取消全部。已经显示的内容由宿主决定是否撤回。同步解码开始后不能抢占，界面层应丢弃过期的任务编号。读取失败后可以重新发起。`stats()` 的 `joined` 统计共享的索引与图层请求，`readBytes` 记录成功读取的区段长度，`decodeMs` 记录解码、缓存写入及生成可转移像素副本的时间。
- 自定义源需提供 `{id, revision, size, read(offset, length, signal)}`，读取返回 `Uint8Array` 或相应 Promise。JS 封装只接受 80 字节至 128 MiB 的文件。`httpSource(url, size, etag, id)` 需预先知道字节总数和带引号的强 ETag。浏览器应能读取 ETag 与 Content-Range，跨域还需要允许 Range 和 If-Range。每段校验 206 状态、版本、区间、总长和正文长度，不自动降级为整文件下载。不附登录凭证，不跟随重定向。本地文件可用 `blobSource`。
- 本地 `worker.mjs` 可作为模块 Worker 入口。发 `{type:'start',id,items,options}`，每次使用新的任务编号。`items` 的元素为 `{id,revision,blob}` 或 `{id,url,size,etag}`。收到 `stage` 后先核对任务编号，完成上传，再发送 `{type:'ack',id,step}`。收到 `end` 或 `error` 后结束。新请求取代上一次，`cancel` 仅取消匹配的任务。`resize` 带 `maxBytes`，`invalidate` 带 `asset`，`clear` 清空缓存。`stats` 可单独查询。

## 大场景分批上传

以最多一次请求 60 个图像、最大层为 2048 × 2048 RGBA8 的展厅为例。先让每个可预览的材质都拿到小图，再逐步升到原图。沿用上面的 `textures` 实例。调用者提供 `sources`、`upload` 与可选的中断信号。

```js
export async function showGallery(sources, upload, signal) {
  return textures.stream(sources, {
    mode: 'staged',
    sides: [128, 512],
    maxBytes: 512 * 1024 * 1024,
    batchBytes: 16 * 1024 * 1024,
    signal
  }, async ({ batch }) => {
    for (const image of batch) await upload(image.slot, image)
  })
}
```

`maxBytes` 是同档逻辑总量的安全检查。该值不会触发等量预分配。未指定 `batchBytes` 时，同档像素一起返回。指定后，按输入顺序将本档拆成更小的批次，调用方确认消费完当前批次才会开始加载下一批。不会切开单个图层。例子里每次交给渲染器的像素不超过 16 MiB，整档总量不超过 512 MiB。4096 × 4096 原图需要至少 64 MiB 的单批限额。检查失败时尚未交付这一档，前面已成功交付的档位不会撤回。

`slot` 保持在原始输入中的位置。`lastInStage` 表示此档的最后一批，`complete` 表示该次调用的所有资源都已达到原图。只看预览时请以流式调用返回或 Worker 的 `end` 为完成信号。应用若自行积压像素、复制输出或不释放旧显存，会增加峰值。为了尽快交还资源，先停掉不用的任务并删除对应 WebGL 纹理。长期离开场景时可终止专用 Worker，再次进入时需重新创建缓存。

[完整的 MoonBit API](../src/cache/pkg.generated.mbti) · [JS 使用测试](../js/loader.test.mjs)

## 移动镜头

需要随镜头远近动态调整纹理时，可在 CPU 缓存上加一层[视距管理器](RESIDENCY.md)。缓存命中表示 CPU 已有解码结果，仍可能需要重新上传到显卡。两侧预算互相独立。
