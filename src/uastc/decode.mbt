///|
/// UASTC LDR 4x4 to unmodified RGBA8 channel bytes. Input is one 16-byte block per 4x4 region.
/// Numeric mode layout, quantizers and partitions follow the UASTC LDR spec.
/// No reference transcoder or external image decoding code runs in this path.
priv struct Bits {
  data : Bytes
  mut pos : Int32
}

///|
fn Bits::take(self : Bits, count : Int32) -> Int32 {
  let byte = self.pos >> 3
  let shift = self.pos & 7
  self.pos += count
  if count == 0 {
    return 0
  }
  let lo = self.data[byte].to_int() >> shift
  let hi = if shift + count > 8 {
    self.data[byte + 1].to_int() << (8 - shift)
  } else {
    0
  }
  (lo | hi) & ((1 << count) - 1)
}

///|
let start_pos : Array[Int32] = [
  19, 21, 20, 20, 20, 20, 20, 20, 5, 28, 20, 19, 20, 28, 28, 30, 29, 29, 19,
]

///|
let weight_bits : Array[Int32] = [
  4, 2, 3, 2, 2, 3, 2, 2, 0, 2, 4, 2, 3, 1, 2, 4, 2, 2, 5,
]

///|
let weights : Array[Array[Int32]] = [
  [],
  [0, 64],
  [0, 21, 43, 64],
  [0, 9, 18, 27, 37, 46, 55, 64],
  [0, 4, 8, 12, 17, 21, 25, 29, 35, 39, 43, 47, 52, 56, 60, 64],
  [
    0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 34, 36, 38, 40, 42,
    44, 46, 48, 50, 52, 54, 56, 58, 60, 62, 64,
  ],
]

///|
fn endpoints(
  bits : Bits,
  ep : FixedArray[Int32],
  mode : Int32,
  count : Int32,
) -> Bool {
  let (lsb, radix) = match mode {
    0 | 12 => (6, 3)
    2 | 9 => (4, 1)
    3 => (2, 3)
    4 | 7 => (3, 5)
    6 => (5, 5)
    10 | 11 => (4, 3)
    18 => (5, 1)
    _ => (8, 1)
  }
  if radix != 1 {
    let capacity = if radix == 3 { 5 } else { 3 }
    let mut start = 0
    while start < count {
      let n = (count - start).min(capacity)
      let width = if radix == 3 { (n * 8 + 4) / 5 } else { (n * 7 + 2) / 3 }
      let mut digits = bits.take(width)
      for i in 0..<n {
        ep[start + i] = (digits % radix) << lsb
        digits = digits / radix
      }
      if digits != 0 {
        return false
      }
      start += n
    }
  }
  for j in 0..<count {
    let v = bits.take(lsb) + (if radix == 1 { 0 } else { ep[j] })
    ep[j] = match mode {
      0 | 12 => expand_192[v]
      2 | 9 => v * 17
      3 => expand_12[v]
      4 | 7 => expand_40[v]
      6 => expand_160[v]
      10 | 11 => expand_48[v]
      18 => (v << 3) | (v >> 2)
      _ => v
    }
  }
  true
}

///|
fn decode_one(
  data : Bytes,
  offset : Int32,
  ep : FixedArray[Int32],
  pixels : FixedArray[Byte],
) -> Bool {
  let mode = modes[data[offset].to_int() & 127]
  if mode == 19 {
    return false
  }
  let bits : Bits = { data, pos: offset * 8 + start_pos[mode], }
  if mode == 8 {
    for c in 0..<4 {
      let val = bits.take(8).to_byte()
      for p in 0..<16 {
        pixels[p * 4 + c] = val
      }
    }
    return true
  }
  let (subsets, pattern) = match mode {
    2 | 4 | 9 | 16 => {
      let p = bits.take(5)
      if p >= split_two.length() {
        return false
      }
      (2, split_two[p])
    }
    3 => {
      let p = bits.take(4)
      if p >= split_three.length() {
        return false
      }
      (3, split_three[p])
    }
    7 => {
      let p = bits.take(5)
      if p >= split_pair.length() {
        return false
      }
      (2, split_pair[p])
    }
    _ => (1, 0U)
  }
  let second = match mode {
    6 | 11 | 13 => bits.take(2)
    17 => 3
    _ => -1
  }
  let components = match mode {
    15 | 16 | 17 => 2
    9 | 10 | 11 | 12 | 13 | 14 => 4
    _ => 3
  }
  if !endpoints(bits, ep, mode, subsets * components * 2) {
    return false
  }
  let width = weight_bits[mode]
  let table = weights[width]
  let mut seen = 0
  for pixel in 0..<16 {
    let subset = ((pattern >> (2 * pixel)) & 3U).reinterpret_as_int()
    let flag = 1 << subset
    let n = if (seen & flag) == 0 { width - 1 } else { width }
    seen = seen | flag
    let w0 = table[bits.take(n)]
    let w1 = if second >= 0 { table[bits.take(n)] } else { w0 }
    for c in 0..<4 {
      if c == 3 && components == 3 {
        pixels[pixel * 4 + c] = 255
        continue
      }
      let ch = if components == 2 { if c == 3 { 1 } else { 0 } } else { c }
      let ix = 2 * (components * subset + ch)
      let w = if c == second { w1 } else { w0 }
      let mix = (64 - w) * ep[ix] + w * ep[ix + 1]
      pixels[pixel * 4 + c] = ((mix * 257 + 32) >> 14).to_byte()
    }
  }
  true
}

