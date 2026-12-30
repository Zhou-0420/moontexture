// MIT · Zhou-0420. Local, deterministic verification of UASTC and ETC1S.
// Reference digests are from the independent Basis Universal RGBA32 path.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as decoder from '../../_build/js/release/build/js/js.js'
import { TextureLoader, blobSource } from '../../js/loader.mjs'
import { fileHint } from '../../js/hints.mjs'

const hash = v => createHash('sha256').update(v).digest('hex')
const samples = JSON.parse(readFileSync(new URL('./rgba.json', import.meta.url), 'utf8'))
for (const [key, ref] of Object.entries(samples)) {
  const file = new URL('./' + key + '.ktx2', import.meta.url)
  const bytes = readFileSync(file)
  assert.equal(hash(bytes), ref.sha)
  const hint = fileHint(decoder, fileURLToPath(file), { byLevel: true })
  assert.equal(hint.levels, ref.levels.length)
  const source = blobSource(key, ref.sha, new Blob([bytes]))

  // A user zooms into one texture and back out. Measure source callbacks,
  // not wall time. Changing the cache split does not change the output.
  async function replay(maxBytes, maxEncodedBytes) {
    const loader = new TextureLoader(decoder, { maxBytes, maxEncodedBytes })
    const rows = []
    for (let pass = 1; pass <= 2; ++pass) {
      const before = loader.stats()
      for (let i = hint.levels - 1; i >= 0; --i) {
        const image = await loader.load(source, i)
        assert.equal(image.codec, ref.codec)
        assert.equal(hash(image.pixels), ref.levels[i], 'unexpected RGBA at level ' + i)
      }
      const stats = loader.stats()
      assert.equal(stats.pending, 0)
      assert.ok(stats.bytes <= maxBytes && stats.encoded_bytes <= maxEncodedBytes)
      rows.push({
        pixelKiB: maxBytes / 1024, encodedKiB: maxEncodedBytes / 1024, pass,
        reads: stats.reads - before.reads, bytes: stats.readBytes - before.readBytes,
        pixelHits: stats.hits - before.hits, restored: stats.encoded_hits - before.encoded_hits
      })
    }
    loader.clear()
    assert.equal(loader.stats().encoded_bytes + loader.stats().bytes, 0)
    return rows
  }

  const pixels = await replay(1024 * 1024, 0)
  const encoded = await replay(0, 1024 * 1024)
  assert.equal(pixels[0].bytes, encoded[0].bytes)
  assert.ok(pixels[1].reads > 0)
  assert.equal(encoded[1].restored, hint.levels)
  assert.equal(encoded[1].reads, 0)
  console.log(key, ref.codec)
  console.table([...pixels, ...encoded])
  console.log('Verified all', hint.levels, 'RGBA levels on every pass.')
  if(key==='grille'){
    // This image is 1024 square. Eight 128-wide thumbnails occupy 512 KiB.
    // One 512-wide image would evict every thumbnail at this budget.
    for(const policy of ['reuse','lru']){
      const loader=new TextureLoader(decoder,{maxBytes:1<<20,policy,deferEtc1s:true})
      const sources=Array.from({length:8},(_,i)=>({...source,id:'thumb-'+i}))
      for(const thumb of sources)assert.equal(hash((await loader.load(thumb,3)).pixels),ref.levels[3])
      assert.equal(loader.stats().bytes,1<<19)
      assert.equal(hash((await loader.load(source,1)).pixels),ref.levels[1])
      const reuse=policy==='reuse'
      assert.equal(loader.stats().admission_skips,reuse?1:0)
      assert.equal(loader.stats().images,reuse?8:1)
      assert.equal((await loader.load(sources[0],3)).hit,reuse)
      assert.equal(hash((await loader.load(source,1)).pixels),ref.levels[1])
      assert.equal((await loader.load(source,1)).hit,true)
      assert.equal(loader.stats().bytes,1<<20)
      assert.equal(loader.stats().pendingTableBytes,0)
    }
    console.log('Verified low-budget preview retention, second-touch admission and strict LRU.')
  }
}
