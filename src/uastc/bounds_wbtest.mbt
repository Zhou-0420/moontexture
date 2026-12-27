///|
test "invalid tile geometry" {
  assert_true(
    (Ok(decode(b"", 0, 1)) catch { e => Err(e) }) is Err(Dimensions(0, 1)),
  )
  assert_true(
    (Ok(decode(b"", 1, 4097)) catch { e => Err(e) }) is Err(Dimensions(1, 4097)),
  )
}

///|
test "exact byte count for partial tiles" {
  assert_true(
    (Ok(decode(b"abc", 5, 5)) catch { e => Err(e) }) is Err(ByteCount(64, 3)),
  )
  assert_true(unpack(b"", 4, 4).is_empty())
}

///|
test "column and row of bad tile are preserved" {
  let solid = b"\x17\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00"
  let bad = b"\x45\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00"
  let bytes = solid + solid + solid + bad
  assert_true(
    (Ok(decode(bytes, 8, 8)) catch { e => Err(e) }) is Err(InvalidBlock(1, 1)),
  )
  assert_true(
    (Ok(decode(bytes, 5, 6)) catch { e => Err(e) }) is Err(InvalidBlock(1, 1)),
  )
}

///|
test "edge path and full-tile path agree on the same solid block" {
  let raw = b"\x17\x3c\x92\x5e\x15\x7d\x70\x4a\x0e\x58\xd1\xbe\x61\x12\x6a\xee"
  let all = decode(raw, 4, 4)
  for w in 1..<5 {
    for h in 1..<5 {
      let image = decode(raw, w, h)
      assert_eq(image.length(), w * h * 4)
      for i in 0..<(w * h) {
        assert_true(image[i * 4:i * 4 + 4] == all[0:4])
      }
    }
  }
}
