// MIT · Zhou-0420. Offline viewer builder for the exact Khronos fixture.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { open } from '../models.mjs'

const text = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const resource = name => text(new URL('./' + name, import.meta.url))
const escape = str => str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export function notices(root, work, dependencies) {
  const core = join(process.env.MOON_HOME || join(homedir(), '.moon'), 'lib', 'core')
  const modules = dependencies.filter(m => m.source === 'registry')
  for (const m of modules) {
    const manifest = text(join(work, '.mooncakes', m.name, 'moon.mod'))
    assert.match(manifest, /^license\s*=\s*"Apache-2\.0"/m, 'Review the license of ' + m.name)
  }
  const list = [
    'MoonTexture and the demonstration host (MIT)', text(join(root, 'LICENSE')),
    'StainedGlassLamp by Eric Chadwick. © 2021 Wayfair, LLC. CC BY 4.0.',
    'Source: https://github.com/KhronosGroup/glTF-Sample-Assets/tree/6927e3f720516e33929f0361d564a2c075f4b3d2/Models/StainedGlassLamp',
    'License: https://creativecommons.org/licenses/by/4.0/',
    'Changes: repacked as GLB. Simplified shaders use selected base color and emissive maps. PNG exports are decoded levels. No endorsement implied.',
    'Build dependency inventory (Apache-2.0, including transitive and build-time entries):',
    modules.map(m => m.name + '@' + m.version).sort().join('\n'),
    'MoonBit core, MipRelay, gaato codecs, moonbitstack packages and the listed build dependencies retain their original copyrights.',
    'The ETC1S port and UASTC table reference use Basis Universal (Binomial LLC and contributors), Apache-2.0.',
    text(join(root, 'THIRD_PARTY_NOTICES.md')),
    text(join(root, 'notices/Basis-Apache.txt')),
    text(join(root, 'notices/Zstd-NOTICE.txt')),
    text(join(root, 'notices/Zstandard-BSD.txt')),
    text(join(work, '.mooncakes/JQ-ai-nb/miprelay/THIRD_PARTY_NOTICES.md')),
    'MoonBit core', text(join(core, 'LICENSE')), text(join(core, 'NOTICE'))
  ]
  return list.join('\n\n')
}

export function makeViewer({ api, entry, root, work, dependencies, model }) {
  const view = open(api, model, true)
  const report = JSON.parse(api.report(view))
  assert.equal(report.meshes, 8)
  let triangles = 0
  for (let i = 0; i < report.meshes; ++i) {
    const packed = api.lampMesh(view, i)
    const header = new DataView(packed.buffer, packed.byteOffset, packed.byteLength)
    const v = header.getUint32(4, true)
    const n = header.getUint32(8, true)
    assert.equal(packed.length, 12 + v * 32 + n * 4)
    assert.equal(header.getUint32(0, true), model.scene.meshes[i].primitives[0].material)
    triangles += n / 3
  }
  const maps = model.maps.filter(m => m.index < 8 && ['baseColor', 'emissive'].includes(m.role)).map(m => {
    const { levels, codec } = model.references[m.image]
    return { ...m, codec, levels: levels.map(l => l.sha256) }
  })
  assert.equal(maps.length, 8)
  const bundle = {
    version: dependencies.find(m => m.name === 'Zhou-0420/moontexture').version,
    maps, triangles, glb: Buffer.from(model.binary).toString('base64')
  }
  const decoder = readFileSync(entry).toString('base64')
  const main = 'import * as mt from "data:text/javascript;base64,' + decoder + '"\n' +
    'const scene = ' + JSON.stringify(bundle) + '\n' + resource('draw.js') + '\n' + resource('ui.js')
  const html = resource('page.html').replace('<!-- CSS -->', () => '<style>' + resource('page.css') + '</style>')
    .replace('<!-- CREDITS -->', () => escape(notices(root, work, dependencies)))
    .replace('<!-- MODULE -->', () => '<script type="module">' + main + '</script>')
  assert.ok(!html.includes('<!-- MODULE -->'))
  return html
}
