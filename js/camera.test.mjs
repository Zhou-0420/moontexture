import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import * as decoder from '../_build/js/release/build/js/js.js'
import {blobSource,TextureLoader} from './loader.mjs'
import {loaderReader,TextureResidency} from './residency.mjs'
import {CameraStream} from './camera.mjs'

const raw = readFileSync(new URL('../src/texture_wbtest.mbt',import.meta.url),'utf8')
const sample = raw.match(/let sample : Bytes = b"([^"]+)"/)[1]
const bytes = Uint8Array.from(sample.match(/\\x[\da-f]{2}/gi),s=>parseInt(s.slice(2),16))
const blob = new Blob([bytes])
const abort = {name:'AbortError'}
const view = (pixels=32,revision='1') => ({
  width:32,height:32,levels:6,pixels,source:blobSource('a',revision,blob)
})
const ready = () => new Promise(resolve=>setImmediate(resolve))
function setup(options={}, read) {
  const uploads = []
  const manager = new TextureResidency(decoder,{
    read:read ?? loaderReader(new TextureLoader(decoder)),
    upload(e,img) {
      assert.deepEqual(img.pixels,decoder.decode(bytes,e.index))
      uploads.push([e.revision,e.index])
    },
    release(){},preview:0
  })
  const camera = new CameraStream(manager,{movingEdge:8,reducedEdge:4,...options})
  return {manager,camera,uploads}
}

test('one shot skips the extra pass, rapid changes get small levels, demand is snapshotted',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let time = 0
  const now = ()=>time
  const {camera,uploads}=setup({now})
  const one=await camera.update([view(8)])
  assert.equal(one.preview,undefined)
  const a=view(32,'2'), next=camera.update([a])
  assert.equal(camera.update([view(32,'2')]),next)
  a.pixels=0
  await ready()
  assert.equal(camera.pending,true)
  assert.deepEqual(uploads,[['1',2],['2',2]])
  t.mock.timers.tick(179)
  assert.equal(uploads.length,2)
  t.mock.timers.tick(1)
  const r=await next
  assert.equal(r.preview.edge,8)
  assert.equal(r.preview.result.uploadBytes,256)
  assert.equal(r.final.uploadBytes,4096)
  time+=500
  assert.equal((await camera.update([view(4)])).preview,undefined)
  assert.equal(camera.pending,false)
  camera.close()
})

test('a slow job triggers cheaper previews until two fast uploads complete',async()=>{
  let clock=0,latency=200
  const load=loaderReader(new TextureLoader(decoder))
  const {camera}=setup({now:()=>clock,settleMs:5},async (jobs,signal)=>{
    clock+=latency
    return load(jobs,signal)
  })
  await camera.update([view(32)])
  assert.equal(camera.movingEdge,4)
  latency=9
  const r=await camera.update([view(32,'2')],{motion:'moving'})
  assert.equal(r.preview.edge,4)
  assert.equal(r.preview.elapsed,9)
  assert.equal(camera.movingEdge,8)
  camera.close()
})

test('superseded previews cannot schedule a late refinement, even from a callback',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {camera,uploads}=setup({now:()=>0})
  let next
  const first=camera.update([view()],{motion:'moving',onPreview(){
    next=camera.update([view(16,'2')],{motion:'still'})
  }})
  await assert.rejects(first,abort)
  await next
  t.mock.timers.tick(1000)
  await ready()
  assert.deepEqual(uploads,[['1',2],['2',1]])
  camera.close()
})

test('external cancellation after the low level prevents the high level, close frees handles',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {camera,manager,uploads}=setup({now:()=>0})
  const ac=new AbortController()
  const p=camera.update([view()],{motion:'moving',signal:ac.signal})
  await ready()
  ac.abort()
  await assert.rejects(p,abort)
  t.mock.timers.tick(3000)
  assert.deepEqual(uploads,[['1',2]])
  assert.equal(camera.pending,false)
  assert.equal((await camera.update([view()])).preview,undefined)
  camera.close()
  camera.close()
  assert.equal(manager.bytes,0)
  await assert.rejects(camera.update([]),/closed/)
})

