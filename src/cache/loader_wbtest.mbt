///|
/// Rib_N.ktx2 from CarConcept. See THIRD_PARTY_NOTICES.md.
let sample : Bytes = b"\xab\x4b\x54\x58\x20\x32\x30\xbb\x0d\x0a\x1a\x0a\x00\x00\x00\x00\x01\x00\x00\x00\x20\x00\x00\x00\x20\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x01\x00\x00\x00\x06\x00\x00\x00\x02\x00\x00\x00\xe0\x00\x00\x00\x2c\x00\x00\x00\x0c\x01\x00\x00\x3c\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x07\x02\x00\x00\x00\x00\x00\x00\x67\x00\x00\x00\x00\x00\x00\x00\x00\x04\x00\x00\x00\x00\x00\x00\xc5\x01\x00\x00\x00\x00\x00\x00\x42\x00\x00\x00\x00\x00\x00\x00\x00\x01\x00\x00\x00\x00\x00\x00\x93\x01\x00\x00\x00\x00\x00\x00\x32\x00\x00\x00\x00\x00\x00\x00\x40\x00\x00\x00\x00\x00\x00\x00\x7a\x01\x00\x00\x00\x00\x00\x00\x19\x00\x00\x00\x00\x00\x00\x00\x10\x00\x00\x00\x00\x00\x00\x00\x61\x01\x00\x00\x00\x00\x00\x00\x19\x00\x00\x00\x00\x00\x00\x00\x10\x00\x00\x00\x00\x00\x00\x00\x48\x01\x00\x00\x00\x00\x00\x00\x19\x00\x00\x00\x00\x00\x00\x00\x10\x00\x00\x00\x00\x00\x00\x00\x2c\x00\x00\x00\x00\x00\x00\x00\x02\x00\x28\x00\xa6\x01\x01\x00\x03\x03\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x7f\x00\x00\x00\x00\x00\x00\x00\x00\x00\xff\xff\xff\xff\x37\x00\x00\x00\x4b\x54\x58\x77\x72\x69\x74\x65\x72\x00\x52\x61\x70\x69\x64\x50\x69\x70\x65\x6c\x69\x6e\x65\x20\x33\x44\x20\x50\x72\x6f\x63\x65\x73\x73\x6f\x72\x20\x2f\x20\x6c\x69\x62\x6b\x74\x78\x20\x76\x34\x2e\x30\x2e\x30\x7e\x35\x00\x00\x28\xb5\x2f\xfd\x20\x10\x81\x00\x00\x17\x50\x50\xff\xbf\x66\x6c\x03\x00\x00\x00\x00\x00\x00\x00\x00\x28\xb5\x2f\xfd\x20\x10\x81\x00\x00\xf5\x47\x09\x10\x10\x92\x2e\x5f\x1f\xf0\xff\xff\x0f\x00\x00\x00\x28\xb5\x2f\xfd\x20\x10\x81\x00\x00\x9b\x23\x1b\x7f\xf2\x7f\xc4\x23\x48\x44\xbb\xbb\xbb\xbb\xdd\xdd\x28\xb5\x2f\xfd\x20\x40\x4d\x01\x00\x04\x02\x9b\x03\x5b\x2c\xf6\x7f\xfd\x25\x00\x00\xbb\xbb\xff\xff\xff\xff\xe1\x49\x1a\xe1\xff\x7f\x35\x48\x12\x11\x11\x11\x44\x44\xee\xee\x02\x00\x00\xb2\x0c\x32\x97\x28\xb5\x2f\xfd\x60\x00\x00\xc5\x01\x00\x94\x02\x93\x1a\xab\x31\x1e\xfe\xec\xdf\x97\xff\xcd\x56\xab\x7f\x00\x00\x17\x10\xf0\xff\x9f\x3c\xe7\x01\x00\x9b\x11\x14\xbf\xf6\xff\x87\xa1\x00\x00\x55\x55\xff\xff\x66\x66\x04\x00\x02\xd1\x36\x90\x00\xce\x3d\x9a\x68\x2e\x01\x28\xb5\x2f\xfd\x60\x00\x03\xed\x02\x00\x84\x04\x9b\xb4\x14\x7f\xf3\xff\x2f\x21\x01\x00\x77\x77\xbb\xbb\xaa\xaa\xf1\x41\x82\xe2\xff\xd3\xbf\x08\x12\x11\x88\x88\xee\xee\xff\xff\x17\x10\xf0\xff\x9f\x3c\xe7\x01\x00\xeb\x83\x0c\x08\x08\x88\xf6\x7f\x0f\x80\x24\xd9\xb6\xff\x07\x9b\xc3\x9f\x12\xfd\xbf\xfb\xe1\x5c\x55\x33\x33\x66\x66\xcc\xcc\x06\x00\x1a\x48\x17\x07\xd2\x6a\x07\x6a\xe1\x5c\xa9\x81\x14\x68\x93\x4e\x30"

