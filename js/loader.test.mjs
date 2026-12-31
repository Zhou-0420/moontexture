// Run with node --test js/loader.test.mjs after the MoonBit JS release build.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { TextureLoader, blobSource, httpSource } from './loader.mjs'
import * as d from '../_build/js/release/build/js/js.js'

// Reuse the in-tree CC BY fixture without adding an extra binary dependency.
const src = readFileSync(new URL('../src/texture_wbtest.mbt', import.meta.url), 'utf8')
const raw = src.match(/let sample : Bytes = b"([^"]+)"/)[1]
const bytes = Uint8Array.from(raw.match(/\\x[\da-f]{2}/gi), s => parseInt(s.slice(2),16))
assert.equal(bytes.length, 622)
const sample = blobSource('tex', 'v1', new Blob([bytes]))
const fresh = params => new TextureLoader(d, params)
const abort = { name: 'AbortError' }

// CC BY fixture from the same in-package regressions as the native targets.
const tableTest = readFileSync(new URL('../src/etc1s_wbtest.mbt', import.meta.url),'utf8')
const header = Uint8Array.from(tableTest.match(/let rgb : Bytes = b"([^"]+)"/)[1]
  .match(/\\x[\da-f]{2}/gi), s => parseInt(s.slice(2),16))
const tiny = Uint8Array.of(0xaf,0xef,0x6a)
const catalogItem = (id='lamp', revision='a', prefix=header) => ({
  id, revision, size:17224, async read(off,n) {
    return off===2797 && n===3 ? tiny.slice() : prefix.slice(off,off+n)
  }
})
test('index shares one compact plan and expands only on a valid request',async()=>{
  const c=fresh({deferEtc1s:true}),s=catalogItem()
  assert.throws(()=>fresh({deferEtc1s:'false'}),TypeError)
  assert.throws(()=>new TextureLoader({}, {deferEtc1s:true}),TypeError)
  const [info,b]=await Promise.all([c.inspect(s),c.inspect(s)])
  assert.deepEqual(info,b)
  assert.equal(c.stats().reads,2)
  const n=c.stats().pendingTableBytes
  assert.ok(n>0 && n<header.length)
  await assert.rejects(c.load(s,9,{maxBytes:3}),RangeError)
  await assert.rejects(c.load(s,10),RangeError)
  assert.equal(c.stats().pendingTableBytes,n)
  assert.equal(c.stats().reads,2)
  const batch=await Promise.all(Array.from({length:8},()=>c.load(s,9)))
  assert.equal(c.stats().reads,3)
  assert.equal(c.stats().decodes,1)
  assert.equal(c.stats().pendingTableBytes,0)
  batch[0].pixels.fill(0)
  assert.deepEqual([...batch[1].pixels],[41,33,33,255])
  assert.deepEqual([...((await c.load(s,9)).pixels)],[41,33,33,255])
})
test('deferred plan owns compact streams even if a host transfers the prefix',()=>{
  const bytes=new Uint8Array(2**20)
  bytes.set(header,117)
  const c=d.createCache(4096,2,2)
  const t=d.cacheIndex(c,'rgb','v1',17224,bytes.subarray(117,117+header.length))
  bytes.fill(0)
  structuredClone(bytes,{transfer:[bytes.buffer]})
  const got=d.cacheFill(c,t,9,tiny,4)
  assert.equal(d.error(got),'')
  assert.deepEqual([...d.pixels(got)],[41,33,33,255])
  assert.equal(d.cachePendingBytes(c),0)
})
test('deferred metadata observes capacity, revision, invalidation and clear',async()=>{
  const c=fresh({deferEtc1s:true,maxPlans:2})
  await c.inspect(catalogItem())
  const pending=c.stats().pendingTableBytes
  await c.inspect(catalogItem('lamp','b'))
  assert.equal(c.stats().pendingTableBytes,2*pending)
  await c.inspect(catalogItem('other'))
  assert.equal(c.stats().pendingTableBytes,2*pending)
  c.invalidate('lamp')
  assert.equal(c.stats().pendingTableBytes,pending)
  c.clear()
  assert.equal(c.stats().pendingTableBytes,0)
  await c.inspect(sample)
  assert.equal(c.stats().pendingTableBytes,0)
  const off=fresh({deferEtc1s:true,maxPlans:0})
  await off.inspect(catalogItem())
  assert.equal(off.stats().pendingTableBytes,0)
  assert.equal(off.stats().plans,0)
})
test('a bad table is detected eagerly by default and on first use in deferred mode',async()=>{
  const bad=header.slice()
  bad.fill(0,bad.length-100)
  const item=catalogItem('x','bad',bad)
  await assert.rejects(fresh().inspect(item),/container|unsupported/)
  const c=fresh({deferEtc1s:true})
  await c.inspect(item)
  assert.ok(c.stats().pendingTableBytes>0)
  for(let i=0;i<2;i++)await assert.rejects(c.load(item,9),/container|unsupported/)
  assert.equal(c.stats().pendingTableBytes,0)
  assert.equal(c.stats().decodes,0)
  assert.equal(c.stats().images,0)
  assert.deepEqual([...(await c.load(catalogItem('x','fixed'),9)).pixels],[41,33,33,255])
})
test('cancelled data reads cannot expand or restore invalidated tables',async()=>{
  const c=fresh({deferEtc1s:true}),s=catalogItem()
  await c.inspect(s)
  const gate=Promise.withResolvers(),start=Promise.withResolvers()
  const blocked=c.load({...s,async read(){start.resolve();await gate.promise;return tiny}},9)
  await start.promise
  c.invalidate(s.id)
  gate.resolve()
  await assert.rejects(blocked,abort)
  await delay(0)
  assert.equal(c.stats().pendingTableBytes+c.stats().images+c.stats().plans+c.stats().pending,0)
})
function gated(startAt = 0) {
  const started = Promise.withResolvers(), resume = Promise.withResolvers()
  const item = { ...sample, async read(a, n) {
    if (a >= startAt) {
      started.resolve()
      await resume.promise // This deliberately simulates a reader ignoring cancellation.
    }
    return bytes.subarray(a, a + n)
  } }
  return { item, started: started.promise, release: resume.resolve }
}
test('all six nonzero-offset views match direct RGBA decode', async () => {
  const c = fresh()
  const src = { ...sample, read: (a, n) => bytes.subarray(a, a + n) }
  for (let i = 0; i < 6; ++i) assert.deepEqual((await c.load(src, i)).pixels, d.decode(bytes, i))
  assert.equal(c.stats().reads, 8)
  assert.equal(c.stats().decodes, 6)
  assert.equal(c.stats().pending, 0)
})
test('concurrent consumers share work but may mutate or transfer their own buffers', async () => {
  const c = fresh()
  const result = await Promise.all(Array.from({length: 12}, () => c.load(sample, 5)))
  assert.equal(c.stats().reads, 3)
  assert.equal(c.stats().decodes, 1)
  assert.equal(c.stats().joined, 22)
  result[0].pixels.fill(0)
  for (const value of result.slice(1)) {
    assert.equal(value.pixels[0], 128)
    structuredClone(value.pixels, {transfer: [value.pixels.buffer]})
  }
  assert.equal((await c.load(sample, 5)).pixels[0], 128)
  assert.equal(c.stats().reads, 3)
})
test('a cancelled caller does not cancel a second consumer', async () => {
  const c = fresh(), g = gated(), ac = new AbortController()
  const a = c.load(g.item, 5, {signal: ac.signal}), b = c.load(g.item, 5)
  await g.started
  ac.abort()
  await assert.rejects(a, abort)
  g.release()
  assert.equal((await b).width, 1)
  assert.equal(c.stats().decodes, 1)
  assert.equal(c.stats().pending, 0)
})
for (const where of [0, 328]) for (const how of ['clear','invalidate','abort']) {
  test(how + ' during ' + (where ? 'payload' : 'metadata') + ' suppresses late writes', async () => {
    const c = fresh(), g = gated(where), ac = new AbortController()
    const task = c.load(g.item, 5, {signal: ac.signal})
    await g.started
    if (how === 'clear') c.clear()
    if (how === 'invalidate') c.invalidate(sample.id)
    if (how === 'abort') ac.abort()
    await assert.rejects(task, abort)
    assert.equal(c.stats().pending, 0)
    const next = await c.load(sample, 4)
    g.release()
    await delay(2)
    assert.equal(next.width, 2)
    assert.equal(c.stats().images, 1)
    assert.equal(c.stats().decodes, 1)
    assert.equal(c.stats().bytes, 16)
  })
}
test('a failed reader can be retried and a bad payload never becomes a hit', async () => {
  const c = fresh()
  await assert.rejects(c.load({...sample, read() {throw Error('io')}},5), /io/)
  await assert.rejects(c.load({...sample, read() {return bytes}},5), /range/)
  await assert.rejects(c.load({...sample, read(a,n) {
    return a < 328 ? bytes.subarray(a,a+n) : new Uint8Array(n)
  }},5), /compression/)
  assert.equal(c.stats().images, 0)
  assert.equal((await c.load(sample,5)).hit, false)
  assert.equal((await c.load(sample,5)).hit, true)
})
test('per-caller limits apply to cold, shared, and warm levels', async () => {
  const c = fresh()
  const small = () => c.load(sample, 0, { maxBytes: 4095 })
  await assert.rejects(small(), /budget/)
  assert.equal(c.stats().reads, 2)
  const [a, b] = await Promise.allSettled([c.load(sample, 0), small()])
  assert.equal(a.status, 'fulfilled')
  assert.equal(b.status, 'rejected')
  await assert.rejects(small(), /budget/)
  await assert.rejects(c.stream([sample,sample], {maxBytes: 4096}, () => {}), /budget/)
  assert.equal(c.stats().decodes, 1)
})
test('version, identity, resize, invalidation and cache off', async () => {
  const c = fresh({maxBytes: 8})
  const v = { ...sample, revision:'v2' }, b = { ...sample, id:'other' }
  for (const x of [sample,v,sample,b]) await c.load(x,5)
  assert.equal(c.stats().evictions, 1)
  assert.equal(c.stats().hits, 1)
  c.invalidate(sample.id)
  assert.equal(c.stats().images, 1)
  assert.equal((await c.load(b, 5)).hit, true)
  c.resize(0)
  for(let i=0;i<2;i++) assert.equal((await c.load(b, 5)).hit, false)
  assert.equal(c.stats().plans, 0)
  assert.equal(c.stats().bytes, 0)
})
test('reader concurrency, metadata sharing, slot order and warm shortcut', async () => {
  const c = fresh({concurrency: 2})
  let current = 0, peak = 0
  const items = Array.from({length: 6}, (_,i) => ({...sample, id: String(i), async read(a, n) {
    peak = Math.max(peak, ++current)
    await delay(2)
    current--
    return bytes.slice(a,a+n)
  }}))
  const stages = []
  const commit = ({side,batch}) => {
    stages.push(side)
    assert.deepEqual(batch.map(p=>p.slot),[0,1,2,3,4,5])
    for (const p of batch) assert.equal(p.id, String(p.slot))
  }
  await c.stream(items, {sides:[1,8]}, commit)
  assert.equal(peak, 2)
  const count = c.stats().reads
  await c.stream(items, {sides:[1,8]}, commit)
  assert.equal(count, c.stats().reads)
  assert.deepEqual(stages,[1,8,0,0])
  assert.equal(c.stats().hits, 6)
})
test('stage cancellation inside host commit prevents further uploads', async () => {
  const c = fresh()
  let count = 0
  await assert.rejects(c.stream([sample], {sides:[1,2]}, () => {count++;c.clear()}), abort)
  assert.equal(count, 1)
  assert.equal(c.stats().images, 0)
})
test('invalid configuration and non-immutable HTTP sources are rejected', async () => {
  assert.throws(()=>fresh({concurrency:0}))
  assert.throws(()=>fresh({maxBytes:0x80000000}))
  for (const tag of ['v1','W/"weak"','"two", "tags"',null]) assert.throws(()=>httpSource('https://invalid.invalid/', 622, tag))
  const c = fresh()
  await assert.rejects(c.load({...sample,revision:''},1))
  await assert.rejects(c.stream([sample],{sides:[8,1]},()=>{}))
  await assert.rejects(c.load(sample,-1))
  assert.equal(c.stats().reads, 0)
})

