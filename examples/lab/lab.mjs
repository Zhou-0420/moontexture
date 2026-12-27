// MIT · Zhou-0420.
const $ = id => document.getElementById(id)
const worker = new Worker('./read.mjs', { type: 'module' })
const view = $('view')
const fmt = n => n.toLocaleString('en-US')
let seq = 0
let ready = false
let level = 0

function note(text, error = false) {
  $('status').textContent = text
  $('status').className = error ? 'error' : ''
}
function enable(enabled) {
  for (const id of ['level', 'repeat', 'cold']) $(id).disabled = !enabled
}
function reset() {
  ready = false
  enable(false)
  view.width = view.height = 1
  for (const id of ['reads', 'bytes', 'rgba', 'time', 'size', 'which']) $(id).textContent = '—'
}
function load(request) {
  note('Reading texture…')
  worker.postMessage({ ...request, serial: ++seq })
}
function open(file, id = 'lamp') {
  reset()
  $('name').textContent = file ? file.name : id === 'lamp' ? 'Stained glass lamp' : 'Lamp grille with alpha'
  load({ init: { file, id } })
}
worker.onmessage = ({ data }) => {
  if (data.serial !== seq) return
  if (data.error) {
    reset()
    note('Cannot display this texture. ' + data.error, true)
    return
  }
  const { image, reads, bytes, ms, verified, total } = data
  const { index, width, height, info, pixels } = image
  level = index
  view.width = width
  view.height = height
  const copy = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength)
  view.getContext('2d').putImageData(new ImageData(copy, width, height), 0, 0)
  $('level').max = info.levels.length - 1
  $('level').value = info.levels.length - 1 - index
  $('which').textContent = width + ' × ' + height + ' · mip ' + index
  $('level').setAttribute('aria-valuetext', $('which').textContent)
  $('size').textContent = image.codec + ' · ' + fmt(total) + ' B'
  $('reads').textContent = fmt(reads)
  $('bytes').textContent = fmt(bytes) + ' B'
  $('rgba').textContent = fmt(pixels.length) + ' B'
  $('time').textContent = ms.toFixed(2) + ' ms'
  const reason = image.hit ? 'Reused pixels.' : image.restored ?
    'Decoded the cached data again.' : 'Decoded from the source.'
  note(reason + (verified ? ' Pixels match the reference.' : ' Local file, no reference check.'))
  ready = true
  enable(true)
  $('level').disabled = info.levels.length === 1
}
worker.onerror = event => {
  reset()
  note('Worker failed. ' + event.message, true)
}
$('open').onclick = () => $('file').click()
$('file').onchange = e => {
  const file = e.target.files[0]
  if (file) open(file)
  e.target.value = ''
}
$('sample').onclick = () => open()
$('grille').onclick = () => open(null, 'grille')
$('level').oninput = () => {
  if (!ready) return
  level = Number($('level').max) - Number($('level').value)
  load({ level })
}
$('repeat').onclick = () => load({ level })
$('cold').onclick = () => load({ level, reset: true })
window.addEventListener('pagehide', e => { if (!e.persisted) worker.terminate() })
open()
