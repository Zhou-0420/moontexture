///|
test "encoded payloads survive pixel eviction without pinning decoded data" {
  let a = asset("a")
  let c = Cache::new(max_bytes=0, max_encoded_bytes=103)
  let mut reads = 0
  fn read(off : UInt64, n : Int32) -> Bytes raise @mt.TextureError {
    reads += 1
    fixture(off, n)
  }
  let img = c.load(a, 0, read)
  assert_eq(reads, 3)
  assert_eq(c.stats().plans, 1)
  assert_eq(c.stats().images, 0)
  assert_eq(c.stats().encoded_levels, 1)
  assert_eq(c.stats().encoded_bytes, 103)
  assert_eq(c.stats().encoded_hits, 0)
  assert_true(c.load(a, 0, read).pixels == img.pixels)
  assert_eq(reads, 3)
  assert_eq(c.stats().encoded_hits, 1)
  assert_eq(c.stats().decodes, 2)
  assert_eq(c.stats().hits, 0)
  c.resize(4096)
  assert_true(c.load(a, 0, read).pixels == img.pixels)
  c.resize_encoded(0)
  assert_eq(c.stats().encoded_bytes, 0)
  assert_eq(c.stats().encoded_evictions, 1)
  assert_true(c.contains(a, 0))
  assert_true(c.load(a, 0, read).pixels == img.pixels)
  assert_eq(reads, 3)
  assert_eq(c.stats().hits, 1)
  c.resize(0)
  assert_eq(c.stats().plans, 0)
}

///|
test "encoded cache enforces both budgets and survives a rejected decode" {
  let c = Cache::new(max_bytes=8, max_encoded_bytes=50)
  let a = asset("a")
  let x = c.load(a, 5, fixture)
  let f = c.find(a).unwrap()
  c.resize(0)
  assert_eq(c.stats().encoded_bytes, 25)
  assert_true(
    (Ok(c.restore(f, 5, max_bytes=3)) catch { e => Err(e) })
    is Err(@mt.Limit(_)),
  )
  assert_eq(c.stats().encoded_hits, 0)
  assert_true((Ok(c.fill(f, 4, b"bad"[:])) catch { e => Err(e) }) is Err(_))
  assert_eq(c.stats().encoded_levels, 1)
  ignore(c.load(a, 0, fixture))
  assert_eq(c.stats().encoded_levels, 1)
  assert_true(c.restore(f, 5).unwrap().pixels == x.pixels)
  ignore(c.load(a, 4, fixture))
  ignore(c.preview(a, 1, fixture))
  ignore(c.load(a, 3, fixture))
  assert_eq(c.stats().encoded_evictions, 1)
  assert_eq(c.stats().encoded_bytes, 50)
  assert_true(c.restore(f, 4) is None)
  assert_true(c.restore(f, 5) is Some(_))
  c.resize_encoded(24)
  assert_eq(c.stats().encoded_levels, 0)
}

///|
test "compressed snapshots respect every revision, size and invalidation" {
  let c = Cache::new(max_encoded_bytes=200)
  let a = asset("a")
  let b = asset("a", revision="2")
  let d = asset("d")
  for s in [a, b, d] {
    ignore(c.load(s, 5, fixture))
  }
  c.resize(0)
  let fa = c.find(a).unwrap()
  let fb = c.find(b).unwrap()
  let fd = c.find(d).unwrap()
  let changed = File::{ ..fa, asset: Asset::{ ..a, size: 900UL, }, }
  assert_true(c.restore(changed, 5) is None)
  assert_eq(c.stats().encoded_bytes, 75)
  c.invalidate("a")
  assert_true(c.restore(fa, 5) is None)
  assert_true(c.restore(fb, 5) is None)
  assert_true(c.restore(fd, 5) is Some(_))
  assert_eq(c.stats().encoded_bytes, 25)
  c.clear()
  assert_eq(c.stats().encoded_bytes, 0)
  assert_eq(c.stats().encoded_levels, 0)
  assert_eq(c.stats().plans, 0)
  assert_true(c.restore(fd, 5) is None)
}

///|
test "short payload reservation and slot limit are bounded" {
  let store = Encoded::new(140000)
  let k = Key::{ asset: asset("tiny"), level: 0, }
  let a = Key::{ asset: asset("one"), level: 0, }
  let b = Key::{ asset: asset("two"), level: 0, }
  let big = Bytes::make(72000, b'\x00')
  store.put(k, sample[:])
  store.put(a, big[:])
  store.put(b, big[:])
  assert_eq(store.used, 72622)
  assert_eq(store.small_bytes, 622)
  assert_true(store.small.contains(k))
  assert_true(store.large.contains(b))
  store.clear()
  for i in 0..<1100 {
    store.put({ asset: asset(i.to_string()), level: 0, }, sample[:1])
  }
  assert_eq(store.used, 1024)
  assert_eq(store.count(), 1024)
  assert_eq(store.small_bytes, 1024)
  assert_eq(store.evictions, 77)
}

///|
test "pixel, plan and encoded budgets change independently over mixed traffic" {
  for policy in [Reuse, Lru] {
    let c = Cache::new(
      max_bytes=24,
      max_images=5,
      max_plans=3,
      max_encoded_bytes=105,
      policy~,
    )
    let mut seed = 732
    let golden : Array[Bytes] = []
    let f = @mt.inspect(sample)
    for i in 0..<6 {
      golden.push(@mt.decode(sample, i).pixels)
    }
    for step in 0..<1500 {
      seed = (seed * 37 + 511) % 65521
      let id = (seed % 5).to_string()
      let a = asset(id, revision=(seed / 7 % 2).to_string())
      if step % 73 == 0 {
        c.resize_encoded(seed % 8 * 48)
      }
      if step % 121 == 0 {
        c.resize(seed % 7 * 12)
      }
      if seed % 29 == 0 {
        c.invalidate(id)
        for k in c.encoded.small.keys() {
          assert_true(k.asset.id != id)
        }
      }
      if seed % 311 == 0 {
        c.clear()
      }
      let i = if seed % 13 == 0 { 0 } else { 3 + seed % 3 }
      let img = c.load(a, i, fixture)
      assert_true(img.pixels == golden[i])
      let second = c.load(a, i, fixture)
      assert_true(second.pixels == golden[i])
      let stats = c.stats()
      let mut count = 0
      let mut bytes = 0
      for k, payload in c.encoded.small {
        let level = f.level(k.level)
        let start = level.offset.to_int()
        assert_true(payload == sample[start:start + level.length].to_owned())
        bytes += payload.length()
        count += 1
      }
      assert_eq(c.encoded.large.length(), 0)
      assert_eq(stats.encoded_bytes, bytes)
      assert_eq(stats.encoded_levels, count)
      assert_true(
        bytes <= stats.encoded_capacity && stats.bytes <= stats.capacity,
      )
      assert_true(stats.plans <= 3 && stats.images <= 5)
      if stats.capacity + stats.encoded_capacity == 0 {
        assert_eq(stats.plans, 0)
      }
    }
    assert_true(c.stats().encoded_hits > 0 && c.stats().encoded_evictions > 0)
  }
}
