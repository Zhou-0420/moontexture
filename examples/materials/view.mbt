// MIT · Zhou-0420. An external consumer of the published libraries.

///|
priv struct Source {
  asset : @cache.Asset
  data : Bytes
  info : @mt.Info
}

///|
struct View {
  cache : @cache.Cache
  sources : Array[Source]
  mut indices : Array[Int32]
  mut pixels : Array[Bytes]
}

///|
/// These two URI keys are resolved only against the supplied local byte arrays.
fn open_view(
  text : String,
  lamp : Bytes,
  grille : Bytes,
  pixels : Int32,
  encoded : Int32,
) -> View raise {
  let model = @gltf.load_json(text, strict=true)
  guard model.materials.length() == 2 else {
    fail("two test materials required")
  }
  let sources = []
  for m in model.materials {
    guard m.pbr.base_color_texture is Some(slot) &&
      model.textures[slot].basisu is Some(ktx) &&
      model.images[ktx.source].uri is Some(uri) else {
      fail("missing KHR_texture_basisu URI")
    }
    let data = match uri {
      "lamp.ktx2" => lamp
      "grille.ktx2" => grille
      _ => fail("unmapped texture")
    }
    let asset : @cache.Asset = {
      id: uri,
      revision: "fixture-1",
      size: data.length().to_uint64(),
    }
    sources.push({ asset, data, info: @mt.inspect(data).info, })
  }
  {
    cache: @cache.Cache::new(max_bytes=pixels, max_encoded_bytes=encoded),
    sources,
    indices: [-1, -1],
    pixels: [],
  }
}

///|
#export_name("openView")
pub fn start(
  text : String,
  lamp : Bytes,
  grille : Bytes,
  pixels : Int32,
  encoded : Int32,
) -> View {
  open_view(text, lamp, grille, pixels, encoded) catch {
    e => abort("open: \{e}")
  }
}

///|
#derive(@json.ToJson)
priv struct Counts {
  indices : Array[Int32]
  visible : Int32
  reads : Int32
  bytes : Int32
  decodes : Int32
  cached_pixels : Int32
  cached_encoded : Int32
}

///|
fn draw(
  v : View,
  moving : Bool,
  first : Int32,
  second : Int32,
  cap : Int32,
) -> Counts raise {
  // Both sources are already in memory. Only per-frame reads are counted.
  let demand : Array[@residency.Demand] = []
  for i, pixels in [first, second] {
    let info = v.sources[i].info
    demand.push({
      width: info.width,
      height: info.height,
      levels: info.levels,
      pixels,
      priority: 1,
      current: v.indices[i],
    })
  }
  let plan = if moving {
    @residency.plan_preview(demand, max_bytes=cap, moving_edge=64)
  } else {
    @residency.plan(demand, max_bytes=cap, hysteresis=0)
  }
  guard plan.skipped == 0 else { fail("insufficient budget") }
  let before = v.cache.stats()
  let mut reads = 0
  let mut bytes = 0
  let mut visible = 0
  let images = []
  for i, level in plan.indices {
    let s = v.sources[i]
    fn read(off : UInt64, n : Int32) -> Bytes raise @mt.TextureError {
      guard off <= s.asset.size && n >= 0 && n <= s.data.length() - off.to_int() else {
        raise @mt.ByteCount(n, 0)
      }
      reads += 1
      bytes += n
      s.data[off.to_int():off.to_int() + n].to_owned()
    }
    let image = v.cache.load(s.asset, level, read, max_bytes=cap - visible)
    visible += image.pixels.length()
    images.push(image.pixels)
  }
  assert_eq(visible, plan.bytes)
  v.indices = plan.indices
  v.pixels = images
  let after = v.cache.stats()
  {
    indices: plan.indices,
    visible,
    reads,
    bytes,
    decodes: after.decodes - before.decodes,
    cached_pixels: after.bytes,
    cached_encoded: after.encoded_bytes,
  }
}

///|
#export_name("frame")
pub fn frame(
  view : View,
  moving : Bool,
  a : Int32,
  b : Int32,
  cap : Int32,
) -> String {
  let result = draw(view, moving, a, b, cap) catch { e => abort("frame: \{e}") }
  @json.ToJson::to_json(result).stringify()
}

///|
#export_name("rgba")
pub fn rgba(view : View, i : Int32) -> Bytes {
  view.pixels[i]
}
