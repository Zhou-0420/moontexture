// MIT · Zhou-0420. A JS demonstration host. Only explicitly supplied bytes.

///|
struct Files {
  map : Map[String, Bytes]
  mut locked : Bool
}

///|
impl @gltf.BufferResolver for Files with fn resolve_bytes(self, name) {
  guard self.map.get(name) is Some(raw) else {
    raise @gltf.GltfError::IoError("asset not supplied")
  }
  raw
}

///|
#export_name("files")
pub fn files() -> Files {
  { map: {}, locked: false, }
}

///|
#export_name("put")
pub fn put(f : Files, path : String, data : Bytes) -> Bool {
  if f.locked || path == "" || f.map.contains(path) || path.has_prefix("data:") {
    return false
  }
  let safe = @gltf.check_safe_uri(path) catch { _ => return false }
  if safe != path {
    return false
  }
  f.map[path] = data
  true
}

///|
struct View {
  doc : @gltf.Gltf?
  session : @bridge.Session?
  meshes : Int32
  materials : Int32
  error : String
}

///|
fn message(e : @gltf.GltfError) -> String {
  match e {
    InvalidImage(reason) | IoError(reason) => reason
    PathDenied(_) => "external path denied"
    InvalidDataUri(_) => "invalid data URI"
    UnsupportedExtension(_) => "unhandled required extension"
    Exceeded(_) => "document limit exceeded"
    _ => "invalid or unsupported glTF document"
  }
}

///|
fn invalid(reason : String) -> View {
  { doc: None, session: None, meshes: 0, materials: 0, error: reason, }
}

///|
fn connect(
  g : @gltf.Gltf,
  f : Files,
  pixels : Int32,
  encoded : Int32,
  allow_bt709 : Bool,
) -> View {
  if pixels < 0 || encoded < 0 {
    return invalid("negative cache budget")
  }
  f.locked = true
  let session = @bridge.Session::new(
    g,
    resolver=f,
    pixel_bytes=pixels,
    encoded_bytes=encoded,
    allow_bt709_data=allow_bt709,
  )
  {
    doc: Some(g),
    session: Some(session),
    meshes: g.meshes.length(),
    materials: g.materials.length(),
    error: "",
  }
}

///|
#export_name("openJSON")
pub fn open_json(
  text : String,
  f : Files,
  pixels : Int32,
  encoded : Int32,
  allow_bt709 : Bool,
) -> View {
  let model = @gltf.load_json(text, resolver=f, strict=true) catch {
    e => return invalid(message(e))
  }
  connect(model, f, pixels, encoded, allow_bt709)
}

///|
#export_name("openGLB")
pub fn open_glb(
  data : Bytes,
  f : Files,
  pixels : Int32,
  encoded : Int32,
  allow_bt709 : Bool,
) -> View {
  let model = @gltf.load_glb(data[:], resolver=f, strict=true) catch {
    e => return invalid(message(e))
  }
  connect(model, f, pixels, encoded, allow_bt709)
}

///|
#export_name("report")
pub fn report(v : View) -> String {
  guard v.session is Some(session) else {
    let result : Json = { "error": v.error }
    return result.stringify()
  }
  let (reads, bytes) = session.resolutions()
  let result : Json = {
    "meshes": v.meshes,
    "materials": v.materials,
    "resolutions": reads,
    "resolvedBytes": bytes.to_double(),
    "pendingBytes": session.pending_bytes().to_double(),
    "cache": session.stats(),
  }
  result.stringify()
}

///|
#export_name("clear")
pub fn clear(v : View) -> Unit {
  if v.session is Some(session) {
    session.clear()
  }
}

///|
fn role(name : String) -> @bridge.Role raise @gltf.GltfError {
  match name {
    "baseColor" => BaseColor
    "emissive" => Emissive
    "normal" => Normal
    "metallicRoughness" => MetallicRoughness
    "occlusion" => Occlusion
    _ => raise @gltf.GltfError::InvalidImage("unknown role")
  }
}

///|
fn problem(reason : String) -> String {
  let err : Json = { "error": reason }
  err.stringify()
}

///|
#export_name("inspectMap")
pub fn inspect_map(
  v : View,
  index : Int32,
  name : String,
  core : Bool,
) -> String {
  guard v.session is Some(session) else { return problem(v.error) }
  let source = session.inspect(index, role(name), prefer_core=core) catch {
    e => return problem(message(e))
  }
  let result : Json = match source {
    Raster(i) => { "kind": "core", "image": i }
    Basis(i, info) => { "kind": "ktx2", "image": i, "info": info }
  }
  result.stringify()
}

///|
struct Frame {
  meta : String
  pixels : Bytes
  png : () -> Bytes
}

///|
fn empty(meta : String) -> Frame {
  { meta, pixels: b"", png: () => b"", }
}

///|
#export_name("loadMap")
pub fn load_map(
  v : View,
  index : Int32,
  name : String,
  max_side : Int32,
  core : Bool,
) -> Frame {
  guard v.session is Some(session) else { return empty(problem(v.error)) }
  let result = session.load(index, role(name), max_side~, prefer_core=core) catch {
    e => return empty(problem(message(e)))
  }
  match result {
    Core(i) => {
      let data : Json = { "kind": "core", "image": i }
      empty(data.stringify())
    }
    Pixels(i, mip, image) => {
      let data : Json = {
        "kind": "ktx2",
        "image": i,
        "mip": mip,
        "width": image.width,
        "height": image.height,
      }
      {
        meta: data.stringify(),
        pixels: image.pixels,
        png: () => {
          let raster = @bridge.raster(image) catch { _ => return b"" }
          @png.encode(raster)
        },
      }
    }
  }
}

///|
#export_name("describe")
pub fn describe(f : Frame) -> String {
  f.meta
}

///|
#export_name("pixels")
pub fn pixels(f : Frame) -> Bytes {
  f.pixels
}

///|
#export_name("png")
pub fn png(f : Frame) -> Bytes {
  (f.png)()
}
