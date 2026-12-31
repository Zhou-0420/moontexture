// MIT · Zhou-0420. An optional consumer of moongltf 0.3.0 and MoonTexture.

///|
/// A material's use determines the expected transfer function, even on cache hits.
pub(all) enum Role {
  BaseColor
  Emissive
  Normal
  MetallicRoughness
  Occlusion
}

///|
/// Raster is a handoff to the host. No core image has been read or resized.
pub(all) enum Source {
  Raster(Int32)
  Basis(Int32, @mt.Info)
}

///|
/// Image index, mip index and straight RGBA8 bytes in the original color space.
pub(all) enum ResultMap {
  Core(Int32)
  Pixels(Int32, Int32, @mt.Image)
}

///|
/// The document, its resolver and its asset revisions must be immutable for
/// the lifetime of this session. Construct a new one after an asset change.
struct Session {
  model : @gltf.Gltf
  resolver : &@gltf.BufferResolver
  cache : @cache.Cache
  assets : Map[Int32, Entry]
  allow_bt709_data : Bool
  mut reads : Int32
  mut bytes : UInt64
}

///|
/// The budgets cover cached RGBA and encoded levels. Plans, resolver storage,
/// one requested output and decoder scratch are additional memory.
pub fn Session::new(
  model : @gltf.Gltf,
  resolver~ : &@gltf.BufferResolver = @gltf.DataUriResolver::new(),
  pixel_bytes~ : Int32 = 4194304,
  encoded_bytes~ : Int32 = 0,
  max_plans~ : Int32 = 16,
  allow_bt709_data~ : Bool = false,
) -> Session {
  {
    model,
    resolver,
    cache: @cache.Cache::new(
      max_bytes=pixel_bytes,
      max_encoded_bytes=encoded_bytes,
      max_plans~,
    ),
    assets: {},
    allow_bt709_data,
    reads: 0,
    bytes: 0UL,
  }
}

///|
/// Lifetime counters count successful full-image resolutions, including
/// embedded images. They do not measure bytes transferred over a network.
pub fn Session::resolutions(self : Session) -> (Int32, UInt64) {
  (self.reads, self.bytes)
}

///|
pub fn Session::stats(self : Session) -> @cache.Stats {
  self.cache.stats()
}

///|
pub fn Session::pending_bytes(self : Session) -> UInt64 {
  self.cache.pending_bytes()
}

///|
/// Drop all cached pixels, encoded levels and plans. Keep lifetime counters.
pub fn Session::clear(self : Session) -> Unit {
  self.cache.clear()
  self.assets.clear()
}

///|
fn slot_for(
  model : @gltf.Gltf,
  material : Int32,
  role : Role,
) -> Int32 raise @gltf.GltfError {
  guard model.materials.get(material) is Some(m) else {
    raise @gltf.GltfError::InvalidImage("material index out of range")
  }
  let slot = match role {
    BaseColor => m.pbr.base_color_texture
    Emissive => m.emissive_texture.map(t => t.index)
    Normal => m.normal_texture.map(t => t.index)
    MetallicRoughness => m.pbr.metallic_roughness_texture.map(t => t.index)
    Occlusion => m.occlusion_texture.map(t => t.index)
  }
  guard slot is Some(t) else {
    raise @gltf.GltfError::InvalidImage("material has no map for this role")
  }
  t
}

///|
fn check_info(
  info : @mt.Info,
  role : Role,
  allow_bt709_data : Bool,
) -> Unit raise @gltf.GltfError {
  // Deliberately restricted to RGB and RGBA. No two-channel reconstruction.
  if info.compression == @mt.Compression::Zlib ||
    info.width % 4 != 0 ||
    info.height % 4 != 0 ||
    (info.flags & 1U) != 0U ||
    (info.channel != 0U && (info.codec == "ETC1S" || info.channel != 3U)) {
    raise @gltf.GltfError::InvalidImage(
      "expected a straight RGB(A) KHR_texture_basisu image",
    )
  }
  match role {
    BaseColor | Emissive =>
      if info.transfer != 2U || info.primaries != 1U {
        raise @gltf.GltfError::InvalidImage(
          "color maps require sRGB transfer and BT.709 primaries",
        )
      }
    Normal | MetallicRoughness | Occlusion =>
      if info.transfer != 1U ||
        (info.primaries != 0U && !(allow_bt709_data && info.primaries == 1U)) {
        raise @gltf.GltfError::InvalidImage(
          "data maps require linear transfer and unspecified primaries",
        )
      }
  }
}

