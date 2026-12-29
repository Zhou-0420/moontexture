# 版本说明

## 0.6.0

- 通过 `residency.plan_preview` 控制移动时的新纹理请求。在有余量时保留已经加载的高清贴图。停稳后将切换余量设为零，使最终选层与来路无关。
- JS 驻留适配器可选 `movingEdge`。新增的 `CameraStream` 处理连续移动、耗时过长、取消和停稳后的自动细化。需要一起更新编译后的 JS 模块和适配器。
- Git 仓库增加 12 个视角的预算回放与移动对照。独立解压测试覆盖 JS 适配器，以及四个编译目标上的调用方和相机预览。

## 0.5.0 · 本地预览候选

- `Texture::prefetch_size` 根据目标层、最大区间与允许额外传输量计算第一次读取的终点。`js/hints.mjs` 可离线生成目录清单及每层建议。
- `Cache::new(max_encoded_bytes=...)` 增加独立的压缩图层预算。`resize_encoded` 调整容量，`restore` 可在像素缺失后复用压缩数据。`Stats` 增加五项 `encoded_` 统计字段。
- JS `TextureLoader` 增加 `maxEncodedBytes` 和 `resizeEncoded`。图像的 `hit` 表示命中 RGBA，`restored` 表示从压缩缓存重新解码。
- HTTP 数据源可传 `readAheadBytes`、`readAheadByLevel`、`timeoutMs` 和 `retries`。加载器仍校验范围、资源版本、响应长度和输出上限。分段数据不会跨版本拼接。
- `js/whole.mjs` 提供单独的 `fetchVerifiedBlob`，对整份公开文件限量下载和摘要核对。分段加载器不会隐式触发完整下载。
- 这些行为默认关闭。升级浏览器项目时请同时更新编译模块、加载器、Worker 和视距适配器。用到严格统计字段映射或直接引用函数类型的项目应重新检查类型。旧的同步读取和常规构造调用继续可用。

## 0.4.0

新增屏幕尺寸选层、像素预算规划、异步显卡资源管理和 WebGL 2 上传适配器。

## 0.3.0

引入分级像素缓存与批量上传限额，保留严格按最近使用顺序淘汰的选项。

## 0.2.0

加入静态 ETC1S / BasisLZ 解码与共享缓存。

## 0.1.0

提供二维 KTX2、UASTC LDR 图块解包和按层读取。
