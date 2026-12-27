///|
/// All offsets in a plane are relative to its own encoded mip.
priv struct Slices {
  rgb : (Int32, Int32)
  alpha : (Int32, Int32)?
  width : Int32
  height : Int32
  length : Int32
}

///|
/// Per-file read-only state. Do not retain a view of the source buffer.
struct Decoder {
  layers : Array[Slices]
  palette : Palette
}

///|
fn relative(
  s : @standard.Span,
  l : @standard.Span,
) -> (Int32, Int32) raise Fault {
  guard s.offset >= l.offset &&
    s.offset - l.offset <= l.length &&
    s.length <= l.length - (s.offset - l.offset) &&
    s.length > 0UL else {
    raise Bad("slice outside mip")
  }
  let start = (s.offset - l.offset).to_int()
  (start, start + s.length.to_int())
}

///|
pub fn prepare(
  c : @standard.Container,
  prefix : BytesView,
) -> Decoder raise Fault {
  let h = c.header
  let d = c.descriptor
  guard c.basis_global is Some(g) else { raise Bad("missing BasisLZ data") }
  let layers : Array[Slices] = []
  guard d.color_model == 163U &&
    h.scheme == 1U &&
    (d.sample_count == 1 || d.sample_count == 2) else {
    raise Unsupported("expected BasisLZ")
  }
  let s = d.sample(0) catch { _ => raise Bad("missing RGB descriptor") }
  let channel = s.channel_type
  if channel != 0U && !(channel == 3U && d.sample_count == 1) {
    raise Unsupported("only ETC1S RGB, RGB+A or RRR")
  }
  let alpha = d.sample_count == 2
  if alpha {
    let a = d.sample(1) catch { _ => raise Bad("missing alpha descriptor") }
    guard a.channel_type == 15U else { raise Unsupported("non-alpha plane") }
  }
  for i in 0..<h.levels {
    let l = c.level(i) catch { _ => raise Bad("invalid mip") }
    guard l.span.length <= 25165824UL else {
      raise Limit("encoded mip too large")
    }
    let img = g.image(i, 0U, 0U, 0U) catch {
      _ => raise Bad("image descriptor")
    }
    guard img.flags == 0U else { raise Unsupported("video frames") }
    let rgb = relative(img.rgb, l.span)
    let a = match img.alpha {
      Some(a) => {
        let range = relative(a, l.span)
        if range.0 < rgb.1 && rgb.0 < range.1 {
          raise Bad("overlapping planes")
        }
        Some(range)
      }
      None => None
    }
    layers.push({
      width: l.width.reinterpret_as_int(),
      height: l.height.reinterpret_as_int(),
      length: l.span.length.to_int(),
      rgb,
      alpha: a,
    })
  }
  { layers, palette: palettes(prefix, g), }
}

///|
pub fn Decoder::pixels(
  self : Decoder,
  index : Int32,
  data : BytesView,
) -> Bytes raise Fault {
  guard self.layers.get(index) is Some(l) && data.length() == l.length else {
    raise Bad("invalid mip payload")
  }
  let bytes : FixedArray[Byte] = FixedArray::make(4 * l.width * l.height, 255)
  paint(data[l.rgb.0:l.rgb.1], self.palette, l.width, l.height, bytes, false)
  if l.alpha is Some(a) {
    paint(data[a.0:a.1], self.palette, l.width, l.height, bytes, true)
  }
  bytes.unsafe_reinterpret_as_bytes()
}
