// MIT · Zhou-0420. Optional event-driven adapter for TextureResidency.
// Send the complete visible set on each camera change. One owner per manager.
const bounded = (v, min, max) => {
  if (!Number.isSafeInteger(v) || v < min || v > max) throw RangeError('invalid camera options')
  return v
}
const stop = () => new DOMException('camera update superseded','AbortError')
// One in-flight preview can finish while demands change for the same
// immutable textures. Never wait on another revision or cancellation domain.
function sameInventory(a,b) {
  return a.length===b.length && a.every((v,i)=>{
    const w=b[i], s=v.source, t=w.source
    return v.width===w.width && v.height===w.height && v.levels===w.levels &&
      s.id===t.id && (s.revision??s.etag)===(t.revision??t.etag) &&
      (s.size??s.blob?.size)===(t.size??t.blob?.size)
  })
}

export class CameraStream {
  #manager
  #idle
  #edge
  #reduced
  #slow
  #last = -Infinity
  #active
  #flight
  #closed = false
  #pressure = 0
  #now
  constructor(manager, { settleMs = 180, movingEdge = 256, reducedEdge = Math.min(128,movingEdge),
    slowMs = 120, now = () => performance.now() } = {}) {
    if (![manager?.update,manager?.clear,manager?.cancel,now].every(f => typeof f === 'function'))
      throw TypeError('expected a residency manager and a clock')
    this.#manager = manager
    this.#idle = bounded(settleMs,1,60000)
    this.#edge = bounded(movingEdge,1,4096)
    this.#reduced = bounded(reducedEdge,1,this.#edge)
    this.#slow = bounded(slowMs,1,60000)
    this.#now = now
  }
  get movingEdge() { return this.#pressure ? this.#reduced : this.#edge }
  get pending() { return !!this.#active }
  #finish(job,error,result) {
    if (this.#active !== job) return
    this.#active = undefined
    clearTimeout(job.timer)
    job.signal?.removeEventListener('abort',job.abort)
    if (error !== undefined) job.reject(error)
    else job.resolve(result)
  }
  cancel() {
    this.#last = -Infinity
    const job = this.#active
    if (job) {
      this.#flight = undefined
      this.#manager.cancel()
      this.#finish(job,stop())
    }
  }
  close() {
    if (this.#closed) return
    this.cancel()
    this.#manager.clear()
    this.#closed = true
  }
  // Reuse a pending request for the same logical view. Camera positions that
  // produce identical demands need no new work or extension of the quiet time.
  update(views, { motion = 'auto', signal, onPreview } = {}) {
    try {
      if (this.#closed) throw Error('camera stream is closed')
      if (!['auto','moving','still'].includes(motion)) throw RangeError('invalid motion')
      if (signal !== undefined && (!signal || typeof signal.addEventListener !== 'function' ||
        typeof signal.removeEventListener !== 'function')) throw TypeError('invalid abort signal')
      if (signal?.aborted) throw signal.reason
      if (onPreview !== undefined && typeof onPreview !== 'function') throw TypeError('invalid onPreview')
      if (!Array.isArray(views) || views.length > 65536) throw RangeError('invalid view list')
      // Capture geometry immediately. Source descriptors must stay immutable.
      const snapshot = views.map(({source,width,height,levels,pixels,priority}) =>
        ({source,width,height,levels,pixels,priority}))
      const key = JSON.stringify(snapshot.map(v=>[v.source.id,v.source.revision ?? v.source.etag,
        v.source.size ?? v.source.blob?.size,v.width,v.height,v.levels,v.pixels,v.priority]))
      const old = this.#active
      if (old && old.key === key && old.motion === motion && old.signal === signal &&
          old.onPreview === onPreview) return old.promise
      const start = this.#now()
      const moving = motion === 'moving' || (motion === 'auto' && start-this.#last < this.#idle)
      if (old) this.#finish(old,stop())
      this.#last = start
      const job = {key,motion,signal,onPreview,start,views:snapshot}
      job.promise = new Promise((resolve,reject) => Object.assign(job,{resolve,reject}))
      job.abort = () => {
        if (this.#active !== job) return
        this.#flight = undefined
        this.#manager.cancel()
        this.#last = -Infinity
        this.#finish(job,signal.reason ?? stop())
      }
      this.#active = job
      signal?.addEventListener('abort',job.abort,{once:true})
      const flight = this.#flight
      if (moving && flight?.edge && flight.job.signal===signal &&
          sameInventory(flight.job.views,snapshot)) {
        job.waiting = true
      } else this.#load(job,moving ? this.movingEdge : 0)
      return job.promise
    } catch (error) { return Promise.reject(error) }
  }
  async #load(job,edge) {
    if (this.#active !== job) return
    const request = {job,edge}
    this.#flight = request
    try {
      const start = this.#now()
      const step = await this.#manager.update(job.views,{movingEdge:edge,signal:job.signal})
      if (this.#flight !== request) return
      const elapsed = this.#now()-start
      // End-to-end work, including decode and upload. This is not a bandwidth estimate.
      // Require two fast, nonempty uploads to recover from one slow one.
      if (step.uploaded > 0) {
        if (elapsed >= this.#slow) this.#pressure = 2
        else if (elapsed < this.#slow/2 && this.#pressure) this.#pressure--
      }
      if (this.#active !== job) return
      if (!edge) {
        this.#finish(job,undefined,{ preview:job.preview, final:step })
        return
      }
      job.preview = { edge, elapsed, result:step }
      job.onPreview?.(job.preview)
      if (this.#active !== job) return
      const remaining = this.#idle - (this.#now()-job.start)
      if (remaining <= 0) this.#load(job,0)
      else job.timer = setTimeout(()=>this.#load(job,0),Math.ceil(remaining))
    } catch (error) {
      if (this.#active !== job) return
      this.#manager.cancel()
      this.#last = -Infinity
      this.#finish(job,error ?? Error('camera update failed'))
    } finally {
      if (this.#flight === request) {
        this.#flight = undefined
        const last = this.#active
        if (last?.waiting) {
          last.waiting = false
          this.#load(last,this.#now()-last.start >= this.#idle ? 0 : this.movingEdge)
        }
      }
    }
  }
}
