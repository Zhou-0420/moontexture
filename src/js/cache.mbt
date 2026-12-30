///|
/// JS owns the asynchronous reads. The MoonBit cache owns every stored pixel.
/// Returning a copy keeps transferred ArrayBuffers from detaching cache entries.
pub struct Handle {
  file : @cache.File?
  error : String
}

///|
extern "js" fn isolated(data : Bytes) -> Bytes =
  #| bytes => new Uint8Array(bytes)

///|
fn key(id : String, revision : String, size : Int32) -> @cache.Asset {
  { id, revision, size: size.max(0).to_uint64(), }
}

///|
#export_name("createCache")
pub fn cache(
  max_bytes : Int32,
  max_images : Int32,
  max_plans : Int32,
) -> @cache.Cache {
  @cache.Cache::new(max_bytes~, max_plans~, max_images~)
}

///|
#export_name("createLruCache")
pub fn lru_cache(
  max_bytes : Int32,
  max_images : Int32,
  max_plans : Int32,
) -> @cache.Cache {
  @cache.Cache::new(max_bytes~, max_plans~, max_images~, policy=Lru)
}

///|
#export_name("cacheStats")
pub fn stats(c : @cache.Cache) -> String {
  @json.ToJson::to_json(c.stats()).stringify()
}

///|
#export_name("cacheResize")
pub fn resize(c : @cache.Cache, n : Int32) -> Unit {
  c.resize(n)
}

///|
#export_name("cacheClear")
pub fn clear(c : @cache.Cache) -> Unit {
  c.clear()
}

///|
#export_name("cacheInvalidate")
pub fn invalidate(c : @cache.Cache, id : String) -> Unit {
  c.invalidate(id)
}

///|
#export_name("cacheContains")
pub fn contains(
  c : @cache.Cache,
  id : String,
  rev : String,
  size : Int32,
  i : Int32,
) -> Bool {
  c.contains(key(id, rev, size), i)
}

///|
#export_name("cacheGet")
pub fn lookup(
  c : @cache.Cache,
  id : String,
  rev : String,
  size : Int32,
  i : Int32,
  budget : Int32,
) -> ResultImage {
  let img = c.get(key(id, rev, size), i, max_bytes=budget) catch {
    e => return { pixels: b"", error: tag(e), }
  }
  match img {
    Some(found) => { pixels: isolated(found.pixels), error: "", }
    None => { pixels: b"", error: "miss", }
  }
}

///|
#export_name("cacheFind")
pub fn find(
  c : @cache.Cache,
  id : String,
  rev : String,
  size : Int32,
) -> Handle {
  { file: c.find(key(id, rev, size)), error: "miss", }
}

///|
#export_name("cachePrepare")
pub fn register(
  c : @cache.Cache,
  id : String,
  rev : String,
  size : Int32,
  data : Bytes,
) -> Handle {
  let f = c.prepare(key(id, rev, size), data[:]) catch {
    e => return { file: None, error: tag(e), }
  }
  { file: Some(f), error: "", }
}

///|
#export_name("cacheInfo")
pub fn file_info(h : Handle) -> String {
  info({ plan: h.file.map(f => f.texture), error: h.error, })
}

///|
#export_name("cacheIndex")
pub fn register_deferred(
  c : @cache.Cache,
  id : String,
  rev : String,
  size : Int32,
  data : Bytes,
) -> Handle {
  let f = c.index(key(id, rev, size), data[:]) catch {
    e => return { file: None, error: tag(e), }
  }
  { file: Some(f), error: "", }
}

///|
#export_name("cachePendingBytes")
pub fn pending_bytes(c : @cache.Cache) -> Double {
  c.pending_bytes().to_double()
}

///|
#export_name("cacheFill")
pub fn fill(
  c : @cache.Cache,
  h : Handle,
  i : Int32,
  data : Bytes,
  budget : Int32,
) -> ResultImage {
  guard h.file is Some(f) else { return { pixels: b"", error: h.error, } }
  // A JavaScript host can mutate or transfer a source Uint8Array after
  // the call. Never retain it (or a larger backing buffer) in the cache.
  let owned = if c.stats().encoded_capacity >= data.length() {
    isolated(data)
  } else {
    data
  }
  let img = c.fill(f, i, owned[:], max_bytes=budget) catch {
    e => return { pixels: b"", error: tag(e), }
  }
  // When the cache keeps no reference, this newly decoded allocation
  // belongs exclusively to this JS caller and can be transferred directly.
  let pixels = if c.contains(f.asset, i) {
    isolated(img.pixels)
  } else {
    img.pixels
  }
  { pixels, error: "", }
}

///|
#export_name("cacheResizeEncoded")
pub fn resize_encoded(c : @cache.Cache, n : Int32) -> Unit {
  c.resize_encoded(n)
}

///|
#export_name("cacheRestore")
pub fn restore(
  c : @cache.Cache,
  h : Handle,
  i : Int32,
  budget : Int32,
) -> ResultImage {
  guard h.file is Some(f) else { return { pixels: b"", error: h.error, } }
  let opt = c.restore(f, i, max_bytes=budget) catch {
    e => return { pixels: b"", error: tag(e), }
  }
  guard opt is Some(img) else { return { pixels: b"", error: "miss", } }
  let pixels = if c.contains(f.asset, i) {
    isolated(img.pixels)
  } else {
    img.pixels
  }
  { pixels, error: "", }
}
