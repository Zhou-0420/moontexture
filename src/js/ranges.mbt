///|
pub struct Ticket {
  plan : @texture.Texture?
  error : String
}

///|
pub struct ResultImage {
  pixels : Bytes
  error : String
}

///|
#export_name("prefixSize")
pub fn size(bytes : Bytes, total : Int32) -> Int32 {
  if total < 80 {
    return 0
  }
  @texture.prefix_size(bytes[:], total.to_uint64()) catch {
    _ => 0
  }
}

///|
#export_name("prepare")
pub fn prepare(bytes : Bytes, total : Int32) -> Ticket {
  if total < 80 {
    return { plan: None, error: "length", }
  }
  let plan = @texture.open_prefix(bytes[:], total.to_uint64()) catch {
    e => return { plan: None, error: tag(e), }
  }
  { plan: Some(plan), error: "", }
}

///|
#export_name("info")
pub fn info(t : Ticket) -> String {
  guard t.plan is Some(p) else {
    let err : Json = { "error": t.error }
    return err.stringify()
  }
  let levels : Array[Json] = []
  for i in 0..<p.info.levels {
    let l = p.level(i) catch { _ => return "{}" }
    levels.push({
      "index": i,
      "width": l.width,
      "height": l.height,
      "offset": l.offset.to_int(),
      "length": l.length,
    })
  }
  let result : Json = {
    "codec": p.info.codec,
    "alpha": p.info.alpha,
    "channel": p.info.channel,
    "flags": p.info.flags,
    "transfer": p.info.transfer,
    "primaries": p.info.primaries,
    "prefix": p.info.prefix_bytes,
    "levels": levels,
  }
  result.stringify()
}

///|
#export_name("decodeLevel")
pub fn decode_level(
  t : Ticket,
  level : Int32,
  data : Bytes,
  budget : Int32,
) -> ResultImage {
  guard t.plan is Some(p) else { return { pixels: b"", error: t.error, } }
  let image = p.decode_level(level, data[:], max_bytes=budget) catch {
    e => return { pixels: b"", error: tag(e), }
  }
  { pixels: image.pixels, error: "", }
}

///|
#export_name("pixels")
pub fn pixels(r : ResultImage) -> Bytes {
  r.pixels
}

///|
#export_name("error")
pub fn failure(r : ResultImage) -> String {
  r.error
}

///|
/// Returns zero for an invalid ticket, level or limit.
#export_name("prefetchSize")
pub fn prefetch_size(
  t : Ticket,
  index : Int32,
  max_bytes : Int32,
  max_extra : Int32,
) -> Int32 {
  guard t.plan is Some(p) else { return 0 }
  p.prefetch_size(index, max_bytes~, max_extra~) catch {
    _ => 0
  }
}
