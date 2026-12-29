// Run after moon build --target js --release.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as d from '../_build/js/release/build/js/js.js'
import {TextureLoader,blobSource} from './loader.mjs'
import {TextureResidency,loaderReader,workerReader} from './residency.mjs'
const src = readFileSync(new URL('../src/texture_wbtest.mbt',import.meta.url),'utf8')
const hex = src.match(/let sample : Bytes = b"([^"]+)"/)[1]
const bytes = Uint8Array.from(hex.match(/\\x[\da-f]{2}/gi),s=>parseInt(s.slice(2),16))
const file = new Blob([bytes])
const view = (id,pixels,rev='1') => ({ source:blobSource(id,rev,file), width:32,height:32,levels:6,pixels })
const abort = {name:'AbortError'}
test('motion requests one preview per new texture and converges at rest',async()=>{
  const {r,log}=setup({preview:4})
  const views=[view('a',32),view('b',16)]
  const a=await r.update(views,{movingEdge:9})
  assert.deepEqual(log,[['a',2,'1'],['b',2,'1']])
  assert.deepEqual(a.limited,['a','b'])
  assert.equal(a.uploadBytes,512)
  assert.equal((await r.update(views,{movingEdge:8})).uploaded,0)
  await r.update(views,{movingEdge:0})
  assert.equal(r.get('a').index,0)
  assert.equal(r.get('b').index,1)
  assert.equal((await r.update(views,{movingEdge:8})).uploaded,0)
  r.clear()
})
test('explicit settle ignores hysteresis and invalid edges preserve good state',async()=>{
  const {r}=setup({hysteresis:35})
  await r.update([view('a',8)])
  await r.update([view('a',9)])
  assert.equal(r.get('a').index,2)
  await r.update([view('a',9)],{movingEdge:0})
  assert.equal(r.get('a').index,1)
  for(const n of [-1,4097,0.25,null,NaN,Infinity,'32']) {
    await assert.rejects(r.update([],{movingEdge:n}),RangeError)
    assert.equal(r.get('a').index,1)
  }
  for(const n of [-1,0,4097])assert.equal(d.planPreview(new Int32Array(6),4096,4096,n).length,0)
  assert.equal(d.planPreview(new Int32Array(4),4096,4096,128).length,0)
  r.clear()
})
function setup(opts={}) {
  const loader = new TextureLoader(d), table = new Map(), log=[]
  let high = 0
  const read = loaderReader(loader)
  const r = new TextureResidency(d,{
    read, upload(e,p,old){
      assert.equal(table.get(e.id),old)
      assert.deepEqual(p.pixels,d.decode(bytes,e.index))
      table.set(e.id,e)
      const used=[...table.values()].reduce((n,x)=>n+x.bytes,0)
      high=Math.max(high,used)
      log.push([e.id,e.index,e.revision])
    },
    release(e){assert.equal(table.get(e.id),e);table.delete(e.id);log.push([e.id,-1,e.revision])},
    ...opts
  })
  return {r,table,loader,log,get high(){return high}}
}
test('shared instances use the largest demand and stable identity, hide and dispose',async()=>{
  const {r,loader,table}=setup()
  const a=await r.update([view('a',4),view('a',16),view('a',0),view('b',8)])
  assert.equal(a.bytes,1280)
  assert.equal(a.uploaded,2);assert.equal(r.get('a').index,1)
  const b=await r.update([view('b',8),view('a',16)])
  assert.equal(b.reused,2);assert.equal(b.uploaded,0)
  assert.equal(loader.stats().decodes,2)
  const c=await r.update([view('a',0),view('b',8)])
  assert.equal(c.released,1);assert.equal(table.size,1)
  r.clear();r.clear()
  assert.equal(r.bytes,0);assert.equal(table.size,0)
})
test('shrink before growth, both directions, with no transient logical overshoot',async()=>{
  const env=setup({maxBytes:4352,batchBytes:4096}),{r,log}=env
  await r.update([view('a',32),view('b',8)])
  await r.update([view('b',32),view('a',8)])
  assert.deepEqual(log.slice(2).map(x=>x.slice(0,2)),[['a',2],['b',0]])
  assert.equal(r.bytes,4352)
  assert.equal(env.high,4352)
  await r.update([view('a',32),view('b',8)])
  assert.equal(env.high,4352)
})
test('first coverage in a preview pass, accurate requested levels and bounded batches',async()=>{
  const chunks=[]
  const {r,log}=setup({preview:4,batchBytes:4096,afterBatch:async m=>{chunks.push(m.bytes)}})
  const a=await r.update([view('b',16),view('a',32)])
  assert.deepEqual(log.map(x=>x.slice(0,2)),[['a',3],['b',3],['a',0],['b',1]])
  assert.deepEqual(chunks,[128,4096,1024])
  assert.equal(a.uploadBytes,5248)
  assert.equal(a.bytes,5120)
})
test('insufficient level budgets report limited and missing textures without inventing pixels',async()=>{
  const {r}=setup({batchBytes:100,maxBytes:100})
  const res=await r.update([view('a',32),{...view('b',1),levels:1}])
  assert.deepEqual(res.limited,['a']);assert.deepEqual(res.missing,['b'])
  assert.equal(res.bytes,64)
  const none=setup({maxBytes:0}).r
  assert.deepEqual((await none.update([view('x',1)])).missing,['x'])
})
test('a changed revision cannot inherit a resident handle or stale cache entry',async()=>{
  const {r,log,loader}=setup()
  await r.update([view('x',16)])
  await r.update([view('x',16,'2')])
  assert.deepEqual(log,[['x',1,'1'],['x',-1,'1'],['x',1,'2']])
  assert.equal(loader.stats().decodes,2)
})
test('invalid requests leave previously good residency untouched',async()=>{
  const {r}=setup()
  await r.update([view('keep',16)])
  for (const bad of [{width:0},{pixels:NaN},{priority:256},{levels:7},{height:4097},{pixels:-1},{pixels:1.5}])
    await assert.rejects(r.update([{...view('x',1),...bad}]),RangeError)
  await assert.rejects(r.update([view('x',8),view('x',8,'r2')]),/conflicting/)
  await assert.rejects(r.update([{...view('x',8),source:{id:'x',revision:'ok',size:900,blob:file}}]),/inconsistent/)
  assert.equal(r.bytes,1024)
  assert.throws(()=>setup({batchBytes:0}),RangeError)
  assert.throws(()=>setup({maxBytes:2**31}),RangeError)
  assert.throws(()=>setup({hysteresis:41}),RangeError)
})
test('a late result cannot replace the new view, even with an uncooperative reader',async()=>{
  const late=Promise.withResolvers(),started=Promise.withResolvers()
  const normal=loaderReader(new TextureLoader(d))
  const {r,log}=setup({async read(jobs) {
    if(jobs[0].entry.revision==='1'){started.resolve();await late.promise}
    return normal(jobs)
  }})
  const old=r.update([view('x',32)])
  await started.promise
  const same=r.update([view('x',32)])
  assert.equal(same,old)
  await r.update([view('x',16,'2')])
  late.resolve()
  await assert.rejects(old,abort)
  assert.deepEqual(log,[['x',1,'2']])
})
test('cancelled upload sequences stop between batches, preserve already committed state, and retry',async()=>{
  const ac=new AbortController()
  const {r,log}=setup({preview:8,afterBatch(){ac.abort()}})
  await assert.rejects(r.update([view('a',32)],{signal:ac.signal}),abort)
  assert.equal(r.bytes,256);assert.equal(r.get('a').index,2)
  await r.update([view('a',32)])
  assert.deepEqual(log,[['a',2,'1'],['a',0,'1']])
  await assert.rejects(r.update([],{signal:ac.signal}),abort)
  assert.equal(r.bytes,4096)
})
test('bad image in a group is rejected before any upload and can be retried',async()=>{
  const normal=loaderReader(new TextureLoader(d))
  let fail=true
  const {r,log}=setup({async read(jobs,signal){
    const images=await normal(jobs,signal)
    if(fail)images[1].revision='wrong'
    return images
  }})
  const both=[view('x',8),view('y',8)]
  await assert.rejects(r.update(both),/invalid mip/)
  assert.equal(log.length,0)
  fail=false;await r.update(both)
  assert.equal(r.bytes,512)
})
test('throwing upload retains previous accounting and later updates can retry',async()=>{
  let fail=false
  const {r}=setup({upload(){if(fail)throw Error('lost')}})
  await r.update([view('x',8)])
  fail=true
  await assert.rejects(r.update([view('x',32)]),/lost/)
  assert.equal(r.bytes,256)
  fail=false
  await r.update([view('x',32)])
  assert.equal(r.bytes,4096)
})
test('reader errors, cancellations and worker messages detach listeners',async()=>{
  class Stub extends EventTarget {
    ids=new Map()
    addEventListener(k,f){super.addEventListener(k,f);this.ids.set(k,f)}
    removeEventListener(k,f){super.removeEventListener(k,f);if(this.ids.get(k)===f)this.ids.delete(k)}
    postMessage(m){this.last=m}
  }
  const w=new Stub(), read=workerReader(w), ctrl=new AbortController()
  const calls=[{source:{blob:file},entry:{id:'x',revision:'1',index:0,bytes:4096}}]
  const p=read(calls,ctrl.signal)
  assert.equal(w.ids.size,3)
  w.dispatchEvent(new MessageEvent('message',{data:{id:42,type:'error',message:'wrong'}}))
  assert.equal(w.ids.size,3)
  ctrl.abort();await assert.rejects(p,abort)
  assert.equal(w.ids.size,0);assert.equal(w.last.type,'cancel')
  const f=read(calls,new AbortController().signal)
  w.dispatchEvent(new MessageEvent('message',{data:{id:w.last.id,type:'error',message:'bad mip'}}))
  await assert.rejects(f,/bad mip/)
  assert.equal(w.ids.size,0)
})
test('hundreds of mixed changes stay synchronized with the host, no oscillation for stable inputs',async()=>{
  const env=setup({maxBytes:8832,batchBytes:4096,preview:4})
  let s=542
  for(let j=0;j<150;j++){
    const list=Array.from({length:9},(_,i)=>{
      s=(s*37+251)%65521
      return view(String(i),s%34,String(j>>5))
    })
    const a=await env.r.update(list)
    assert.equal(a.bytes,[...env.table.values()].reduce((n,x)=>n+x.bytes,0))
    assert.ok(a.peak<=8832)
    const b=await env.r.update(list)
    const c=await env.r.update(list)
    assert.equal(c.uploaded,0)
    assert.equal(b.uploaded,0)
    assert.ok(b.peak<=8832)
  }
  env.r.clear()
  assert.equal(env.table.size,0)
})

