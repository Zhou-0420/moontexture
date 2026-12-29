// MIT · Zhou-0420. Re-run the allocator and upload schedule, without a GPU.
// Nothing here decodes images or measures elapsed time.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as decoder from '../../_build/js/release/build/js/js.js'
import {TextureResidency} from '../../js/residency.mjs'

const MiB = 1048576
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8').trim()
const {textures, views} = JSON.parse(read('bistro.json'))
const descriptors = textures.map((edge,i) => ({
  width:edge, height:edge, levels:1+Math.log2(edge),
  source:{id:String(i).padStart(3,'0'), revision:'trace', size:80}
}))

function rows(name) {
  const [header,...body] = read(name).split(/\r?\n/)
  const keys = header.split(',')
  return body.map(line => {
    const values = line.split(',')
    assert.equal(values.length, keys.length)
    return Object.fromEntries(keys.map((k,i) => [k,k==='policy' ? values[i] : Number(values[i])]))
  })
}

// Both baselines know all visible objects and the precise cost of each level.
// Select the highest feasible common resolution or scale for each camera.
function baseline(list, limit, uniform) {
  const requested = list.map(v => v.pixels)
  const unit = 1 << 20
  function apply(x) {
    let total = 0
    for (const [i,v] of list.entries()) {
      if (!requested[i]) continue
      v.pixels = uniform ? 2 ** x : Math.max(1, Math.ceil(requested[i]*x/unit))
      let edge = v.width
      while (edge/2 >= v.pixels) edge /= 2
      total += 4*edge*edge
    }
    return total
  }
  let lo = 0, hi = uniform ? 12 : unit
  while (lo < hi) {
    const mid = Math.ceil((lo+hi)/2)
    if (apply(mid) <= limit) lo = mid
    else hi = mid-1
  }
  assert.ok(apply(lo) <= limit)
}

assert.equal(textures.length,207)
assert.equal(views.length,12)
assert.ok(textures.every(edge => [16,64,2048].includes(edge)))
const reference = rows('reference.csv')
const transport = rows('transport.csv')
assert.equal(reference.length,96)
assert.equal(transport.length,8)
const buffer = new Uint8Array(16 * MiB)
const policies = ['uniform','scale','plan','standard']
for (const budgetMiB of [32,128]) {
  const maxBytes = budgetMiB * MiB
  for (const policy of policies) {
    const standard = policy === 'standard'
    const simple = policy === 'uniform' || policy === 'scale'
    const live = new Map()
    let resident = 0
    const manager = new TextureResidency(decoder,{
      maxBytes, hysteresis:standard?12:0, standbyBytes:standard?4*MiB:0,
      read: jobs => jobs.map(({entry:e}) => ({
        ...e, width:e.w, height:e.h, pixels:buffer.subarray(0,e.bytes)
      })),
      upload(e,img,prev) {
        assert.equal(live.get(e.id),prev)
        live.set(e.id,e)
        resident += e.bytes - (prev?.bytes ?? 0)
        assert.ok(resident <= maxBytes)
      },
      release(e) {
        assert.equal(live.get(e.id),e)
        live.delete(e.id)
        resident -= e.bytes
      }
    })
    const select = r => r.budgetMiB === budgetMiB && r.policy === policy
    const saved = reference.filter(select)
    assert.equal(saved.length,views.length)
    let uploads = 0
    for (const [i, demands] of views.entries()) {
      const list = descriptors.map(v => ({...v, pixels:0, priority:1}))
      for (const [slot,pixels,priority] of demands) {
        assert.equal(list[slot].pixels,0)
        assert.ok(pixels>0)
        Object.assign(list[slot], {pixels,priority})
      }
      if (simple) baseline(list,maxBytes,policy==='uniform')
      const step = await manager.update(list)
      assert.deepEqual(step.missing,[])
      if (simple) assert.deepEqual(step.limited,[])
      assert.equal(step.bytes,resident)
      for (const [slot] of demands) assert.ok(live.has(list[slot].source.id))
      const r = saved[i]
      assert.deepEqual([i+1, demands.length, step.bytes, step.peak, step.uploaded],
        [r.shot, r.visible, r.bytes, r.peak, r.uploads], [budgetMiB,policy,i+1].join('/'))
      uploads += step.uploaded
    }
    manager.clear()
    assert.equal(resident,0)
    assert.equal(live.size,0)
    const log = transport.filter(select)
    assert.equal(log.length,1)
    const mae = (saved.reduce((n,r) => n+r.fullError,0)/views.length).toFixed(3)
    console.log(budgetMiB,policy,uploads,'uploads | archived:',mae,'MAE,',
      (log[0].bytes/MiB).toFixed(2),'MiB read')
  }
}
console.log('Matched 96 plans with no missing textures or payload overruns.')
