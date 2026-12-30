// Real TextureLoader calls with optional deferred ETC1S table expansion.
// Usage: node examples/corpus/catalog.mjs ASSETS [PATH_TO_A_BUILT_CHECKOUT]
// The checkout override permits a local A/B run against an unmodified release.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { cpus } from 'node:os'
import assert from 'node:assert/strict'

const root = resolve(process.argv[2] ?? '')
const repo = process.argv[3] ? resolve(process.argv[3]) : fileURLToPath(new URL('../../', import.meta.url))
if (!process.argv[2]) throw Error('Expected a glTF-Sample-Assets directory')
const local = name => pathToFileURL(resolve(repo, name))
const d = await import(local('_build/js/release/build/js/js.js'))
const { TextureLoader } = await import(local('js/loader.mjs'))
const list = JSON.parse(readFileSync(new URL('references.json', import.meta.url)))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const samples = list.map(row => {
  const file = resolve(root, row.path)
  assert.ok(file.startsWith(resolve(root, 'Models') + sep))
  const data = new Uint8Array(readFileSync(file))
  assert.equal(sha(data), row.sha256)
  const source = { id: row.path, revision: row.sha256, size: data.length,
    read: (i, n) => data.slice(i, i + n) }
  return { ...row, source, choose: n => row.levels.find(l => Math.max(l.width,l.height) <= n) }
})
const tiles = samples.filter(x => x.codec === 'ETC1S')
assert.equal(tiles.length, 24)
const modes = d.cacheIndex ? [false, true] : [false]
const MiB = 2**20
async function visit(deferEtc1s, count, start, check) {
  const loader = new TextureLoader(d, { maxPlans: 24, maxBytes: 2*MiB, deferEtc1s })
  let sum = 0
  const before = performance.now()
  for (const tile of tiles) {
    const info = await loader.inspect(tile.source)
    sum += info.levels.length
    if (check) assert.equal(info.levels.length, tile.levels.length)
  }
  const indexed = performance.now()
  for (let i = 0; i < count; i++) {
    const tile = tiles[(start+i)%24], level = tile.choose(128)
    const img = await loader.load(tile.source, level.index)
    sum += img.pixels.length + img.pixels[0]
    if (check) assert.equal(sha(img.pixels), level.sha256)
  }
  const ms = performance.now()-before
  const stats = loader.stats()
  assert.equal(stats.decodes, count)
  assert.equal(stats.pending, 0)
  assert.equal(stats.reads, 48+count)
  if (deferEtc1s) assert.equal(stats.pendingTableBytes > 0, count < tiles.length)
  return { deferEtc1s, count, start, sum, ms, catalogMs: indexed-before,
    pendingTableBytes: stats.pendingTableBytes ?? 0, bytes: stats.readBytes }
}
const results = { cpu: cpus()[0].model.trim(), node: process.version, visits: [], traces: [] }
for (const mode of modes) await visit(mode, 24, 0, true)
for (const count of [0,6,12,24]) {
  for (let round = -2; round < 12; round++) {
    const rows = []
    for (const mode of round%2 ? modes.toReversed() : modes) {
      rows.push(await visit(mode, count, (round+2)*2, false))
    }
    assert.equal(rows[0].sum, rows.at(-1).sum)
    assert.equal(rows[0].bytes, rows.at(-1).bytes)
    if (round >= 0) results.visits.push({ round, count, rows })
  }
}

// The scan and focus workloads retain every file's metadata on both sides.
// Only the pixel allowance changes. No compressed payloads or read-ahead.
const targets = samples.filter(x => x.levels.length > 1)
assert.equal(targets.length,56)
const routes = {
  scan: [...targets, ...targets.toReversed()].map(x => [x, x.choose(128)]),
  focus: [],
  reverse: [],
  shuffled: [],
}
for (const [name,order] of [
  ['focus',targets], ['reverse',targets.toReversed()],
  ['shuffled',targets.map((_,i) => targets[(i*13+3)%targets.length])],
]) {
  for (let i=0; i<order.length; i+=7) {
    const a = order.slice(i,i+7)
    for (const tile of a) routes[name].push([tile,tile.choose(128)])
    for (const tile of [a[0], ...a, a[0]]) routes[name].push([tile,tile.choose(512)])
  }
}
for (const [name, trace] of Object.entries(routes)) {
  for (const mb of [1,2,4,8]) {
    for (const policy of ['reuse','lru']) {
      const loader = new TextureLoader(d,{maxBytes: mb*MiB, maxPlans:64, maxImages:512, policy})
      let peak = 0, decoded = 0
      for (const [sample,level] of trace) {
        const image = await loader.load(sample.source,level.index)
        assert.equal(sha(image.pixels),level.sha256)
        if (!image.hit) decoded += image.pixels.length
        peak = Math.max(peak,loader.stats().bytes)
        assert.ok(peak <= mb*MiB)
      }
      const { reads,readBytes,hits,decodes,admission_skips } = loader.stats()
      assert.equal(hits+decodes,trace.length)
      results.traces.push({name,mb,policy,requests:trace.length,reads,readBytes,hits,decodes,decoded,peak,admission_skips})
    }
  }
}
console.log(JSON.stringify(results))