///|
fn fixture(off : UInt64, n : Int32) -> Bytes raise @mt.TextureError {
  guard off <= sample.length().to_uint64() &&
    n >= 0 &&
    n <= sample.length() - off.to_int() else {
    raise @mt.ByteCount(n, 0)
  }
  sample[off.to_int():off.to_int() + n].to_owned()
}

///|
fn asset(id : String, revision~ : String = "1") -> Asset {
  { id, revision, size: sample.length().to_uint64(), }
}

///|
test "header, index and selected level only, then no reads" {
  let c = Cache::new()
  let a = asset("a")
  let mut reads = 0
  let mut traffic = 0
  fn read(off : UInt64, n : Int32) -> Bytes raise @mt.TextureError {
    reads += 1
    traffic += n
    fixture(off, n)
  }
  assert_true(c.load(a, 5, read).pixels == b"\x80\x82\xfa\xff")
  assert_eq(reads, 3)
  assert_eq(traffic, 328 + 25)
  assert_eq(c.preview(a, 1, read).width, 1)
  assert_eq(c.load(a, 5, read).height, 1)
  assert_eq(reads, 3)
  assert_eq(c.stats().hits, 2)
  assert_eq(c.stats().decodes, 1)
  assert_eq(c.stats().bytes, 4)
  assert_eq(c.preview(a, 2, read).width, 2)
  assert_eq(reads, 4)
  assert_eq(c.stats().bytes, 20)
}

///|
test "hot and cold levels respect the request budget before reading payload" {
  let c = Cache::new()
  let a = asset("a")
  let mut reads = 0
  fn read(off : UInt64, n : Int32) -> Bytes raise @mt.TextureError {
    reads += 1
    fixture(off, n)
  }
  assert_true(
    (Ok(c.load(a, 0, read, max_bytes=4095)) catch { e => Err(e) })
    is Err(@mt.Limit(_)),
  )
  assert_eq(reads, 2)
  assert_eq(c.load(a, 5, read, max_bytes=4).width, 1)
  assert_true(
    (Ok(c.load(a, 5, read, max_bytes=3)) catch { e => Err(e) })
    is Err(@mt.Limit(_)),
  )
  assert_eq(reads, 3)
  assert_eq(c.stats().hits, 0)
  assert_eq(c.stats().images, 1)
}

///|
test "explicit LRU touch recency survives metadata eviction, oversized mips bypass without flushing" {
  let c = Cache::new(max_bytes=8, max_plans=1, policy=Lru)
  let a = asset("a")
  let b = asset("b")
  let d = asset("d")
  ignore(c.load(a, 5, fixture))
  ignore(c.load(b, 5, fixture))
  assert_true(c.find(a) is None)
  assert_true(c.load(a, 5, (_, _) => b"").pixels == b"\x80\x82\xfa\xff")
  ignore(c.load(d, 5, fixture))
  assert_false(c.contains(b, 5))
  assert_true(c.contains(a, 5))
  ignore(c.load(b, 0, fixture))
  assert_eq(c.stats().bypasses, 1)
  assert_eq(c.stats().evictions, 1)
  assert_eq(c.stats().plans, 1)
  assert_eq(c.stats().bytes, 8)
  c.resize(4)
  assert_false(c.contains(a, 5))
  assert_true(c.contains(d, 5))
  c.resize(0)
  ignore(c.load(b, 0, fixture))
  assert_eq(c.stats().plans, 0)
  assert_eq(c.stats().bytes, 0)
  assert_eq(c.stats().evictions, 3)
}

