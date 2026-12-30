///|
/// Container and decoder errors. ByteCount stores (expected, received).
/// InvalidBlock gives the mip index and the column and row of the bad 4x4 block.
pub(all) suberror TextureError {
  InvalidContainer(String)
  Unsupported(String)
  Limit(String)
  InvalidLevel(Int32)
  ByteCount(Int32, Int32)
  Compression(String)
  InvalidBlock(Int32, Int32, Int32)
}

///|
/// KTX2 supercompression. Zlib is a container option outside KHR_texture_basisu.
#derive(Eq, ToJson)
pub(all) enum Compression {
  Raw
  Zstd
  Zlib
  BasisLZ
}

///|
/// Width and height refer to mip zero. Colour information is preserved as
/// numeric Khronos DFD values. No colour-space conversion is performed.
#derive(ToJson)
pub struct Info {
  codec : String
  alpha : Bool
  width : Int32
  height : Int32
  levels : Int32
  compression : Compression
  transfer : UInt32
  primaries : UInt32
  flags : UInt32
  channel : UInt32
  prefix_bytes : Int32
}

///|
/// A validated index. It owns metadata only and retains no mip pixel buffers.
pub struct Texture {
  info : Info
  priv etc : @etc1s.Decoder?
  priv container : @standard.Container
}

///|
/// The encoded mip occupies [offset, offset + length) in the original file.
/// rgba_bytes excludes any row alignment or GPU padding.
pub struct Level {
  index : Int32
  width : Int32
  height : Int32
  offset : UInt64
  length : Int32
  rgba_bytes : Int32
}

///|
/// Row-major RGBA8. The caller retains the original DFD semantics.
pub struct Image {
  width : Int32
  height : Int32
  pixels : Bytes
}

///|
fn container_error(e : @standard.ContainerError) -> TextureError {
  match e {
    @standard.ContainerError::Invalid(s) => InvalidContainer(s)
    @standard.ContainerError::Truncated(s) => InvalidContainer(s)
    @standard.ContainerError::Limit(s) => Limit(s)
    @standard.ContainerError::Unsupported(s) => Unsupported(s)
  }
}

///|
fn basis_error(e : @etc1s.Fault) -> TextureError {
  match e {
    @etc1s.Bad(s) => InvalidContainer(s)
    @etc1s.Unsupported(s) => Unsupported(s)
    @etc1s.Limit(s) => Limit(s)
  }
}

///|
/// Read the first 80 bytes to learn how much of the prefix to fetch.
/// file_size is the size of the entire source, including all mip payloads.
pub fn prefix_size(
  header : BytesView,
  file_size : UInt64,
) -> Int32 raise TextureError {
  let parsed = @standard.read_header(header, file_size, metadata_limit=1048576) catch {
    e => raise container_error(e)
  }
  parsed.prelude_size
}

///|
/// Parse only a bounded prefix. Use Texture::level to obtain a byte range.
/// The caller must read every range from the same source revision.
pub fn open_prefix(
  prefix : BytesView,
  file_size : UInt64,
) -> Texture raise TextureError {
  parse_prefix(prefix, file_size, deferred=false)
}

///|
/// For browsing many candidates, defer ETC1S codebook expansion until the
/// first decode. Invalid codebook contents are reported at that point.
/// Use open_prefix for eager verification. UASTC behavior is unchanged.
pub fn index_prefix(
  prefix : BytesView,
  file_size : UInt64,
) -> Texture raise TextureError {
  parse_prefix(prefix, file_size, deferred=true)
}

///|
/// Retained, unexpanded ETC1S streams only. Excludes expanded tables,
/// container metadata and mip data. Zero does not imply a successful decode.
pub fn Texture::pending_bytes(self : Texture) -> Int32 {
  match self.etc {
    Some(d) => d.pending_bytes()
    None => 0
  }
}

///|
fn parse_prefix(
  prefix : BytesView,
  file_size : UInt64,
  deferred~ : Bool,
) -> Texture raise TextureError {
  let container = @standard.open_prefix(
    prefix,
    file_size,
    metadata_limit=1048576,
  ) catch {
    e => raise container_error(e)
  }
  let h = container.header
  let d = container.descriptor
  guard (d.color_model == 166U || d.color_model == 163U) &&
    h.vk_format == 0U &&
    d.block_width == 4U &&
    d.block_height == 4U else {
    raise Unsupported("expected UASTC LDR or ETC1S 4x4")
  }
  guard h.depth == 0U &&
    h.height > 0U &&
    h.layer_count == 0U &&
    h.face_count == 1U else {
    raise Unsupported("only 2D, non-array, single-face textures")
  }
  guard h.width <= 4096U && h.height <= 4096U else {
    raise Limit("dimensions exceed 4096")
  }
  if container.metadata("KTXswizzle") is Some(s) &&
    s != b"rgba" &&
    s != b"rgba\x00" {
    raise Unsupported("channel swizzle")
  }
  if container.metadata("KTXorientation") is Some(v) &&
    v != b"rd" &&
    v != b"rd\x00" {
    raise Unsupported("expected orientation rd")
  }
  if container.metadata("KTXanimData") is Some(_) {
    raise Unsupported("animation")
  }
  let etc = if d.color_model == 163U {
    let decoder = @etc1s.prepare(container, prefix[:h.prelude_size], deferred~) catch {
      e => raise basis_error(e)
    }
    Some(decoder)
  } else {
    None
  }
  let compression : Compression = match h.scheme {
    0 => Raw
    1 if etc is Some(_) => BasisLZ
    2 => Zstd
    3 => Zlib
    _ => raise Unsupported("unsupported supercompression")
  }
  let sample = d.sample(0) catch { e => raise container_error(e) }
  let info : Info = {
    codec: if etc is Some(_) {
      "ETC1S"
    } else {
      "UASTC"
    },
    alpha: if etc is Some(_) {
      d.sample_count == 2
    } else {
      sample.channel_type == 3U
    },
    width: h.width.reinterpret_as_int(),
    height: h.height.reinterpret_as_int(),
    levels: h.levels,
    compression,
    transfer: d.transfer_function,
    primaries: d.color_primaries,
    flags: d.flags,
    channel: sample.channel_type,
    prefix_bytes: h.prelude_size,
  }
  { info, container, etc, }
}

