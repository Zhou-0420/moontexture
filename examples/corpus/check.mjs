// MIT · Zhou-0420. Only local files from the fixed Khronos sample revision.
import { readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import * as d from '../../_build/js/release/build/js/js.js'

if (process.argv.length !== 3) throw Error('Expected a local glTF-Sample-Assets root')
const root = resolve(process.argv[2])
const samples = JSON.parse(readFileSync(new URL('references.json', import.meta.url)))
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
let count = 0
let pixels = 0
const types = { ETC1S: 0, UASTC: 0 }

assert.equal(new Set(samples.map(row => row.path)).size, 60)
for (const sample of samples) {
  const path = resolve(root, sample.path)
  assert.ok(path.startsWith(resolve(root, 'Models') + sep))
  const file = new Uint8Array(readFileSync(path))
  assert.equal(hash(file), sample.sha256, 'Unexpected file revision at ' + sample.path)
  const info = JSON.parse(d.inspect(file))
  assert.equal(info.codec, sample.codec)
  assert.equal(info.alpha, sample.alpha)
  const n = d.prefixSize(file.subarray(0, 80), file.length)
  const plan = d.prepare(file.slice(0, n), file.length)
  const cache = d.createCache(1, 1, 1)
  const deferred = d.cacheIndex(cache, sample.path, sample.sha256, file.length, file.slice(0,n))
  assert.equal(d.cachePendingBytes(cache)>0, sample.codec==='ETC1S')
  assert.equal(d.cacheInfo(deferred), d.info(plan))
  const indexed = JSON.parse(d.info(plan))
  assert.equal(indexed.prefix, n)
  assert.equal(indexed.levels.length, sample.levels.length)
  assert.equal(indexed.codec, sample.codec)
  if (sample.codec === 'ETC1S') assert.equal(d.readBlocks(file, 0).length, 0)
  for (const entry of sample.levels.toReversed()) {
    const { sha256, ...level } = entry
    const { index, offset, length, width, height } = level
    assert.deepEqual(indexed.levels[index], level)
    const payload = file.slice(offset, offset + length)
    const bytes = width * height * 4
    const result = d.decodeLevel(plan, index, payload, bytes)
    assert.equal(d.error(result), '')
    const label = sample.path + ' level ' + index
    assert.equal(hash(d.pixels(result)), sha256, 'Slice mismatch for ' + label)
    const indexedImage=d.cacheFill(cache, deferred, index, payload, bytes)
    assert.equal(d.error(indexedImage),'')
    assert.equal(hash(d.pixels(indexedImage)),sha256,'Deferred mismatch for '+label)
    assert.equal(d.cachePendingBytes(cache),0)
    assert.equal(hash(d.decode(file, index)), sha256, 'Full decode mismatch for ' + label)
    if (sample.codec === 'UASTC') {
      const raw = d.readBlocks(file, index)
      assert.equal(hash(d.unpack(raw, width, height)), sha256, 'Block mismatch for ' + label)
    }
    assert.ok(d.error(d.decodeLevel(plan, index, payload, bytes - 1)))
    assert.ok(d.error(d.decodeLevel(plan, index, payload.subarray(1), bytes)))
    ++count
    ++types[sample.codec]
    pixels += width * height
  }
}
assert.deepEqual(types, { ETC1S: 263, UASTC: 341 })
assert.equal(count, 604)
assert.equal(pixels, 141714770)
console.log({ files: samples.length, levels: count, pixels, ...types })
