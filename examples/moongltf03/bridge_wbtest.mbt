// Synthetic UASTC mode 8. The three mips are red, green and blue.

///|
let encoded : String = "q0tUWCAyMLsNChoKAAAAAAEAAAAEAAAABAAAAAAAAAAAAAAAAQAAAAMAAAAAAAAAmAAAACwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADwAAAAAAAAABAAAAAAAAAAEAAAAAAAAADgAAAAAAAAABAAAAAAAAAAEAAAAAAAAADQAAAAAAAAABAAAAAAAAAAEAAAAAAAAAAsAAAAAAAAAAIAKACmAQIAAwMAABAAAAAAAAAAAAB/AwAAAAAAAAAA/////wAAAAAAAAAAAAAAABcA4P8fAAAAAAAAAAAAAAAX4B/gHwAAAAAAAAAAAAAA9x8A4B8AAAAAAAAAAAAAAA=="

///|
let material : String = "\"materials\":[{\"pbrMetallicRoughness\":{\"baseColorTexture\":{\"index\":0}},\"normalTexture\":{\"index\":0},\"emissiveTexture\":{\"index\":0}}]"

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
test "cold material load bypasses a second JSON parse and duplicate resolution" {
  let doc = @gltf.load_json(scene(embedded))
  let s = Session::new(doc)
  guard s.load(0, BaseColor) is Pixels(1, 0, full) else { fail("expected red") }
  let out = raster(full)
  assert_true(out.width == 4 && out.height == 4 && out.pixels == full.pixels)
  assert_true(
    !out.premultiplied && out.pixels[:4].to_owned() == b"\xff\x00\x00\xff",
  )
  assert_eq(s.resolutions().0, 1)
  assert_eq(s.stats().decodes, 1)
  assert_true(s.load(0, Emissive) is Pixels(1, 0, _))
  assert_eq(s.stats().hits, 1)
  assert_eq(s.resolutions().0, 1)
}

///|
test "one document, several mips, warm re-entry" {
  let s = Session::new(@gltf.load_json(scene(embedded)))
  guard s.inspect(0, BaseColor) is Basis(1, info) else {
    fail("expected Basis")
  }
  assert_eq(info.levels, 3)
  assert_eq(s.stats().decodes, 0)
  assert_eq(s.stats().images, 0)
  assert_true(s.inspect(0, BaseColor) is Basis(1, _))
  assert_eq(s.resolutions().0, 1)
  guard s.load(0, BaseColor, max_side=3) is Pixels(1, 1, mid) else {
    fail("green")
  }
  assert_true(
    mid.width == 2 && mid.pixels[:4].to_owned() == b"\x00\xff\x00\xff",
  )
  guard s.load(0, BaseColor, max_side=1) is Pixels(1, 2, tiny) else {
    fail("blue")
  }
  assert_true(tiny.pixels == b"\x00\x00\xff\xff")
  assert_true(s.load(0, BaseColor, max_side=2) is Pixels(1, 1, _))
  assert_eq(s.stats().hits, 1)
  assert_eq(s.stats().bytes, 20)
  s.clear()
  assert_eq(s.stats().plans, 0)
  assert_eq(s.stats().bytes, 0)
  assert_eq(s.stats().decodes, 2)
  assert_true(s.load(0, BaseColor, max_side=1) is Pixels(1, 2, _))
  assert_eq(s.stats().decodes, 3)
}

///|
test "a cached color image cannot silently become a normal map" {
  let s = Session::new(@gltf.load_json(scene(embedded)), allow_bt709_data=true)
  assert_true(s.load(0, BaseColor) is Pixels(_, _, _))
  assert_true((Ok(s.load(0, Normal)) catch { e => Err(e) }) is Err(_))
  assert_eq(s.stats().hits, 0)
  assert_eq(s.stats().decodes, 1)
  assert_eq(s.resolutions().0, 1)
}

