///|
/// JavaScript exports are byte-oriented. inspect returns JSON including the
/// DFD fields, or an error object. decode and unpack return an empty buffer
/// on failure. The MoonBit API exposes structured exceptions instead.
fn tag(e : @texture.TextureError) -> String {
  match e {
    @texture.TextureError::InvalidContainer(_) => "container"
    @texture.TextureError::Unsupported(_) => "unsupported"
    @texture.TextureError::Limit(_) => "limit"
    @texture.TextureError::InvalidLevel(_) => "level"
    @texture.TextureError::ByteCount(_, _) => "length"
    @texture.TextureError::Compression(_) => "compression"
    @texture.TextureError::InvalidBlock(_, _, _) => "block"
  }
}

///|
#export_name("inspect")
pub fn describe(file : Bytes) -> String {
  let t = @texture.inspect(file) catch {
    e => {
      let detail : Json = { "error": tag(e) }
      return detail.stringify()
    }
  }
  @json.ToJson::to_json(t.info).stringify()
}

///|
#export_name("decode")
pub fn decode(file : Bytes, index : Int32) -> Bytes {
  @texture.decode(file, index).pixels catch {
    _ => b""
  }
}

///|
#export_name("readBlocks")
pub fn blocks(file : Bytes, index : Int32) -> Bytes {
  @texture.read_blocks(file, index) catch {
    _ => b""
  }
}

///|
#export_name("unpack")
pub fn unpack(data : Bytes, w : Int32, h : Int32) -> Bytes {
  @uastc.unpack(data, w, h)
}
