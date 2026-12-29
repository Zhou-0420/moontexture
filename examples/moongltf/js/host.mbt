// MIT · Zhou-0420. Small JS test host. No filesystem access.

///|
pub struct Handle {
  doc : @adapter.Document?
}

///|
#export_name("openDocument")
pub fn open_document(text : String, bin : Bytes) -> Handle {
  let doc = Some(@adapter.open(text, bin_chunk=bin)) catch { _ => None }
  { doc, }
}

///|
#export_name("meshCount")
pub fn mesh_count(h : Handle) -> Int32 {
  guard h.doc is Some(d) else { return -1 }
  d.model.meshes.length()
}

///|
#export_name("baseColor")
pub fn base_color(
  h : Handle,
  material : Int32,
  max_side : Int32,
  uri : String,
  known_file : Bytes,
) -> Bytes {
  guard h.doc is Some(d) else { return b"" }
  let color = d.base_color(material, max_side~, resolve=name => {
    if name == uri {
      Some(known_file)
    } else {
      None
    }
  }) catch {
    _ => return b""
  }
  match color {
    Basis(_, _, image) => image.pixels
    Raster(_) => b""
  }
}