///|
/// Full 4x4 block. Offset and row stride are byte units.
fn mode_0(
  data : Bytes,
  off : Int32,
  out : FixedArray[Byte],
  base : Int32,
  stride : Int32,
) -> Bool {
  // One quintet of trits and one final trit. Low bits start at 29.
  let a = ((data[off + 2].to_int() >> 3) | (data[off + 3].to_int() << 5)) & 255
  let b = (data[off + 3].to_int() >> 3) & 3
  if a >= 243 || b >= 3 {
    return false
  }
  let e0 = expand_192[(
      ((data[off + 3].to_int() >> 5) | (data[off + 4].to_int() << 3)) & 63
    ) |
    ((a % 3) << 6)]
  let e1 = expand_192[(
      ((data[off + 4].to_int() >> 3) | (data[off + 5].to_int() << 5)) & 63
    ) |
    ((a / 3 % 3) << 6)]
  let e2 = expand_192[((data[off + 5].to_int() >> 1) & 63) | ((a / 9 % 3) << 6)]
  let e3 = expand_192[(
      ((data[off + 5].to_int() >> 7) | (data[off + 6].to_int() << 1)) & 63
    ) |
    ((a / 27 % 3) << 6)]
  let e4 = expand_192[(
      ((data[off + 6].to_int() >> 5) | (data[off + 7].to_int() << 3)) & 63
    ) |
    ((a / 81) << 6)]
  let e5 = expand_192[(
      ((data[off + 7].to_int() >> 3) | (data[off + 8].to_int() << 5)) & 63
    ) |
    (b << 6)]
  let d0 = e1 - e0
  let d1 = e3 - e2
  let d2 = e5 - e4
  // Only the anchor is three bits wide. The next weight starts at bit 68.
  let first = (data[off + 8].to_int() >> 1) & 7
  for y in 0..<4 {
    let row = base + y * stride
    let at = off + 8 + y * 2
    let packed = data[at].to_int() | (data[at + 1].to_int() << 8)
    let indices = if y == 0 { (packed & 0xfff0) | first } else { packed }
    for x in 0..<4 {
      let dest = row + (x << 2)
      let q = (indices >> (x << 2)) & 15
      let w = weights[4][q]
      out[dest + 0] = (((e0 * 64 + d0 * w) * 257 + 32) >> 14).to_byte()
      out[dest + 1] = (((e2 * 64 + d1 * w) * 257 + 32) >> 14).to_byte()
      out[dest + 2] = (((e4 * 64 + d2 * w) * 257 + 32) >> 14).to_byte()
      out[dest + 3] = 255
    }
  }
  true
}

///|
/// Full 4x4 block. Offset and row stride are byte units.
fn mode_6(
  data : Bytes,
  off : Int32,
  out : FixedArray[Byte],
  base : Int32,
  stride : Int32,
) -> Bool {
  // Two groups of three base-5 digits. The selected channel uses plane 1.
  let plane = (data[off + 2].to_int() >> 4) & 3
  let a = ((data[off + 2].to_int() >> 6) | (data[off + 3].to_int() << 2)) & 127
  let b = ((data[off + 3].to_int() >> 5) | (data[off + 4].to_int() << 3)) & 127
  if a >= 125 || b >= 125 {
    return false
  }
  let e0 = expand_160[(
      ((data[off + 4].to_int() >> 4) | (data[off + 5].to_int() << 4)) & 31
    ) |
    ((a % 5) << 5)]
  let e1 = expand_160[((data[off + 5].to_int() >> 1) & 31) | ((a / 5 % 5) << 5)]
  let e2 = expand_160[(
      ((data[off + 5].to_int() >> 6) | (data[off + 6].to_int() << 2)) & 31
    ) |
    ((a / 25) << 5)]
  let e3 = expand_160[((data[off + 6].to_int() >> 3) & 31) | ((b % 5) << 5)]
  let e4 = expand_160[(data[off + 7].to_int() & 31) | ((b / 5 % 5) << 5)]
  let e5 = expand_160[(
      ((data[off + 7].to_int() >> 5) | (data[off + 8].to_int() << 3)) & 31
    ) |
    ((b / 25) << 5)]
  let d0 = e1 - e0
  let d1 = e3 - e2
  let d2 = e5 - e4
  // The first weight in each plane loses its high bit.
  let first = ((data[off + 8].to_int() >> 2) & 1) |
    ((data[off + 8].to_int() >> 1) & 4)
  for y in 0..<4 {
    let row = base + y * stride
    let at = off + 8 + y * 2
    let packed = data[at].to_int() | (data[at + 1].to_int() << 8)
    let indices = if y == 0 { (packed & 0xfff0) | first } else { packed }
    for x in 0..<4 {
      let dest = row + (x << 2)
      let q = (indices >> (x << 2)) & 15
      let w = weights[2][q & 3]
      let w1 = weights[2][q >> 2]
      out[dest + 0] = ((
        (e0 * 64 + d0 * (if plane == 0 { w1 } else { w })) * 257 + 32
      ) >>
      14).to_byte()
      out[dest + 1] = ((
        (e2 * 64 + d1 * (if plane == 1 { w1 } else { w })) * 257 + 32
      ) >>
      14).to_byte()
      out[dest + 2] = ((
        (e4 * 64 + d2 * (if plane == 2 { w1 } else { w })) * 257 + 32
      ) >>
      14).to_byte()
      out[dest + 3] = 255
    }
  }
  true
}

