///|
/// During camera motion, request small levels for newly visible surfaces.
/// Use a coarser level until its long edge fits moving_edge. A partial chain
/// may end sooner. max_level_bytes is always a hard limit. Reuse sharper
/// resident levels only in the remaining space, never at the cost of coverage.
/// The desired levels report full demand. At rest, use plan with hysteresis=0
/// to converge independently of the route taken to the final view.
pub fn plan_preview(
  demands : Array[Demand],
  max_bytes~ : Int32,
  moving_edge~ : Int32 = 256,
  max_level_bytes~ : Int32 = 67108864,
) -> Plan raise PlanError {
  guard moving_edge > 0 && moving_edge <= 4096 else { raise InvalidOptions }
  let p = allocate(demands, max_bytes, max_level_bytes, 0, moving_edge)
  let mut spare = max_bytes - p.bytes
  let candidates : Array[Step] = []
  for i, d in demands {
    let level = p.indices[i]
    p.desired[i] = choose(d, 0)
    if d.current >= 0 && level > d.current {
      let n = size(d, d.current)
      let delta = n - size(d, level)
      if n <= max_level_bytes && delta <= spare {
        // Prefer keeping important textures when several residents compete.
        let pixels = d.pixels.min(4096).to_double()
        candidates.push({
          slot: i,
          level: d.current,
          score: d.priority.to_double() * pixels * pixels / delta.to_double(),
        })
      }
    }
  }
  candidates.sort_by(compare_step)
  for step in candidates {
    let i = step.slot
    let delta = size(demands[i], step.level) - size(demands[i], p.indices[i])
    if delta <= spare {
      spare -= delta
      p.indices[i] = step.level
    }
  }
  let mut limited = 0
  let mut changed = 0
  for i, level in p.indices {
    if level > p.desired[i] {
      limited += 1
    }
    if level != demands[i].current {
      changed += 1
    }
  }
  {
    indices: p.indices,
    desired: p.desired,
    bytes: max_bytes - spare,
    skipped: p.skipped,
    limited,
    changed,
  }
}
