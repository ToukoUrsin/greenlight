// The cash geyser: when the payment lands, the green hairline reaches the bottom of the film and a wall of green light erupts from it.
// Raw WebGL2: N particles as motion streaks (lines) plus sparks (points), integrated on the GPU from their launch values. Runs only while it plays.
const VS = `#version 300 es
precision highp float;
in vec4 aLaunch;   // x0 (px), vx, vy (px/s), delay (s)
in vec4 aLook;     // life (s), size (px), heat 0..1, seed
in float aTail;    // 0 head, 1 tail of the streak (lines pass only)
uniform float uT; uniform vec2 uRes; uniform float uG; uniform float uStreak; uniform float uPoints; uniform float uGlow;
out float vA; out float vHeat;
void main(){
  float th = uT - aLaunch.w;
  float life = aLook.x;
  if (th < 0.0 || th > life) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); vA = 0.0; return; }
  float t = max(0.0, th - aTail * uStreak);   // the tail never leaves before the emitter
  // drag on x so the column stays a column; gravity on y
  float x = aLaunch.x + aLaunch.y * (1.0 - exp(-0.7 * t)) / 0.7;
  float y = uRes.y + 6.0 + aLaunch.z * t + 0.5 * uG * t * t;
  vec2 clip = vec2(x / uRes.x * 2.0 - 1.0, 1.0 - y / uRes.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
  float k = t / life;
  vA = smoothstep(0.0, 0.04, t) * (1.0 - smoothstep(0.55, 1.0, k)) * (1.0 - aTail * 0.85);
  vHeat = aLook.z * (1.0 - k);
  gl_PointSize = aLook.y * mix(1.0, 0.4, k) * uPoints * mix(1.0, 7.0, uGlow);
  vA *= mix(0.62, 0.035, uGlow);   // the core stays green light, never a white blob
}`
const FS = `#version 300 es
precision highp float;
in float vA; in float vHeat; uniform float uPoints; out vec4 o;
void main(){
  float a = vA;
  if (uPoints > 0.5) { vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0; a *= exp(-r * r * 4.0) * step(r, 1.0); }
  vec3 go = vec3(0.169, 0.894, 0.478);           // #2BE47A
  vec3 hot = vec3(0.62, 1.0, 0.80);
  vec3 c = mix(go, hot, clamp(vHeat * 0.8, 0.0, 1.0));
  o = vec4(c * a, a);
}`