///|
/// Full 4x4 block. Offset and row stride are byte units.
fn mode_8(
  data : Bytes,
  off : Int32,
  out : FixedArray[Byte],
  base : Int32,
  stride : Int32,
) -> Bool {
  // The solid colour starts at bit 5.
  let c0 = (((data[off + 0].to_int() >> 5) | (data[off + 1].to_int() << 3)) &
  255).to_byte()
  let c1 = (((data[off + 1].to_int() >> 5) | (data[off + 2].to_int() << 3)) &
  255).to_byte()
  let c2 = (((data[off + 2].to_int() >> 5) | (data[off + 3].to_int() << 3)) &
  255).to_byte()
  let c3 = (((data[off + 3].to_int() >> 5) | (data[off + 4].to_int() << 3)) &
  255).to_byte()
  for y in 0..<4 {
    let row = base + y * stride
    for x in 0..<4 {
      let dest = row + (x << 2)
      out[dest + 0] = c0
      out[dest + 1] = c1
      out[dest + 2] = c2
      out[dest + 3] = c3
    }
  }
  true
}

///|
/// The tile coordinates in InvalidBlock start at (0, 0) in the top left.
pub suberror BlockError {
  Dimensions(Int32, Int32)
  ByteCount(Int32, Int32)
  InvalidBlock(Int32, Int32)
}

///|
/// Decode row-major UASTC LDR 4x4 blocks into tightly packed RGBA8.
/// Edges are cropped to w and h. The dimensions must be in 1..=4096.
/// The required byte count is ceil(w / 4) * ceil(h / 4) * 16.
/// This API does not parse containers or convert colour spaces.
pub fn decode(data : Bytes, w : Int32, h : Int32) -> Bytes raise BlockError {
  if w <= 0 || h <= 0 || w > 4096 || h > 4096 {
    raise Dimensions(w, h)
  }
  let nx = (w + 3) / 4
  let ny = (h + 3) / 4
  if data.length() != nx * ny * 16 {
    raise ByteCount(nx * ny * 16, data.length())
  }
  let rgba : FixedArray[Byte] = FixedArray::make(w * h * 4, 0)
  let ep : FixedArray[Int32] = FixedArray::make(18, 0)
  let px : FixedArray[Byte] = FixedArray::make(64, 0)
  for by in 0..<ny {
    for bx in 0..<nx {
      let off = (by * nx + bx) * 16
      if (bx + 1) * 4 <= w && (by + 1) * 4 <= h {
        let base = (by * w + bx) * 16
        match modes[data[off].to_int() & 127] {
          0 => {
            if !mode_0(data, off, rgba, base, w * 4) {
              raise InvalidBlock(bx, by)
            }
            continue
          }
          6 => {
            if !mode_6(data, off, rgba, base, w * 4) {
              raise InvalidBlock(bx, by)
            }
            continue
          }
          8 => {
            if !mode_8(data, off, rgba, base, w * 4) {
              raise InvalidBlock(bx, by)
            }
            continue
          }
          _ => ()
        }
      }
      if !decode_one(data, off, ep, px) {
        raise InvalidBlock(bx, by)
      }
      for j in 0..<(h - by * 4).min(4) {
        let out = ((by * 4 + j) * w + bx * 4) * 4
        for i in 0..<((w - bx * 4).min(4) * 4) {
          rgba[out + i] = px[j * 16 + i]
        }
      }
    }
  }
  // Freeze the locally-owned output. No mutable reference escapes this function.
  rgba.unsafe_reinterpret_as_bytes()
}

///|
/// Convenience wrapper for callers that treat malformed data as an empty result.
/// Use decode when diagnostics are needed.
pub fn unpack(data : Bytes, w : Int32, h : Int32) -> Bytes {
  decode(data, w, h) catch {
    _ => b""
  }
}
