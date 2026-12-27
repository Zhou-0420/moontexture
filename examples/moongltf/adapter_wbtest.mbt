// Synthetic UASTC mode 8. The three mips are red, green and blue.

///|
let encoded : String = "q0tUWCAyMLsNChoKAAAAAAEAAAAEAAAABAAAAAAAAAAAAAAAAQAAAAMAAAAAAAAAmAAAACwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADwAAAAAAAAABAAAAAAAAAAEAAAAAAAAADgAAAAAAAAABAAAAAAAAAAEAAAAAAAAADQAAAAAAAAABAAAAAAAAAAEAAAAAAAAAAsAAAAAAAAAAIAKACmAQIAAwMAABAAAAAAAAAAAAB/AwAAAAAAAAAA/////wAAAAAAAAAAAAAAABcA4P8fAAAAAAAAAAAAAAAX4B/gHwAAAAAAAAAAAAAA9x8A4B8AAAAAAAAAAAAAAA=="

///|
let material : String = "\"materials\":[{\"pbrMetallicRoughness\":{\"baseColorTexture\":{\"index\":0}}}]"

///|
let declared_used : String = "\"extensionsUsed\":[\"KHR_texture_basisu\"],"

///|
let required_basis : String = "\"extensionsRequired\":[\"KHR_texture_basisu\"],"

///|
let extension : String = "\"extensions\":{\"KHR_texture_basisu\":{\"source\":1}}"

///|
let embedded : String = "{\"uri\":\"data:image/ktx2;base64," + encoded + "\"}"

///|
fn scene(
  payload : String,
  options~ : String = declared_used,
  slot~ : String = "\"source\":0," + extension,
) -> String {
  "{\"asset\":{\"version\":\"2.0\"}," +
  options +
  "\"images\":[{\"uri\":\"fallback.png\"}," +
  payload +
  "],\"textures\":[{" +
  slot +
  "}]," +
  material +
  "}"
}

///|
fn data() -> Bytes raise @gltf.GltfError {
  @gltf.parse_data_uri("data:image/ktx2;base64," + encoded).1
}

///|
test "a texture slot and its BasisU source are distinct indices" {
  let doc = open(scene(embedded))
  guard doc.base_color(0) is Basis(1, 0, full) else { fail("expected red") }
  assert_eq(full.width, 4)
  assert_true(full.pixels[:4].to_owned() == b"\xff\x00\x00\xff")
  guard doc.base_color(0, max_side=2) is Basis(1, 1, mid) else {
    fail("expected green")
  }
  assert_eq(mid.width, 2)
  assert_true(mid.pixels[:4].to_owned() == b"\x00\xff\x00\xff")
  guard doc.base_color(0, max_side=1) is Basis(1, 2, tiny) else {
    fail("expected blue")
  }
  assert_true(tiny.pixels == b"\x00\x00\xff\xff")
}

///|
test "raster slots and explicit fallback use the core source" {
  let doc = open(scene(embedded))
  assert_true(doc.base_color(0, prefer_core=true) is Raster(0))
  let png = open(scene(embedded, options="", slot="\"source\":0"))
  assert_true(png.base_color(0) is Raster(0))
}

///|
test "a required BasisU source has priority and can omit its fallback" {
  let doc = open(
    scene(embedded, options=declared_used + required_basis, slot=extension),
  )
  assert_true(doc.base_color(0, prefer_core=true) is Basis(1, 0, _))
}

///|
test "external assets are resolved by the caller, never fetched implicitly" {
  let doc = open(scene("{\"uri\":\"albedo.ktx2\"}"))
  assert_true((Ok(doc.base_color(0)) catch { e => Err(e) }) is Err(_))
  let bytes = data()
  let selected = doc.base_color(0, resolve=uri => {
    if uri == "albedo.ktx2" {
      Some(bytes)
    } else {
      None
    }
  })
  assert_true(selected is Basis(1, 0, _))
}

///|
test "buffer views select the exact embedded payload at a nonzero offset" {
  let bytes = b"1234" + data()
  let n = bytes.length()
  let layout = "\"buffers\":[{\"byteLength\":\{n}}],\"bufferViews\":[{\"buffer\":0,\"byteOffset\":4,\"byteLength\":\{n - 4}}],"
  let doc = open(
    scene(
      "{\"bufferView\":0,\"mimeType\":\"image/ktx2\"}",
      options=declared_used + layout,
    ),
    bin_chunk=bytes,
  )
  guard doc.base_color(0, max_side=1) is Basis(1, 2, p) else {
    fail("bad view")
  }
  assert_true(p.pixels == b"\x00\x00\xff\xff")
  let short = open(
    scene(
      "{\"bufferView\":0,\"mimeType\":\"image/ktx2\"}",
      options=declared_used + layout,
    ),
    bin_chunk=b"bad",
  )
  assert_true((Ok(short.base_color(0)) catch { e => Err(e) }) is Err(_))
}

///|
test "broken bindings do not silently turn into raster images" {
  for
    text in [
      scene(embedded, options=""),
      scene(embedded, options=required_basis),
      scene(embedded, slot=extension),
      scene(embedded, slot="\"source\":7," + extension),
      scene(
        embedded,
        slot="\"source\":0,\"extensions\":{\"KHR_texture_basisu\":{\"source\":9}}",
      ),
      scene(
        embedded,
        slot="\"source\":0,\"extensions\":{\"KHR_texture_basisu\":{}}",
      ),
      scene(embedded, slot="\"source\":0,\"extensions\":false"),
      scene(embedded, options="\"extensionsRequired\":[\"unknown\"],"),
      scene("{\"uri\":\"data:image/png;base64," + encoded + "\"}"),
      scene("{\"uri\":\"data:image/ktx2;base64,AAECAw==\"}"),
      scene(
        "{\"uri\":\"data:image/ktx2;base64," +
        encoded +
        "\",\"mimeType\":\"image/png\"}",
      ),
      scene("{\"uri\":\"albedo.ktx2\",\"bufferView\":0}"),
    ] {
    assert_true((Ok(open(text).base_color(0)) catch { e => Err(e) }) is Err(_))
  }
}

///|
test "bad material or budget cannot produce an image" {
  let doc = open(scene(embedded))
  for index in [-1, 1, 100] {
    assert_true((Ok(doc.base_color(index)) catch { e => Err(e) }) is Err(_))
  }
  for side in [-1, 0, 4097] {
    assert_true(
      (Ok(doc.base_color(0, max_side=side)) catch { e => Err(e) }) is Err(_),
    )
  }
}
