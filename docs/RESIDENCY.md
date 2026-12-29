# 按屏幕大小选择贴图

一张 1024 × 1024 的 RGBA8 贴图需要 4 MiB。物体只占屏幕 200 像素时，若文件带有预先生成的缩小图层，读取 256 × 256 这一层就能覆盖需求，只需 256 KiB。靠近再换回高清层。每张贴图在显卡上只保留一个层级。

选择取决于屏幕覆盖范围、预算和素材本身。纹理密集重复、只使用了图集的一小块、镜头特写、透明边缘或阅读文字时要检查实际画质。选层器不会生成不存在的图层。

## 只用 MoonBit

在调用方的 `moon.pkg` 导入 `"Zhou-0420/moontexture/residency"`。下面的函数返回 `indices[0] == 2` 和 `bytes == 262144`。把第 2 层交给 [decode 或 cache.load](CACHE.md) 即可。应在引擎实际完成上传后才更新 `current`。

```moonbit
pub fn choose_texture() -> @residency.Plan raise @residency.PlanError {
  let px = @residency.projected(1.0, 4.0, 800.0)
  let entry : @residency.Demand = {
    width: 1024, height: 1024, levels: 11,
    pixels: px, current: -1, priority: 1,
  }
  @residency.plan([entry], max_bytes=262144)
}
```

- `projected(extent, depth, focal, density=1.0)` 用同一单位的物体长度和正向距离估算投影长边。焦距以像素计，可由绘图区高度的一半除以垂直视场角一半的正切得到。函数向上取整并截到 4096。正交相机可直接传屏幕像素。可见性判断、遮挡、图集比例和材质细节由引擎处理。
- `plan` 接收最多 4096 个唯一资源。多个物体共用一张图时，先合并可见实例的最高需求。宽高为 1 到 4096，层数从 1 到最长边能连续折半的层数，允许提前截断。`pixels=0` 表示隐藏，`priority` 为 1 到 255。`current=-1` 表示未加载，0 为原图，数字越大分辨率越低。
- `max_bytes` 是所有最终图层的 RGBA8 字节上限，允许为 0。`max_level_bytes` 是单次解码上限，默认 64 MiB。两者使用有符号 32 位整数。`hysteresis` 为 0–40，默认 12，即升降相邻档时多留约 12% 的变化空间，减轻边界抖动。
- `desired` 给出计入切换余量后的期望层。`indices` 给出预算内实际选择，顺序与输入相同。先按重要程度及屏幕面积尝试装下最小层，再按重要程度、面积、像素成本和当前层逐级提高。分数相同按输入顺序。它是确定性的贪心算法。`-1` 表示释放或跳过，切勿将它当作层号传给解码器。
- `skipped` 是预算连最小层也容纳不了的可见项数，`limited` 是已有图但低于目标清晰度的项数，`changed` 是与当前层不同的项数。非法参数会抛出 `InvalidOptions`、`InvalidDemand(从零开始的下标)` 或 `InvalidProjection`。

## 镜头移动时先保证覆盖

移动中可调用 `@residency.plan_preview(demands, max_bytes=budget, moving_edge=256)`。对于新贴图，尽量选择长边不超过 256 像素的已有层级。优先让画面里的物体都有贴图，再用剩余空间保留仍然可见的高清贴图。原文件层级不足时，最小层可能超过目标边长。需要严格限制每次处理的大小时设置 `max_level_bytes`，没有满足上限的层级时会跳过。预览返回的 `desired` 仍是完整需求。

停止移动后使用 `@residency.plan(demands, max_bytes=budget, hysteresis=0)`，让最后的选图结果与走过的路径无关。浏览器的 `TextureResidency` 实例可以先调用 `await manager.update(views, { movingEdge: 256 })`，停下后调用 `await manager.update(views, { movingEdge: 0 })`。移动过程中对新图只做一次预览上传。省略参数保持原行为。请同时更新编译后的解码器和 JS 适配器。单独查看静态画面时宜直接加载目标清晰度，每次都先预览会增加工作量。

## 自动判断移动和停稳

