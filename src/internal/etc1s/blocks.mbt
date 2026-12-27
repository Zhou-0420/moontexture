// The shared palettes are expanded once per texture. All run, history and
// spatial prediction state belongs to exactly one RGB or alpha slice.

///|
priv struct Palette {
  rgb : FixedArray[Int32]
  patterns : FixedArray[Int32]
  predictor : Code
  delta : Code
  selector : Code
  repeat : Code
  history : Int32
}

///|
let steps : FixedArray[Int32] = [
  -8, -2, 2, 8, -17, -5, 5, 17, -29, -9, 9, 29, -42, -13, 13, 42, -60, -18, 18, 60,
  -80, -24, 24, 80, -106, -33, 33, 106, -183, -47, 47, 183,
]

///|
fn channel(v : Int32, offset : Int32) -> Int32 {
  (((v << 3) | (v >> 2)) + offset).max(0).min(255)
}

///|
fn endpoints(stream : Reader, n : Int32) -> FixedArray[Int32] raise Fault {
  let tables : FixedArray[Code] = [
    stream.table(),
    stream.table(),
    stream.table(),
  ]
  let intensity = stream.table()
  let single = stream.read(1) == 1
  let components = if single { 1 } else { 3 }
  let prev = FixedArray::make(3, 16)
  let mut scale = 0
  let colors = FixedArray::make(n * 4, 0)
  for i in 0..<n {
    scale = (scale + stream.sym(intensity)) & 7
    for j in 0..<components {
      let c = prev[j]
      let index = if c < 10 { 0 } else if c < 22 { 1 } else { 2 }
      prev[j] = (c + stream.sym(tables[index])) & 31
    }
    if single {
      prev[1] = prev[0]
      prev[2] = prev[0]
    }
    for j in 0..<4 {
      let l = steps[scale * 4 + j]
      colors[i * 4 + j] = channel(prev[0], l) |
        (channel(prev[1], l) << 8) |
        (channel(prev[2], l) << 16)
    }
  }
  colors
}

///|
fn patterns(stream : Reader, n : Int32) -> FixedArray[Int32] raise Fault {
  guard stream.read(2) == 0 else {
    raise Unsupported("external selector codebook")
  }
  let raw = stream.read(1) == 1
  let tbl = if raw { None } else { Some(stream.table(allow_empty=n == 1)) }
  let out = FixedArray::make(n, 0)
  let mut word = 0
  for i in 0..<n {
    let mut diff = 0
    for j in 0..<4 {
      let row = match tbl {
        Some(t) if i > 0 => stream.sym(t)
        _ => stream.read(8)
      }
      guard row <= 255 else { raise Bad("pattern row overflow") }
      diff = diff | (row << (8 * j))
    }
    word = if raw { diff } else { word ^ diff }
    out[i] = word
  }
  out
}

///|
fn window(input : BytesView, span : @standard.Span) -> Reader raise Fault {
  let n = input.length().to_uint64()
  guard span.offset <= n && span.length <= n - span.offset else {
    raise Bad("missing global data")
  }
  reader(input[span.offset.to_int():(span.offset + span.length).to_int()])
}

///|
fn palettes(
  prefix : BytesView,
  g : @standard.BasisGlobal,
) -> Palette raise Fault {
  guard g.endpoint_count != 0U && g.selector_count != 0U else {
    raise Unsupported("empty or external palettes")
  }
  let rgb = endpoints(
    window(prefix, g.endpoints),
    g.endpoint_count.reinterpret_as_int(),
  )
  let patterns = patterns(
    window(prefix, g.selectors),
    g.selector_count.reinterpret_as_int(),
  )
  let h = window(prefix, g.tables)
  let predictor = h.table()
  let delta = h.table()
  let selector = h.table()
  let repeat = h.table()
  let history = h.read(13)
  guard history >= 1 && history <= 64 else {
    raise Unsupported("selector history width")
  }
  { rgb, patterns, predictor, delta, selector, repeat, history, }
}