export class Geyser {
  private gl: WebGL2RenderingContext | null
  private prog: WebGLProgram | null = null
  private vaoLines: WebGLVertexArrayObject | null = null
  private vaoPts: WebGLVertexArrayObject | null = null
  private n = 0
  private t0 = 0
  private raf = 0
  private w = 0; private h = 0
  private u: Record<string, WebGLUniformLocation | null> = {}
  readonly duration = 3.6
  constructor(private canvas: HTMLCanvasElement) {
    this.gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: true })
    if (!this.gl) return
    const gl = this.gl
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(s)); return s }
    const p = gl.createProgram()!; gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(p)); return }
    this.prog = p
    for (const k of ['uT', 'uRes', 'uG', 'uStreak', 'uPoints', 'uGlow']) this.u[k] = gl.getUniformLocation(p, k)
  }
  private size() {
    const dpr = Math.min(2, devicePixelRatio || 1)
    const w = Math.round(this.canvas.clientWidth * dpr), h = Math.round(this.canvas.clientHeight * dpr)
    if (w !== this.canvas.width || h !== this.canvas.height) { this.canvas.width = w; this.canvas.height = h }
    return { w, h, dpr }
  }
  /** build the burst for the current size (deterministic seed so every take looks the same) */
  private build() {
    const gl = this.gl!, p = this.prog!
    const { w, h, dpr } = this.size(); this.w = w; this.h = h
    let s = 1234567
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
    const gauss = () => { let u = 0; for (let i = 0; i < 4; i++) u += rnd(); return (u - 2) / 1.15 }
    const N = 22000; this.n = N
    const launch = new Float32Array(N * 4), look = new Float32Array(N * 4)
    for (let i = 0; i < N; i++) {
      // most of the light leaves the middle third, the rest the whole bottom edge: a wall with a column in it
      const wide = rnd() < 0.28
      const xn = wide ? rnd() : 0.5 + gauss() * 0.14
      const centre = Math.exp(-Math.pow((xn - 0.5) / 0.16, 2))
      const delay = wide ? 0.05 + rnd() * 0.5 + Math.abs(xn - 0.5) * 0.35 : rnd() * rnd() * 0.75
      const power = (0.55 + 0.75 * centre) * (0.75 + 0.35 * rnd())
      launch[i * 4] = xn * w
      // the column throws its spray outwards, so it falls back as a fountain, not as rain
      launch[i * 4 + 1] = (xn - 0.5) * w * 0.25 * rnd() + gauss() * h * (0.06 + 0.22 * centre * rnd())
      launch[i * 4 + 2] = -h * 1.62 * power
      launch[i * 4 + 3] = delay
      look[i * 4] = 1.4 + rnd() * 1.6
      look[i * 4 + 1] = (1.6 + rnd() * rnd() * 5.0) * dpr
      look[i * 4 + 2] = Math.min(1, power * power * 0.75 + rnd() * 0.2)
      look[i * 4 + 3] = rnd()
    }
    const mk = (lines: boolean) => {
      const vao = gl.createVertexArray()!; gl.bindVertexArray(vao)
      const reps = lines ? 2 : 1
      const L = new Float32Array(N * 4 * reps), K = new Float32Array(N * 4 * reps), T = new Float32Array(N * reps)
      for (let i = 0; i < N; i++) for (let r = 0; r < reps; r++) {
        const j = i * reps + r
        L.set(launch.subarray(i * 4, i * 4 + 4), j * 4); K.set(look.subarray(i * 4, i * 4 + 4), j * 4); T[j] = r
      }
      const bind = (name: string, data: Float32Array, size: number) => {
        const loc = gl.getAttribLocation(p, name); if (loc < 0) return
        const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
        gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0)
      }
      bind('aLaunch', L, 4); bind('aLook', K, 4); bind('aTail', T, 1)
      gl.bindVertexArray(null); return vao
    }
    this.vaoLines = mk(true); this.vaoPts = mk(false)
  }
  warm() { if (!this.gl || !this.prog) return; this.build(); this.draw(10) }
  fire() {
    if (!this.gl || !this.prog) return
    const { w, h } = this.size()
    if (!this.vaoLines || w !== this.w || h !== this.h) this.build()
    this.t0 = performance.now()
    cancelAnimationFrame(this.raf)
    const tick = () => {
      const t = (performance.now() - this.t0) / 1000
      this.draw(t)
      if (t < this.duration) this.raf = requestAnimationFrame(tick)
      else this.clear()
    }
    this.raf = requestAnimationFrame(tick)
  }
  stop() { cancelAnimationFrame(this.raf); this.clear() }
  /** draw one frame at time t (s) into the burst; for stills and screenshots */
  at(t: number) { if (!this.gl || !this.prog) return; cancelAnimationFrame(this.raf); const { w, h } = this.size(); if (!this.vaoLines || w !== this.w || h !== this.h) this.build(); if (t < 0) this.clear(); else this.draw(t) }
  private clear() { const gl = this.gl; if (!gl) return; gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT) }
  private draw(t: number) {
    const gl = this.gl!, p = this.prog!
    gl.viewport(0, 0, this.w, this.h)
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(p)
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.blendEquation(gl.FUNC_ADD)
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)   // additive light
    gl.uniform1f(this.u.uT!, t); gl.uniform2f(this.u.uRes!, this.w, this.h); gl.uniform1f(this.u.uG!, this.h * 2.35)
    gl.uniform1f(this.u.uStreak!, 0.07); gl.uniform1f(this.u.uPoints!, 0); gl.uniform1f(this.u.uGlow!, 0)
    gl.bindVertexArray(this.vaoLines); gl.drawArrays(gl.LINES, 0, this.n * 2)
    gl.uniform1f(this.u.uPoints!, 1)
    gl.bindVertexArray(this.vaoPts); gl.drawArrays(gl.POINTS, 0, this.n)
    // a soft wide pass of the same particles: the light around the column (cheap bloom)
    gl.uniform1f(this.u.uGlow!, 1); gl.drawArrays(gl.POINTS, 0, this.n)
    gl.bindVertexArray(null)
  }
}
