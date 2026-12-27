///|
test "invalid alphabets, oversubscribed and incomplete codes" {
  let alphabets : Array[FixedArray[Int32]] = [
    [0, 0, 0],
    [1, 1, 1],
    [2, 3, 0],
    [17, 1, 1],
  ]
  for a in alphabets {
    assert_true((Ok(make_code(a)) catch { e => Err(e) }) is Err(Bad(_)))
  }
}

///|
test "an absent bit cannot be silently decoded as zero" {
  let code = make_code([1, 1])
  let b = b"\x01"
  let r = reader(b[:])
  assert_eq(r.sym(code), 1)
  assert_eq(r.read(7), 0)
  assert_true((Ok(r.sym(code)) catch { e => Err(e) }) is Err(Bad(_)))
}

///|
test "oversized run and impossible history stream" {
  let b = b"\xff\xff\xff\xff"
  assert_true((Ok(reader(b[:]).run(7)) catch { e => Err(e) }) is Err(Bad(_)))
  assert_true(
    (Ok(patterns(reader(b[:]), 1)) catch { e => Err(e) }) is Err(Unsupported(_)),
  )
}
