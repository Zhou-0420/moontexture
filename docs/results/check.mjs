// Recompute claims from the saved rows. Does not start a benchmark.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

function rows(file) {
  const lines = readFileSync(new URL(file, import.meta.url), 'utf8').trim().split(/\r?\n/)
  const columns = lines.shift().split(',')
  return lines.map(line => {
    const values = line.split(',')
    assert.equal(values.length, columns.length)
    return Object.fromEntries(columns.map((name, j) => {
      const v = values[j]
      return [name, v && Number.isFinite(Number(v)) ? Number(v) : v]
    }))
  })
}

const routes = rows('routes.csv')
function median(tag, field) {
  const data = routes.filter(r => [tag, tag + '2', tag + '3'].includes(r.tag))
  const a = data.map(row => row[field]).sort((x, y) => x - y)
  assert.equal(a.length, 3)
  assert.ok(a.every(Number.isFinite))
  return a[1]
}
const one = (n, places = 2) => Number(n.toFixed(places))
const metric = (a, b, k, places) => [one(median(a, k), places), one(median(b, k), places)]
const route = (k, places) => metric('netA', 'netB', k, places)
assert.deepEqual(route('views'), [36, 36])
assert.deepEqual(route('first'), [4.70, 4.72])
assert.deepEqual(route('seconds'), [85.06, 35.66])
assert.deepEqual(route('requests'), [1986, 500])
assert.deepEqual(route('readMiB'), [257.46, 66.20])
assert.deepEqual(metric('source', 'normal', 'gpuMiB', 0), [2845, 396])
assert.deepEqual(metric('source', 'normal', 'ramMiB', 0), [978, 1086])

const quality = rows('quality.csv')
for (const [mode, opening, mean] of [['capped', 8, 18.32], ['detail', 158, 2.05]]) {
  const list = quality.filter(r => r.mode === mode)
  assert.equal(new Set(list.map(r => r.shot)).size, 12)
  const r = list.find(r => r.shot === 1)
  assert.equal(r.visible, 158)
  assert.equal(r.visible - r.miss, opening)
  assert.equal(one(list.reduce((sum, r) => sum + r.diff, 0) / list.length), mean)
  assert.ok(list.every(r => r.amount <= 128))
  if (mode === 'detail') {
    assert.ok(list.every(r => r.miss === 0))
    assert.equal(one(r.amount, 1), 66.2)
  }
}
const network = rows('networks.csv')
for (const [policy, reads, bytes, cover, end] of [
  ['exact', 543, 11551614, 11.44, 19.17], ['target', 227, 12004834, 4.11, 11.81]
]) {
  const r = network.find(r => r.scene === 'bistro' && r.mbps === 12 && r.policy === policy)
  assert.deepEqual([r.n, r.requests, r.bytes, one(r.cover), one(r.end)], [6, reads, bytes, cover, end])
}
const online = rows('public.csv')
assert.equal(online.length, 25)
assert.equal(online.filter(r => r.success === 1).length, 22)
assert.ok(online.every(r => r.success || r.ms === ''))
console.log('Bistro opening: 8 vs 158 textures covered at 128 MiB.')
console.log('Three laps: ' + route('seconds').join(' vs ') + ' seconds.')
console.log('Dedicated GPU memory: ' + metric('source','normal','gpuMiB',0).join(' vs ') + ' MiB.')
console.log('Process private working set: ' + metric('source','normal','ramMiB',0).join(' vs ') + ' MiB.')
console.log('Verified archived measurements. Public HTTPS batches: 22/25 succeeded.')
