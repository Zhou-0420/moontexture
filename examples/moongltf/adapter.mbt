// MIT · Zhou-0420. A downstream example using public APIs only.

///|
/// A material references a texture slot. Its core and BasisU sources can
/// refer to different images. The mesh, buffers and materials remain owned
/// by moongltf. This example reads a base-color slot, never all images.
pub struct Document {
  model : @gltf.Gltf
  priv slots : Array[@json.Json]
  priv used : Bool
  priv required : Bool
}

///|
/// Raster leaves PNG/JPEG decoding to the host. Basis contains straight
/// RGBA8 in the source color space, ready for an sRGB texture upload.
pub(all) enum Color {
  Raster(Int32)
  Basis(Int32, Int32, @mt.Image)
}

///|
fn declared(root : @json.Json, key : String) -> Bool raise @gltf.GltfError {
  let mut found = false
  guard root is Object(obj) else {
    raise @gltf.MalformedJson("document must be an object")
  }
  guard obj.get(key) is Some(value) else { return false }
  guard value is Array(names) else {
    raise @gltf.MalformedJson("expected an extension list")
  }
  for entry in names {
    guard @j.as_string(entry) is Some(s) else {
      raise @gltf.MalformedJson("invalid extension name")
    }
    if s == "KHR_texture_basisu" {
      found = true
    } else if key == "extensionsRequired" {
      raise @gltf.InvalidImage("unhandled required extension")
    }
  }
  found
}

///|
/// moongltf 0.2.2 does not expose textures[] on Gltf. Read that table
/// from the same JSON. Keep both parses paired, including the BIN payload.
pub fn open(
  text : String,
  bin_chunk? : Bytes,
) -> Document raise @gltf.GltfError {
  let model = @gltf.load_json(text, bin_chunk?)
  let root = @j.loads(text[:], @j.strict) catch {
    _ => raise @gltf.MalformedJson("unreadable texture table")
  }
  let used = declared(root, "extensionsUsed")
  let required = declared(root, "extensionsRequired")
  if required && !used {
    raise @gltf.InvalidImage("required extension absent from extensionsUsed")
  }
  {
    model,
    slots: @j.get_array(root, "textures").unwrap_or([]),
    used,
    required,
  }
}

///|
fn image_bytes(
  model : @gltf.Gltf,
  index : Int32,
  resolve : (String) -> Bytes?,
) -> BytesView raise @gltf.GltfError {
  guard model.images.get(index) is Some(image) else {
    raise @gltf.InvalidImage("bad BasisU image index")
  }
  if image.mime_type is Some(m) && m != "image/ktx2" {
    raise @gltf.InvalidImage("expected image/ktx2")
  }
  match (image.uri, image.buffer_view) {
    (Some(uri), None) => {
      if uri.has_prefix("data:") {
        let (kind, bytes) = @gltf.parse_data_uri(uri)
        guard kind == "image/ktx2" else {
          raise @gltf.InvalidImage("wrong data URI type")
        }
        return bytes[:]
      }
      guard resolve(uri) is Some(bytes) else {
        raise @gltf.InvalidImage("image not in the local asset map")
      }
      bytes[:]
    }
    (None, Some(i)) => {
      guard image.mime_type == Some("image/ktx2") &&
        model.buffer_views.get(i) is Some(v) &&
        model.buffers.get(v.buffer) is Some(buffer) else {
        raise @gltf.InvalidImage("missing embedded KTX2 data")
      }
      let a = v.byte_offset
      let n = v.byte_length
      guard a >= 0 && n > 0 && a <= buffer.length() - n else {
        raise @gltf.InvalidImage("KTX2 slice outside buffer")
      }
      buffer[a:a + n]
    }
    _ => raise @gltf.InvalidImage("choose a URI or a buffer view")
  }
}

///|
/// This is a strict base-color example, not a general glTF validator.
/// With prefer_core=true, an optional extension can be bypassed. A required
/// BasisU source always wins, and corrupt data is never hidden by a fallback.
pub fn Document::base_color(
  self : Document,
  material : Int32,
  max_side~ : Int32 = 4096,
  prefer_core~ : Bool = false,
  resolve~ : (String) -> Bytes? = _ => None,
) -> Color raise @gltf.GltfError {
  guard max_side > 0 && max_side <= 4096 else {
    raise @gltf.InvalidImage("max_side must be in 1..4096")
  }
  guard self.model.materials.get(material) is Some(m) &&
    m.pbr.base_color_texture is Some(t) &&
    self.slots.get(t) is Some(Object(slot)) else {
    raise @gltf.InvalidImage("missing base color texture")
  }
  let core = match slot.get("source") {
    None => None
    Some(n) => {
      guard @j.as_int(n) is Some(i) &&
        self.model.images.get(i) is Some(fallback) else {
        raise @gltf.InvalidImage("bad fallback index")
      }
      if fallback.mime_type == Some("image/ktx2") {
        raise @gltf.InvalidImage("KTX2 cannot be a core fallback")
      }
      Some(i)
    }
  }
  let extension = match slot.get("extensions") {
    None => None
    Some(Object(ext)) => ext.get("KHR_texture_basisu")
    _ => raise @gltf.InvalidImage("invalid texture extensions")
  }
  guard extension is Some(value) else {
    guard core is Some(i) else { raise @gltf.InvalidImage("no source") }
    return Raster(i)
  }
  guard self.used &&
    @j.get_int(value, "source") is Some(index) &&
    self.model.images.get(index) is Some(_) else {
    raise @gltf.InvalidImage("invalid or undeclared BasisU source")
  }
  if !self.required {
    guard core is Some(i) else {
      raise @gltf.InvalidImage("optional BasisU needs a core fallback")
    }
    if prefer_core {
      return Raster(i)
    }
  }
  let bytes = image_bytes(self.model, index, resolve)
  let texture = @mt.open_prefix(bytes, bytes.length().to_uint64()) catch {
    _ => raise @gltf.InvalidImage("unsupported or invalid KTX2")
  }
  let info = texture.info
  if info.compression == @mt.Compression::Zlib ||
    info.width % 4 != 0 ||
    info.height % 4 != 0 ||
    (info.flags & 1U) != 0U ||
    info.transfer != 2U ||
    info.primaries != 1U ||
    (info.channel != 0U && (info.codec == "ETC1S" || info.channel != 3U)) {
    raise @gltf.InvalidImage("expected a straight-alpha sRGB base color")
  }
  let level = texture.preview(max_side) catch {
    _ => raise @gltf.InvalidImage("invalid target")
  }
  if level.width > max_side || level.height > max_side {
    raise @gltf.InvalidImage("no existing mip fits the requested side")
  }
  let start = level.offset.to_int()
  let pixels = texture.decode_level(
    level.index,
    bytes[start:start + level.length],
    max_bytes=max_side * max_side * 4,
  ) catch {
    _ => raise @gltf.InvalidImage("could not decode the selected mip")
  }
  Basis(index, level.index, pixels)
}
