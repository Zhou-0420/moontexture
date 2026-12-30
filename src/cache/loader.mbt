///|
/// Identify an immutable snapshot. Change revision whenever any byte changes.
#derive(Eq, Hash)
pub(all) struct Asset {
  id : String
  revision : String
  size : UInt64
}

///|
/// A parsed source may be reused by an asynchronous host between range reads.
pub struct File {
  asset : Asset
  texture : @mt.Texture
}

///|
#derive(Eq, Hash)
priv struct Key {
  asset : Asset
  level : Int32
}

///|
/// Reuse protects recently repeated reads against one-off scans.
/// Lru keeps strict recency ordering for clients that need the old behavior.
#derive(Eq)
pub(all) enum Policy {
  Reuse
  Lru
}

///|
/// The byte budget covers retained RGBA buffers. Metadata has its own count
/// limit. An image may outlive the cache if a caller still holds it.
#derive(ToJson)
pub struct Stats {
  capacity : Int32
  bytes : Int32
  images : Int32
  plans : Int32
  hits : Int32
  misses : Int32
  evictions : Int32
  bypasses : Int32
  decodes : Int32
  protected_images : Int32
  history : Int32
  frequent_bytes : Int32
  admission_skips : Int32
  encoded_capacity : Int32
  encoded_bytes : Int32
  encoded_levels : Int32
  encoded_hits : Int32
  encoded_evictions : Int32
}

///|
/// Three insertion-ordered queues. Each resident key lives in exactly one
/// queue. History holds keys only, never images, palettes or input bytes.
struct Cache {
  encoded : Encoded
  plans : Map[Asset, File]
  active_plans : Map[Asset, File]
  tiers : FixedArray[Map[Key, @mt.Image]]
  history : Map[Key, Int32]
  policy : Policy
  max_plans : Int32
  max_images : Int32
  mut remaining : Int32
  mut churn : UInt64
  mut capacity : Int32
  mut frequent_bytes : Int32
  mut admission_skips : Int32
  mut bytes : Int32
  mut hits : Int32
  mut misses : Int32
  mut evictions : Int32
  mut bypasses : Int32
  mut decodes : Int32
}

///|
/// Non-positive byte limits disable the corresponding stores. With both
/// stores disabled, one-shot decoding still works without retaining metadata.
pub fn Cache::new(
  max_bytes~ : Int32 = 33554432,
  max_images~ : Int32 = 256,
  max_plans~ : Int32 = 16,
  policy~ : Policy = Reuse,
  max_encoded_bytes~ : Int32 = 0,
) -> Cache {
  {
    encoded: Encoded::new(max_encoded_bytes),
    plans: {},
    active_plans: {},
    tiers: [{}, {}, {}],
    history: {},
    policy,
    max_plans: max_plans.max(0),
    max_images: max_images.max(0),
    remaining: max_images.max(64).min(256),
    churn: 0UL,
    capacity: max_bytes.max(0),
    bytes: 0,
    frequent_bytes: 0,
    admission_skips: 0,
    hits: 0,
    misses: 0,
    evictions: 0,
    bypasses: 0,
    decodes: 0,
  }
}

///|
fn Cache::count(self : Cache) -> Int32 {
  self.tiers[0].length() + self.tiers[1].length() + self.tiers[2].length()
}

///|
pub fn Cache::stats(self : Cache) -> Stats {
  {
    capacity: self.capacity,
    bytes: self.bytes,
    images: self.count(),
    plans: self.plans.length() + self.active_plans.length(),
    hits: self.hits,
    misses: self.misses,
    evictions: self.evictions,
    bypasses: self.bypasses,
    decodes: self.decodes,
    protected_images: self.tiers[1].length() + self.tiers[2].length(),
    history: self.history.length(),
    frequent_bytes: self.frequent_bytes,
    admission_skips: self.admission_skips,
    encoded_capacity: self.encoded.capacity,
    encoded_bytes: self.encoded.used,
    encoded_levels: self.encoded.count(),
    encoded_hits: self.encoded.hits,
    encoded_evictions: self.encoded.evictions,
  }
}

