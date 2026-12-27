// MIT · Zhou-0420. Recompute pixel digests without loading MoonTexture.
import { readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

if (process.argv.length !== 4) throw Error('Expected the local sample root and the Basis webgl/transcoder/build directory')
const root = resolve(process.argv[2])
const js = resolve(process.argv[3], 'basis_transcoder.js')
const wasmBinary = readFileSync(resolve(process.argv[3], 'basis_transcoder.wasm'))
const hash = b => createHash('sha256').update(b).digest('hex')
assert.equal(hash(readFileSync(js)), '40e3c544d5e1ffe11d02194883f50b3e2373e8a4cb930e53ce47e507aaad6b19')
assert.equal(hash(wasmBinary), 'a9a1b1d6655931b5ff167f0727a3917a275ce5d86548448c252ac1f269c8c9bb')
const { default: load } = await import(pathToFileURL(js))
const basis = await load({ wasmBinary })
basis.initializeBasis()
const rgba32 = 13
const samples = JSON.parse(readFileSync(new URL('references.json', import.meta.url)))
assert.equal(samples.length, 60)
let total = 0
for (const sample of samples) {
  const path = resolve(root, sample.path)
  assert.ok(path.startsWith(resolve(root, 'Models') + sep))
  const file = readFileSync(path)
  assert.equal(hash(file), sample.sha256, 'Unexpected file revision at ' + sample.path)
  const ktx = new basis.KTX2File(new Uint8Array(file))
  try {
    assert.ok(ktx.isValid() && ktx.startTranscoding())
    assert.equal(ktx.isUASTC_LDR_4x4() ? 'UASTC' : 'ETC1S', sample.codec)
    assert.equal(ktx.getLevels(), sample.levels.length)
    for (let i = 0; i < ktx.getLevels(); ++i) {
      const level = sample.levels[i]
      assert.equal(level.index, i)
      assert.equal(file.readBigUInt64LE(80 + 24 * i), BigInt(level.offset))
      assert.equal(file.readBigUInt64LE(88 + 24 * i), BigInt(level.length))
      assert.equal(Math.max(1, ktx.getWidth() >> i), level.width)
      assert.equal(Math.max(1, ktx.getHeight() >> i), level.height)
      const size = ktx.getImageTranscodedSizeInBytes(i, 0, 0, rgba32)
      assert.equal(size, level.width * level.height * 4)
      const output = new Uint8Array(size)
      assert.ok(ktx.transcodeImage(output, i, 0, 0, rgba32, 0, -1, -1))
      assert.equal(hash(output), level.sha256, sample.path + ' level ' + i)
      ++total
    }
  } finally {
    ktx.close()
    ktx.delete()
  }
}
assert.equal(total, 604)
console.log('Basis Universal c9891ef verified ' + total + ' RGBA32 digests without MoonTexture.')
