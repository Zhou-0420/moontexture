///|
/// Encoded payloads are optional and have their own byte budget. Never
/// retain a File or an ETC1S palette here. Keys identify immutable snapshots.
priv struct Encoded {
  small : Map[Key, Bytes]
  large : Map[Key, Bytes]
  mut capacity : Int32
  mut used : Int32
  mut small_bytes : Int32
  mut hits : Int32
  mut evictions : Int32
}

///|
fn Encoded::new(limit : Int32) -> Encoded {
  {
    small: {},
    large: {},
    capacity: limit.max(0),
    used: 0,
    small_bytes: 0,
    hits: 0,
    evictions: 0,
  }
}

///|
fn Encoded::count(self : Encoded) -> Int32 {
  self.small.length() + self.large.length()
}

///|
fn Encoded::remove(self : Encoded, k : Key) -> Unit {
  if self.small.remove_and_get(k) is Some(v) {
    self.used -= v.length()
    self.small_bytes -= v.length()
  } else if self.large.remove_and_get(k) is Some(v) {
    self.used -= v.length()
  }
}

///|
fn Encoded::invalidate(self : Encoded, id : String) -> Unit {
  for group in [self.small, self.large] {
    for k in group.keys().to_array() {
      if k.asset.id == id {
        self.remove(k)
      }
    }
  }
}

///|
fn Encoded::clear(self : Encoded) -> Unit {
  self.small.clear()
  self.large.clear()
  self.used = 0
  self.small_bytes = 0
}

///|
/// Soft reservation for short payloads. If both queues are populated,
/// keep about a third of the budget for previews. Neither queue has a
/// hard partition. Never let tiny entries grow the map without bound.
fn Encoded::trim(self : Encoded, free : Int32, slots : Int32) -> Unit {
  while self.used > self.capacity - free || self.count() > 1024 - slots {
    let from = if self.large.is_empty() || self.small_bytes > self.capacity / 3 {
      self.small
    } else {
      self.large
    }
    guard from.keys().next() is Some(k) else { break }
    self.remove(k)
    self.evictions += 1
  }
}

///|
fn Encoded::put(self : Encoded, k : Key, bytes : BytesView) -> Unit {
  let n = bytes.length()
  if n > self.capacity || n <= 0 {
    return
  }
  self.remove(k)
  self.trim(n, 1)
  if n <= 65536 {
    self.small[k] = bytes.to_owned()
    self.small_bytes += n
  } else {
    self.large[k] = bytes.to_owned()
  }
  self.used += n
}

///|
/// Resize only the compressed level cache. A zero limit frees these
/// payloads without displacing decoded pixels.
pub fn Cache::resize_encoded(self : Cache, max_bytes : Int32) -> Unit {
  self.encoded.capacity = max_bytes.max(0)
  self.encoded.trim(0, 0)
  if self.capacity == 0 && self.encoded.capacity == 0 {
    self.clear()
  }
}

///|
/// After an RGBA miss, try decoding a previously validated payload.
/// Resolving a plan and applying the output limit are still required.
/// A hit saves one data read, not a decode.
pub fn Cache::restore(
  self : Cache,
  file : File,
  index : Int32,
  max_bytes~ : Int32 = 67108864,
) -> @mt.Image? raise @mt.TextureError {
  if self.encoded.used == 0 {
    return None
  }
  let k = { asset: file.asset, level: index, }
  for q in [self.encoded.small, self.encoded.large] {
    if q.get(k) is Some(data) {
      let image = file.texture.decode_level(index, data[:], max_bytes~)
      q.remove(k)
      q[k] = data
      self.encoded.hits += 1
      return Some(self.admit(k, image))
    }
  }
  None
}