test('standby spends only spare bytes on hidden snapshots, absent and expired items drop immediately',async()=>{
  const {r,table}=setup({maxBytes:4608,standbyBytes:512})
  await r.update([view('a',32),view('b',8),view('c',8)])
  const hold=await r.update([view('a',32),view('b',0),view('c',0)])
  assert.equal(hold.standby,512)
  assert.equal(hold.uploaded,0)
  assert.equal(table.size,3)
  const visible=await r.update([view('a',32),view('b',0),view('c',0),view('d',8)])
  assert.equal(visible.standby,256)
  assert.equal(visible.bytes,4608)
  assert.equal(visible.released,1)
  assert.equal(r.get('d').index,2)
  const rev=await r.update([view('a',32),view('b',0,'2')])
  assert.equal(rev.standby,0)
  assert.equal(table.size,1)
  const none=await r.update([view('a',0)])
  assert.equal(none.bytes,0)
  assert.equal(table.size,0)
})

test('packed bridge boundaries and non-square layout',()=>{
  const plan=(a,bytes=4096)=>Array.from(d.planResidency(Int32Array.from(a),bytes,4096,12))
  assert.deepEqual(plan([]),[0,0,0,0])
  assert.deepEqual(plan([2,2]),[])
  assert.deepEqual(plan([1,1,1,1,-1,0]),[])
  assert.deepEqual(plan([37,9,4,9,-1,1]),[72,0,0,1,2,2])
  assert.deepEqual(plan([37,9,4,9,-1,1],16),[16,0,1,1,3,2])
  assert.deepEqual(plan([37,9,4,9,2,1],0),[0,1,0,1,-1,2])
  assert.deepEqual(plan(Array(24582).fill(1)),[])
})