///|
/// Retire old hot pixels after two cache volumes of new decodes. A 1 MiB
/// floor avoids aging on every tiny preview. Keep admission history and
/// metadata on the longer access clock so a second touch still counts.
fn Cache::tick(self : Cache, decoded : Int32) -> Unit {
  if self.policy == Lru {
    return
  }
  self.remaining -= 1
  self.churn += decoded.to_uint64()
  let age_all = self.remaining == 0
  if !age_all && self.churn < self.capacity.max(524288).to_uint64() * 2UL {
    return
  }
  self.churn = 0UL
  self.frequent_bytes = 0
  for i in 1..<=2 {
    let from = self.tiers[i]
    let to = self.tiers[i - 1]
    for k, img in from {
      to[k] = img
    }
    from.clear()
  }
  if !age_all {
    return
  }
  self.remaining = self.max_images.max(64).min(256)
  self.history.clear()
  for a, f in self.active_plans {
    self.plans[a] = f
  }
  self.active_plans.clear()
}

///|
fn Cache::promote_plan(self : Cache, asset : Asset) -> Unit {
  if self.plans.remove_and_get(asset) is Some(f) {
    self.active_plans[asset] = f
  } else if self.active_plans.remove_and_get(asset) is Some(f) {
    self.active_plans[asset] = f
  }
}

///|
fn Cache::remember(self : Cache, k : Key, priority : Int32) -> Unit {
  if self.history.length() >= self.max_images.min(64) &&
    self.history.keys().next() is Some(old) {
    self.history.remove(old)
  }
  self.history[k] = priority
}

///|
fn Cache::evict(self : Cache, remember : Bool) -> Unit {
  for i, tier in self.tiers {
    if tier.keys().next() is Some(k) && tier.remove_and_get(k) is Some(img) {
      self.bytes -= img.pixels.length()
      if i == 2 {
        self.frequent_bytes -= img.pixels.length()
      }
      self.evictions += 1
      if remember && self.policy == Reuse {
        self.remember(k, i)
      }
      return
    }
  }
}

///|
/// Release less frequently used entries first. A resize cannot create a hit.
pub fn Cache::resize(self : Cache, max_bytes : Int32) -> Unit {
  if self.capacity != max_bytes.max(0) {
    self.churn = 0UL
  }
  self.capacity = max_bytes.max(0)
  while self.bytes > self.capacity {
    self.evict(false)
  }
  if self.capacity == 0 {
    self.history.clear()
    if self.encoded.capacity == 0 {
      self.clear()
    }
  }
}

///|
/// Drop every revision of a logical resource, including its admission history.
pub fn Cache::invalidate(self : Cache, id : String) -> Unit {
  self.encoded.invalidate(id)
  for i, tier in self.tiers {
    for key in tier.keys().to_array() {
      if key.asset.id == id && tier.remove_and_get(key) is Some(img) {
        self.bytes -= img.pixels.length()
        if i == 2 {
          self.frequent_bytes -= img.pixels.length()
        }
      }
    }
  }
  for k in self.history.keys().to_array() {
    if k.asset.id == id {
      self.history.remove(k)
    }
  }
  for store in [self.plans, self.active_plans] {
    for asset in store.keys().to_array() {
      if asset.id == id {
        store.remove(asset)
      }
    }
  }
}

///|
pub fn Cache::clear(self : Cache) -> Unit {
  self.encoded.clear()
  for tier in self.tiers {
    tier.clear()
  }
  self.plans.clear()
  self.active_plans.clear()
  self.history.clear()
  self.remaining = self.max_images.max(64).min(256)
  self.churn = 0UL
  self.bytes = 0
  self.frequent_bytes = 0
}

///|
/// Reading metadata alone never counts as a decoded image reuse.
pub fn Cache::find(self : Cache, asset : Asset) -> File? {
  if self.active_plans.remove_and_get(asset) is Some(f) {
    self.active_plans[asset] = f
    return Some(f)
  }
  if self.plans.remove_and_get(asset) is Some(f) {
    self.plans[asset] = f
    return Some(f)
  }
  None
}

///|
fn validate(asset : Asset) -> Unit raise @mt.TextureError {
  if asset.size < 80UL || asset.id == "" || asset.revision == "" {
    raise @mt.InvalidContainer("cache needs id, revision and a KTX2 header")
  }
}