///|
test "versions, file size, logical keys and level indices stay separate" {
  let c = Cache::new()
  let a = asset("a")
  let newer = asset("a", revision="2")
  let b = asset("b")
  ignore(c.load(a, 5, fixture))
  assert_false(c.contains(newer, 5))
  assert_false(c.contains({ ..a, size: 623UL, }, 5))
  assert_false(c.contains(a, 4))
  ignore(c.load(newer, 5, fixture))
  ignore(c.load(b, 5, fixture))
  c.invalidate("a")
  assert_false(c.contains(a, 5))
  assert_false(c.contains(newer, 5))
  assert_true(c.contains(b, 5))
  assert_eq(c.stats().plans, 1)
  assert_eq(c.stats().bytes, 4)
  c.clear()
  assert_eq(c.stats().bytes, 0)
  assert_eq(c.stats().plans, 0)
  assert_eq(c.stats().decodes, 3)
}

///|
test "short reads, corrupt compressed data and invalid metadata are retryable" {
  let c = Cache::new(max_plans=1)
  let a = asset("a")
  assert_true(
    (Ok(c.load(a, 5, (_, _) => b"")) catch { e => Err(e) })
    is Err(@mt.ByteCount(80, 0)),
  )
  assert_eq(c.stats().plans, 0)
  let f = c.prepare(a, sample[:328])
  assert_true(
    (Ok(c.prepare(asset("b"), sample[:79])) catch { e => Err(e) }) is Err(_),
  )
  assert_true(c.find(a) is Some(_))
  assert_true(
    (Ok(c.load(a, 5, (_, _) => b"")) catch { e => Err(e) })
    is Err(@mt.ByteCount(25, 0)),
  )
  assert_true(
    (Ok(c.fill(f, 5, sample[:25])) catch { e => Err(e) })
    is Err(@mt.Compression(_)),
  )
  assert_eq(c.stats().images, 0)
  assert_eq(c.stats().decodes, 0)
  ignore(c.load(a, 5, fixture))
  ignore(c.fill(f, 5, sample[328:353]))
  assert_eq(c.stats().bytes, 4)
  assert_eq(c.stats().images, 1)
}

///|
test "disable metadata or images separately, bound entry count" {
  let a = asset("a")
  let c = Cache::new(max_images=1, max_plans=0)
  ignore(c.load(a, 5, fixture))
  ignore(c.load(a, 4, fixture))
  assert_eq(c.stats().plans, 0)
  assert_eq(c.stats().bytes, 16)
  assert_eq(c.stats().evictions, 1)
  let d = Cache::new(max_images=0)
  ignore(d.load(a, 4, fixture))
  assert_eq(d.stats().plans, 1)
  assert_eq(d.stats().images, 0)
}

///|
test "reject invalid keys or selection before calling a reader" {
  let c = Cache::new()
  let mut nread = 0
  fn read(off : UInt64, n : Int32) -> Bytes raise @mt.TextureError {
    nread += 1
    fixture(off, n)
  }
  assert_true(
    (Ok(c.load(asset(""), 5, read)) catch { e => Err(e) })
    is Err(@mt.InvalidContainer(_)),
  )
  assert_true(
    (Ok(c.load(asset("x", revision=""), 5, read)) catch { e => Err(e) })
    is Err(@mt.InvalidContainer(_)),
  )
  assert_true(
    (Ok(c.load(asset("x"), -1, read)) catch { e => Err(e) })
    is Err(@mt.InvalidLevel(-1)),
  )
  assert_true(
    (Ok(c.preview(asset("x"), 0, read)) catch { e => Err(e) })
    is Err(@mt.Limit(_)),
  )
  assert_eq(nread, 0)
}