///|
test "encoded replay under a tiny pixel budget does not resolve twice" {
  let s = Session::new(
    @gltf.load_json(scene(embedded)),
    pixel_bytes=4,
    encoded_bytes=32,
  )
  for _ in 0..<2 {
    assert_true(s.load(0, BaseColor) is Pixels(1, 0, _))
  }
  assert_eq(s.resolutions().0, 1)
  assert_eq(s.stats().bytes, 0)
  assert_eq(s.stats().encoded_bytes, 16)
  assert_eq(s.stats().encoded_hits, 1)
  assert_eq(s.stats().decodes, 2)
  assert_eq(s.stats().hits, 0)
  s.clear()
  assert_eq(s.stats().encoded_bytes, 0)
}

///|
test "cached pixels remain usable after the decode plan is discarded" {
  let resolver : Memory = { file: data(), calls: 0, }
  let doc = @gltf.load_json(scene("{\"uri\":\"albedo.ktx2\"}"))
  let s = Session::new(doc, resolver~, pixel_bytes=128, max_plans=0)
  assert_true(s.load(0, BaseColor, max_side=2) is Pixels(1, 1, _))
  assert_eq(s.stats().plans, 0)
  assert_eq(s.stats().bytes, 16)
  assert_true(s.load(0, Emissive, max_side=3) is Pixels(1, 1, _))
  assert_eq(resolver.calls, 1)
  assert_eq(s.stats().hits, 1)
  assert_true(s.load(0, BaseColor, max_side=4) is Pixels(1, 0, _))
  assert_eq(resolver.calls, 2)
  assert_eq(s.stats().decodes, 2)
}

///|
test "two texture images share a single plan slot without evicting warm pixels" {
  let text = "{\"asset\":{\"version\":\"2.0\"}," +
    declared_used +
    required_basis +
    "\"images\":[" +
    embedded +
    "," +
    embedded +
    "]," +
    "\"textures\":[{" +
    extension +
    "},{\"extensions\":{\"KHR_texture_basisu\":{\"source\":0}}}]," +
    "\"materials\":[{\"pbrMetallicRoughness\":{\"baseColorTexture\":{\"index\":0}},\"emissiveTexture\":{\"index\":1}}]}"
  let s = Session::new(@gltf.load_json(text), max_plans=1, pixel_bytes=8)
  assert_true(s.load(0, BaseColor, max_side=1) is Pixels(1, 2, _))
  assert_true(s.load(0, Emissive, max_side=1) is Pixels(0, 2, _))
  assert_eq(s.stats().plans, 1)
  assert_eq(s.stats().images, 2)
  assert_true(s.inspect(0, BaseColor) is Basis(1, _))
  assert_true(s.load(0, BaseColor, max_side=1) is Pixels(1, 2, _))
  assert_eq(s.stats().hits, 1)
  assert_eq(s.resolutions().0, 2)
  assert_true(s.load(0, BaseColor, max_side=2) is Pixels(1, 1, _))
  assert_eq(s.resolutions().0, 3)
  assert_eq(s.stats().decodes, 3)
}

///|
test "zero cache still decodes once per request" {
  let s = Session::new(@gltf.load_json(scene(embedded)), pixel_bytes=0)
  for _ in 0..<2 {
    assert_true(s.load(0, BaseColor) is Pixels(1, 0, _))
  }
  assert_eq(s.stats().plans, 0)
  assert_eq(s.stats().images, 0)
  assert_eq(s.stats().decodes, 2)
  assert_eq(s.resolutions().0, 2)
}

///|
test "optional fallback returns an index without any file access" {
  let s = Session::new(@gltf.load_json(scene(embedded)))
  assert_true(s.load(0, BaseColor, prefer_core=true) is Core(0))
  assert_true(s.inspect(0, BaseColor, prefer_core=true) is Raster(0))
  assert_eq(s.resolutions().0, 0)
  let png = Session::new(
    @gltf.load_json(scene(embedded, options="", slot="\"source\":0")),
  )
  assert_true(png.load(0, BaseColor) is Core(0))
  assert_eq(png.resolutions().0, 0)
}

///|
test "required BasisU wins even when core is preferred" {
  let s = Session::new(
    @gltf.load_json(
      scene(embedded, options=declared_used + required_basis, slot=extension),
    ),
  )
  assert_true(s.load(0, BaseColor, prefer_core=true) is Pixels(1, 0, _))
}