///|
/// Register a verified prefix. A malformed file never displaces a valid plan.
pub fn Cache::prepare(
  self : Cache,
  asset : Asset,
  prefix : BytesView,
) -> File raise @mt.TextureError {
  validate(asset)
  let file = { asset, texture: @mt.open_prefix(prefix, asset.size), }
  self.register(file)
}

///|
/// Register a structurally checked prefix without expanding ETC1S tables.
/// Use an immutable revision. Corrupt tables fail on first decode and stay
/// failed for the life of that plan. Use prepare for eager validation.
pub fn Cache::index(
  self : Cache,
  asset : Asset,
  prefix : BytesView,
) -> File raise @mt.TextureError {
  validate(asset)
  // Do not downgrade a previously validated plan or discard its tables.
  if self.find(asset) is Some(existing) {
    return existing
  }
  self.register({ asset, texture: @mt.index_prefix(prefix, asset.size), })
}

///|
/// Sum only the compact table streams in cached plans. O(number of plans).
pub fn Cache::pending_bytes(self : Cache) -> UInt64 {
  let mut n = 0UL
  for store in [self.plans, self.active_plans] {
    for _, f in store {
      n += f.texture.pending_bytes().to_uint64()
    }
  }
  n
}

///|
fn Cache::register(self : Cache, file : File) -> File {
  let asset = file.asset
  if self.max_plans > 0 && (self.capacity > 0 || self.encoded.capacity > 0) {
    self.plans.remove(asset)
    self.active_plans.remove(asset)
    if self.plans.length() + self.active_plans.length() >= self.max_plans {
      let from = if self.plans.is_empty() {
        self.active_plans
      } else {
        self.plans
      }
      if from.keys().next() is Some(old) {
        from.remove(old)
      }
    }
    self.plans[asset] = file
  }
  file
}

///|
/// Test residency without touching recency or counters.
pub fn Cache::contains(self : Cache, asset : Asset, index : Int32) -> Bool {
  let k = { asset, level: index, }
  for tier in self.tiers {
    if tier.get(k) is Some(_) {
      return true
    }
  }
  false
}

///|
/// A hit observes the same output limit as a miss.
pub fn Cache::get(
  self : Cache,
  asset : Asset,
  index : Int32,
  max_bytes~ : Int32 = 67108864,
) -> @mt.Image? raise @mt.TextureError {
  let k = { asset, level: index, }
  for i, tier in self.tiers {
    if tier.get(k) is Some(img) {
      guard img.pixels.length() <= max_bytes else {
        raise @mt.Limit("cached image exceeds output budget")
      }
      tier.remove(k)
      if i == 2 {
        self.frequent_bytes -= img.pixels.length()
      }
      self.tick(0)
      let dest = if self.policy == Reuse { (i + 1).min(2) } else { 0 }
      self.tiers[dest][k] = img
      if dest == 2 {
        self.frequent_bytes += img.pixels.length()
      }
      if dest > 0 {
        self.promote_plan(asset)
      }
      self.hits += 1
      return Some(img)
    }
  }
  self.misses += 1
  None
}

///|
/// Finish a cache miss using only the bytes of the requested mip. Insert
/// only after a complete decode. An oversized image leaves the LRU intact.
pub fn Cache::fill(
  self : Cache,
  file : File,
  index : Int32,
  data : BytesView,
  max_bytes~ : Int32 = 67108864,
) -> @mt.Image raise @mt.TextureError {
  let img = file.texture.decode_level(index, data, max_bytes~)
  let k = { asset: file.asset, level: index, }
  self.encoded.put(k, data)
  self.admit(k, img)
}

///|
/// Avoid displacing a page of smaller images on one cold request. A large
/// candidate consumes half the cache, or at least an eighth AND eight mean
/// slots at the current entry count. Never penalize a free fit or tiny mip.
fn Cache::crowds_out(self : Cache, n : Int32) -> Bool {
  if n < 65536 || self.bytes <= self.capacity - n {
    return false
  }
  let size = n.to_uint64()
  let cap = self.capacity.to_uint64()
  size * 2UL >= cap ||
  (size * 8UL >= cap && size * self.count().to_uint64() >= cap * 8UL)
}

