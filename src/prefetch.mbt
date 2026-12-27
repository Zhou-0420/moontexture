///|
/// Build-time hint for a cold read of one mip. Always covers the 80-byte
/// header. Include the complete metadata prefix when it fits, then the mip
/// only if both its end and the intervening gap are within budget. A hint
/// must never replace file-size, revision or range checks when loading.
pub fn Texture::prefetch_size(
  self : Texture,
  index : Int32,
  max_bytes~ : Int32 = 65536,
  max_extra~ : Int32 = 8192,
) -> Int32 raise TextureError {
  guard max_bytes >= 80 &&
    max_bytes <= 65536 &&
    max_extra >= 0 &&
    max_extra <= 65536 else {
    raise Limit("prefetch limits")
  }
  let level = self.level(index)
  let prefix = self.info.prefix_bytes
  let fallback = prefix.min(max_bytes)
  // Compare the 64-bit offset before any narrowing or addition.
  if level.offset > max_bytes.to_uint64() {
    return fallback
  }
  let start = level.offset.to_int()
  if start < prefix ||
    start - prefix > max_extra ||
    level.length > max_bytes - start {
    return fallback
  }
  start + level.length
}
