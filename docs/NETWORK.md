# 联网读取与重复访问

同一对象第一次加载通常需要先取 80 字节头部，再取余下元数据，最后取指定图层。在发布资产前读取一次文件布局，可以合并相邻的区间。镜头回到旧位置时，还可以复用内存中的压缩图层。两项都默认关闭，现有应用无需改变读取方式。

## 先选适合的方案

| 使用情况 | 起点 | 代价 |
|---|---|---|
| 用户临时选择本地文件 | `blobSource`，不指定预读 | 第一次分段读取次数较多 |
| 远程文件，延迟高 | 给每层生成预读长度，最大间隔 8 KiB | 可能读取用不到的相邻数据 |
| 手机流量计费 | 将最大间隔降到 2 KiB，或设为 0 | 可能再等一次网络往返 |
| 重复进入相同房间 | 留一部分内存给 `maxEncodedBytes` | 命中压缩缓存仍需解码 |
| 只能提供整文件 | 小文件可选择 `fetchVerifiedBlob`，核对大小和摘要 | 首次需要传完整文件 |

## 在构建时生成提示

先在项目根目录运行 `moon build --target js --release`。把本地 KTX2 文件放在同一目录中。命令只检查该目录的常规文件，不递归。无效文件会让命令失败，输出文件投入使用前请检查退出码。

```powershell
node js/hints.mjs ./textures 128 65536 8192 > hints.json
```

参数依次为预览长边、第一次读取上限和允许顺带读取的间隔，单位分别为像素、字节和字节。使用已编译的浏览器试用包时，最后再加 `./decoder.mjs` 并将脚本名改为 `./hints.mjs`。命令只读文件头与元数据，不解码像素，不计算部署服务器的 ETag。发布新内容时，提示、部署版本和大小应一同更新。Windows PowerShell 5.1 用户请用 UTF-8 写入输出，示例重定向使用 PowerShell 7。

也可以在 Node 脚本里调用 `fileHint(decoder, filename, {preview:128, maxBytes:65536, maxExtra:8192, byLevel:true})` 或 `directoryHints(decoder, folder, options)`。`byLevel` 在命令行开启，作为库函数使用时默认关闭。每个条目给出字节数、宽高、层数、编码、预览层和首次读取长度。`readAheadByLevel` 从原图层开始，每个数字对应一次冷启动。传入不合适但仍在界内的长度只会影响读取量。解码器始终重新解析收到的头部、索引和真实图层。

## 应用直接加载

将生成的 JS 模块改名为 `decoder.mjs`，与 `loader.mjs` 放在同一个 HTTP 目录。下面函数的 `meta` 是清单中某张图的条目，`etag` 由部署清单或服务器提供，值保留双引号。应用复用同一个加载器，及时撤销不再需要的工作。

```js
import * as decoder from './decoder.mjs'
import { TextureLoader, httpSource } from './loader.mjs'

const loader = new TextureLoader(decoder, {
  maxBytes: 16 * 1048576,
  maxEncodedBytes: 24 * 1048576,
  maxPlans: 64,
  concurrency: 4
})

export async function preview(id, url, etag, meta, signal) {
  const source = httpSource(url, meta.size, etag, id, {
    readAheadBytes: meta.readAheadBytes,
    readAheadByLevel: meta.readAheadByLevel,
    timeoutMs: 15000,
    retries: 1
  })
  const image = await loader.load(source, meta.previewLevel, {
    signal, maxBytes: 16 * 1048576
  })
  return { image, stats: loader.stats() }
}
```

`readAheadBytes` 可设为 0 或 80–65,536，实际不会超过文件长度。`load` 知道目标层时，优先使用 `readAheadByLevel[index]`，表中缺项回退到单一提示。表最多 13 项。`inspect` 与 `stream` 只使用单一提示，因为读取头部前还没有选定目标层。首次开文件多出的字节只供当前共享任务使用，部分重叠时只补缺少的尾部。缓存了索引后，后续缺失图层直接取精确范围。

同一份 `id + revision + size` 必须代表不可变内容。不同地址的 ETag 可能相同，资源 ID 应包含足够的命名空间。共用相同键的并发请求共享先启动的实际读取策略。取消单个订阅者不会取消其余订阅。

## 接入渲染 Worker

图库预览可选用 `worker.mjs?maxPlans=64&deferEtc1s=1`，向空闲 Worker 发送 `{ type: 'inspect', id, items }`。一次传入 1 至 256 个与加载请求同格式的源，成功返回 `{ type: 'metadata', id, infos, stats }`，索引顺序与输入相同。等待返回后再开始分层加载。与其他请求相同，新任务会中止未完成的任务。索引仅延迟 ETC1S 码表展开，仍需读取元数据前缀。[内存与错误处理](CACHE.md)

按[视距示例](RESIDENCY.md)创建 `TextureResidency` 时，可用以下方式创建专用 Worker，并在第一次更新前设置两个互相独立的缓存。向 `textures.update` 传完整可见列表，下面函数仅构造其中一项。

```js
export function makeWorker() {
  const worker = new Worker(new URL('./worker.mjs?maxPlans=192', import.meta.url),
    { type: 'module' })
  worker.postMessage({ type: 'resize', maxBytes: 16 * 1048576 })
  worker.postMessage({ type: 'resizeEncoded', maxBytes: 48 * 1048576 })
  return worker
}

export function view(id, url, etag, meta, pixels) {
  return {
    source: {
      id, url, etag, size: meta.size,
      readAheadBytes: meta.readAheadBytes,
      readAheadByLevel: meta.readAheadByLevel,
      timeoutMs: 15000, retries: 1
    },
    width: meta.width, height: meta.height, levels: meta.levels, pixels
  }
}
```

