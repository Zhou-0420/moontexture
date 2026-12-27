///|
test "prefetch includes an exact fit and keeps metadata on a long gap" {
  let t = inspect(sample)
  assert_eq(t.prefetch_size(0), 622)
  assert_eq(t.prefetch_size(0, max_bytes=621), 328)
  assert_eq(t.prefetch_size(0, max_extra=190), 328)
  assert_eq(t.prefetch_size(0, max_extra=191), 622)
  assert_eq(t.prefetch_size(5, max_bytes=353, max_extra=0), 353)
  assert_eq(t.prefetch_size(5, max_bytes=352), 328)
  assert_eq(t.prefetch_size(5, max_bytes=80), 80)
}

///|
test "prefetch validates the mip and both independent budgets" {
  let t = inspect(sample)
  assert_true(
    (Ok(t.prefetch_size(6)) catch { e => Err(e) }) is Err(InvalidLevel(6)),
  )
  for cap in [79, 65537] {
    assert_true(
      (Ok(t.prefetch_size(1, max_bytes=cap)) catch { e => Err(e) })
      is Err(Limit(_)),
    )
  }
  for gap in [-1, 65537] {
    assert_true(
      (Ok(t.prefetch_size(2, max_extra=gap)) catch { e => Err(e) })
      is Err(Limit(_)),
    )
  }
}
