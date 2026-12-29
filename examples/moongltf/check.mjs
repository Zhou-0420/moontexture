// MIT · Zhou-0420. Test an application against the registry version of
// moongltf. Pass --registry to resolve MoonTexture from Mooncakes too.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'

const dir = dirname(fileURLToPath(import.meta.url))
const root = resolve(dir, '../..')
const { values: { all, registry, models: checkout } } = parseArgs({ options: {
  all: { type: 'boolean' }, registry: { type: 'boolean' }, models: { type: 'string' }
} })
const samples = checkout && resolve(checkout)
const sha = data => createHash('sha256').update(data).digest('hex')
const json = path => JSON.parse(readFileSync(path, 'utf8'))
const bytes = path => new Uint8Array(readFileSync(path))
const temp = resolve(tmpdir())
const work = mkdtempSync(join(temp, 'moontexture-example-'))
const command = {
  cwd: work, windowsHide: true,
  env: { ...process.env, MOON_REGISTRY_API: process.env.MOON_REGISTRY_API || '1' }
}
const moon = (...params) => execFileSync('moon', params, { ...command, stdio: 'inherit' })

function verifySources() {
  const tree = JSON.parse(execFileSync('moon', ['tree', '--json'], command))
  const deps = readFileSync(join(dir, 'moon.mod'), 'utf8')
  for (const name of ['Zhou-0420/moontexture', 'moonbitstack/moongltf', 'moonbitstack/moonjson']) {
    const matches = tree.modules.filter(m => m.name === name)
    assert.equal(matches.length, 1, name)
    const [dep] = matches
    assert.equal(dep.source.kind, 'registry', name)
    const spec = name + '@' + dep.version
    assert.ok(deps.includes('"' + spec + '"'), 'Unexpected version of ' + spec)
    console.log('Registry dependency verified:', spec)
  }
}

function demo(gltf) {
  // This external image URI is just a key in an explicit asset map.
  const uri = 'base.ktx2'
  const doc = gltf.openDocument(JSON.stringify({
    asset: { version: '2.0' },
    extensionsUsed: ['KHR_texture_basisu'],
    extensionsRequired: ['KHR_texture_basisu'],
    images: [{ uri, mimeType: 'image/ktx2' }],
    textures: [{ extensions: { KHR_texture_basisu: { source: 0 } } }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }]
  }), new Uint8Array())
  const data = bytes(join(dir, '../lab/grille.ktx2'))
  const ref = json(join(dir, '../lab/rgba.json')).grille
  assert.equal(sha(data), ref.sha)
  for (let i = 0; i < ref.levels.length; ++i) {
    const out = gltf.baseColor(doc, 0, 1024 >> i, uri, data)
    assert.equal(sha(out), ref.levels[i])
  }
  assert.equal(gltf.baseColor(doc, 0, 128, 'wrong.ktx2', data).length, 0)
  console.log('Verified 11 base-color levels with moongltf and an external ETC1S texture.')
}

function models(gltf, checkout) {
  let count = 0
  for (const ref of json(join(dir, 'models.json'))) {
    const folder = join(checkout, 'Models', ref.name, 'glTF-KTX-BasisU')
    const scene = json(join(folder, ref.name + '.gltf'))
    assert.equal(scene.buffers.length, 1)
    assert.equal(scene.buffers[0].uri, ref.name + '.bin')
    const bin = bytes(join(folder, ref.name + '.bin'))
    assert.equal(sha(bin), ref.geometry)
    // The loader accepts an already-resolved primary buffer.
    delete scene.buffers[0].uri
    const doc = gltf.openDocument(JSON.stringify(scene), bin)
    assert.equal(gltf.meshCount(doc), ref.meshes)
    for (const { material, texture, image, uri } of ref.materials) {
      const slot = scene.materials[material].pbrMetallicRoughness.baseColorTexture.index
      assert.equal(slot, texture)
      assert.equal(scene.textures[slot].extensions.KHR_texture_basisu.source, image)
      assert.equal(scene.images[image].uri, uri)
      // Only the checked-in manifest supplies filesystem names.
      const file = bytes(join(folder, uri))
      const expected = ref.images[uri]
      assert.equal(sha(file), expected.sha256)
      if (expected.levels.length === 1) {
        assert.equal(gltf.baseColor(doc, material, 128, uri, file).length, 0)
      }
      for (const layer of expected.levels) {
        const side = Math.max(layer.width, layer.height)
        const out = gltf.baseColor(doc, material, side, uri, file)
        assert.equal(out.length, layer.width * layer.height * 4)
        assert.equal(sha(out), layer.sha256)
        ++count
      }
    }
    console.log(ref.name, ref.materials.length, 'material slots checked')
  }
  assert.equal(count, 29)
  console.log('All', count, 'material-level comparisons match the reference.')
}

try {
  const client = registry ? work : join(work, 'client')
  const scope = registry ? [] : ['client']
  if (!registry) {
    for (const part of ['src', 'moon.mod', 'LICENSE'])
      cpSync(join(root, part), join(work, 'texture', part), { recursive: true })
    writeFileSync(join(work, 'moon.work'), 'members = ["./texture", "./client"]\n')
  }
  for (const part of ['moon.mod', 'moon.pkg', 'adapter.mbt', 'adapter_wbtest.mbt', 'js/moon.pkg', 'js/host.mbt'])
    cpSync(join(dir, part), join(client, part))
  moon('check', ...scope, '--target', 'js', '--deny-warn')
  if (registry) verifySources()
  moon('fmt', ...scope, '--check')
  for (const target of all ? ['js', 'wasm', 'wasm-gc', 'native'] : ['js']) {
    console.log('moongltf example on', target)
    moon('test', ...scope, '--target', target, '--frozen', '--deny-warn')
  }
  moon('build', registry ? 'js' : 'client/js', '--target', 'js', '--release', '--frozen', '--deny-warn')
  const file = join(work, '_build/js/release/build', registry ? '' : 'demo/moontexture_gltf', 'js/js.js')
  const api = await import(pathToFileURL(file).href)
  demo(api)
  if (samples) models(api, samples)
} finally {
  if (dirname(work) === temp && basename(work).startsWith('moontexture-example-'))
    rmSync(work, { recursive: true, force: true, maxRetries: 3 })
}
