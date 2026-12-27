// MIT · Zhou-0420. Local only. Reuses the attributed Rib_N sample in the MoonBit tests.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import * as d from '../_build/js/release/build/js/js.js'
import { createHash } from 'node:crypto'
import { fetchVerifiedBlob } from './whole.mjs'
import { TextureLoader, httpSource, blobSource } from './loader.mjs'
import { directoryHints, fileHint } from './hints.mjs'

const text = readFileSync(new URL('../src/texture_wbtest.mbt', import.meta.url),'utf8')
const fixture = text.match(/let sample : Bytes = b"([^"]+)"/)[1]
const bytes = Uint8Array.from(fixture.match(/\\x[\da-f]{2}/gi), s => parseInt(s.slice(2),16))
const src = (readAheadBytes, calls = []) => ({
  id:'sample', revision:'v1', size:bytes.length, readAheadBytes,
  read(a,n) { calls.push([a,n]); return bytes.subarray(a,a+n) }
})
const fresh = options => new TextureLoader(d, options)

test('directory hints are sorted, skip non-KTX2 files and bound metadata reads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'texture-'))
  try {
    assert.throws(() => directoryHints(d,dir))
    for (const n of ['b.ktx2','a.KTX2','skip.bin']) writeFileSync(join(dir,n),bytes)
    const table = directoryHints(d,dir,{preview:2})
    assert.deepEqual(Object.keys(table),['a.KTX2','b.ktx2'])
    assert.deepEqual(table['b.ktx2'],{size:622,width:32,height:32,levels:6,codec:'UASTC',
      previewLevel:4,readAheadBytes:378})
    assert.deepEqual(fileHint(d,join(dir,'b.ktx2'),{byLevel:true}).readAheadByLevel,[622,519,453,403,378,353])
    assert.equal(fileHint(d,join(dir,'b.ktx2'),{maxExtra:0}).readAheadBytes,328)
    assert.equal(fileHint(d,join(dir,'b.ktx2'),{maxBytes:90}).readAheadBytes,90)
    for (const opts of [{maxBytes:79},{maxExtra:65537},{preview:0},{preview:2.1}])
      assert.throws(() => directoryHints(d,dir,opts), RangeError)
    writeFileSync(join(dir,'bad.ktx2'),new Uint8Array(96))
    assert.throws(() => directoryHints(d,dir),/header/)
  } finally { rmSync(dir,{recursive:true,force:true}) }
})

test('every byte boundary of the 622-byte fixture is exact and overlap free', async () => {
  for (let hint=80; hint<=623; ++hint) {
    const c=fresh(), calls=[], out=await c.load(src(hint,calls),2)
    assert.deepEqual(out.pixels,d.decode(bytes,2))
    const seen=new Set()
    for (const [start,length] of calls) {
      assert(length>0 && start+length<=622)
      for (let i=start; i<start+length; ++i) { assert(!seen.has(i)); seen.add(i) }
    }
    const s=c.stats()
    assert.equal(s.reads,calls.length)
    assert.equal(s.readBytes,seen.size)
    assert.equal(s.readBytes,328+50+s.aheadBytes-s.coveredBytes)
    assert.equal(s.readsSaved+s.reads,3)
    assert.equal(s.pending,0)
  }
})

test('read-ahead is opt-in, accepts a short metadata prefix and clips to file length', async () => {
  for(const [hint,expected] of [[0,[[0,80],[80,248],[403,50]]],
    [120,[[0,120],[120,208],[403,50]]],[328,[[0,328],[403,50]]],
    [420,[[0,420],[420,33]]],[453,[[0,453]]],[65536,[[0,622]]]]) {
    const calls=[]
    await fresh().load(src(hint,calls),2)
    assert.deepEqual(calls,expected)
  }
  for(const bad of [-1,1,79,65537,100.2,Infinity,null,'100'])
    await assert.rejects(fresh().load(src(bad)),RangeError)
})

