///|
test "preview limits only new work, then a settled camera restores full demand" {
  let ds = [item(700, current=1), item(640), item(0, current=3)]
  let m = plan_preview(ds, max_bytes=2 * 1048576, moving_edge=150)
  assert_true(m.indices == [1, 3, -1])
  assert_true(m.desired == [0, 0, -1])
  assert_eq(m.bytes, 1048576 + 65536)
  assert_eq(m.changed, 2)
  assert_eq(m.limited, 2)
  let arrived = plan(
    [{ ..ds[0], current: 1, }, { ..ds[1], current: 3, }],
    max_bytes=8 * 1048576,
    hysteresis=0,
  )
  assert_true(arrived.indices == [0, 0])
  assert_eq(arrived.limited, 0)
}

///|
test "sharper residents never prevent coverage and may compete for slack" {
  let ds = [item(700, current=1), item(700, current=1, priority=2), item(700)]
  let m = plan_preview(ds, max_bytes=1048576 + 65536 * 2, moving_edge=128)
  assert_true(m.indices == [3, 1, 3])
  assert_eq(m.changed, 2)
  let tight = plan_preview(ds, max_bytes=12, moving_edge=128)
  assert_true(tight.indices == [10, 10, 10])
  assert_eq(tight.bytes, 12)
  let none = plan_preview(ds, max_bytes=0, moving_edge=128)
  assert_eq(none.skipped, 3)
  assert_eq(none.limited, 0)
  assert_eq(none.changed, 2)
}

///|
test "preview respects hard caps and never invents a missing small level" {
  let one = { ..item(37), levels: 1, current: 0, }
  let odd = { ..item(480), width: 511, height: 271, levels: 9, }
  let p = plan_preview([one, odd], max_bytes=6000000, moving_edge=90)
  assert_true(p.indices == [0, 3])
  assert_eq(p.bytes, 4194304 + 63 * 33 * 4)
  let q = plan_preview([one, odd], max_bytes=6000000, max_level_bytes=65536)
  assert_true(q.indices == [-1, 2])
  assert_eq(q.skipped, 1)
  assert_eq(q.limited, 1)
  for n in [-1, 0, 4097] {
    let err : Result[Plan, PlanError] = Ok(
      plan_preview([one], max_bytes=3000000, moving_edge=n),
    ) catch {
      e => Err(e)
    }
    assert_true(err is Err(InvalidOptions))
  }
  let invalid : Result[Plan, PlanError] = Ok(
    plan_preview([{ ..odd, current: 9, }], max_bytes=400),
  ) catch {
    e => Err(e)
  }
  assert_true(invalid is Err(InvalidDemand(0)))
}

///|
test "mixed camera previews stay in budget, replan stably and leave no history bias at rest" {
  let mut seed = 23
  for t in 1..<129 {
    let ds = Array::makei(48, i => {
      seed = (seed * 47 + 71) % 65521
      item(
        if i % 11 == 0 {
          0
        } else {
          seed % 1567
        },
        current=seed % 12 - 1,
        priority=1 + seed % 9,
      )
    })
    let cap = 1 << (t % 10)
    let budget = t * 135791 % 7000000
    let p = plan_preview(
      ds,
      max_bytes=budget,
      max_level_bytes=1048576,
      moving_edge=cap,
    )
    let mut bytes = 0
    let mut changed = 0
    let mut limited = 0
    let mut skipped = 0
    let next = Array::makei(48, i => {
      let d = ds[i]
      let k = p.indices[i]
      if k != d.current {
        changed += 1
      }
      if k >= 0 {
        assert_true(d.pixels > 0 && k < 11)
        assert_true(k == d.current || edge(d, k) <= cap)
        assert_true(size(d, k) <= 1048576)
        if k > p.desired[i] {
          limited += 1
        }
        bytes += size(d, k)
      } else if d.pixels > 0 {
        skipped += 1
      }
      { ..d, current: k, }
    })
    assert_eq(changed, p.changed)
    assert_eq(limited, p.limited)
    assert_eq(skipped, p.skipped)
    assert_eq(p.bytes, bytes)
    assert_true(bytes <= budget)
    let again = plan_preview(
      next,
      max_bytes=budget,
      moving_edge=cap,
      max_level_bytes=1048576,
    )
    assert_true(again.indices == p.indices)
    assert_eq(again.changed, 0)
    let a = plan(ds, max_bytes=budget, hysteresis=0)
    let b = plan(next, max_bytes=budget, hysteresis=0)
    assert_true(a.indices == b.indices && a.desired == p.desired)
  }
}