///|
test "repeated images and their metadata survive an unrelated sequential scan" {
  let c = Cache::new(max_bytes=8, max_plans=2)
  let a = asset("frequent")
  ignore(c.load(a, 5, fixture))
  ignore(c.load(a, 5, fixture))
  for i in 0..<28 {
    ignore(c.load(asset(i.to_string()), 5, fixture))
  }
  assert_true(c.contains(a, 5))
  assert_true(c.find(a) is Some(_))
  assert_eq(c.stats().bytes, 8)
  assert_eq(c.stats().protected_images, 1)
  assert_eq(c.stats().plans, 2)
  c.resize(4)
  assert_true(c.contains(a, 5))
  assert_eq(c.stats().bytes, 4)
  assert_eq(c.preview(a, 1, (_, _) => b"").width, 1)
}

///|
test "eviction history promotes a refetched level without retaining pixels" {
  let c = Cache::new(max_bytes=8, max_images=2)
  let a = asset("a")
  ignore(c.load(a, 5, fixture))
  for k in ["b", "c"] {
    ignore(c.load(asset(k), 5, fixture))
  }
  assert_false(c.contains(a, 5))
  assert_eq(c.stats().history, 1)
  ignore(c.load(a, 5, fixture))
  assert_eq(c.stats().protected_images, 1)
  for k in ["d", "e", "f", "g", "h"] {
    ignore(c.load(asset(k), 5, fixture))
  }
  assert_true(c.contains(a, 5))
  assert_eq(c.stats().history, 2)
  c.invalidate("a")
  assert_eq(c.stats().protected_images, 0)
  assert_true(c.find(a) is None)
  c.invalidate("f")
  assert_true(c.history.get({ asset: asset("f"), level: 5, }) is None)
  c.resize(0)
  assert_eq(c.stats().history, 0)
  assert_eq(c.stats().plans, 0)
}

///|
test "aging releases formerly popular levels; one full-size replacement always fits" {
  let c = Cache::new(max_bytes=8, max_images=2, max_plans=2)
  let a = asset("old")
  for _ in 0..<8 {
    ignore(c.load(a, 5, fixture))
  }
  for i in 0..<160 {
    ignore(c.load(asset(i.to_string()), 5, fixture))
  }
  assert_false(c.contains(a, 5))
  assert_true(c.find(a) is None)
  assert_eq(c.stats().images, 2)
  assert_true(c.stats().history <= 2)
  c.resize(16)
  ignore(c.load(a, 4, fixture))
  assert_eq(c.stats().images, 1)
  assert_true(c.contains(a, 4))
  assert_eq(c.stats().bytes, 16)
}

///|
test "a failed request or a different revision cannot inherit protection" {
  let c = Cache::new(max_bytes=8)
  let a = asset("revision")
  ignore(c.load(a, 5, fixture))
  assert_true(
    (Ok(c.load(a, 5, fixture, max_bytes=3)) catch { e => Err(e) }) is Err(_),
  )
  assert_eq(c.stats().protected_images, 0)
  ignore(c.load(a, 5, fixture))
  assert_eq(c.stats().protected_images, 1)
  ignore(c.load(asset("revision", revision="2"), 5, fixture))
  assert_eq(c.stats().protected_images, 1)
  c.clear()
  assert_eq(c.stats().history, 0)
  assert_eq(c.stats().protected_images, 0)
  assert_eq(c.stats().hits, 1)
}

///|
test "single plan and image slots stay usable when the entire cache is promoted" {
  let c = Cache::new(max_images=1, max_plans=1)
  let a = asset("a")
  ignore(c.load(a, 5, fixture))
  ignore(c.load(a, 5, fixture))
  let b = asset("b")
  ignore(c.load(b, 5, fixture))
  assert_true(c.contains(b, 5))
  assert_true(c.find(b) is Some(_))
  assert_true(c.find(a) is None)
  assert_eq(c.stats().plans, 1)
  assert_eq(c.stats().bytes, 4)
}