test('subscribers share a single cold read but never share a returned pixel buffer', async () => {
  const c=fresh({concurrency:1}), calls=[], s=src(65536,calls)
  const list=await Promise.all([0,5,5,1,3,4].map(i=>c.load(s,i)))
  assert.deepEqual(calls,[[0,622]])
  for (const p of list) assert.deepEqual(p.pixels,d.decode(bytes,p.index))
  list[1].pixels.fill(0)
  assert.deepEqual(list[2].pixels,d.decode(bytes,5))
  await c.load(s,2)
  assert.deepEqual(calls.at(-1),[403,50]) // cold prefix is not a second cache
  c.invalidate(s.id)
  await c.load(s,0)
  assert.deepEqual(calls.at(-1),[0,622])
  assert.equal(c.stats().pending,0)
})

test('a stream can use one shared prefix across all of its stages', async () => {
  const calls=[], c=fresh(), seen=[]
  await c.stream([src(622,calls)],{sides:[1,2,4,8,16]}, ({batch})=>{
    for(const p of batch){
      assert.deepEqual(p.pixels,d.decode(bytes,p.index))
      seen.push(p.index)
    }
  })
  assert.deepEqual(seen,[5,4,3,2,1,0])
  assert.deepEqual(calls,[[0,622]])
  assert.equal(c.stats().coveredBytes,622-328)
  assert.equal(c.stats().readsSaved,7)
})

test('truncated, malformed or cancelled prefixes never become reusable tickets', async () => {
  const c=fresh()
  for (const read of [()=>bytes.subarray(0,299),()=>new Uint8Array(300)])
    await assert.rejects(c.load({...src(300),read}))
  const first=Promise.withResolvers(), gate=Promise.withResolvers()
  const op=c.load({...src(622),async read(){first.resolve();await gate.promise;return bytes}})
  await first.promise
  c.clear()
  gate.resolve()
  await assert.rejects(op,{name:'AbortError'})
  const calls=[]
  assert.deepEqual((await c.load(src(622,calls))).pixels,d.decode(bytes,0))
  assert.deepEqual(calls,[[0,622]])
  assert.equal(c.stats().pending,0)
})