把 `js/camera.mjs` 与其他适配器一起复制。创建一次 `new CameraStream(manager)`，让它独占一个 `TextureResidency`。每次相机变化时发送完整视图，连续移动期间不必等上一次读取完成。见[使用示例](en/GUIDE.md#let-a-camera-choose-when-to-settle)。

第一次查看直接按最终需求加载。180 毫秒内有连续变化时，新图优先尝试长边 256 像素的预览。停止输入且预览完成后恢复细节。带上传的更新耗时达到 120 毫秒时，下次移动目标降到 128，连续两次有上传且耗时小于 60 毫秒后恢复。它测到的耗时包含解码、上传和宿主回调，不可当作网速。若已经知道用户在拖动或只查看静态画面，可给 `update` 传入 `{motion:'moving'}` 或 `{motion:'still'}`。

纹理顺序和版本固定时，保留正在处理的一次预览和最新的一份需求，避免慢网下频繁取消导致一直没有图片。隐藏项的 `pixels` 设为零，远程读取配置超时，来源描述不可原地修改。旧调用可能收到 `AbortError`，新调用的最终结果以 `final` 为准。关闭时调用 `stream.close()`。

## 浏览器接入

在支持 ES 模块、Worker 和 WebGL 2 的页面中使用。先构建 JS release，将生成的 `js.js` 改名为 `decoder.mjs`，与 `js/` 里的 `loader.mjs`、`worker.mjs`、`residency.mjs`、`webgl.mjs` 放到同一 HTTP 目录。下例也保存在试用包的 `example.mjs`。使用独立 Worker，避免和其他加载请求共用消息通道。

```js
import * as decoder from './decoder.mjs'
import { TextureResidency, workerReader } from './residency.mjs'
import { webglStore } from './webgl.mjs'

export function createTextures(gl) {
  const worker = new Worker(new URL('./worker.mjs?maxPlans=64', import.meta.url),
    { type: 'module' })
  const store = webglStore(gl)
  const textures = new TextureResidency(decoder, {
    read: workerReader(worker),
    upload: store.upload, release: store.release,
    maxBytes: 128 * 1048576, batchBytes: 16 * 1048576
  })
  return {
    textures,
    get: store.get,
    close() { try { textures.clear() } finally { worker.terminate() } }
  }
}

export async function showOne(app, blob, revision, width, height, levels, pixels) {
  const result = await app.textures.update([{
    source: { id: 'main', revision, blob },
    width, height, levels, pixels, priority: 1
  }])
  return { handle: app.get('main'), result }
}
```

1. 初始化时调用一次 `const app = createTextures(gl)`。使用 `await showOne(app, file, 'v1', 1024, 1024, 11, 200)`。请传入与 KTX2 一致的宽、高和层数。来源可以是 File 或 Blob。更新文件必须换版本。HTTP 来源改用 `{id, url, size, etag}`，URL 使用绝对地址，ETag 必须是带引号的强校验值，还可传预读表、超时与重试，详见[区间读取](NETWORK.md)。
2. 每次 `update` 传当前场景完整清单，可重复传同一资源的不同实例，JS 会合并需求。缺席的资源会释放。`result.missing` 中的可见资源应使用占位材质或改预算，`limited` 中的有图可用。读取 `app.get(id)` 取得纹理句柄。不要跨释放缓存句柄。自定义 `upload` 和 `release` 回调必须同步完成，不得重入管理器。
3. 首次预览边长默认 128，`preview: 0` 可关闭预览。每批先验证尺寸、版本和字节数，再依次上传。默认一批最多 16 MiB、256 张。单层超过批次上限时将选更小的层，只有 4096² 原图的资源需要将 `batchBytes` 提到至少 64 MiB。分批限制大小，不保证帧率。可用异步 `afterBatch` 让出主线程。
4. 移动时在需求变化后更新。重叠请求会取消旧读取，调用方要处理 `AbortError`。并发的相同目标和同一个外部 signal 可共享 Promise。`cancel()` 取消未完成工作，保留已上传内容。读失败时可重试最新完整清单，已完成的批次不回滚。每次更新后用 `textures.bytes`、`textures.entries` 或 `textures.get(id)` 检查当前记录。
5. 相邻房间可以给带缩小层的贴图留一个较小的正数需求，例如 64。另一种做法是设置 `standbyBytes`，在可见贴图用完预算后，仅把显式列为 `pixels: 0` 且版本一致的旧层暂存在剩余空间里。默认不保留。没有可加载目标时全部释放。
6. 离开场景调用 `await app.textures.update([])`，销毁时调用 `app.close()`。上传失败或者 WebGL 上下文丢失时停止绘制、清空记录，待上下文恢复并重建着色器等资源后重新提交完整清单。彻底销毁时同样需要终止 Worker。

### 与其他渲染器共用

默认适配器保留当前纹理绑定、解包缓冲区和相关解包参数。请在无未处理 GL 错误的独立上传阶段使用。释放会删除对应的纹理对象。专用渲染循环可以使用 `webglStore(gl, {exclusive:true})` 降低状态查询开销，前提是调用方管理绑定、保证默认解包状态并解绑解包缓冲区，每批在 `afterBatch` 内执行 `store.check()`，失败立即清空重建。

无需 Worker 时用 `loaderReader(loader)` 和 [TextureLoader](CACHE.md)，此时 `source` 必须是 `blobSource` 或 `httpSource` 生成的可读取对象。同步解码仍可能阻塞主线程。其他图形 API 可直接复用 MoonBit 选层函数，自行实现上传、替换及释放。

### 预算边界

`maxBytes` 按单层 `width × height × 4` 计。旧命令、驱动分配、帧缓冲、几何数据、Worker 内存、CPU 解码缓存及传输临时副本都可能增加实测占用。`worker.postMessage({type:'resize',maxBytes:64*1048576})` 只调整 CPU 解码缓存。`?maxPlans=64` 只调整文件元数据缓存条目数，默认 16。图层切换越多，读取和重复解码的代价越高。应同时记录峰值、移动后等待和画质。
