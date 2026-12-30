// MIT · Zhou-0420. A small viewer for the fixed lamp mesh layout.
// This illustrates textures in context. It is not a general PBR renderer.
function createLamp(canvas, view, requestFallback) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, preserveDrawingBuffer: false })
  if (!gl) return null
  const program = gl.createProgram()
  function shader(type, src) {
    const sh = gl.createShader(type)
    gl.shaderSource(sh, '#version 300 es\n' + src)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh))
    gl.attachShader(program, sh)
    gl.deleteShader(sh)
  }
  shader(gl.VERTEX_SHADER, `
    layout(location=0) in vec3 point;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec2 uv;
    uniform vec2 angle, scale;
    uniform float pivot;
    out vec3 N;
    out vec2 UV;
    vec3 orbit(vec3 p) {
      vec2 c = cos(angle), s = sin(angle);
      p.xz = mat2(c.x,-s.x,s.x,c.x)*p.xz;
      p.yz = mat2(c.y,s.y,-s.y,c.y)*p.yz;
      return p;
    }
    void main(){
      vec3 p = orbit(point - vec3(0.,pivot,0.));
      float w = 1.0 - p.z*0.38;
      gl_Position = vec4(p.xy*scale, -p.z, w);
      N = orbit(normal);
      UV = uv;
    }`)
  shader(gl.FRAGMENT_SHADER, `
    precision highp float;
    in vec3 N;
    in vec2 UV;
    uniform int material;
    uniform bool mapped;
    uniform sampler2D albedo, emission;
    out vec4 rgba;
    void main() {
      vec4 base = texture(albedo, UV);
      if (mapped && (material == 0 || material == 6) && base.a < .5) discard;
      vec3 n = normalize(gl_FrontFacing ? N : -N);
      vec3 key = normalize(vec3(-.55,.65,.58));
      vec3 halfway = normalize(key + vec3(0.,0.,1.));
      float rim = pow(1.0-abs(n.z),2.2);
      float shine = pow(max(0.,dot(n,halfway)),32.);
      float diffuse = max(0., dot(n,key));
      vec3 tint = vec3(.23,.18,.12);
      if (material == 2) tint=vec3(.87,.46,.125);
      if (material == 3) tint=vec3(.64,.04,.025);
      if (material == 7) tint=vec3(1.,.88,.58);
      vec3 pigment = mapped ? base.rgb : tint;
      vec3 glow = mapped ? texture(emission, UV).rgb : vec3(0.);
      vec3 light = pigment*(.52+.72*diffuse);
      light += vec3(.96,.81,.50)*(shine*.48+rim*.15);
      if (material==6) {
        light = pigment*(.45+.33*diffuse) + glow*vec3(.96,.89,.84) + vec3(.05*rim);
      } else if (material==7) {
        light=tint;
      } else {
        light += glow*.77;
      }
      rgba = vec4(light,1.);
    }`)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  const u = Object.fromEntries(['material', 'mapped', 'albedo', 'emission', 'angle', 'pivot', 'scale']
    .map(n => [n, gl.getUniformLocation(program, n)]))
  gl.uniform1i(u.albedo, 0)
  gl.uniform1i(u.emission, 1)
  gl.clearColor(0, 0, 0, 0)
  gl.enable(gl.DEPTH_TEST)
  const groups = Array.from({ length: 8 }, (_, i) => {
    const packed = mt.lampMesh(view, i)
    const header = new DataView(packed.buffer, packed.byteOffset, packed.byteLength)
    const mat = header.getUint32(0, true)
    const n = header.getUint32(4, true)
    const count = header.getUint32(8, true)
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, packed.subarray(12, 12 + n * 32), gl.STATIC_DRAW)
    for (let j = 0; j < 3; ++j) {
      gl.enableVertexAttribArray(j)
      gl.vertexAttribPointer(j, j === 2 ? 2 : 3, gl.FLOAT, false, 32, j * 12)
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, packed.subarray(12 + n * 32), gl.STATIC_DRAW)
    return { mat, vao, count }
  })
  const textures = new Map()
  function upload(key, width, height, pixels) {
    if (!textures.has(key)) textures.set(key, gl.createTexture())
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, textures.get(key))
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL texture upload failed')
  }
  upload(-1, 1, 1, new Uint8Array([0, 0, 0, 255]))
  let yaw = -.32, tilt = .11, focus = false
  let stopped = false
  function draw() {
    if (stopped || !canvas.clientWidth || !canvas.clientHeight) return
    const density = Math.min(window.devicePixelRatio || 1, 2)
    const w = Math.round(canvas.clientWidth * density)
    const h = Math.round(canvas.clientHeight * density)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    gl.viewport(0, 0, w, h)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    const size = focus ? Math.min(4.95, 4.1 * w / h) : Math.min(2.39, 3.7 * w / h)
    gl.uniform2f(u.angle, yaw, tilt)
    gl.uniform2f(u.scale, size * h / w, size)
    gl.uniform1f(u.pivot, focus ? .447 : .344)
    for (const { mat, vao, count } of groups) {
      gl.uniform1i(u.material, mat)
      gl.uniform1i(u.mapped, textures.has(mat + 'baseColor') ? 1 : 0)
      for (const [slot, role] of ['baseColor', 'emissive'].entries()) {
        gl.activeTexture(gl.TEXTURE0 + slot)
        gl.bindTexture(gl.TEXTURE_2D, textures.get(mat + role) || textures.get(-1))
      }
      gl.bindVertexArray(vao)
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0)
    }
    if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL drawing failed')
  }
  function rotate(dx, dy) {
    yaw += dx * .012
    tilt = Math.max(-.75, Math.min(.72, tilt + dy * .008))
    draw()
  }
  let cursor
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId)
    cursor = e
  })
  canvas.addEventListener('pointermove', e => {
    if (!cursor || cursor.pointerId !== e.pointerId) return
    rotate(e.clientX - cursor.clientX, e.clientY - cursor.clientY)
    cursor = e
  })
  canvas.addEventListener('lostpointercapture', () => { cursor = null })
  canvas.addEventListener('keydown', e => {
    const d = { ArrowLeft: [-14, 0], ArrowRight: [14, 0], ArrowUp: [0, -14], ArrowDown: [0, 14] }[e.key]
    if (d) { e.preventDefault(); rotate(...d) }
  })
  canvas.addEventListener('webglcontextlost', () => {
    stopped = true
    requestFallback()
  })
  new ResizeObserver(draw).observe(canvas)
  return {
    draw, upload,
    focus(value) {
      focus = value
      yaw = -.32
      tilt = focus ? -.06 : .11
      draw()
    }
  }
}