async function serve(t, behavior) {
  const calls=[]
  const server=createServer((req,res)=>{
    const m=/^bytes=(\d+)-(\d+)$/.exec(req.headers.range??'')
    if(!m || req.headers['if-range']!=='"strong"' || req.headers.cookie) {res.writeHead(400);res.end();return}
    const a=+m[1], b=+m[2]
    calls.push([a,b])
    const action=behavior(calls.length,a)
    if(action==='stall')return
    if(action==='disconnect'){req.socket.destroy();return}
    if(action==='retry'||action==='later'){
      res.writeHead(503,action==='later'?{'Retry-After':'1'}:{});res.end();return
    }
    if(action==='whole'){res.writeHead(200);res.end(bytes);return}
    const body=bytes.slice(a,b+1), headers={
      'Content-Range':'bytes '+a+'-'+b+'/'+bytes.length,ETag:action==='changed'?'"new"':'"strong"'
    }
    if(action==='bad')headers['Content-Range']='bytes 0-9/622'
    if(action==='compressed')headers['Content-Encoding']='gzip'
    res.writeHead(206,headers)
    if(action==='long')res.write('!')
    res.end(action==='short'?body.subarray(1):body)
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
  return {calls,make:options=>httpSource('http://127.0.0.1:'+server.address().port+'/',622,'"strong"','tex',options)}
}

test('HTTP checks limits before opening a socket, including direct source reads', async t=>{
  const {calls,make}=await serve(t,()=>null)
  for(const opt of [{timeoutMs:120001},{timeoutMs:-2},{retries:4},{retries:1.2},{readAheadBytes:65537}])
    assert.throws(()=>make(opt),RangeError)
  for(const v of [[622,1],[-1,2],[0,0],[0,623],[1.1,3]])
    await assert.rejects(make().read(...v),RangeError)
  assert.equal(calls.length,0)
})

test('HTTP only retries transient responses and replays the identical If-Range',async t=>{
  const {calls,make}=await serve(t,n=>['retry','disconnect'][n-1])
  const c=fresh()
  assert.deepEqual((await c.load(make({readAheadBytes:622,retries:2}),3)).pixels,d.decode(bytes,3))
  assert.deepEqual(calls,[[0,621],[0,621],[0,621]])
  assert.equal(c.stats().readBytes,622)
  assert.equal(c.stats().reads,1)
})

test('version changes midway reject the tail and do not cache a mixed image',async t=>{
  const {calls,make}=await serve(t,n=>n===2?'changed':null)
  const s=make({readAheadBytes:420,retries:2}), c=fresh()
  await assert.rejects(c.load(s,2),/mismatch/)
  assert.equal(c.stats().images,0)
  assert.deepEqual(calls,[[0,419],[420,452]])
  assert.deepEqual((await c.load(s,2)).pixels,d.decode(bytes,2))
  assert.deepEqual(calls.at(-1),[403,452])
})

test('200, partial, extra, compressed and misaddressed bodies never qualify for retries',async t=>{
  const modes=['whole','short','long','compressed','bad','later']
  const {calls,make}=await serve(t,n=>modes[n-1])
  const c=fresh()
  for(let i=0;i<modes.length;i++){
    await assert.rejects(c.load(make({readAheadBytes:622,retries:3})))
    assert.equal(calls.length,i+1)
  }
  assert.equal(c.stats().pending,0)
  assert.equal(c.stats().reads,0)
  assert.deepEqual((await c.load(make({readAheadBytes:622}))).pixels,d.decode(bytes,0))
})

test('a stalled server times out and the same loader can recover',async t=>{
  const {calls,make}=await serve(t,n=>n===1?'stall':null)
  const c=fresh({concurrency:1})
  await assert.rejects(c.load(make({readAheadBytes:622,timeoutMs:200})),{name:'TimeoutError'})
  assert.equal(c.stats().pending,0)
  assert.deepEqual((await c.load(make({readAheadBytes:622}))).pixels,d.decode(bytes,0))
  assert.equal(calls.length,2)
})

test('abort during HTTP recovery removes the retry timer and queued readers',async t=>{
  const hit=Promise.withResolvers()
  const {calls,make}=await serve(t,()=>{hit.resolve();return 'retry'})
  const c=fresh({concurrency:1}), ctrl=new AbortController()
  const op=c.load(make({readAheadBytes:622,retries:3,timeoutMs:3000}),0,{signal:ctrl.signal})
  await hit.promise
  await delay(15)
  ctrl.abort()
  await assert.rejects(op,{name:'AbortError'})
  await delay(130)
  assert.equal(calls.length,1)
  assert.equal(c.stats().pending,0)
})

test('exact requests prefer the indicated level, including overrides and malformed hints',async t=>{
  const {make,calls}=await serve(t,()=>null)
  const table=[622,519,453,403,378,353]
  const s=make({readAheadBytes:622,readAheadByLevel:table})
  table[5]=622
  assert.deepEqual((await fresh().load(s,5)).pixels,d.decode(bytes,5))
  assert.deepEqual(calls,[[0,352]])
  for(const bad of [[-2],[NaN],null,[],{},Array(14).fill(0),[80,,90]])
    assert.throws(()=>make({readAheadByLevel:bad}))
  await fresh().load(make({readAheadBytes:622,readAheadByLevel:[0]}),0)
  assert.deepEqual(calls.slice(1),[[0,79],[80,327],[519,621]])
  await fresh().load(make({readAheadBytes:622,readAheadByLevel:[80]}),1)
  assert.deepEqual(calls.at(-1),[0,621])
})

test('encoded cache keeps an isolated copy, never pins transferred or oversized backing stores', async ()=>{
  const calls=[], storage=new Uint8Array(32768)
  storage.set(bytes,8192)
  const s={...src(622,calls),read(a,n){calls.push([a,n]);return storage.subarray(8192+a,8192+a+n)}}
  const c=fresh({maxBytes:0,maxEncodedBytes:103})
  const cold=await c.load(s,0)
  assert.equal(cold.restored,false)
  assert.equal(c.stats().encoded_bytes,103)
  structuredClone(cold.pixels,{transfer:[cold.pixels.buffer]})
  storage.fill(0)
  structuredClone(storage,{transfer:[storage.buffer]})
  await assert.rejects(c.load(s,0,{maxBytes:4095}),/budget/)
  const warm=await c.load(s,0)
  assert.equal(warm.hit,false)
  assert.equal(warm.restored,true)
  assert.deepEqual(warm.pixels,d.decode(bytes,0))
  assert.equal(c.stats().encoded_hits,1)
  assert.equal(c.stats().decodes,2)
  assert.equal(c.stats().images,0)
  assert.deepEqual(calls,[[0,622]])
})

test('resizeEncoded, invalidate and clear are independent of pixel hits and admission',async ()=>{
  const c=fresh({maxBytes:4096,maxEncodedBytes:256})
  assert.throws(()=>fresh({maxEncodedBytes:2147483648}),RangeError)
  assert.throws(()=>c.resizeEncoded(-1),RangeError)
  const s=src(622)
  const scan=async version=>c.load({...s,revision:version})
  await scan('a')
  c.resizeEncoded(0)
  assert.equal((await scan('a')).hit,true)
  c.resize(0);c.resizeEncoded(256)
  await scan('a');await scan('b')
  assert.equal((await scan('a')).restored,true)
  assert.equal(c.stats().encoded_levels,2)
  c.invalidate(s.id)
  assert.equal(c.stats().encoded_bytes,0)
  assert.equal((await scan('b')).restored,false)
  c.clear()
  assert.equal(c.stats().encoded_levels,0)
  assert.equal(c.stats().plans,0)
  assert.equal(c.stats().encoded_capacity,256)
})

test('the compressed layer does not store failed decodes or byte views that arrive after abort',async ()=>{
  const c=fresh({maxBytes:0,maxEncodedBytes:512}),s=src(0)
  const fail={...s,read(a,n){return a>=328?new Uint8Array(n):bytes.subarray(a,a+n)}}
  await assert.rejects(c.load(fail))
  assert.equal(c.stats().encoded_levels,0)
  const gate=Promise.withResolvers(),arrived=Promise.withResolvers()
  const op=c.load({...s,async read(a,n){arrived.resolve();await gate.promise;return bytes.subarray(a,a+n)}})
  await arrived.promise
  c.invalidate(s.id);gate.resolve()
  await assert.rejects(op,{name:'AbortError'})
  assert.equal(c.stats().encoded_bytes,0)
  assert.equal(c.stats().pending,0)
})

test('compressed hits reuse the same exact RGBA decode across sequential streams',async()=>{
  const c=fresh({maxBytes:4,maxEncodedBytes:1024})
  for(let i=0;i<3;i++){
    const track=[]
    await c.stream([src(622)],{sides:[2,8,16]},({batch})=>{
      const p=batch[0]
      assert.deepEqual(p.pixels,d.decode(bytes,p.index))
      track.push(p.index)
    })
    assert.deepEqual(track,[4,2,1,0])
  }
  assert.equal(c.stats().reads,1)
  assert.equal(c.stats().encoded_hits,8)
  assert.equal(c.stats().decodes,12)
  assert.equal(c.stats().encoded_levels,4)
})

const sha = createHash('sha256').update(bytes).digest('hex')
const spec = { id:'tiny', size:bytes.length, sha256:sha }
async function wholeServer(t) {
  const calls=[]
  const server=createServer((req,res)=>{
    const name=req.url.slice(1)
    calls.push({name,method:req.method,range:req.headers.range,cookie:req.headers.cookie})
    if(name==='redirect'){res.writeHead(302,{Location:'/ok'});res.end();return}
    if(name==='stall')return
    if(name==='half'){res.writeHead(200);res.write(bytes.slice(0,94));return}
    if(name==='short'){res.writeHead(200);res.write(bytes.slice(0,94));res.end();return}
    if(name==='long'){res.writeHead(200);res.write(bytes);res.end(bytes.slice(0,1));return}
    if(name==='size'){res.writeHead(200,{'Content-Length':625});res.end(bytes);return}
    if(name==='range'){res.writeHead(200,{'Content-Range':'bytes 0-621/622'});res.end(bytes);return}
    if(name==='corrupt'){
      const copy=bytes.slice()
      copy[514]^=1
      res.end(copy);return
    }
    res.writeHead(name==='partial'?206:200,{'Content-Length':bytes.length})
    res.end(bytes)
  })
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  t.after(()=>{server.closeAllConnections();server.close()})
  return { url:'http://127.0.0.1:'+server.address().port+'/', calls }
}

test('a whole object is verified before creating a cloneable Worker descriptor', async t=>{
  const {url,calls}=await wholeServer(t)
  const entry=await fetchVerifiedBlob(url+'ok',{...spec,sha256:sha.toUpperCase(),maxBytes:622})
  const {blob,revision,size,id}=structuredClone(entry)
  assert.equal(revision,'sha256:'+sha)
  assert.equal(blob.size,size)
  assert.equal(id,'tiny')
  const reader=blobSource(id,revision,blob)
  const loader=fresh({maxBytes:0,maxEncodedBytes:256})
  for(let i=0;i<6;i++){
    const image=await loader.load(reader,i)
    assert.deepEqual(image.pixels,d.decode(bytes,i))
  }
  assert.equal((await loader.load(reader,5)).restored,true)
  assert.deepEqual(calls,[{name:'ok',method:'GET',range:undefined,cookie:undefined}])
})

test('whole-file size, manifest, scheme and cancellation are checked before download', async t=>{
  const {url,calls}=await wholeServer(t)
  for(const opts of [{id:''},{size:79},{size:1.5},{maxBytes:621},{size:8388609},{maxBytes:134217729},
    {sha256:null},{sha256:sha+'ab'},{sha256:'h'.repeat(64)},{timeoutMs:-1},{timeoutMs:120001}]){
    await assert.rejects(fetchVerifiedBlob(url,{...spec,...opts}))
  }
  for(const v of ['file:/asset.ktx2','data:text/plain,x','',null,url.replace('://','://user@')]){
    await assert.rejects(fetchVerifiedBlob(v,spec))
  }
  const c=new AbortController();c.abort()
  await assert.rejects(fetchVerifiedBlob(url,{...spec,signal:c.signal}),{name:'AbortError'})
  assert.equal(calls.length,0)
})

test('a rejected HTTP range never silently downloads a whole texture', async t=>{
  const {url,calls}=await wholeServer(t)
  const loader=fresh()
  await assert.rejects(loader.load(httpSource(url+'ok',622,'"stable"'),5),/mismatch/)
  assert.equal(calls.length,1)
  assert.equal(calls[0].range,'bytes=0-79')
  assert.equal(loader.stats().images,0)
  assert.equal(loader.stats().pending,0)
})

test('whole downloads reject changed bytes, partial responses, short or extra streams and redirects',async t=>{
  const {url,calls}=await wholeServer(t)
  for(const [name,rule] of [['corrupt',/digest/],['partial',/invalid whole/],['range',/invalid whole/],
    ['short',/short whole/],['long',/too long/],['size',/invalid whole/],['redirect',TypeError]]){
    await assert.rejects(fetchVerifiedBlob(url+name,spec),rule)
  }
  assert.equal(calls.length,7)
  assert(!calls.some(x=>x.name==='ok'))
})

test('whole downloads time out during headers and body and accept explicit abort',async t=>{
  const {url}=await wholeServer(t)
  for(const name of ['stall','half']){
    await assert.rejects(fetchVerifiedBlob(url+name,{...spec,timeoutMs:70}),{name:'TimeoutError'})
  }
  const c=new AbortController()
  const task=fetchVerifiedBlob(url+'half',{...spec,signal:c.signal})
  await delay(30)
  c.abort()
  await assert.rejects(task,{name:'AbortError'})
  const entry=await fetchVerifiedBlob(url+'ok',spec)
  assert.equal(entry.blob.size,622)
})