///|
test "one-off replacement defers admission but repeated requests can change the working set" {
  let c = Cache::new(max_bytes=20, max_images=3)
  let a = asset("big")
  let b = asset("background")
  let d = asset("new")
  for _ in 0..<3 {
    ignore(c.load(a, 4, fixture))
  }
  assert_eq(c.stats().frequent_bytes, 16)
  ignore(c.load(b, 5, fixture))
  let first = c.load(d, 4, fixture)
  assert_true(c.contains(a, 4) && c.contains(b, 5) && !c.contains(d, 4))
  assert_eq(c.stats().evictions, 0)
  assert_eq(c.stats().admission_skips, 1)
  assert_eq(c.stats().bypasses, 1)
  let next = c.load(d, 4, fixture)
  assert_true(first.pixels == next.pixels)
  assert_true(c.contains(d, 4))
  assert_false(c.contains(a, 4))
  assert_eq(c.stats().admission_skips, 1)
  assert_eq(c.stats().frequent_bytes, 0)
  ignore(c.load(d, 4, fixture))
  assert_eq(c.stats().frequent_bytes, 16)
  c.invalidate("new")
  assert_eq(c.stats().frequent_bytes, 0)
  assert_eq(c.stats().bytes, 0)
}

///|
test "a deferred image's revision, history and byte accounting survive capacity changes" {
  let c = Cache::new(max_bytes=16, max_images=1)
  let a = asset("one")
  for _ in 0..<3 {
    ignore(c.load(a, 4, fixture))
  }
  let f = c.prepare(a, sample[:328])
  let level = f.texture.level(4)
  let bytes = fixture(level.offset, level.length)
  ignore(c.fill(f, 4, bytes[:]))
  assert_eq(c.stats().frequent_bytes, 16)
  ignore(c.load(asset("two"), 5, fixture))
  ignore(c.load(asset("two", revision="2"), 5, fixture))
  assert_eq(c.stats().admission_skips, 2)
  assert_eq(c.stats().history, 1)
  c.resize(15)
  assert_eq(c.stats().frequent_bytes, 0)
  assert_eq(c.stats().images, 0)
  c.clear()
  assert_eq(c.stats().history, 0)
  assert_eq(c.stats().admission_skips, 2)
}

///|
test "cache invariants under mixed revision, tier, resize and invalidation traffic" {
  for policy in [Reuse, Lru] {
    let c = Cache::new(max_bytes=120, max_images=6, max_plans=4, policy~)
    let mut seed = 15931
    for step in 0..<1400 {
      seed = (seed * 73 + 97) % 65521
      let id = (seed % 9).to_string()
      let key = asset(id, revision=(seed % 2).to_string())
      if step % 111 == 0 {
        c.resize(seed % 20 * 8)
      }
      if seed % 41 == 0 {
        c.invalidate(id)
      }
      if seed % 257 == 0 {
        c.clear()
      }
      let i = if seed % 7 == 0 { 3 } else if seed % 3 == 0 { 4 } else { 5 }
      let img = c.load(key, i, fixture)
      assert_eq(img.width, 32 >> i)
      let mut total = 0
      let mut frequent = 0
      let mut count = 0
      let seen : Map[Key, Unit] = Map([])
      for rank, tier in c.tiers {
        for k, v in tier {
          assert_true(seen.get(k) is None)
          seen[k] = ()
          assert_true(c.history.get(k) is None)
          count += 1
          total += v.pixels.length()
          if rank == 2 {
            frequent += v.pixels.length()
          }
        }
      }
      let stats = c.stats()
      assert_eq(stats.bytes, total)
      assert_eq(stats.frequent_bytes, frequent)
      assert_eq(stats.images, count)
      assert_true(
        total <= stats.capacity &&
        count <= 6 &&
        stats.plans <= 4 &&
        stats.history <= 6,
      )
      for a in c.active_plans.keys() {
        assert_true(c.plans.get(a) is None)
      }
      if policy == Lru {
        assert_eq(
          stats.history + stats.protected_images + stats.admission_skips,
          0,
        )
      }
    }
  }
}

