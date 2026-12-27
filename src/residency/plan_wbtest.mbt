///|
fn item(pixels : Int32, current~ : Int32 = -1, priority~ : Int32 = 1) -> Demand {
  { width: 1024, height: 1024, levels: 11, pixels, current, priority, }
}

///|
fn choice(
  pixels : Int32,
  current : Int32,
  band~ : Int32 = 12,
) -> Int32 raise PlanError {
  let p = plan([item(pixels, current~)], max_bytes=4194304, hysteresis=band)
  p.indices[0]
}

///|
test "perspective footprint, zoom and a saturated close view" {
  assert_eq(projected(1.25, 10.0, 800.0), 100)
  assert_eq(projected(1.25, 10.0, 800.0, density=2.0), 200)
  assert_eq(projected(1.0, 3.0, 100.0), 34)
  assert_eq(projected(1.0, 0.01, 800.0), 4096)
  assert_eq(projected(0.0, 1.0, 100.0), 0)
  let bad : Result[Int32, PlanError] = Ok(projected(1.0, 0.0, 600.0)) catch {
    e => Err(e)
  }
  assert_true(bad is Err(InvalidProjection))
}

///|
test "nearest covering mip, a hidden object and jumps in both directions" {
  assert_eq(choice(0, 0), -1)
  assert_eq(choice(1, -1), 10)
  assert_eq(choice(64, -1), 4)
  assert_eq(choice(65, -1), 3)
  assert_eq(choice(128, 0), 3)
  assert_eq(choice(2048, 8), 0)
  assert_eq(choice(2147483647, 8), 0)
}

///|
test "no churn at a boundary, with a deterministic off switch" {
  let mut current = 3
  let mut crossing = 0
  let mut old = 3
  for n in 0..<100 {
    let pixels = if n % 2 == 0 { 134 } else { 122 }
    current = choice(pixels, current)
    let next = choice(pixels, old, band=0)
    if old != next {
      crossing += 1
    }
    old = next
    assert_eq(current, 3)
  }
  assert_eq(crossing, 100)
  assert_eq(choice(144, 3), 2)
  assert_eq(choice(113, 2), 2)
  assert_eq(choice(112, 2), 3)
}

///|
test "rectangular non power of two and partial chains use exact storage" {
  let d : Demand = {
    width: 37,
    height: 9,
    levels: 4,
    pixels: 9,
    current: -1,
    priority: 1,
  }
  let m = plan([d], max_bytes=72)
  assert_eq(m.indices[0], 2)
  assert_eq(m.bytes, 9 * 2 * 4)
  let n = plan([{ ..d, pixels: 1, }], max_bytes=16)
  assert_eq(n.indices[0], 3)
  assert_eq(n.bytes, 4 * 1 * 4)
  let limited = plan([d], max_bytes=71)
  assert_eq(limited.indices[0], 3)
  assert_eq(limited.limited, 1)
  assert_eq(limited.skipped, 0)
}

///|
test "visible minima before upgrades, priorities and clean omission" {
  let a = item(1024)
  let b = item(1024, priority=2)
  let p = plan([a, b], max_bytes=20)
  assert_true(p.indices == [10, 9])
  assert_eq(p.bytes, 20)
  let tiny = plan([a, b], max_bytes=4)
  assert_true(tiny.indices == [-1, 10])
  assert_eq(tiny.skipped, 1)
  let none = plan([a, b], max_bytes=0)
  assert_eq(none.bytes, 0)
  assert_eq(none.skipped, 2)
  assert_eq(none.changed, 0)
}

///|
test "single-level sources never invent a lower-resolution level" {
  let d : Demand = {
    width: 2048,
    height: 2048,
    levels: 1,
    pixels: 12,
    current: -1,
    priority: 1,
  }
  let p = plan([d], max_bytes=16777216)
  assert_eq(p.indices[0], 0)
  assert_eq(p.bytes, 16777216)
  let blocked = plan([d], max_bytes=16777216, max_level_bytes=16777215)
  assert_eq(blocked.skipped, 1)
  let k = plan([item(1024)], max_bytes=4194304, max_level_bytes=1048576)
  assert_eq(k.indices[0], 1)
  assert_eq(k.limited, 1)
}

///|
test "an equally important incumbent wins a constrained upgrade" {
  let p = plan([item(400), item(400, current=9)], max_bytes=20)
  assert_true(p.indices == [10, 9])
  let q = plan([item(400), item(100, current=9)], max_bytes=20)
  assert_true(q.indices == [9, 10])
  let stable = plan([item(0), item(0, current=0)], max_bytes=1024)
  assert_eq(stable.changed, 1)
  assert_eq(stable.skipped, 0)
}

///|
test "reject malformed layout, option and previous level without an invalid shift" {
  let a = item(17)
  for
    d in [
      { ..a, width: 0, },
      { ..a, height: 4097, },
      { ..a, levels: 12, },
      { ..a, current: 11, },
      { ..a, priority: 0, },
      { ..a, pixels: -1, },
      { ..a, levels: 0, },
    ] {
    let err : Result[Plan, PlanError] = Ok(plan([a, d], max_bytes=1)) catch {
      e => Err(e)
    }
    assert_true(err is Err(InvalidDemand(1)))
  }
  let bad : Result[Plan, PlanError] = Ok(plan([a], max_bytes=4, hysteresis=41)) catch {
    e => Err(e)
  }
  assert_true(bad is Err(InvalidOptions))
  let many : Result[Plan, PlanError] = Ok(
    plan(Array::make(4097, a), max_bytes=2147483647),
  ) catch {
    e => Err(e)
  }
  assert_true(many is Err(InvalidOptions))
}

///|
test "sum of unbounded original sizes can exceed Int32 without overflow" {
  let d : Demand = {
    width: 4096,
    height: 4096,
    levels: 1,
    pixels: 100,
    current: -1,
    priority: 1,
  }
  let p = plan(Array::make(110, d), max_bytes=2147483647)
  assert_eq(p.bytes, 31 * 67108864)
  assert_eq(p.skipped, 79)
}

///|
test "mixed demand invariants with tight budgets and steady-state replanning" {
  let mut seed = 11
  for turn in 0..<128 {
    let requests = Array::makei(48, i => {
      seed = (seed * 47 + 71) % 65521
      let p = if i % 13 == 0 { 0 } else { seed % 1425 }
      item(p, current=seed % 12 - 1, priority=1 + seed % 9)
    })
    let budget = turn * 73257 % 7000000
    let z = plan(requests, max_bytes=budget, max_level_bytes=1048576)
    let mut total = 0
    let mut dropped = 0
    let mut count = 0
    for i, v in z.indices {
      assert_true(v >= -1 && v < 11)
      if v >= 0 {
        assert_true(v >= z.desired[i] && requests[i].pixels > 0)
        let n = size(requests[i], v)
        assert_true(n <= 1048576)
        total += n
      } else if requests[i].pixels > 0 {
        dropped += 1
      }
      if requests[i].current != v {
        count += 1
      }
    }
    assert_eq(z.bytes, total)
    assert_true(total <= budget)
    assert_eq(z.skipped, dropped)
    assert_eq(z.changed, count)
    let again = plan(requests, max_bytes=budget, max_level_bytes=1048576)
    assert_true(again.indices == z.indices)
  }
}
