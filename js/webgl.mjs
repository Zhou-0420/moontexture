// MIT · Zhou-0420. Optional WebGL 2 binding for TextureResidency.
// Each entry owns one mutable RGBA8 level. No implicit generateMipmap.
// A dedicated upload phase with a clean GL error state is required.
// In exclusive mode the caller owns the unpack state and active unit.
// Call check() at each batch boundary and reset residency on context failure.
export function webglStore(gl, { exclusive = false } = {}) {
  const table = new Map()
  const target = gl.TEXTURE_2D
  function clean() {
    const error = gl.getError()
    if (gl.isContextLost() || error !== gl.NO_ERROR) throw Error('WebGL upload error ' + error)
  }
  function upload(e, image) {
    if (!exclusive) clean()
    const old = table.get(e.id)
    const bound = exclusive ? null : gl.getParameter(gl.TEXTURE_BINDING_2D)
    const pbo = exclusive ? null : gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING)
    const unpack = exclusive ? [] : [ 
      [gl.UNPACK_ALIGNMENT, 4], [gl.UNPACK_ROW_LENGTH, 0],
      [gl.UNPACK_SKIP_ROWS, 0], [gl.UNPACK_SKIP_PIXELS, 0],
      [gl.UNPACK_FLIP_Y_WEBGL, false], [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false]
    ]
    for (const state of unpack) state.push(gl.getParameter(state[0]))
    const handle = old ?? gl.createTexture()
    if (!handle) throw Error('cannot create texture')
    try {
      gl.bindTexture(target, handle)
      if (!old) {
        gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
        gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      }
      if (pbo) gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null)
      for (const [name, v, prior] of unpack) if (prior !== v) gl.pixelStorei(name, v)
      gl.texImage2D(target, 0, gl.RGBA8, e.w, e.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, image.pixels)
      if (!exclusive) clean()
      table.set(e.id, handle)
    } catch (error) {
      if (!old) gl.deleteTexture(handle)
      throw error
    } finally {
      for (const [name, v, prior] of unpack) if (prior !== v) gl.pixelStorei(name, prior)
      if (pbo) gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, pbo)
      if (!exclusive) gl.bindTexture(target, bound)
    }
  }
  function release(e) {
    const texture = table.get(e.id)
    if (texture) { gl.deleteTexture(texture); table.delete(e.id) }
  }
  return { upload, release, check:clean, get:id => table.get(id), get size() { return table.size } }
}
