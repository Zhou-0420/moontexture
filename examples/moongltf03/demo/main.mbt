// MIT · Zhou-0420. A synthetic 4x4 UASTC texture has red, green and blue mips.

///|
/// Keep this session as long as the document and its external assets are unchanged.
fn preview(s : @bridge.Session, side : Int32) -> Bytes raise @gltf.GltfError {
  match s.load(0, BaseColor, max_side=side) {
    Core(i) =>
      raise @gltf.GltfError::InvalidImage(
        "hand image \{i} back to the raster loader",
      )
    Pixels(_, _, image) => @png.encode(@bridge.raster(image))
  }
}

///|
fn run() -> Unit raise {
  let doc = @gltf.load_json(fixture, strict=true)
  let s = @bridge.Session::new(doc, pixel_bytes=128)
  let small = preview(s, 2)
  let detail = preview(s, 4)
  let again = preview(s, 2)
  assert_true(again == small && detail != small)
  let counts = s.stats()
  assert_eq(counts.decodes, 2)
  assert_eq(counts.hits, 1)
  assert_eq(s.resolutions().0, 2)
  println(
    "2x2 -> 4x4 -> 2x2 | 2 decodes, 1 pixel hit, \{counts.bytes} bytes cached",
  )
}

///|
fn main {
  run() catch {
    err => abort("Preview failed: \{err}")
  }
}

///|
let fixture : String =
  #|{
  #|  "asset":{"version":"2.0"},
  #|  "extensionsUsed":["KHR_texture_basisu"],
  #|  "extensionsRequired":["KHR_texture_basisu"],
  #|  "images":[{"uri":"data:image/ktx2;base64,q0tUWCAyMLsNChoKAAAAAAEAAAAEAAAABAAAAAAAAAAAAAAAAQAAAAMAAAAAAAAAmAAAACwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADwAAAAAAAAABAAAAAAAAAAEAAAAAAAAADgAAAAAAAAABAAAAAAAAAAEAAAAAAAAADQAAAAAAAAABAAAAAAAAAAEAAAAAAAAAAsAAAAAAAAAAIAKACmAQIAAwMAABAAAAAAAAAAAAB/AwAAAAAAAAAA/////wAAAAAAAAAAAAAAABcA4P8fAAAAAAAAAAAAAAAX4B/gHwAAAAAAAAAAAAAA9x8A4B8AAAAAAAAAAAAAAA=="}],
  #|  "textures":[{"extensions":{"KHR_texture_basisu":{"source":0}}}],
  #|  "materials":[{"pbrMetallicRoughness":{"baseColorTexture":{"index":0}}}]
  #|}