///|
test "selected external bytes are provided by the existing loader resolver" {
  let model = @gltf.load_json(scene("{\"uri\":\"albedo.ktx2\"}"))
  let s = Session::new(model)
  assert_true((Ok(s.load(0, BaseColor)) catch { e => Err(e) }) is Err(_))
  assert_eq(s.stats().images, 0)
  let resolver : Memory = { file: data(), calls: 0, }
  let client = Session::new(model, resolver~)
  assert_true(client.load(0, BaseColor) is Pixels(1, 0, _))
  assert_true(client.load(0, BaseColor) is Pixels(1, 0, _))
  assert_eq(resolver.calls, 1)
}

///|
priv struct Memory {
  mut file : Bytes
  mut calls : Int32
}

///|
impl @gltf.BufferResolver for Memory with fn resolve_bytes(self, name) {
  self.calls += 1
  guard name == "albedo.ktx2" else {
    raise @gltf.GltfError::InvalidImage("unexpected path")
  }
  self.file
}

///|
test "size changes on a miss are rejected before slicing" {
  let resolver : Memory = { file: data(), calls: 0, }
  let s = Session::new(
    @gltf.load_json(scene("{\"uri\":\"albedo.ktx2\"}")),
    resolver~,
  )
  assert_true(s.load(0, BaseColor, max_side=2) is Pixels(1, 1, _))
  resolver.file = b"short"
  assert_true((Ok(s.load(0, BaseColor)) catch { e => Err(e) }) is Err(_))
  assert_eq(s.stats().decodes, 1)
  assert_eq(resolver.calls, 2)
}

///|
test "deny traversing URIs before calling the resolver" {
  let resolver : Memory = { file: data(), calls: 0, }
  let s = Session::new(
    @gltf.load_json(scene("{\"uri\":\"../albedo.ktx2\"}")),
    resolver~,
  )
  assert_true((Ok(s.load(0, BaseColor)) catch { e => Err(e) }) is Err(_))
  assert_eq(resolver.calls, 0)
}

///|
test "embedded image buffer views use the loader's exact offset" {
  let bytes = b"1234" + data() + b"5678"
  let n = bytes.length()
  let layout = "\"buffers\":[{\"byteLength\":\{n}}],\"bufferViews\":[{\"buffer\":0,\"byteOffset\":4,\"byteLength\":\{n - 8}}],"
  let text = scene(
    "{\"bufferView\":0,\"mimeType\":\"image/ktx2\"}",
    options=declared_used + layout,
  )
  let s = Session::new(@gltf.load_json(text, bin_chunk=bytes))
  guard s.load(0, BaseColor, max_side=1) is Pixels(1, 2, p) else {
    fail("bad view")
  }
  assert_true(p.pixels == b"\x00\x00\xff\xff")
  assert_eq(s.resolutions().1, (n - 8).to_uint64())
}

///|
test "truncated files, bad references and wrong MIME types fail without fallback" {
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
      scene("{\"uri\":\"data:image/png;base64," + encoded + "\"}"),
      scene("{\"uri\":\"data:image/ktx2;base64,AAECAw==\"}"),
      scene(
        "{\"uri\":\"data:image/ktx2;base64," +
        encoded +
        "\",\"mimeType\":\"image/png\"}",
      ),
      scene("{\"uri\":\"albedo.ktx2\",\"bufferView\":0}"),
      scene("{\"bufferView\":0}"),
    ] {
    assert_true(
      (Ok(Session::new(@gltf.load_json(text)).load(0, BaseColor)) catch {
        e => Err(e)
      })
      is Err(_),
    )
  }
}

///|
test "reject missing slots, materials and output sizes" {
  let s = Session::new(@gltf.load_json(scene(embedded)))
  for i in [-1, 1, 100] {
    assert_true((Ok(s.load(i, BaseColor)) catch { e => Err(e) }) is Err(_))
  }
  for side in [-1, 0, 4097] {
    assert_true(
      (Ok(s.load(0, BaseColor, max_side=side)) catch { e => Err(e) }) is Err(_),
    )
  }
  for role in [Occlusion, MetallicRoughness] {
    assert_true((Ok(s.load(0, role)) catch { e => Err(e) }) is Err(_))
  }
  assert_eq(s.resolutions().0, 0)
}
