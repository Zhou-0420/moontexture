// MIT · Zhou-0420. Run from anywhere with MoonBit and Node 24.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const cwd = fileURLToPath(new URL('./', import.meta.url))
const moon = (...args) => execFileSync('moon', args, { cwd, windowsHide: true,
  env: { ...process.env, MOON_REGISTRY_API: process.env.MOON_REGISTRY_API || '1' } })
moon('check', '--target', 'js', '--deny-warn')
const tree = JSON.parse(moon('tree', '--json'))
const spec = readFileSync(new URL('moon.mod', import.meta.url), 'utf8')
for (const name of ['Zhou-0420/moontexture', 'moonbitstack/moongltf', 'JQ-ai-nb/miprelay']) {
  const matches = tree.modules.filter(m => m.name === name)
  assert.equal(matches.length, 1)
  const [dep] = matches
  assert.equal(dep.source.kind, 'registry')
  assert.ok(spec.includes('"' + name + '@' + dep.version + '"'))
  console.log(name, dep.version, dep.source.kind)
}
moon('build', '--target', 'js', '--release', '--deny-warn', '--frozen')
const api = await import('./_build/js/release/build/materials.js')
const lab = file => readFileSync(new URL('../lab/' + file, import.meta.url))
const ref = JSON.parse(lab('rgba.json'))
const hash = buffer => createHash('sha256').update(buffer).digest('hex')
const names = ['lamp', 'grille']
const files = names.map(name => {
  const src = lab(name + '.ktx2')
  assert.equal(hash(src), ref[name].sha)
  assert.equal(src.readUInt32LE(40), ref[name].levels.length)
  return new Uint8Array(src)
})

// Texture, material and image indices deliberately differ. No real fallback file is read.
const document = order => JSON.stringify({
  asset: {version:'2.0'}, extensionsUsed:['KHR_texture_basisu'],
  images: ['unused.png','grille.ktx2','lamp.ktx2'].map(uri => ({uri})),
  textures: [1,2].map(source => ({source:0, extensions:{KHR_texture_basisu:{source}}})),
  materials: order.map(index => ({pbrMetallicRoughness:{baseColorTexture:{index}}}))
})

const KiB = 1024
const cap = 320 * KiB
const route = [
  ['move', true, 512, 512],
  ['first', false, 512, 128],
  ['second', false, 128, 512],
  ['return', false, 512, 128],
  ['repeat', false, 512, 128],
]
function run(label, pixelLimit, encodedLimit, reverse = false) {
  const order = reverse ? [0,1] : [1,0]
  const view = api.openView(document(order), ...files, pixelLimit, encodedLimit)
  const rows = []
  for (const [step, moving, a, b] of route) {
    const row = JSON.parse(api.frame(view, moving, a, b, cap))
    assert.ok(row.visible <= cap && row.cached_pixels <= pixelLimit && row.cached_encoded <= encodedLimit)
    assert.deepEqual(row.indices, moving ? [4,4] : a > b ? [2,3] : [3,2])
    for (const [i, level] of row.indices.entries()) {
      const name = names[1 - order[i]]
      assert.equal(hash(api.rgba(view, i)), ref[name].levels[level], label + '/' + step + '/' + name)
    }
    rows.push({label, step, ...row})
  }
  return rows
}
const bypass = run('bypass', 0, 0)
const encoded = run('encoded-96', 0, 96*KiB)
const small = run('pixels-96', 96*KiB, 0)
const pixel = run('pixels-512', 512*KiB, 0)
run('remapped', 512*KiB, 0, true)
for (const i of [3,4]) {
  assert.ok(bypass[i].bytes > 0)
  assert.equal(encoded[i].bytes, 0)
  assert.equal(encoded[i].decodes, 2)
  assert.ok(small[i].bytes > 0 && small[i].bytes < bypass[i].bytes)
  assert.equal(small[i].decodes, 1)
  assert.equal(pixel[i].bytes, 0)
  assert.equal(pixel[i].decodes, 0)
}
for (const rows of [bypass, encoded, small, pixel]) {
  const sum = key => rows.reduce((n,r) => n + r[key],0)
  console.log(rows[0].label, { sourceBytes: sum('bytes'), decodes: sum('decodes'),
    returnBytes: rows[3].bytes, returnDecodes: rows[3].decodes })
}
console.log('Verified 50 material outputs, including reversed slots. File callbacks, not HTTP traffic.')