///|
test "byte aging demotes one tier without dropping a live plan or history" {
  let c = Cache::new(max_bytes=524288, max_images=8)
  let hot = asset("hot")
  for _ in 0..<3 {
    ignore(c.load(hot, 5, fixture))
  }
  assert_eq(c.stats().frequent_bytes, 4)
  let k : Key = { asset: asset("other"), level: 5, }
  c.remember(k, 0)
  c.tick(524288)
  c.tick(524283)
  assert_eq(c.stats().frequent_bytes, 4)
  c.tick(1)
  assert_eq(c.stats().frequent_bytes, 0)
  assert_eq(c.stats().protected_images, 1)
  assert_eq(c.stats().history, 1)
  assert_true(c.find(hot) is Some(_))
  c.tick(524288)
  c.tick(524288)
  assert_eq(c.stats().protected_images, 0)
  assert_eq(c.stats().bytes, 4)
  assert_eq(c.stats().history, 1)
  c.tick(524288)
  c.resize(1048576)
  assert_eq(c.churn, 0UL)
  c.tick(1048576)
  c.clear()
  assert_eq(c.churn, 0UL)
}

///|
test "admission compares bytes without signed overflow and permits a free fit" {
  let c = Cache::new(max_bytes=2147483647)
  assert_false(c.crowds_out(67108864))
  assert_false(c.crowds_out(2147483647))
  ignore(c.load(asset("small"), 5, fixture))
  assert_true(c.crowds_out(2147483647))
  c.resize(1048576)
  assert_false(c.crowds_out(524288))
  assert_true(c.crowds_out(1048576))
  c.resize(2048)
  assert_false(c.crowds_out(2048))
}

///|
test "default history retains only the last 64 evictions, even with 256 slots" {
  let c = Cache::new(max_bytes=4)
  for j in 0..<100 {
    ignore(c.load(asset(j.to_string()), 5, fixture))
    assert_eq(c.stats().history, j.min(64))
    assert_eq(c.stats().bytes, 4)
  }
  // 99 is resident. The history covers exactly 35..98.
  for j in 0..<100 {
    let k = { asset: asset(j.to_string()), level: 5, }
    assert_eq(c.history.get(k) is Some(_), j >= 35 && j < 99)
  }
  ignore(c.load(asset("12"), 5, fixture))
  assert_eq(c.stats().protected_images, 0)
  ignore(c.load(asset("98"), 5, fixture))
  assert_eq(c.stats().protected_images, 1)
  assert_eq(c.stats().history, 64)
  c.resize(0)
  assert_eq(c.stats().history, 0)
  assert_eq(c.stats().plans, 0)
}

///|
test "a whole hot area can move after a long sequence of unrelated requests" {
  let c = Cache::new(max_bytes=16)
  // Fill the first scene and promote all four visible textures.
  for _ in 0..<3 {
    for i in 0..<4 {
      ignore(c.load(asset(i.to_string()), 5, fixture))
    }
  }
  assert_eq(c.stats().frequent_bytes, 16)
  for j in 100..<200 {
    ignore(c.load(asset(j.to_string()), 5, fixture))
  }
  assert_eq(c.stats().admission_skips, 100)
  assert_eq(c.stats().history, 64)
  // The first pass through a new scene still yields the requested pixels.
  // Subsequent visits must admit all four, even with no unused capacity.
  for _ in 0..<4 {
    for i in 4..<8 {
      let frame = c.load(asset(i.to_string()), 5, fixture)
      assert_eq(frame.pixels.length(), 4)
    }
  }
  let before = c.stats()
  for i in 0..<4 {
    assert_false(c.contains(asset(i.to_string()), 5))
    assert_true(c.contains(asset((i + 4).to_string()), 5))
  }
  assert_eq(before.frequent_bytes, 16)
  for i in 4..<8 {
    ignore(c.load(asset(i.to_string()), 5, fixture))
  }
  assert_eq(c.stats().decodes, before.decodes)
  assert_eq(c.stats().hits, before.hits + 4)
}
