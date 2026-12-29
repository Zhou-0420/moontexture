// MIT · Zhou-0420. Measure upload work, including the cost of catching up.
// Each view finishes before the next one begins. No network, pixels or timing.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import * as decoder from '../../_build/js/release/build/js/js.js'
import {TextureResidency} from '../../js/residency.mjs'

const {textures,views} = JSON.parse(readFileSync(new URL('bistro.json',import.meta.url)))
function csv(name) {
  const [header,...lines] = readFileSync(new URL(name,import.meta.url),'utf8').trim().split(/\r?\n/)
  const fields = header.split(',')
  return lines.map(line=>{
    const vals = line.split(',')
    assert.equal(vals.length,fields.length)
    return Object.fromEntries(fields.map((k,i)=>[k,k==='policy'?vals[i]:Number(vals[i])]))
  })
}
const recorded = csv('stops.csv')
const slow = csv('streaming.csv')
assert.equal(recorded.length,72)
assert.equal(slow.length,6)
const MiB = 1048576
const scratch = new Uint8Array(16 * MiB)
const trace = views.map(demands => {
  const list = textures.map((width,i) => ({
    source:{id:String(i).padStart(3,'0'),revision:'motion',size:80},
    width, height:width, levels:Math.log2(width)+1, pixels:0, priority:1
  }))
  for (const [i,pixels,priority] of demands) Object.assign(list[i],{pixels,priority})
  return list
})

async function visit(order, budget, movingEdge, every) {
  let bytes = 0, settle = 0, limited = 0, shown = 0
  const stops = [], transfers = []
  const manager = new TextureResidency(decoder,{
    maxBytes:budget*MiB, standbyBytes:4*MiB,
    read:jobs=>jobs.map(({entry:e})=>({
      ...e, width:e.w, height:e.h, pixels:scratch.subarray(0,e.bytes)
    })),
    upload(){}, release(){}
  })
  for (const [step,shot] of order.entries()) {
    const list = trace[shot]
    const stop = (step+1)%every===0 || step+1===order.length
    const m = await manager.update(list,{movingEdge})
    assert.equal(m.missing.length,0)
    assert.ok(m.peak<=budget*MiB)
    bytes += m.uploadBytes
    limited += m.limited.length
    shown += views[shot].length
    const pair = [m.uploadBytes,0]
    transfers.push(pair)
    if (stop) {
      const final = await manager.update(list,{movingEdge:0})
      assert.equal(final.missing.length,0)
      assert.ok(final.peak<=budget*MiB)
      settle += final.uploadBytes
      pair[1] = final.uploadBytes
      stops.push(list.filter(v=>v.pixels).map(v=>manager.get(v.source.id).index))
    }
  }
  manager.clear()
  return {stops, transfers, bytes, settle, total:bytes+settle, limited, shown}
}

const fmt = bytes => (bytes/MiB).toFixed(2)
for (const budget of [32,128]) {
  for (const [route,order,every] of [
    ['forward',trace.map((_,i)=>i),4],
    ['reverse',trace.map((_,i)=>11-i),3],
    ['stop at every view',trace.map((_,i)=>i),1]
  ]) {
    const full = await visit(order,budget,0,every)
    const moving = await visit(order,budget,256,every)
    assert.deepEqual(moving.stops,full.stops)
    assert.equal(full.settle,0)
    if (route !== 'reverse') {
      const find = policy => recorded.filter(r=>r.budgetMiB===budget && r.policy===policy)
      const direct = find('full'), preview = find(every===1?'every':'motion')
      for (const [i,shot] of order.entries()) {
        const a = direct[i], b = preview[i]
        assert.deepEqual([a.shot,b.shot,a.missing,b.missing],[shot+1,shot+1,0,0])
        assert.deepEqual(full.transfers[i],[a.uploadsBytes,a.refinementBytes])
        assert.deepEqual(moving.transfers[i],[b.uploadsBytes,b.refinementBytes])
        if ((i+1)%every===0) assert.equal(a.afterError,b.afterError)
      }
    }
    console.log(budget,route,'| full',fmt(full.total),'MiB | motion',fmt(moving.bytes),
      '+ settle',fmt(moving.settle),'=',fmt(moving.total),'MiB | below demand before settle:',
      full.limited,'vs',moving.limited,'of',moving.shown)
  }
}

for (const policy of ['replace','queued']) {
  const runs = slow.filter(r=>r.policy===policy)
  assert.equal(runs.length,3)
  assert.ok(runs.every(r=>r.peakBytes<=32*MiB && r.visibleReady<=r.visibleTotal))
  const median = f => runs.map(f).sort((a,b)=>a-b)[1]
  console.log('Archived',policy,median(r=>r.firstUploadMs),'ms to first upload,',
    (100*median(r=>r.visibleReady/r.visibleTotal)).toFixed(1)+'% ready,',
    fmt(median(r=>r.responseBytes)),'MiB served')
}
