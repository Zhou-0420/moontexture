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
/// Keep compact, owned table streams until the first valid pixel request.
/// All other structural checks still run while opening the container.
priv enum Tables {
  Packed(Bytes, Bytes, Bytes, Int32, Int32)
  Expanded(Palette)
  Invalid(Fault)
}

///|
struct Decoder {
  layers : Array[Slices]
  mut tables : Tables
}

///|
pub fn Decoder::pending_bytes(self : Decoder) -> Int32 {
  match self.tables {
    Packed(a, b, c, _, _) => a.length() + b.length() + c.length()
    _ => 0
  }
}

///|
/// Synchronous within one decoder. Each worker owns its own instance.
/// A table failure is tied to this immutable prefix, never to a mip.
fn Decoder::expand(self : Decoder) -> Palette raise Fault {
  match self.tables {
    Expanded(p) => p
    Invalid(e) => raise e
    Packed(a, b, c, n, m) => {
      let result = Ok(palettes(reader(a[:]), reader(b[:]), reader(c[:]), n, m)) catch {
        e => Err(e)
      }
      match result {
        Ok(p) => {
          self.tables = Expanded(p)
          p
        }
        Err(e) => {
          self.tables = Invalid(e)
          raise e
        }
      }
    }
  }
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
  deferred~ : Bool,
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
  guard g.endpoint_count != 0U && g.selector_count != 0U else {
    raise Unsupported("empty or external palettes")
  }
  let a = window(prefix, g.endpoints)
  let b = window(prefix, g.selectors)
  let h = window(prefix, g.tables)
  let n = g.endpoint_count.reinterpret_as_int()
  let m = g.selector_count.reinterpret_as_int()
  // Each stream is a proper subrange after the KTX header, so to_owned
  // copies just that span even for a caller's transferable JS subarray.
  let tables = if deferred {
    Packed(a.bytes.to_owned(), b.bytes.to_owned(), h.bytes.to_owned(), n, m)
  } else {
    Expanded(palettes(a, b, h, n, m))
  }
  { layers, tables, }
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
  let palette = self.expand()
  let bytes : FixedArray[Byte] = FixedArray::make(4 * l.width * l.height, 255)
  paint(data[l.rgb.0:l.rgb.1], palette, l.width, l.height, bytes, false)
  if l.alpha is Some(a) {
    paint(data[a.0:a.1], palette, l.width, l.height, bytes, true)
  }
  bytes.unsafe_reinterpret_as_bytes()
}
