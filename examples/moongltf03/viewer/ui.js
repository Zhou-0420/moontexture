// MIT · Zhou-0420. All data lives inside this HTML file.
const $ = id => document.getElementById(id)
const copy = {
  offline: ['离线试用', 'Offline trial'], title: ['彩玻台灯', 'Stained glass lamp'],
  model: ['模型', 'Model'], raw: ['贴图', 'Maps'], hint: ['拖动或用方向键旋转', 'Drag or use arrow keys to rotate'],
  zoom: ['拉近灯罩', 'Zoom in'], reset: ['查看全景', 'Full view'],
  quality: ['贴图最长边', 'Longest texture edge'], full: ['原图', 'Full'],
  levels: ['切换 8 张贴图的清晰度，观察灯罩和格栅的细节。', 'Switch all eight maps. Look at the glass and the grille.'],
  cache: ['缓存方案', 'Cache'], hybrid: ['混合 · 3 MiB', 'Hybrid · 3 MiB'],
  pixels: ['仅像素 · 3 MiB', 'Pixels · 3 MiB'], none: ['不缓存', 'Off'],
  again: ['再加载一次', 'Load again'], thisLoad: ['本次加载', 'LAST LOAD'],
  reads: ['取出文件', 'Resolutions'], decodes: ['实际解码', 'Decodes'],
  hits: ['复用像素', 'Pixel hits'], restores: ['复用压缩', 'Restores'],
  pixelBar: ['已解码像素', 'Decoded pixels'], encodedBar: ['压缩图层', 'Encoded levels'],
  guide: ['如何看结果', 'How to read the results'], credits: ['来源与许可', 'Sources and licenses'],
  how: [
    '先选 128，再加载一次。命中像素时，无需取图或解码。切到原图再试，压缩图层命中可以避免取图，仍要重新解码。更改缓存方案会新建会话，并按当前尺寸加载。混合方案给像素 1 MiB、压缩图层 2 MiB。',
    'Start at 128 and load again. A pixel hit avoids a resolution and a decode. Try Full twice. An encoded restore skips resolution but still decodes. Changing the budget starts a fresh session at the current size. Hybrid reserves 1 MiB for pixels and 2 MiB for encoded levels.'
  ],
  limits: [
    '取出文件指 moongltf 从内嵌 GLB 取出一份完整的 KTX2。页面不联网。缓存数字不含 GLB、解码表、临时内存、当前展示用的八张图或显存。切换模型、贴图和视角不会触发新的解码。',
    'A resolution extracts one complete KTX2 from the embedded GLB through moongltf. No network is used. The cache bars exclude the GLB, plans, scratch, eight current display images and GPU memory. Switching views or rotating the model performs no new decode.'
  ],
  rendering: [
    '模型使用简化光照、基础色与自发光。贴图页显示原通道。校验基于 Basis Universal 参考图层的 RGBA8 摘要，在上传前的像素上计算。PNG 从原通道生成。没有 WebGL 2 时仍可查看贴图。',
    'The model uses simplified lighting, base color and emission. Maps show the raw channels. SHA-256 checks compare raw RGBA8 with Basis Universal reference levels, independently of the shading. PNG export uses those channels. Maps remain available without WebGL 2.'
  ],
  fresh: ['试试再加载一次。观察有几张图能直接复用。', 'Load again to see how many maps can reuse pixels.'],
  off: ['已关缓存。每次请求都要重新取出和解码 8 张贴图。', 'Cache off. All eight maps need resolution and decoding every time.'],
  hot: ['8 张贴图全部命中像素缓存，本次无需取图和解码。', 'All eight maps reused pixels. No resolution or decode was needed.'],
  restored: ['压缩图层命中可以省去取图，但仍需解码。', 'Encoded hits avoid resolving a file. They still need a decode.'],
  mixed: ['本次只复用了部分像素，其他贴图需要重新解码。', 'Some pixels were cached. Other maps needed a new decode.'],
  maps: ['张贴图', 'maps'], meshes: ['个网格', 'meshes'], tris: ['个三角形', 'triangles'],
  waiting: ['正在核对像素', 'Checking pixels'], verified: ['像素一致', 'verified'],
  unchecked: ['浏览器未提供摘要', 'Digest unavailable'], failed: ['像素不符', 'Pixel mismatch'],
  unavailable: ['无 WebGL 2，已切到贴图', 'Maps only · no WebGL 2'],
  baseColor: ['底色', 'Base color'], emissive: ['自发光', 'Emission'],
  0: ['格栅', 'Grille'], 4: ['金属件', 'Hardware'], 5: ['底座', 'Base'], 6: ['灯罩', 'Glass']
}
const language = new URLSearchParams(location.search).get('lang')
let lang = language === 'en' ? 1 : 0
const t = key => copy[key][lang]
function unpack() {
  const raw = atob(scene.glb)
  scene.glb = ''
  const result = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; ++i) result[i] = raw.charCodeAt(i)
  return result
}
const data = unpack()
const MiB = 1024 * 1024
let viewer, session, quality = 512, frames = [], detailed = false, showMap = false
let last, status = 'waiting', busy = false
const stats = () => JSON.parse(mt.report(session))
const displayBytes = n => n >= MiB ? (n / MiB).toFixed(2) + ' MiB' : n ? (n / 1024).toFixed(1) + ' KiB' : '0 B'
function startSession() {
  const budget = $('budget').value
  const [pixels, encoded] = [[0, 0], [1, 2], [3, 0]][Number(budget)]
  const view = mt.openGLB(data, mt.files(), pixels * MiB, encoded * MiB, false)
  const info = JSON.parse(mt.report(view))
  if (info.error || info.meshes !== 8) throw Error(info.error || 'Unexpected mesh count')
  session = view
}
function format() {
  document.documentElement.lang = lang ? 'en' : 'zh-CN'
  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.dataset.t) })
  $('lang').textContent = lang ? '中文' : 'EN'
  $('version').textContent = scene.version
  $('scene').textContent = '8 ' + t('meshes') + '    ·    ' + scene.triangles.toLocaleString('en-US') + ' ' + t('tris') + '    ·    8 ' + t('maps')
  const previous = $('which').value || '7'
  $('which').replaceChildren(...scene.maps.map(({ index, role }, i) => new Option(t(index) + ' · ' + t(role), i)))
  $('which').value = previous
  display()
  counters()
}
function display() {
  $('model').disabled = !viewer
  $('studio').classList.toggle('raw', showMap)
  $('studio').classList.toggle('close', detailed)
  $('mesh').hidden = $('zoom').hidden = showMap
  $('which').hidden = $('save').hidden = $('swatch').hidden = !showMap
  $('model').setAttribute('aria-pressed', !showMap)
  $('raw').setAttribute('aria-pressed', showMap)
  $('zoom').textContent = t(detailed ? 'reset' : 'zoom')
  $('hint').textContent = t('hint')
  if (showMap && frames.length) {
    const i = Number($('which').value)
    const { frame, info } = frames[i]
    const canvas = $('map')
    canvas.width = info.width
    canvas.height = info.height
    canvas.style.aspectRatio = info.width + ' / ' + info.height
    canvas.style.width = 'min(100cqw, ' + (100 * info.width / info.height) + 'cqh)'
    canvas.style.height = 'auto'
    const pixels = mt.pixels(frame)
    const image = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength)
    canvas.getContext('2d').putImageData(new ImageData(image, info.width, info.height), 0, 0)
    $('hint').textContent = scene.maps[i].codec + '  ·  ' + info.width + ' × ' + info.height + '  ·  mip ' + info.mip
  } else if (!showMap) {
    viewer?.draw()
  }
}
function counters() {
  if (!last) return
  for (const key of ['reads', 'decodes', 'hits', 'restores']) $(key).textContent = last[key]
  for (const [key, bytes, cap] of [
    ['pixel', last.cache.bytes, last.cache.capacity], ['encoded', last.cache.encoded_bytes, last.cache.encoded_capacity]
  ]) {
    $(key + 'Value').textContent = displayBytes(bytes) + ' / ' + displayBytes(cap)
    $(key + 'Bar').style.width = (cap ? bytes * 100 / cap : 0) + '%'
  }
  const key = $('budget').value === '0' ? 'off' : last.hits === 8 ? 'hot' : last.restores ? 'restored' : last.hits ? 'mixed' : 'fresh'
  $('explain').textContent = (viewer ? '' : t('unavailable') + ' · ') + t(key)
  $('verify').textContent = (status === 'verified' ? '8/8 ' : '') + t(status)
  $('verify').dataset.status = status
}
async function validate(item, index) {
  const expected = scene.maps[index]
  if (item.info.image !== expected.image) return false
  const bytes = await crypto.subtle.digest('SHA-256', mt.pixels(item.frame))
  const hash = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('')
  return hash === expected.levels[item.info.mip]
}
function fail(error) {
  $('loading').hidden = false
  $('loading').classList.add('fail')
  $('loading').textContent = error.message || String(error)
  $('again').disabled = true
  $('save').disabled = true
}
async function load(reset = false) {
  if (busy) return
  busy = true
  try {
    if (reset) startSession()
    status = 'waiting'
    $('loading').hidden = false
    $('loading').textContent = t('waiting')
    for (const button of document.querySelectorAll('#quality button, #again, #budget, #save')) button.disabled = true
    for (const button of document.querySelectorAll('#quality button')) button.setAttribute('aria-pressed', Number(button.dataset.side) === quality)
    await new Promise(resolve => requestAnimationFrame(resolve))
    const before = stats()
    const next = scene.maps.map(({ index, role }) => {
      const frame = mt.loadMap(session, index, role, quality, false)
      const info = JSON.parse(mt.describe(frame))
      if (info.kind !== 'ktx2') throw Error(info.error || 'Expected a KTX2 image')
      return { frame, info }
    })
    const after = stats()
    last = {
      reads: after.resolutions - before.resolutions, decodes: after.cache.decodes - before.cache.decodes,
      hits: after.cache.hits - before.cache.hits, restores: after.cache.encoded_hits - before.cache.encoded_hits,
      cache: after.cache
    }
    if (globalThis.crypto?.subtle) {
      const checks = await Promise.all(next.map(validate))
      status = checks.every(Boolean) ? 'verified' : 'failed'
    } else {
      status = 'unchecked'
    }
    counters()
    if (status === 'failed') throw Error(t('failed'))
    frames = next
    try {
      frames.forEach(({ frame, info }, i) => {
        const { index, role } = scene.maps[i]
        viewer?.upload(index + role, info.width, info.height, mt.pixels(frame))
      })
    } catch {
      fallback()
    }
    display()
    $('loading').hidden = true
    for (const button of document.querySelectorAll('#quality button, #again, #budget, #save')) button.disabled = false
    busy = false
  } catch (error) { fail(error) }
}
function fallback() {
  viewer = null
  showMap = true
  display()
  counters()
}
try {
  startSession()
  try { viewer = createLamp($('mesh'), session, fallback) } catch { viewer = null }
  showMap = !viewer
  $('lang').onclick = () => { lang = 1 - lang; format() }
  $('raw').onclick = () => { showMap = true; display() }
  $('model').onclick = () => { showMap = false; display() }
  $('zoom').onclick = () => { detailed = !detailed; viewer.focus(detailed); display() }
  $('which').onchange = display
  $('again').onclick = () => load()
  $('budget').onchange = () => load(true)
  $('save').onclick = () => {
    const i = Number($('which').value)
    const item = frames[i]
    const bytes = mt.png(item.frame)
    if (!bytes.length) return fail(Error('PNG export failed'))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }))
    a.download = 'StainedGlassLamp-' + item.info.image + '-mip' + item.info.mip + '.png'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }
  for (const button of document.querySelectorAll('#quality button')) {
    button.onclick = () => { quality = Number(button.dataset.side); load() }
  }
  format()
  load()
} catch (error) { fail(error) }