///|
fn paint(
  data : BytesView,
  pal : Palette,
  w : Int32,
  h : Int32,
  dst : FixedArray[Byte],
  alpha : Bool,
) -> Unit raise Fault {
  let input = reader(data)
  let nx = (w + 3) / 4
  let ny = (h + 3) / 4
  let count = nx * ny
  let patterns = pal.patterns
  let colors = pal.rgb
  let num_patterns = patterns.length()
  let num_colors = colors.length() / 4
  let history = FixedArray::make(pal.history, 0)
  let mut insert = pal.history / 2
  let prev_row = FixedArray::make(nx, 0)
  let below = FixedArray::make((nx + 1) / 2, 0)
  let mut last = 0
  let mut pred_bits = 0
  let mut pred_left = 0
  let mut prev_pred = 0
  let mut sel_left = 0
  let mut groups = (nx + 1) / 2 * ((ny + 1) / 2)
  for y in 0..<ny {
    let mut diag = 0
    let rows = (h - 4 * y).min(4)
    for x in 0..<nx {
      if (x & 1) == 0 {
        if (y & 1) == 0 {
          groups -= 1
          if pred_left > 0 {
            pred_left -= 1
          } else {
            let sym = input.sym(pal.predictor)
            if sym == 256 {
              pred_left = input.run(4) + 2
              guard pred_left <= groups else {
                raise Bad("prediction run overrun")
              }
            } else {
              guard sym < 256 else { raise Bad("invalid prediction") }
              prev_pred = sym
            }
          }
          pred_bits = prev_pred
          below[x >> 1] = pred_bits >> 4
        } else {
          pred_bits = below[x >> 1]
        }
      }
      let at = match pred_bits & 3 {
        0 if x > 0 => last
        1 if y > 0 => prev_row[x]
        2 if x > 0 && y > 0 => diag
        3 => {
          let delta = input.sym(pal.delta)
          guard delta < num_colors else {
            raise Bad("endpoint delta out of range")
          }
          let id = last + delta
          if id >= num_colors {
            id - num_colors
          } else {
            id
          }
        }
        _ => raise Bad("missing prediction neighbor")
      }
      diag = prev_row[x]
      prev_row[x] = at
      last = at
      pred_bits = pred_bits >> 2
      let mut symbol = num_patterns
      if sel_left > 0 {
        sel_left -= 1
      } else {
        symbol = input.sym(pal.selector)
        if symbol == num_patterns + pal.history {
          let length = input.sym(pal.repeat)
          guard length <= 63 else { raise Bad("invalid selector length") }
          sel_left = 2 + (if length == 63 { input.run(7) } else { length })
          guard sel_left < count - (x + y * nx) else {
            raise Bad("selector run overrun")
          }
          symbol = num_patterns
        }
      }
      let index = if symbol < num_patterns {
        history[insert] = symbol
        insert += 1
        if insert == pal.history {
          insert = pal.history / 2
        }
        symbol
      } else {
        let pos = symbol - num_patterns
        guard pos < pal.history else {
          raise Bad("selector history out of range")
        }
        let id = history[pos]
        if pos > 0 {
          history[pos] = history[pos >> 1]
          history[pos >> 1] = id
        }
        id
      }
      let mut selectors = patterns[index]
      let cols = (w - 4 * x).min(4)
      for j in 0..<rows {
        let row = ((4 * y + j) * w + 4 * x) * 4
        for i in 0..<cols {
          let px = colors[4 * at + ((selectors >> (2 * i)) & 3)]
          let base = row + i * 4
          if alpha {
            dst[base + 3] = (px >> 8).to_byte()
          } else {
            dst[base] = px.to_byte()
            dst[base + 1] = (px >> 8).to_byte()
            dst[base + 2] = (px >> 16).to_byte()
          }
        }
        selectors = selectors >> 8
      }
    }
  }
}
