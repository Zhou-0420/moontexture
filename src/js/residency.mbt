///|
/// Packed JS bridge. Six signed 32-bit integers per demand:
/// width, height, levels, desired screen pixels, current index and priority.
/// Return a four-integer summary followed by (chosen, desired) pairs.
/// Invalid input returns an empty array, including an invalid previous mip.
#export_name("planResidency")
pub fn plan_residency(
  packed : FixedArray[Int32],
  limit : Int32,
  single : Int32,
  hysteresis : Int32,
) -> FixedArray[Int32] {
  guard packed.length() % 6 == 0 && packed.length() <= 24576 else { return [] }
  let n = packed.length() / 6
  let r : Array[@residency.Demand] = Array::makei(n, i => {
    let j = i * 6
    {
      width: packed[j],
      height: packed[j + 1],
      levels: packed[j + 2],
      pixels: packed[j + 3],
      current: packed[j + 4],
      priority: packed[j + 5],
    }
  })
  let p = @residency.plan(
    r,
    max_bytes=limit,
    max_level_bytes=single,
    hysteresis~,
  ) catch {
    _ => return []
  }
  let out = FixedArray::make(4 + n * 2, 0)
  out[0] = p.bytes
  out[1] = p.skipped
  out[2] = p.limited
  out[3] = p.changed
  for i in 0..<n {
    out[4 + i * 2] = p.indices[i]
    out[5 + i * 2] = p.desired[i]
  }
  out
}