///|
fn Session::resolve(
  self : Session,
  slot : Int32,
  image : Int32,
) -> Bytes raise @gltf.GltfError {
  let (actual, bytes) = @gltf.resolve_texture_bytes(
    self.model,
    slot,
    prefer_ktx2=true,
    resolver=self.resolver,
  )
  guard actual == image else {
    raise @gltf.GltfError::InvalidImage("unexpected texture source")
  }
  if self.assets.get(image) is Some(old) &&
    old.asset.size != bytes.length().to_uint64() {
    raise @gltf.GltfError::InvalidImage(
      "asset size changed; start a new session",
    )
  }
  self.reads += 1
  self.bytes += bytes.length().to_uint64()
  bytes
}

///|
/// Keep only small descriptors. An evicted decode plan must not turn an
/// otherwise resident pixel request into a second full-image resolution.
priv struct Entry {
  asset : @cache.Asset
  info : @mt.Info
}

///|
priv enum Binding {
  Fallback(Int32)
  Ready(Int32, Int32, Entry, (@cache.File, Bytes)?)
}

///|
fn Session::index_image(
  self : Session,
  slot : Int32,
  image : Int32,
) -> (@cache.File, Bytes) raise @gltf.GltfError {
  let raw = self.resolve(slot, image)
  let asset : @cache.Asset = {
    id: image.to_string(),
    revision: "session",
    size: raw.length().to_uint64(),
  }
  let file = self.cache.index(asset, raw[:]) catch {
    _ => raise @gltf.GltfError::InvalidImage("invalid or unsupported KTX2")
  }
  (file, raw)
}

///|
fn Session::binding(
  self : Session,
  material : Int32,
  role : Role,
  prefer_core : Bool,
) -> Binding raise @gltf.GltfError {
  let slot = slot_for(self.model, material, role)
  let model = self.model
  guard model.textures.get(slot) is Some(t) else {
    raise @gltf.GltfError::InvalidImage("missing texture")
  }
  if t.source is Some(core) {
    guard model.images.get(core) is Some(im) &&
      im.mime_type != Some("image/ktx2") &&
      !(im.uri is Some(s) && s.has_prefix("data:image/ktx2;")) else {
      raise @gltf.GltfError::InvalidImage("bad core source")
    }
  }
  guard t.basisu is Some(b) else {
    guard t.source is Some(i) else {
      raise @gltf.GltfError::InvalidImage("texture has no source")
    }
    return Fallback(i)
  }
  guard model.extensions_used.contains("KHR_texture_basisu") &&
    model.images.get(b.source) is Some(im) else {
    raise @gltf.GltfError::InvalidImage("undeclared or missing BasisU source")
  }
  if !model.extensions_required.contains("KHR_texture_basisu") {
    guard t.source is Some(i) else {
      raise @gltf.GltfError::InvalidImage(
        "optional BasisU needs a core fallback",
      )
    }
    if prefer_core {
      return Fallback(i)
    }
  }
  if im.mime_type is Some(m) && m != "image/ktx2" {
    raise @gltf.GltfError::InvalidImage("wrong KTX2 MIME type")
  }
  match (im.uri, im.buffer_view) {
    (Some(uri), None) =>
      if uri.has_prefix("data:") && !uri.has_prefix("data:image/ktx2;base64,") {
        raise @gltf.GltfError::InvalidImage("wrong KTX2 data URI type")
      }
    (None, Some(_)) =>
      if im.mime_type != Some("image/ktx2") {
        raise @gltf.GltfError::InvalidImage(
          "embedded KTX2 needs an explicit MIME type",
        )
      }
    _ => raise @gltf.GltfError::InvalidImage("choose a URI or a buffer view")
  }
  let image = b.source
  if self.assets.get(image) is Some(entry) {
    check_info(entry.info, role, self.allow_bt709_data)
    return Ready(slot, image, entry, None)
  }
  let (file, raw) = self.index_image(slot, image)
  let entry = { asset: file.asset, info: file.texture.info, }
  check_info(entry.info, role, self.allow_bt709_data)
  self.assets[image] = entry
  Ready(slot, image, entry, Some((file, raw)))
}

