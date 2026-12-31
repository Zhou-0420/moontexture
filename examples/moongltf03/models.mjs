// MIT · Zhou-0420. No paths from a user-supplied document are opened.
// Check the known Khronos revision before interpreting its local filenames.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

export const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const documents = {
  StainedGlassLamp: 'e6084a724b291670a12533e63d81058749b26986c08c9a7c7d467f3a2efb59cc',
  FlightHelmet: '7b9fba86f509582754421ecd3cc991540b86fbd11537099af0085e8e7fd2f2be',
  AnisotropyBarnLamp: '2fd4bca0ab951cb9b3ec68c04785fea512f35eaaa032841fcb2d93b7a88a89eb'
}

// Assemble a second representation of the same document independently of
// moongltf. Test nonzero image offsets, chunk lengths, padding and MIME types.
export function embed(scene, assets) {
  const json = structuredClone(scene)
  const parts = []
  let length = 0
  const append = data => {
    assert.ok(data?.length > 0)
    const pad = (4 - data.length % 4) % 4
    parts.push(data, Buffer.alloc(pad))
    length += data.length + pad
  }
  if (json.buffers?.length) {
    assert.equal(json.buffers.length, 1)
    const buf = assets.get(json.buffers[0].uri)
    assert.equal(buf.length, json.buffers[0].byteLength)
    append(buf)
  } else {
    append(Buffer.from('TEST'))
  }
  json.bufferViews ??= []
  json.images = json.images.map(({ name, uri }) => {
    const bytes = assets.get(uri)
    assert.ok(uri.endsWith('.ktx2') && bytes)
    const bufferView = json.bufferViews.length
    json.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length })
    append(bytes)
    return { name, bufferView, mimeType: 'image/ktx2' }
  })
  json.buffers = [{ byteLength: length }]
  const text = Buffer.from(JSON.stringify(json))
  const padded = text.length + ((4 - text.length % 4) % 4)
  const header = Buffer.alloc(20)
  header.write('glTF')
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(28 + padded + length, 8)
  header.writeUInt32LE(padded, 12)
  header.write('JSON', 16)
  const bin = Buffer.alloc(8)
  bin.writeUInt32LE(length, 0)
  bin.write('BIN', 4)
  return new Uint8Array(Buffer.concat([header, text, Buffer.alloc(padded - text.length, 32), bin, ...parts]))
}

export function open(d, model, glb, compat = false) {
  const files = d.files()
  if (glb) return d.openGLB(model.binary, files, 1048576, 524288, compat)
  for (const [name, data] of model.assets) assert.ok(d.put(files, name, data))
  return d.openJSON(JSON.stringify(model.scene), files, 1048576, 524288, compat)
}

export function readModel(root, name) {
  assert.ok(Object.hasOwn(documents, name))
  const sample = JSON.parse(readFileSync(new URL('../moongltf/models.json', import.meta.url))).find(x => x.name === name)
  const levels = JSON.parse(readFileSync(new URL('../corpus/references.json', import.meta.url)))
  const prefix = 'Models/' + name + '/glTF-KTX-BasisU/'
  const dir = join(root, prefix)
  const text = readFileSync(join(dir, name + '.gltf'), 'utf8').replaceAll('\r\n', '\n')
  // Git may convert LF to CRLF. The manifest records the upstream LF form.
  assert.equal(digest(text), documents[name], name + ' document revision')
  const scene = JSON.parse(text)
  const assets = new Map()
  const references = []
  const add = (uri, sha) => {
    assert.match(uri, /^[a-zA-Z0-9_.-]+\.(bin|ktx2)$/)
    const bytes = new Uint8Array(readFileSync(join(dir, uri)))
    assert.equal(digest(bytes), sha, uri)
    assets.set(uri, bytes)
  }
  add(name + '.bin', sample.geometry)
  for (const { uri } of scene.images) {
    const reference = levels.find(e => e.path === prefix + uri)
    assert.ok(reference, uri)
    references.push(reference)
    add(uri, reference.sha256)
  }
  const maps = []
  for (const [index, mat] of scene.materials.entries()) {
    for (const role of ['baseColor', 'emissive', 'normal', 'metallicRoughness', 'occlusion']) {
      const field = role + 'Texture'
      const t = mat.pbrMetallicRoughness?.[field] ?? mat[field]
      if (!t) continue
      const image = scene.textures[t.index].extensions.KHR_texture_basisu.source
      maps.push({ index, role, slot: t.index, image })
    }
  }
  return { name, scene, assets, references, maps, meshes: sample.meshes, binary: embed(scene, assets) }
}

