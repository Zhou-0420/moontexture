// MIT · Zhou-0420. This reader is only for the pinned lamp fixture.
// Texture clients can omit it. The host applies the fixture's identity transforms.

///|
fn pack_mesh(model : @gltf.Gltf, index : Int32) -> Bytes raise @gltf.GltfError {
  guard model.meshes.get(index) is Some(m) &&
    m.primitives.length() == 1 &&
    m.primitives.get(0) is Some(p) &&
    p.mode == 4 &&
    p.material is Some(mat) &&
    p.indices is Some(idx) &&
    p.attributes.get("POSITION") is Some(pos) &&
    p.attributes.get("NORMAL") is Some(norm) &&
    p.attributes.get("TEXCOORD_0") is Some(uv) else {
    return b""
  }
  let xyz = @gltf.read_accessor_f32(model, pos)
  let normal = @gltf.read_accessor_f32(model, norm)
  let st = @gltf.read_accessor_f32(model, uv)
  let triangles = @gltf.read_accessor_u32(model, idx)
  let n = xyz.length() / 3
  guard n >= 3 &&
    n <= 30000 &&
    xyz.length() == 3 * n &&
    normal.length() == 3 * n &&
    st.length() == 2 * n &&
    triangles.length() > 0 &&
    triangles.length() <= 40000 &&
    triangles.length() % 3 == 0 else {
    return b""
  }
  let data = Buffer(capacity=12 + 32 * n + 4 * triangles.length())
  data.write_int_le(mat)
  data.write_int_le(n)
  data.write_int_le(triangles.length())
  for i in 0..<n {
    for j in 0..<3 {
      data.write_float_le(xyz[3 * i + j])
    }
    for j in 0..<3 {
      data.write_float_le(normal[3 * i + j])
    }
    for j in 0..<2 {
      data.write_float_le(st[2 * i + j])
    }
  }
  for i in triangles {
    guard i < n.reinterpret_as_uint() else { return b"" }
    data.write_uint_le(i)
  }
  data.to_bytes()
}

///|
#export_name("lampMesh")
pub fn lamp_mesh(v : View, index : Int32) -> Bytes {
  guard v.doc is Some(model) else { return b"" }
  pack_mesh(model, index) catch {
    _ => b""
  }
}
