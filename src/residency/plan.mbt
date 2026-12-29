///|
/// One entry per unique texture. pixels is the requested long edge in texels,
/// e.g. projected screen extent times a material-specific density. Set it to
/// zero to hide a resource. Merge shared instances before calling plan.
#derive(@json.FromJson)
pub(all) struct Demand {
  width : Int32
  height : Int32
  levels : Int32
  pixels : Int32
  current : Int32
  priority : Int32
}

///|
/// Level 0 is full resolution. -1 means omit or release. The returned arrays
/// are in original input order. bytes excludes old in-flight graphics commands.
#derive(@json.ToJson)
pub struct Plan {
  indices : Array[Int32]
  desired : Array[Int32]
  bytes : Int32
  skipped : Int32
  limited : Int32
  changed : Int32
}

///|
pub(all) suberror PlanError {
  InvalidOptions
  InvalidDemand(Int32)
  InvalidProjection
}

///|
/// For a perspective camera: extent and depth in the same units, focal length
/// in pixels (half viewport height divided by tan of half the vertical FOV).
/// Cull objects outside the frustum separately. Saturate at 4096 texels.
pub fn projected(
  extent : Double,
  depth : Double,
  focal : Double,
  density~ : Double = 1.0,
) -> Int32 raise PlanError {
  guard extent.is_finite() &&
    depth.is_finite() &&
    focal.is_finite() &&
    density.is_finite() &&
    extent >= 0.0 &&
    depth > 0.0 &&
    focal > 0.0 &&
    density > 0.0 else {
    raise InvalidProjection
  }
  if extent == 0.0 {
    return 0
  }
  let p = extent / depth * focal * density
  if p >= 4096.0 {
    return 4096
  }
  p.ceil().to_int().max(1)
}

///|
priv struct Step {
  slot : Int32
  level : Int32
  score : Double
}

///|
fn compare_step(a : Step, b : Step) -> Int32 {
  match b.score.compare(a.score) {
    0 =>
      match a.slot.compare(b.slot) {
        0 => b.level.compare(a.level)
        other => other
      }
    n => n
  }
}

///|
fn edge(d : Demand, level : Int32) -> Int32 {
  (d.width.max(d.height) >> level).max(1)
}

///|
fn size(d : Demand, level : Int32) -> Int32 {
  (d.width >> level).max(1) * (d.height >> level).max(1) * 4
}

///|
/// Choose the smallest available level that covers the request. Apply
/// hysteresis on either side of a one-level transition, never to a hidden item.
fn choose(d : Demand, hysteresis : Int32) -> Int32 {
  if d.pixels == 0 {
    return -1
  }
  let mut level = 0
  let target = d.pixels.min(4096)
  while level + 1 < d.levels && edge(d, level + 1) >= target {
    level += 1
  }
  if d.current >= 0 && hysteresis > 0 {
    if level == d.current - 1 &&
      target * 100 <= edge(d, d.current) * (100 + hysteresis) {
      return d.current
    }
    if level == d.current + 1 &&
      target * 100 > edge(d, level) * (100 - hysteresis) {
      return d.current
    }
  }
  level
}

///|
/// Allocate visible minima first, then spend spare bytes on successively
/// finer levels. Scores are deterministic, and decrease along each mip chain.
/// max_level_bytes bounds one decode/upload, not the sum of a frame's traffic.
/// max_bytes bounds the final resident RGBA8 payload (one level per texture).
pub fn plan(
  demands : Array[Demand],
  max_bytes~ : Int32,
  max_level_bytes~ : Int32 = 67108864,
  hysteresis~ : Int32 = 12,
) -> Plan raise PlanError {
  allocate(demands, max_bytes, max_level_bytes, hysteresis, 0)
}

///|
fn allocate(
  demands : Array[Demand],
  max_bytes : Int32,
  max_level_bytes : Int32,
  hysteresis : Int32,
  moving_edge : Int32,
) -> Plan raise PlanError {
  let count = demands.length()
  guard count <= 4096 &&
    max_bytes >= 0 &&
    max_level_bytes > 0 &&
    hysteresis >= 0 &&
    hysteresis <= 40 else {
    raise InvalidOptions
  }
  let indices = Array::make(count, -1)
  let desired = Array::make(count, -1)
  let minima : Array[Step] = []
  let steps : Array[Step] = []
  let mut available = max_bytes
  let mut fits = true
  let mut direct_changes = 0
  for slot, d in demands {
    guard d.width > 0 &&
      d.width <= 4096 &&
      d.height > 0 &&
      d.height <= 4096 &&
      d.levels >= 1 &&
      d.levels <= 13 &&
      d.width.max(d.height) >> (d.levels - 1) > 0 &&
      d.current >= -1 &&
      d.current < d.levels &&
      d.pixels >= 0 &&
      d.priority >= 1 &&
      d.priority <= 255 else {
      raise InvalidDemand(slot)
    }
    let mut target = choose(d, hysteresis)
    if moving_edge > 0 && target >= 0 {
      while target + 1 < d.levels && edge(d, target) > moving_edge {
        target += 1
      }
    }
    desired[slot] = target
    if target != d.current {
      direct_changes += 1
    }
    if target >= 0 {
      let n = size(d, target)
      if n > available || n > max_level_bytes {
        fits = false
      } else {
        available -= n
      }
    }
  }
  // Common case: the requested choices already fit. Skip every sort and
  // candidate allocation, including for an all-hidden view.
  if fits {
    return {
      indices: desired.copy(),
      desired,
      bytes: max_bytes - available,
      skipped: 0,
      limited: 0,
      changed: direct_changes,
    }
  }
  for slot, d in demands {
    let target = desired[slot]
    if target < 0 {
      continue
    }
    let last = d.levels - 1
    if size(d, last) > max_level_bytes {
      continue
    }
    let p = d.pixels.min(4096).to_double()
    let score = d.priority.to_double() * p * p
    minima.push({ slot, level: last, score, })
    for level in target..<last {
      let bytes = size(d, level)
      if bytes > max_level_bytes {
        continue
      }
      let keep = if d.current >= 0 && d.current <= level {
        100 + hysteresis
      } else {
        100
      }
      steps.push({
        slot,
        level,
        score: score * keep.to_double() / bytes.to_double(),
      })
    }
  }
  minima.sort_by(compare_step)
  steps.sort_by(compare_step)
  let mut left = max_bytes
  for m in minima {
    let n = size(demands[m.slot], m.level)
    if n <= left {
      indices[m.slot] = m.level
      left -= n
    }
  }
  for step in steps {
    let i = step.slot
    if indices[i] != step.level + 1 {
      continue
    }
    let d = demands[i]
    let cost = size(d, step.level) - size(d, step.level + 1)
    if cost <= left {
      indices[i] = step.level
      left -= cost
    }
  }
  let mut skipped = 0
  let mut limited = 0
  let mut changed = 0
  for i, level in indices {
    if desired[i] >= 0 {
      if level < 0 {
        skipped += 1
      } else if level > desired[i] {
        limited += 1
      }
    }
    if demands[i].current != level {
      changed += 1
    }
  }
  { indices, desired, bytes: max_bytes - left, skipped, limited, changed, }
}