///|
/// Resolve metadata only. moongltf returns a whole image. MoonTexture indexes
/// its prefix without expanding ETC1S codebooks until a mip is requested.
pub fn Session::inspect(
  self : Session,
  material : Int32,
  role : Role,
  prefer_core~ : Bool = false,
) -> Source raise @gltf.GltfError {
  match self.binding(material, role, prefer_core) {
    Fallback(i) => Raster(i)
    Ready(_, i, entry, _) => Basis(i, entry.info)
  }
}

///|
/// Pick the largest existing mip within the limit. On a cold request, reuse
/// the bytes used to index the file. On a hit, do not resolve the file again.
pub fn Session::load(
  self : Session,
  material : Int32,
  role : Role,
  max_side~ : Int32 = 4096,
  prefer_core~ : Bool = false,
) -> ResultMap raise @gltf.GltfError {
  guard max_side > 0 && max_side <= 4096 else {
    raise @gltf.GltfError::InvalidImage("max_side must be in 1..4096")
  }
  let (slot, i, entry, first) = match
    self.binding(material, role, prefer_core) {
    Fallback(index) => return Core(index)
    Ready(t, image, plan, data) => (t, image, plan, data)
  }
  // KTX2 halves each axis at every level. Check the predicted index against
  // the loader's actual level on every miss, including odd block counts.
  let mut edge = entry.info.width.max(entry.info.height)
  let mut n = 0
  while edge > max_side && n + 1 < entry.info.levels {
    n += 1
    edge = edge / 2
  }
  if edge > max_side {
    raise @gltf.GltfError::InvalidImage(
      "no existing mip fits the requested side",
    )
  }
  let max_bytes = max_side * max_side * 4
  let hit = self.cache.get(entry.asset, n, max_bytes~) catch {
    _ => raise @gltf.GltfError::InvalidImage("cached image exceeds budget")
  }
  if hit is Some(img) {
    return Pixels(i, n, img)
  }
  let (file, cold) = match first {
    Some((file, bytes)) => (file, Some(bytes))
    None =>
      match self.cache.find(entry.asset) {
        Some(file) => (file, None)
        None => {
          let (file, bytes) = self.index_image(slot, i)
          (file, Some(bytes))
        }
      }
  }
  let level = file.texture.preview(max_side) catch {
    _ => raise @gltf.GltfError::InvalidImage("invalid preview size")
  }
  guard n == level.index && level.width <= max_side && level.height <= max_side else {
    raise @gltf.GltfError::InvalidImage("inconsistent KTX2 level")
  }
  let saved = self.cache.restore(file, n, max_bytes~) catch {
    _ =>
      raise @gltf.GltfError::InvalidImage("encoded level could not be restored")
  }
  if saved is Some(img) {
    return Pixels(i, n, img)
  }
  let raw = match cold {
    Some(data) => data
    None => self.resolve(slot, i)
  }
  let start = level.offset.to_int()
  guard start >= 0 && level.length > 0 && start <= raw.length() - level.length else {
    raise @gltf.GltfError::InvalidImage("mip outside image")
  }
  let img = self.cache.fill(
    file,
    n,
    raw[start:start + level.length],
    max_bytes~,
  ) catch {
    _ => raise @gltf.GltfError::InvalidImage("could not decode selected mip")
  }
  Pixels(i, n, img)
}

///|
/// For moonimage clients, keep the RGBA8 samples as-is, without premultiplication.
pub fn raster(image : @mt.Image) -> @raster.Image raise @gltf.GltfError {
  @raster.Image::of(image.width, image.height, Rgba8, image.pixels) catch {
    _ => raise @gltf.GltfError::InvalidImage("invalid RGBA8 layout")
  }
}
