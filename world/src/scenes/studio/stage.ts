// The studio space: one dark sound stage, six stations on a lit track, one camera that travels between them.
// WebGL draws the space (floor, track with flowing light, light pools, dust); CSS3D carries the stations as real DOM
// at 1:1 pixel scale when the camera rests (sharp type, real video), so every station is part of the same 3D move.
import * as THREE from 'three'
import { CSS3DObject, CSS3DRenderer } from 'three/examples/jsm/renderers/CSS3DRenderer.js'

export const N_STATIONS = 6
const FOV = 35
const D = 540 / Math.tan(THREE.MathUtils.degToRad(FOV / 2)) // camera distance at which 1 CSS px = 1 screen px at 1080 tall
// the stations are shown at SCALE and lifted by LIFT screen px: they fill y 48..856, the video pipeline strip owns the 216 px below
export const SCALE = 0.91, LIFT = 88
const STEP_X = 3400, STEP_Z = -1250, ROT = -0.24, FLOOR_Y = -560
// the lit track runs just behind the stations' feet: at rest it shows in the bottom band of the screen, never across station content
const TRACK = -300, HALF = 1500 // the track runs parallel to each station for HALF either side of its centre, then on to the next
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

export function stationPos(i: number) { return new THREE.Vector3(i * STEP_X, 0, i * STEP_Z) }
const NORMAL = new THREE.Vector3(Math.sin(ROT), 0, Math.cos(ROT))

const floorVert = `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
// White room. At rest the ground is plain white (the stations are the picture); while the camera travels a faint hairline floor
// shows, so the move reads as a move through one space.
const floorFrag = `
precision highp float;
varying vec3 vW;
uniform vec3 uCam; uniform float uRest;
void main(){
  vec2 p = vW.xz;
  vec2 g = abs(fract(p/300.)-.5)/fwidth(p/300.);
  float grid = 1.-min(min(g.x,g.y),1.);
  float dist = length(vW - uCam);
  float a = grid * smoothstep(8000., 1400., dist) * (1.-uRest) * .16;
  gl_FragColor = vec4(vec3(.04,.04,.05), a);
}`

export interface Station { el: HTMLDivElement; obj: CSS3DObject }

export class Stage {
  gl: THREE.WebGLRenderer; css: CSS3DRenderer; scene = new THREE.Scene(); cssScene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 10, 40000)
  /** the WebGL camera: follows `camera` and adds a slow drift at rest, so the room breathes while the DOM stations stay pixel-exact */
  glCam = new THREE.PerspectiveCamera(FOV, 16 / 9, 10, 40000)
  cssDirty = true
  onMoving: ((m: boolean) => void) | null = null
  stations: Station[] = []
  floor: THREE.ShaderMaterial
  cur = 0; target = 0; from = { pos: new THREE.Vector3(), look: new THREE.Vector3() }; t0 = 0; dur = 1700; moving = false
  raf = 0; running = false; clock = new THREE.Clock(); ro: ResizeObserver
  constructor(public host: HTMLDivElement, els: HTMLDivElement[]) {
    this.gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio, 2)); this.gl.domElement.className = 'st-gl'
    this.gl.setClearColor(0xffffff, 0)
    host.appendChild(this.gl.domElement)
    this.css = new CSS3DRenderer(); this.css.domElement.className = 'st-css'
    host.appendChild(this.css.domElement)
    this.floor = new THREE.ShaderMaterial({ vertexShader: floorVert, fragmentShader: floorFrag, transparent: true, depthWrite: false, uniforms: { uRest: { value: 1 }, uCur: { value: 0 }, uCam: { value: new THREE.Vector3() } }, extensions: { derivatives: true } as any })
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(60000, 40000), this.floor); fl.rotation.x = -Math.PI / 2; fl.position.set(6000, FLOOR_Y, -3000); this.scene.add(fl)
    // the stations as DOM in 3D
    els.forEach((el, i) => { const o = new CSS3DObject(el); o.position.copy(stationPos(i)); o.rotation.y = ROT; this.cssScene.add(o); this.stations.push({ el, obj: o }) })
    this.place(0)
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host); this.resize()
  }
  camFor(i: number) { const p = stationPos(i); p.y -= LIFT / SCALE; return { pos: p.clone().addScaledVector(NORMAL, D / SCALE), look: p.clone() } }
  look = new THREE.Vector3()
  place(i: number) { const c = this.camFor(i); this.camera.position.copy(c.pos); this.look.copy(c.look); this.camera.lookAt(this.look); this.cur = this.target = i; if (this.moving) this.onMoving?.(false); this.moving = false; this.floor.uniforms.uCur.value = i; this.cssDirty = true }
  go(i: number, instant = false) {
    if (instant) { this.place(i); this.render(); return }
    if (i === this.target && !this.moving && this.cur === i) return
    this.from = { pos: this.camera.position.clone(), look: this.look.clone() }
    this.dur = 1050 + 160 * Math.min(4, Math.abs(i - this.cur)); this.t0 = performance.now(); this.target = i; this.moving = true; this.onMoving?.(true)
  }
  resize() { const w = this.host.clientWidth || 1920, h = this.host.clientHeight || 1080; this.gl.setSize(w, h, false); this.css.setSize(w, h); this.camera.aspect = this.glCam.aspect = w / h; this.camera.updateProjectionMatrix(); this.glCam.updateProjectionMatrix(); this.cssDirty = true; this.render() }
  tick = () => {
    if (!this.running) return
    this.raf = requestAnimationFrame(this.tick)
    const t = this.clock.getElapsedTime()
    if (this.moving) {
      const k = Math.min(1, (performance.now() - this.t0) / this.dur), e = ease(k), to = this.camFor(this.target)
      const lift = Math.sin(Math.PI * e)
      this.camera.position.lerpVectors(this.from.pos, to.pos, e).addScaledVector(NORMAL, lift * 700).y += lift * 120
      this.look.lerpVectors(this.from.look, to.look, e); this.look.y -= lift * 40
      this.camera.lookAt(this.look)
      this.floor.uniforms.uCur.value = this.cur + (this.target - this.cur) * e
      this.cssDirty = true
      if (k >= 1) { this.cur = this.target; this.place(this.target) }
      this.glCam.position.copy(this.camera.position); this.glCam.quaternion.copy(this.camera.quaternion)
    }
    const u = this.floor.uniforms
    u.uRest.value += ((this.moving ? 0 : 1) - u.uRest.value) * 0.12
    u.uCam.value.copy(this.glCam.position)
    // at rest the room is plain white and the stations are plain DOM: nothing to draw
    if (!this.moving && u.uRest.value > 0.995 && !this.cssDirty) { if (!this.blank) { u.uRest.value = 1; this.gl.render(this.scene, this.glCam); this.blank = true } return }
    this.blank = false
    this.render()
  }
  blank = false
  drift = new THREE.Vector3()
  render() {
    if (this.cssDirty) { this.glCam.position.copy(this.camera.position); this.glCam.quaternion.copy(this.camera.quaternion) }
    this.gl.render(this.scene, this.glCam)
    if (this.cssDirty) { this.css.render(this.cssScene, this.camera); this.cssDirty = false }
  }
  start() { if (this.running) return; this.running = true; this.clock.start(); this.tick() }
  stop() { this.running = false; cancelAnimationFrame(this.raf) }
  dispose() { this.stop(); this.ro.disconnect(); this.gl.dispose() }
}