test('new revision wins while old network is still outstanding',async()=>{
  const load=loaderReader(new TextureLoader(decoder))
  let release
  const gate=new Promise(resolve=>{release=resolve})
  const {camera,uploads}=setup({},async (jobs,signal)=>{
    if (jobs[0].entry.revision==='1') await gate
    return load(jobs,signal)
  })
  const first=camera.update([view()])
  await ready()
  const rejection=assert.rejects(first,abort)
  await camera.update([view(16,'2')],{motion:'still'})
  release()
  await rejection
  await ready()
  assert.deepEqual(uploads,[['2',1]])
  camera.close()
})

test('failure, interrupted preview and retry leave the owner usable',async()=>{
  const {camera,manager}=setup({settleMs:2})
  for (const config of [{settleMs:0},{movingEdge:-1},{movingEdge:1,reducedEdge:2},{slowMs:NaN}])
    assert.throws(()=>new CameraStream(manager,config),RangeError)
  await assert.rejects(camera.update([],{motion:'typo'}),RangeError)
  await assert.rejects(camera.update([],{signal:{}}),TypeError)
  await assert.rejects(camera.update([view()],{motion:'moving',onPreview(){throw Error('interrupted')}}),/interrupted/)
  assert.equal(camera.pending,false)
  const pending=camera.update([view()],{motion:'moving'})
  camera.cancel()
  await assert.rejects(pending,abort)
  const last=await camera.update([view()],{motion:'moving'})
  assert.equal(last.final.bytes,4096)
  camera.close()
})

test('slow preview survives 120 camera changes and only the newest demand is refined',async()=>{
  let release, reads=0, time=0
  const gate=new Promise(resolve=>{release=resolve})
  const load=loaderReader(new TextureLoader(decoder))
  const {camera,uploads}=setup({now:()=>time},async(jobs,signal)=>{
    if (++reads===1) await gate
    assert.equal(signal.aborted,false)
    return load(jobs,signal)
  })
  const opts={motion:'moving'}
  const stale=[assert.rejects(camera.update([view(8)],opts),abort)]
  await ready()
  for(let i=0;i<119;i++){
    time+=4
    stale.push(assert.rejects(camera.update([view(1+i%2)],opts),abort))
  }
  const last=camera.update([view(16)],opts)
  await Promise.all(stale)
  assert.equal(reads,1)
  time+=300
  release()
  const done=await last
  assert.equal(done.preview,undefined)
  assert.equal(reads,2)
  assert.deepEqual(uploads,[['1',2],['1',1]])
  assert.equal(camera.pending,false)
  camera.close()
})

test('interrupted preview with a queued view can be closed and never resumes',async()=>{
  let release
  const gate=new Promise(resolve=>{release=resolve})
  const load=loaderReader(new TextureLoader(decoder))
  const {camera,uploads}=setup({},async(jobs,signal)=>{
    await gate
    return load(jobs,signal)
  })
  const a=assert.rejects(camera.update([view(16)],{motion:'moving'}),abort)
  await ready()
  const b=assert.rejects(camera.update([view(32)],{motion:'moving'}),abort)
  camera.close()
  release()
  await Promise.all([a,b])
  await ready()
  assert.deepEqual(uploads,[])
})

test('a failed in-flight preview does not strand the last queued view',async()=>{
  let reject
  const gate=new Promise((_,fail)=>{reject=fail})
  const load=loaderReader(new TextureLoader(decoder))
  let first=true
  const {camera,uploads}=setup({settleMs:1},async(jobs,signal)=>{
    if (first) {first=false;await gate}
    return load(jobs,signal)
  })
  const a=assert.rejects(camera.update([view(8)],{motion:'moving'}),abort)
  await ready()
  const b=camera.update([view(16)],{motion:'moving'})
  reject(Error('late read failed'))
  await a
  assert.equal((await b).final.bytes,1024)
  assert.deepEqual(uploads.at(-1),['1',1])
  camera.close()
})