test('batch byte limits keep slot order and await every upload', async () => {
  const c = fresh({ concurrency: 1 })
  const inputs = [sample, { ...sample, id:'second' }, { ...sample, id:'third' }]
  const events = []
  let active = false
  const consume = async event => {
    assert.equal(active, false)
    active = true
    await delay(1)
    const { batch, complete, lastInStage } = event
    assert(batch.reduce((n,p)=>n+p.pixels.length,0)<=8192)
    events.push([batch.map(p => p.slot), complete, lastInStage])
    for (const p of batch) {
      assert.deepEqual(p.pixels, d.decode(bytes, p.index))
      structuredClone(p.pixels,{transfer:[p.pixels.buffer]})
    }
    active = false
  }
  await c.stream(inputs,{sides:[1],batchBytes:8192},consume)
  assert.deepEqual(events,[[[0,1,2],false,true],[[0,1],false,false],[[2],true,true]])
  const count=c.stats().reads
  await c.stream(inputs,{sides:[1],batchBytes:8192},consume)
  assert.deepEqual(events.slice(3),events.slice(1,3))
  assert.equal(c.stats().reads,count)
  assert.equal(c.stats().hits,3)
})
test('invalid stage and single-image budgets cannot partially commit a stage', async () => {
  const c=fresh()
  let called=0
  for(const opt of [{batchBytes:4095},{batchBytes:4096,maxBytes:4096},{batchBytes:0},{batchBytes:8192,maxBytes:4096}]){
    await assert.rejects(c.stream([sample,sample],{mode:'direct',...opt},()=>called++),/budget/)
  }
  assert.equal(called,0)
  assert.equal(c.stats().decodes,0)
  assert.equal(c.stats().reads,2)
})
test('aborting during a partial batch cancels remaining uploads and reads',async()=>{
  const c=fresh(), ac=new AbortController()
  let n=0
  await assert.rejects(c.stream([sample,{...sample,id:'second'}],{
    mode:'direct',batchBytes:4096,signal:ac.signal
  },()=>{n++;ac.abort()}),abort)
  assert.equal(n,1)
  assert.equal(c.stats().decodes,1)
  assert.equal(c.stats().pending,0)
})
test('new one-off pixels are transferable on bypass and repeated requests can enter',async()=>{
  const c=fresh({ maxBytes:4096 })
  const other={...sample,id:'next'}
  for(let i=0;i<3;i++)await c.load(sample)
  const first=await c.load(other)
  assert.equal(c.stats().admission_skips,1)
  structuredClone(first.pixels,{transfer:[first.pixels.buffer]})
  assert.equal((await c.load(sample)).hit,true)
  assert.deepEqual((await c.load(other)).pixels,d.decode(bytes,0))
  assert.equal((await c.load(other)).hit,true)
  const off=fresh({maxBytes:0})
  for(let i=0;i<2;i++){
    const p=await off.load(sample)
    assert.deepEqual(p.pixels,d.decode(bytes,0))
    structuredClone(p.pixels,{transfer:[p.pixels.buffer]})
  }
  assert.equal(off.stats().images,0)
  assert.equal(off.stats().history,0)
})
test('strict LRU remains selectable',async()=>{
  const c=fresh({maxBytes:8,policy:'lru'})
  for(const id of ['a','a','a','b','c','a']){
    await c.load({...sample,id},5)
  }
  assert.equal(c.stats().hits,2)
  assert.equal(c.stats().protected_images,0)
  assert.equal(c.stats().history,0)
  assert.throws(()=>fresh({policy:'bad'}))
})
