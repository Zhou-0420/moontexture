// MIT · Zhou-0420. Exercise external images, a GLB with non-zero offsets,
// data URIs, core handoff and both cache tiers, using no remote input.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { digest, embed, open } from './models.mjs'

const refs = JSON.parse(readFileSync(new URL('../lab/rgba.json', import.meta.url)))
const extension = 'KHR_texture_basisu'
const bytes = key => new Uint8Array(readFileSync(new URL('../lab/' + key + '.ktx2', import.meta.url)))
const sample = () => {
  // Slots deliberately disagree with image indices.
  const scene = {
    asset: { version: '2.0' }, extensionsUsed: [extension], extensionsRequired: [extension],
    images: ['lamp', 'grille'].map(key => ({ uri: key + '.ktx2', mimeType: 'image/ktx2' })),
    textures: [1, 0].map(source => ({ extensions: { [extension]: { source } } })),
    materials: [
      { name: 'Grille', pbrMetallicRoughness: { baseColorTexture: { index: 0 } }, alphaMode: 'MASK' },
      { name: 'Glass', emissiveTexture: { index: 1 }, emissiveFactor: [1, 1, 1] }
    ]
  }
  const assets = new Map([['lamp.ktx2', bytes('lamp')], ['grille.ktx2', bytes('grille')]])
  for (const key of ['grille', 'lamp']) assert.equal(digest(assets.get(key + '.ktx2')), refs[key].sha)
  return { scene, assets, binary: embed(scene, assets) }
}

function sequence(d, model, pixelBytes, encodedBytes) {
  const view = d.openGLB(model.binary, d.files(), pixelBytes, encodedBytes, false)
  const report = () => JSON.parse(d.report(view))
  const records = []
  for (const side of [128, 128, 1024, 1024, 128]) {
    const frame = d.loadMap(view, 0, 'baseColor', side, false)
    const { mip } = JSON.parse(d.describe(frame))
    assert.equal(digest(d.pixels(frame)), refs.grille.levels[mip])
    const { resolutions, resolvedBytes, cache } = report()
    const { hits, encoded_hits: restores, decodes, bytes, encoded_bytes: encoded } = cache
    assert.ok(bytes <= pixelBytes && encoded <= encodedBytes)
    records.push({ side, mip, resolutions, resolvedBytes, hits, restores, decodes, bytes, encoded })
  }
  d.clear(view)
  const cleared = report()
  for (const key of ['plans', 'images', 'bytes', 'encoded_bytes']) assert.equal(cleared.cache[key], 0)
  assert.equal(cleared.pendingBytes, 0)
  return { pixelBytes, encodedBytes, records }
}

export function smoke(d) {
  const model = sample()
  const png = new Map()
  let comparisons = 0
  for (const binary of [false, true]) {
    const view = open(d, model, binary)
    const report = () => JSON.parse(d.report(view))
    assert.equal(report().resolutions, 0)
    for (const [index, key, role] of [[0, 'grille', 'baseColor'], [1, 'lamp', 'emissive']]) {
      const before = report().cache.decodes
      const selected = JSON.parse(d.inspectMap(view, index, role, false))
      assert.equal(selected.image, 1 - index)
      assert.equal(selected.info.codec, refs[key].codec)
      assert.equal(selected.info.levels, refs[key].levels.length)
      assert.equal(report().cache.decodes, before)
      if (!index) assert.ok(report().pendingBytes > 0)
      for (let mip = 10; mip >= 0; --mip) {
        const side = 1024 >> mip
        const frame = d.loadMap(view, index, role, side, false)
        const desc = JSON.parse(d.describe(frame))
        assert.equal(desc.image, 1 - index)
        assert.equal(desc.mip, mip)
        assert.equal(Math.max(desc.width, desc.height), side)
        assert.equal(digest(d.pixels(frame)), refs[key].levels[mip])
        assert.equal(report().pendingBytes, 0)
        comparisons++
        if (side === 128) {
          const encoded = d.png(frame)
          const header = new DataView(encoded.buffer, encoded.byteOffset, encoded.length)
          assert.equal(header.getUint32(0), 0x89504e47)
          assert.equal(header.getUint32(16), desc.width)
          assert.equal(header.getUint32(20), desc.height)
          if (png.has(key)) assert.equal(digest(encoded), digest(png.get(key)))
          png.set(key, encoded)
        }
      }
    }
  }

  const get = (view, prefer = false) => JSON.parse(d.describe(d.loadMap(view, 0, 'baseColor', 128, prefer)))
  const make = (scene, files = d.files()) => d.openJSON(JSON.stringify(scene), files, 262144, 0, false)
  const files = d.files()
  assert.equal(d.put(files, '../grille.ktx2', bytes('grille')), false)
  assert.equal(d.put(files, 'grille.ktx2', bytes('grille')), true)
  assert.equal(d.put(files, 'grille.ktx2', bytes('lamp')), false)
  const external = make(model.scene, files)
  assert.equal(d.put(files, 'lamp.ktx2', bytes('lamp')), false)
  assert.equal(get(external, true).image, 1)
  assert.equal(JSON.parse(d.report(external)).resolutions, 1)
  assert.equal(get(external).image, 1)
  assert.equal(JSON.parse(d.report(external)).resolutions, 1)
  assert.match(get(make(model.scene)).error, /asset not supplied/)
  assert.ok(JSON.parse(d.report(d.openGLB(model.binary.slice(0, 21), d.files(), 0, 0, false))).error)
  assert.ok(JSON.parse(d.report(d.openJSON('{', d.files(), 0, 0, false))).error)
  assert.match(JSON.parse(d.inspectMap(external, 0, 'typo', false)).error, /unknown role/)
  const inline = structuredClone(model.scene)
  inline.images[1].uri = 'data:image/ktx2;base64,' + Buffer.from(bytes('grille')).toString('base64')
  const thumb = d.loadMap(make(inline), 0, 'baseColor', 128, false)
  assert.equal(digest(d.pixels(thumb)), refs.grille.levels[3])

  const optional = structuredClone(model.scene)
  delete optional.extensionsRequired
  optional.images.push({ uri: 'backup.png', mimeType: 'image/png' })
  for (const t of optional.textures) t.source = 2
  const fallback = make(optional)
  assert.deepEqual(get(fallback, true), { kind: 'core', image: 2 })
  assert.equal(JSON.parse(d.report(fallback)).resolutions, 0)
  assert.match(get(fallback).error, /asset not supplied/)
  assert.equal(d.pixels(d.loadMap(fallback, 0, 'baseColor', 128, true)).length, 0)
  // The budgets below are all 256 KiB total, except for the zero-cache baseline.
  const traces = [[0, 0], [262144, 0], [0, 262144], [65536, 196608]].map(([p, e]) => sequence(d, model, p, e))
  assert.deepEqual(traces.map(t => {
    const r = t.records.at(-1)
    return [r.resolutions, r.decodes, r.hits, r.restores]
  }), [[5, 5, 0, 0], [3, 3, 2, 0], [2, 5, 0, 3], [2, 3, 2, 1]])
  console.log(comparisons, 'fixture RGBA digests matched. Four cache traces passed.')
  return { png, binary: model.binary, report: { comparisons, traces } }
}
