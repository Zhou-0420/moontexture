// MIT · Zhou-0420. Used in the generated directory beside engine.mjs.
// The only files read beyond the script and engine are explicit CLI arguments.
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'

const usage = 'node try.mjs --model lamp.glb --out preview.png [--material 0] [--role baseColor] [--side 128]\n' +
  'node try.mjs --model lamp.gltf --asset mesh.bin --asset textures/color.ktx2=./local/color.ktx2 --out thumb.png\n' +
  'Roles: baseColor, emissive, normal, metallicRoughness, occlusion. Add --allow-bt709-data only for known linear data maps.\n' +
  'Trusted local files only. Supply every external buffer and each requested image explicitly. Output must be new.'

function integer(value, label, lo, hi) {
  if (!/^[0-9]+$/.test(value) || Number(value) < lo || Number(value) > hi) {
    throw Error(label + ' must be an integer in ' + lo + '..' + hi)
  }
  return Number(value)
}

function run(mt, options) {
  const roles = ['baseColor', 'emissive', 'normal', 'metallicRoughness', 'occlusion']
  const { model, out, role, asset } = options
  const ext = extname(model || '').toLowerCase()
  if (!['.glb', '.gltf'].includes(ext) || extname(out || '').toLowerCase() !== '.png') throw Error(usage)
  if (!roles.includes(role)) throw Error('Unknown role. ' + usage)
  const material = integer(options.material, 'material', 0, 2147483647)
  const side = integer(options.side, 'side', 1, 4096)
  const compat = !!options['allow-bt709-data']
  const files = mt.files()
  let left = 256 * 1024 * 1024
  function local(path) {
    if (/^(\/\/|\\\\|[a-z]+:\/\/)/i.test(path)) throw Error('Use a local path')
    const entry = statSync(path)
    if (!entry.isFile() || entry.size === 0 || entry.size > left) throw Error('Expected regular files totalling at most 256 MiB')
    left -= entry.size
    return readFileSync(path)
  }
  for (const arg of asset) {
    const split = arg.indexOf('=')
    const path = split < 0 ? arg : arg.slice(split + 1)
    const key = split < 0 ? basename(path) : arg.slice(0, split)
    if (!key || !path || key.includes(':') || key.includes('\\') || key.startsWith('/') ||
        key.split('/').some(s => !s || s === '.' || s === '..')) throw Error('Expected a relative URI key')
    if (!mt.put(files, key, new Uint8Array(local(path)))) throw Error('Duplicate or unsafe asset key')
  }
  const bytes = local(model)
  const budget = 4 * 1024 * 1024
  const view = ext === '.glb'
    ? mt.openGLB(new Uint8Array(bytes), files, budget, 0, compat)
    : mt.openJSON(new TextDecoder('utf-8', { fatal: true }).decode(bytes), files, budget, 0, compat)
  const status = () => JSON.parse(mt.report(view))
  const opened = status()
  if (opened.error) throw Error(opened.error)
  const image = mt.loadMap(view, material, role, side, false)
  const info = JSON.parse(mt.describe(image))
  if (info.error) throw Error(info.error)
  if (info.kind === 'core') throw Error('Core image ' + info.image + ' belongs to the normal raster loader')
  const pixels = mt.pixels(image)
  const png = mt.png(image)
  if (!png.length || pixels.length !== info.width * info.height * 4) throw Error('Invalid export')
  const { resolutions, cache } = status()
  const result = {
    material, role, requestedSide: side, allowBT709Data: compat, ...info,
    rgbaSha256: createHash('sha256').update(pixels).digest('hex'),
    pngBytes: png.length, resolutions, decodes: cache.decodes
  }
  // Never overwrite an existing image, link or model.
  if (/^(\/\/|\\\\|[a-z]+:\/\/)/i.test(out)) throw Error('Use a local output path')
  writeFileSync(out, png, { flag: 'wx' })
  console.log(JSON.stringify(result))
}

try {
  const { values } = parseArgs({ options: {
    model: { type: 'string' }, asset: { type: 'string', multiple: true, default: [] },
    material: { type: 'string', default: '0' }, role: { type: 'string', default: 'baseColor' },
    side: { type: 'string', default: '128' }, out: { type: 'string' },
    'allow-bt709-data': { type: 'boolean' }, help: { type: 'boolean' }
  } })
  if (values.help) console.log(usage)
  else run(await import('./engine.mjs'), values)
} catch (error) {
  console.error(error.code === 'ERR_MODULE_NOT_FOUND'
    ? 'Run check.mjs --out <new-folder> first. Use try.mjs in that folder.'
    : error.message)
  process.exitCode = 1
}