///|
/// Inspect a whole KTX2 without decompressing any pixel data.
pub fn inspect(file : Bytes) -> Texture raise TextureError {
  open_prefix(file[:], file.length().to_uint64())
}

///|
/// Get encoded and output sizes without allocating pixels.
pub fn Texture::level(
  self : Texture,
  index : Int32,
) -> Level raise TextureError {
  guard index >= 0 && index < self.info.levels else {
    raise InvalidLevel(index)
  }
  let entry = self.container.level(index) catch {
    e => raise container_error(e)
  }
  let width = entry.width.reinterpret_as_int()
  let height = entry.height.reinterpret_as_int()
  let count = (width + 3) / 4 * ((height + 3) / 4) * 16
  if self.etc is None && entry.decoded_bytes != count.to_uint64() {
    raise InvalidContainer("UASTC mip byte count disagrees with its dimensions")
  }
  if entry.span.length > 25165824UL {
    raise Limit("encoded mip exceeds 24 MiB")
  }
  {
    index,
    width,
    height,
    offset: entry.span.offset,
    length: entry.span.length.to_int(),
    rgba_bytes: width * height * 4,
  }
}

///|
/// Pick the largest existing mip within max_side. If none fits, choose the
/// smallest available one. Inspect its size before decoding or set max_bytes.
pub fn Texture::preview(
  self : Texture,
  max_side : Int32,
) -> Level raise TextureError {
  if max_side < 1 {
    raise Limit("max_side must be positive")
  }
  for i in 0..<self.info.levels {
    let level = self.level(i)
    if level.width <= max_side && level.height <= max_side {
      return level
    }
  }
  self.level(self.info.levels - 1)
}

///|
fn inflate(
  self : Texture,
  l : Level,
  encoded : BytesView,
) -> Bytes raise TextureError {
  if encoded.length() != l.length {
    raise ByteCount(l.length, encoded.length())
  }
  let limit = (l.width + 3) / 4 * ((l.height + 3) / 4) * 16
  @transform.decode_mip(self.container, l.index, encoded, output_limit=limit) catch {
    @transform.TransformError::Limit(s) => raise Limit(s)
    @transform.TransformError::Invalid(s) => raise InvalidContainer(s)
    @transform.TransformError::Codec(s) => raise Compression(s)
  }
}

///|
fn get_payload(file : Bytes, l : Level) -> BytesView raise TextureError {
  // Narrow a file position only after it is proven to fit this actual buffer.
  if l.offset + l.length.to_uint64() > file.length().to_uint64() {
    raise InvalidContainer("mip lies outside the supplied file")
  }
  let start = l.offset.to_int()
  file[start:start + l.length]
}

///|
/// Remove only the outer compression. The result is still UASTC LDR data.
pub fn read_blocks(file : Bytes, index : Int32) -> Bytes raise TextureError {
  let t = inspect(file)
  if t.etc is Some(_) {
    raise Unsupported("ETC1S requires the file codebooks; use decode_level")
  }
  let l = t.level(index)
  inflate(t, l, get_payload(file, l))
}

///|
/// Decode one encoded range. max_bytes bounds the RGBA output, not total
/// process memory. The output size is checked before decompression.
pub fn Texture::decode_level(
  self : Texture,
  index : Int32,
  encoded : BytesView,
  max_bytes~ : Int32 = 67108864,
) -> Image raise TextureError {
  let l = self.level(index)
  if max_bytes < l.rgba_bytes {
    raise Limit("RGBA output exceeds caller budget")
  }
  if self.etc is Some(decoder) {
    if encoded.length() != l.length {
      raise ByteCount(l.length, encoded.length())
    }
    let pixels = decoder.pixels(index, encoded) catch {
      e => raise basis_error(e)
    }
    return { width: l.width, height: l.height, pixels, }
  }
  let blocks = inflate(self, l, encoded)
  let pixels = @uastc.decode(blocks, l.width, l.height) catch {
    @uastc.BlockError::InvalidBlock(x, y) => raise InvalidBlock(index, x, y)
    @uastc.BlockError::ByteCount(want, got) => raise ByteCount(want, got)
    @uastc.BlockError::Dimensions(_, _) =>
      raise Limit("unsupported image dimensions")
  }
  { width: l.width, height: l.height, pixels, }
}

///|
/// Decode one mip directly from an in-memory KTX2.
pub fn decode(
  file : Bytes,
  index : Int32,
  max_bytes~ : Int32 = 67108864,
) -> Image raise TextureError {
  let t = inspect(file)
  let l = t.level(index)
  t.decode_level(index, get_payload(file, l), max_bytes~)
}