Worker 使用绝对资源 URL。`?maxEncodedBytes=25165824` 也可以设定初始压缩缓存预算。改变预算不改变文件版本。重新调高缓存无法找回已经淘汰的内容。销毁页面时终止 Worker。丢失 WebGL 上下文后丢弃旧句柄，重新创建渲染资源并再次提交当前视角。

## 只允许整文件读取的公开主机

若服务器允许浏览器读取完整文件，但不支持带 `If-Range` 的请求或未暴露版本头，可以选择 `js/whole.mjs` 中的 `fetchVerifiedBlob`。先在构建时从可信原文件取得大小及 SHA-256，随应用自己的清单保存。不要用一次未经核对的下载给自身生成期望值，也不要假定 ETag 等于内容摘要。PowerShell 可用 `(Get-FileHash -Algorithm SHA256 ./sample.ktx2).Hash` 和 `(Get-Item ./sample.ktx2).Length`。

```js
import { fetchVerifiedBlob } from './whole.mjs'
import { blobSource } from './loader.mjs'

export async function openSmall(url, manifest, signal) {
  const file = await fetchVerifiedBlob(url, {
    id: manifest.id, size: manifest.size, sha256: manifest.sha256,
    maxBytes: 2 * 1048576, timeoutMs: 15000, signal
  })
  return {
    file,
    source: blobSource(file.id, file.revision, file.blob)
  }
}
```

应用用 `loader.load(source, index)` 读取图层。若使用 Worker，将上述 `file` 作为图像来源传入。不要将带函数的 `source` 传给 Worker。文件在本次使用期间应由应用复用。`file.revision` 由实际摘要生成。

- 此方式只接受 HTTP(S) 完整的 200 响应，要求传入准确字节数和 64 个十六进制字符的 SHA-256。响应不能带分段标记或额外内容编码。请求不带凭据、不跟随重定向。超时默认 15 秒，可设为 1–120,000 毫秒。支持外部取消。网络失败不自动重试。
- 默认最多 8 MiB，可显式改为 80 字节至 128 MiB。这个上限只针对文件本身。完整缓冲、摘要计算、Blob、图层解码与并发请求都可能增加内存。文件的实际下载量为 `file.size`，随后加载器的统计仅为本地 Blob 读取量。
- 需要浏览器可用的 [Web Crypto 摘要接口](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest)，推荐 HTTPS 或本机回环开发地址。跨域仍需允许应用读取响应，参见 [CORS 指南](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)。
- `httpSource` 始终拒绝不合规的区间响应，不会自行切换为完整下载。大文件或流量敏感场景建议修正服务器配置。完整文件内容匹配也不代表它符合 KTX2 规范，首次使用时仍然检查格式与图层。

## MoonBit 原生路径

`Texture::prefetch_size` 可在任一后端对已验证的布局生成提示。`max_bytes` 允许 80 到 65,536，`max_extra` 允许 0 到 65,536。目标层结束位置超限，或目标层与元数据之间的间隔太大时，返回元数据前缀长度与上限两者的较小值。原生路径由宿主负责实际网络、版本和部分重叠读取。`Cache::load` 的同步读取回调仍然请求精确区间。

```moonbit
pub fn first_read(file : Bytes) -> Int32 raise @mt.TextureError {
  let t = @mt.inspect(file)
  let level = t.preview(128)
  t.prefetch_size(level.index, max_bytes=65536, max_extra=2048)
}
```

## 服务器契约与恢复

- 使用可直接读取的 HTTP(S) 对象地址。适配器不发送凭据，不跟随重定向。对象使用带引号的强 ETag。注意压缩响应与原样响应可能有不同标记，清单中的版本必须对应实际分段响应。
- 服务端需要返回 206、精确的 `Content-Range`、匹配的 `ETag` 和完整字节段。请关闭自动内容压缩。若响应带有 `Content-Length` 则须与请求长度相符。服务器因版本不匹配返回整文件时，加载会失败。[If-Range 语义](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/If-Range)
- 跨域需要允许应用来源、GET 和 OPTIONS 预检，允许 `Range` 与 `If-Range` 请求头。响应通过 `Access-Control-Expose-Headers` 暴露 `ETag, Content-Range, Content-Encoding, Content-Length, Retry-After`。必须检查目标托管服务的实际行为。[浏览器响应头可见性](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Access-Control-Expose-Headers)
- `timeoutMs` 默认为 0，表示不设置本库的超时。可设为不超过 120,000 的整数，计时覆盖单次请求及读取响应体。`retries` 为 0 到 3，默认 0。仅针对网络层 TypeError、超时和不带 `Retry-After` 的 408、500、502、503、504 再尝试相同区间，退避为 100、200、400 毫秒。外部取消立即停止等待。已识别的版本不符、长度不符或整文件回退不会自动重试。
- 遇到版本变化，应让旧任务失效，更新清单与 ETag，再发起新任务。临时故障可重试当前快照。已完成的批次保留。没有覆盖所有贴图时由应用显示占位材质或失败提示。

## 统计口径

`reads`、`readBytes` 计算加载器接收并验证长度的实际成功读取次数和字节，不把内存内切片算成网络请求。它们也适用于 Blob 和自定义来源。`aheadBytes` 为首次读取中超出元数据的字节，`coveredBytes` 为图层实际复用的部分，`readsSaved` 为用预读完全替代的读取次数。`encoded_hits` 另计已缓存的压缩图层，不计入像素命中。取消、无效响应、失败尝试、预检和 HTTP 头部带来的流量应另查服务端记录。