///|
fn Cache::admit(self : Cache, k : Key, img : @mt.Image) -> @mt.Image {
  self.decodes += 1
  let n = img.pixels.length()
  if n > self.capacity || self.max_images == 0 {
    self.bypasses += 1
    return img
  }
  self.tick(n)
  let mut dest = if self.history.remove_and_get(k) is Some(past) {
    (past + 1).min(2)
  } else {
    0
  }
  for i, tier in self.tiers {
    if tier.remove_and_get(k) is Some(old) {
      self.bytes -= old.pixels.length()
      if i == 2 {
        self.frequent_bytes -= old.pixels.length()
      }
      dest = i
      break
    }
  }
  // Avoid flushing a repeatedly accessed working set for a first-touch
  // candidate. Check before evicting anything. A second request while the
  // key is in history gets admission, including after a scene change.
  if dest == 0 &&
    self.policy == Reuse &&
    (
      self.frequent_bytes > self.capacity - n ||
      self.tiers[2].length() >= self.max_images ||
      self.crowds_out(n)
    ) {
    self.remember(k, 0)
    self.admission_skips += 1
    self.bypasses += 1
    return img
  }
  while self.bytes > self.capacity - n || self.count() >= self.max_images {
    self.evict(true)
  }
  self.tiers[dest][k] = img
  self.bytes += n
  if dest == 2 {
    self.frequent_bytes += n
  }
  if dest > 0 {
    self.promote_plan(k.asset)
  }
  img
}

///|
fn read_exact(
  read : (UInt64, Int32) -> Bytes raise @mt.TextureError,
  offset : UInt64,
  n : Int32,
) -> Bytes raise @mt.TextureError {
  let data = read(offset, n)
  guard data.length() == n else { raise @mt.ByteCount(n, data.length()) }
  data
}

///|
fn Cache::open(
  self : Cache,
  asset : Asset,
  read : (UInt64, Int32) -> Bytes raise @mt.TextureError,
) -> File raise @mt.TextureError {
  if self.find(asset) is Some(f) {
    return f
  }
  validate(asset)
  let head = read_exact(read, 0UL, 80)
  let length = @mt.prefix_size(head[:], asset.size)
  let prefix = head + read_exact(read, 80UL, length - 80)
  self.prepare(asset, prefix[:])
}

///|
fn Cache::read_mip(
  self : Cache,
  file : File,
  l : @mt.Level,
  read : (UInt64, Int32) -> Bytes raise @mt.TextureError,
  limit : Int32,
) -> @mt.Image raise @mt.TextureError {
  if l.rgba_bytes > limit {
    raise @mt.Limit("image exceeds output budget")
  }
  if self.restore(file, l.index, max_bytes=limit) is Some(image) {
    return image
  }
  let data = read_exact(read, l.offset, l.length)
  self.fill(file, l.index, data[:], max_bytes=limit)
}

///|
/// Synchronous range loader. On a hit it never calls read, even after
/// the corresponding metadata has been evicted.
pub fn Cache::load(
  self : Cache,
  asset : Asset,
  index : Int32,
  read : (UInt64, Int32) -> Bytes raise @mt.TextureError,
  max_bytes~ : Int32 = 67108864,
) -> @mt.Image raise @mt.TextureError {
  if index < 0 {
    raise @mt.InvalidLevel(index)
  }
  if self.get(asset, index, max_bytes~) is Some(img) {
    return img
  }
  let file = self.open(asset, read)
  self.read_mip(file, file.texture.level(index), read, max_bytes)
}

///|
/// Pick an existing mip under the requested side length when possible.
pub fn Cache::preview(
  self : Cache,
  asset : Asset,
  max_side : Int32,
  read : (UInt64, Int32) -> Bytes raise @mt.TextureError,
  max_bytes~ : Int32 = 67108864,
) -> @mt.Image raise @mt.TextureError {
  if max_side <= 0 {
    raise @mt.Limit("positive preview size required")
  }
  let file = self.open(asset, read)
  let l = file.texture.preview(max_side)
  if self.get(asset, l.index, max_bytes~) is Some(img) {
    return img
  }
  self.read_mip(file, l, read, max_bytes)
}
