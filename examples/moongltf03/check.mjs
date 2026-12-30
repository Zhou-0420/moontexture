// MIT · Zhou-0420. Node 24 + moon only. No npm dependencies or uploads.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { digest, readModel, verifyModel } from './models.mjs'
import { smoke } from './smoke.mjs'

const { values } = parseArgs({ options: {
  all: { type: 'boolean' }, models: { type: 'string' }, out: { type: 'string' },
  viewer: { type: 'boolean' }
} })
const dir = dirname(fileURLToPath(import.meta.url))
const root = resolve(dir, '../..')
const models = values.models && resolve(values.models)
const dest = values.out && resolve(values.out)
if (values.viewer && !(models && dest)) throw Error('Use --viewer with --models <assets-root> --out <new-folder>')
if (dest && existsSync(dest)) throw Error('Use a new output directory. No files were replaced.')
const tempRoot = resolve(tmpdir())
const work = mkdtempSync(join(tempRoot, 'mt3-'))
const command = {
  cwd: work, windowsHide: true,
  env: { ...process.env, MOON_REGISTRY_API: process.env.MOON_REGISTRY_API || '1' }
}
const run = (...args) => execFileSync('moon', args, { ...command, stdio: 'inherit' })
const capture = (...args) => execFileSync('moon', args, { ...command, encoding: 'utf8' })

function verifyModules() {
  const { modules } = JSON.parse(capture('-C', 'client', 'tree', '--json'))
  const manifest = readFileSync(join(dir, 'moon.mod'), 'utf8')
  for (const name of ['Zhou-0420/moontexture', 'moonbitstack/moongltf', 'moonbitstack/moonimage']) {
    const found = modules.filter(m => m.name === name)
    assert.equal(found.length, 1, name)
    const [entry] = found
    const spec = name + '@' + entry.version
    assert.ok(manifest.includes('"' + spec + '"'), 'Version mismatch ' + spec)
    if (name === 'Zhou-0420/moontexture') {
      assert.equal(entry.source.kind, 'local')
      assert.equal(entry.workspace_member, true)
    } else {
      assert.equal(entry.source.kind, 'registry')
    }
    console.log(entry.source.kind, spec)
  }
  // No unrelated renderer or image codec dependency enters the core module.
  const core = JSON.parse(capture('-C', 'texture', 'tree', '--json'))
  const start = core.modules.findIndex(m => m.name === 'Zhou-0420/moontexture')
  assert.ok(start >= 0)
  const reachable = new Set([start])
  for (const from of reachable) {
    for (const e of core.edges.filter(e => e.from === from)) reachable.add(e.to)
  }
  const names = [...reachable].map(i => core.modules[i].name)
  assert.ok(names.includes('JQ-ai-nb/miprelay'))
  assert.ok(!names.some(n => n.startsWith('moonbitstack/')))
  return modules.map(m => ({ name: m.name, version: m.version, source: m.source.kind }))
}

function checkModels(d) {
  const rows = []
  for (const name of ['StainedGlassLamp', 'FlightHelmet', 'AnisotropyBarnLamp']) {
    const model = readModel(models, name)
    for (const binary of [false, true]) {
      rows.push(verifyModel(d, model, binary))
    }
  }
  for (const type of ['gltf', 'glb']) {
    const data = rows.filter(r => r.container === type)
    for (const [field, expected] of Object.entries({ slots: 67, images: 36, levels: 707, strict: 64, strictLevels: 704, compatibility: 3 })) {
      assert.equal(data.reduce((sum, row) => sum + row[field], 0), expected)
    }
  }
  return rows
}

try {
  for (const name of ['moon.mod', 'LICENSE', 'src']) {
    cpSync(join(root, name), join(work, 'texture', name), { recursive: true })
  }
  for (const name of ['moon.mod', 'moon.pkg', 'bridge.mbt', 'bridge_wbtest.mbt', 'js/moon.pkg', 'js/host.mbt', 'js/geometry.mbt', 'demo/main.mbt', 'demo/moon.pkg']) {
    cpSync(join(dir, name), join(work, 'client', name))
  }
  writeFileSync(join(work, 'moon.work'), 'members = ["./client", "./texture"]\n')
  run('check', 'client', 'client/js', 'client/demo', '--target', 'js', '--deny-warn')
  const dependencies = verifyModules()
  run('fmt', 'client', 'client/js', 'client/demo', '--check')
  const targets = values.all ? ['js', 'wasm', 'wasm-gc', 'native'] : ['js']
  for (const target of targets) {
    console.log('moongltf 0.3.0 bridge on', target)
    run('test', 'client', '--target', target, '--frozen', '--deny-warn')
    run('run', 'client/demo', '--target', target, '--frozen', '--deny-warn')
  }
  run('build', 'client/js', '--target', 'js', '--frozen', '--release', '--deny-warn')
  const entry = join(work, '_build/js/release/build/demo/basisu_bridge/js/js.js')
  const api = await import(pathToFileURL(entry).href)
  const { binary, png, report } = smoke(api)
  const testHost = join(work, 'test-host')
  mkdirSync(testHost)
  cpSync(entry, join(testHost, 'engine.mjs'))
  cpSync(join(dir, 'try.mjs'), join(testHost, 'try.mjs'))
  writeFileSync(join(testHost, 'sample.glb'), binary)
  const cli = (...args) => execFileSync(process.execPath, ['try.mjs', ...args], {
    cwd: testHost, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  })
  const args = ['--model', 'sample.glb', '--out', 'preview.png']
  const exported = JSON.parse(cli(...args))
  assert.equal(exported.image, 1)
  assert.equal(exported.mip, 3)
  assert.throws(() => cli(...args, '--side', '32'), /EEXIST/)
  assert.throws(() => cli('--model', 'sample.glb', '--side', '0', '--out', 'bad.png'), /side must/)
  assert.equal(existsSync(join(testHost, 'bad.png')), false)
  assert.equal(digest(readFileSync(join(testHost, 'preview.png'))), digest(png.get('grille')))
  const results = {
    moon: capture('version').trim(), node: process.version, targets, dependencies,
    smoke: report, models: models ? checkModels(api) : [], outputs: {}
  }
  if (dest) {
    const { makeViewer, notices } = await import('./viewer/build.mjs')
    const outputs = new Map([
      ['materials.glb', binary], ['engine.mjs', readFileSync(entry)],
      ['try.mjs', readFileSync(join(dir, 'try.mjs'))],
      ['NOTICES.txt', notices(root, work, dependencies)]
    ])
    for (const [key, data] of png) outputs.set(key + '-128.png', data)
    if (values.viewer) {
      const html = makeViewer({ api, entry, root, work, dependencies, model: readModel(models, 'StainedGlassLamp') })
      outputs.set('MoonTexture.html', html)
    }
    mkdirSync(dest)
    for (const [file, data] of outputs) {
      writeFileSync(join(dest, file), data, { flag: 'wx' })
      results.outputs[file] = digest(data)
    }
    writeFileSync(join(dest, 'checks.json'), JSON.stringify(results, null, 2) + '\n', { flag: 'wx' })
    console.log('Local outputs:', [...outputs.keys(), 'checks.json'].join(', '))
  }
} finally {
  if (dirname(work) === tempRoot && basename(work).startsWith('mt3-')) {
    rmSync(work, { recursive: true, force: true, maxRetries: 3 })
  }
}
