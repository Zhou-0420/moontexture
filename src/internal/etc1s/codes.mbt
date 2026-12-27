// MoonTexture ETC1S static image decoder. MIT, Zhou-0420.
// Canonical codes are presented most-significant bit first inside an LSB-first stream.

///|
pub suberror Fault {
  Bad(String)
  Unsupported(String)
  Limit(String)
}

///|
priv struct Reader {
  bytes : BytesView
  mut bit : Int32
}

///|
fn reader(bytes : BytesView) -> Reader {
  { bytes, bit: 0, }
}

///|
/// Speculative zero-extension is used for lookup only. The actual code and
/// all literal fields must fit inside this slice, including the final symbol.
fn Reader::peek(self : Reader) -> Int32 {
  let i = self.bit >> 3
  let n = self.bytes.length()
  if i >= n {
    return 0
  }
  let mut v = self.bytes[i].to_int()
  if i + 1 < n {
    v = v | (self.bytes[i + 1].to_int() << 8)
  }
  if i + 2 < n {
    v = v | (self.bytes[i + 2].to_int() << 16)
  }
  v >> (self.bit & 7)
}

///|
fn Reader::read(self : Reader, n : Int32) -> Int32 raise Fault {
  guard self.bit + n <= self.bytes.length() * 8 else {
    raise Bad("bit field is truncated")
  }
  let v = self.peek() & ((1 << n) - 1)
  self.bit += n
  v
}

///|
fn Reader::run(self : Reader, n : Int32) -> Int32 raise Fault {
  let mut v = 0
  for shift = 0; shift <= 21; shift = shift + n {
    let digit = self.read(n + 1)
    v = v | ((digit & ((1 << n) - 1)) << shift)
    if digit < 1 << n {
      return v
    }
  }
  raise Bad("run length overflow")
}

///|
priv struct Code {
  packed : FixedArray[Int32]
  mask : Int32
}

///|
fn make_code(lengths : FixedArray[Int32]) -> Code raise Fault {
  let counts = FixedArray::make(17, 0)
  let mut depth = 0
  let mut used = 0
  for n in lengths {
    guard n >= 0 && n <= 16 else { raise Bad("code length") }
    if n > 0 {
      counts[n] += 1
      depth = depth.max(n)
      used += 1
    }
  }
  guard used > 0 else { raise Bad("empty Huffman table") }
  let next = FixedArray::make(17, 0)
  for n in 1..<=depth {
    next[n] = (next[n - 1] + counts[n - 1]) << 1
    if next[n] + counts[n] > 1 << n {
      raise Bad("oversubscribed Huffman table")
    }
  }
  if used > 1 && next[depth] + counts[depth] != 1 << depth {
    raise Bad("incomplete Huffman table")
  }
  let table = FixedArray::make(1 << depth, 0)
  for sym, n in lengths {
    if n == 0 {
      continue
    }
    let mut rev = 0
    let code = next[n]
    next[n] += 1
    for k in 0..<n {
      rev = (rev << 1) | ((code >> k) & 1)
    }
    for k = rev; k < table.length(); k = k + (1 << n) {
      table[k] = (sym << 5) | n
    }
  }
  { packed: table, mask: table.length() - 1, }
}

///|
fn Reader::sym(self : Reader, code : Code) -> Int32 raise Fault {
  let tag = code.packed[self.peek() & code.mask]
  let n = tag & 31
  if n == 0 || self.bit + n > self.bytes.length() * 8 {
    raise Bad("invalid Huffman code")
  }
  self.bit += n
  tag >> 5
}

///|
let length_order : FixedArray[Int32] = [
  17, 18, 19, 20, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15, 16,
]

///|
fn Reader::table(
  self : Reader,
  allow_empty~ : Bool = false,
) -> Code raise Fault {
  let count = self.read(14)
  if count == 0 && allow_empty {
    return { packed: [0], mask: 0, }
  }
  guard count != 0 else { raise Bad("missing code alphabet") }
  let size = self.read(5)
  guard size >= 1 && size <= 21 else { raise Bad("invalid code alphabet") }
  let lengths = FixedArray::make(21, 0)
  for i in 0..<size {
    lengths[length_order[i]] = self.read(3)
  }
  let meta = make_code(lengths)
  let codes = FixedArray::make(count, 0)
  let mut i = 0
  while i < count {
    let what = self.sym(meta)
    if what <= 16 {
      codes[i] = what
      i += 1
    } else {
      let span = match what {
        17 => 3 + self.read(3)
        18 => 11 + self.read(7)
        19 => 3 + self.read(2)
        _ => 7 + self.read(7)
      }
      guard span <= count - i else {
        raise Bad("code length run exceeds alphabet")
      }
      if what >= 19 {
        guard i > 0 && codes[i - 1] != 0 else {
          raise Bad("missing repeated length")
        }
        for j in i..<(i + span) {
          codes[j] = codes[i - 1]
        }
      }
      i += span
    }
  }
  make_code(codes)
}