export function verifyModel(d, model, glb) {
  const strict = open(d, model, glb)
  const early = JSON.parse(d.report(strict))
  assert.equal(early.error, undefined, early.error)
  assert.equal(early.meshes, model.meshes)
  assert.equal(early.materials, model.scene.materials.length)
  assert.equal(early.resolutions, 0)
  const result = {
    name: model.name, container: glb ? 'glb' : 'gltf', meshes: early.meshes,
    slots: model.maps.length, images: new Set(model.maps.map(m => m.image)).size,
    strict: 0, compatibility: 0, levels: 0, strictLevels: 0
  }
  let compatible
  for (const { index, role, image } of model.maps) {
    const expected = model.references[image]
    const read = view => JSON.parse(d.inspectMap(view, index, role, false))
    let view = strict
    let meta = read(view)
    const exception = model.name === 'AnisotropyBarnLamp' && ['normal', 'metallicRoughness', 'occlusion'].includes(role)
    if (exception) {
      assert.match(meta.error, /unspecified primaries/)
      assert.ok(JSON.parse(d.describe(d.loadMap(strict, index, role, 4096, false))).error)
      compatible ??= open(d, model, glb, true)
      view = compatible
      meta = read(view)
      assert.equal(meta.info.primaries, 1)
      assert.equal(meta.info.transfer, 1)
      result.compatibility++
    } else {
      result.strict++
    }
    assert.equal(meta.error, undefined, meta.error)
    assert.equal(meta.image, image)
    assert.equal(meta.info.codec, expected.codec)
    assert.equal(meta.info.levels, expected.levels.length)
    if (expected.levels.length === 1 && Math.max(meta.info.width, meta.info.height) > 128) {
      assert.match(JSON.parse(d.describe(d.loadMap(view, index, role, 128, false))).error, /no existing mip/)
    }
    for (const level of expected.levels.toReversed()) {
      const frame = d.loadMap(view, index, role, Math.max(level.width, level.height), false)
      const desc = JSON.parse(d.describe(frame))
      assert.deepEqual(desc, { kind: 'ktx2', image, mip: level.index, width: level.width, height: level.height })
      assert.equal(digest(d.pixels(frame)), level.sha256, [model.name, index, role, image, level.index].join(' '))
      const { cache } = JSON.parse(d.report(view))
      assert.ok(cache.bytes <= cache.capacity && cache.encoded_bytes <= cache.encoded_capacity)
      result.levels++
      if (!exception) result.strictLevels++
    }
  }
  if (model.name === 'StainedGlassLamp') result.replay = planPressure(d, model, glb)
  console.log(JSON.stringify(result))
  return result
}

// 18 image keys, 16 decode plans. One 64px preview for every image fits in
// the pixel cache. Losing a plan must never trigger another full resolution.
function planPressure(d, model, glb) {
  const view = open(d, model, glb)
  const distinct = [...new Map(model.maps.map(m => [m.image, m])).values()]
  assert.equal(distinct.length, 18)
  const rows = []
  for (let pass = 1; pass <= 3; ++pass) {
    const before = JSON.parse(d.report(view))
    for (const { index, role, image } of distinct) {
      const frame = d.loadMap(view, index, role, 64, false)
      const desc = JSON.parse(d.describe(frame))
      assert.equal(desc.image, image)
      assert.equal(Math.max(desc.width, desc.height), 64)
      assert.equal(digest(d.pixels(frame)), model.references[image].levels[desc.mip].sha256)
    }
    const after = JSON.parse(d.report(view))
    const row = {
      pass, resolutions: after.resolutions - before.resolutions,
      resolvedBytes: after.resolvedBytes - before.resolvedBytes,
      decodes: after.cache.decodes - before.cache.decodes, hits: after.cache.hits - before.cache.hits,
      bytes: after.cache.bytes, plans: after.cache.plans
    }
    assert.equal(row.plans, 16)
    assert.equal(row.bytes, 262144)
    assert.equal(row.resolutions, pass === 1 ? 18 : 0)
    assert.equal(row.resolvedBytes, pass === 1 ? 8156503 : 0)
    assert.equal(row.decodes, pass === 1 ? 18 : 0)
    assert.equal(row.hits, pass === 1 ? 0 : 18)
    rows.push(row)
  }
  return rows
}
