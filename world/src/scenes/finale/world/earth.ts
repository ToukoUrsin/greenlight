// The bridge's space half: the Earth from orbit, drawn here so the sequence never breaks even when the Times Square world has no
// subway or station. Textures: three.js example planets (Solar System Scope, CC BY 4.0, from NASA Blue Marble), copied to
// media/finale/ts/earth/ (provenance in world/public/data/finale/ts-earth.json). Units: kilometres, Earth-centred, +Y north pole.
import * as THREE from 'three'

export const R_KM = 6371
const MEDIA = './media/finale/ts/earth/'

/** unit vector of a latitude / longitude (degrees) in this scene's frame (matches three's SphereGeometry UVs) */
export function dirOf(lat: number, lon: number, out = new THREE.Vector3()) {
  const a = (lat * Math.PI) / 180, b = (lon * Math.PI) / 180
  return out.set(Math.cos(a) * Math.cos(b), Math.sin(a), -Math.cos(a) * Math.sin(b))
}
function northOf(lat: number, lon: number, out = new THREE.Vector3()) {
  const a = (lat * Math.PI) / 180, b = (lon * Math.PI) / 180
  return out.set(-Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b))
}

export interface EarthPose { lat: number; lon: number; /** km above the target point */ alt: number; /** degrees, 0 = north up on screen */ heading: number; fov: number }

const earthVert = /* glsl */ `
varying vec2 vUv; varying vec3 vN; varying vec3 vW;
void main() { vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
const earthFrag = /* glsl */ `
uniform sampler2D day; uniform sampler2D clouds; uniform vec3 sun; uniform float ready;
varying vec2 vUv; varying vec3 vN; varying vec3 vW;
void main() {
  vec3 n = normalize(vN); vec3 v = normalize(cameraPosition - vW);
  vec3 col = texture2D(day, vUv).rgb;
  float c = texture2D(clouds, vUv).b;
  col = mix(col, vec3(0.96), smoothstep(0.15, 0.85, c) * 0.85);
  // soft daylight everywhere (the globe of the next beat is lit evenly), gentle shading from the real sun side, limb haze
  float l = 0.78 + 0.32 * max(dot(n, sun), 0.0);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 2.6);
  col = col * l;
  col = mix(col, vec3(0.42, 0.62, 1.0), rim * 0.65);
  gl_FragColor = vec4(col * ready, 1.0);
  #include <colorspace_fragment>
}`
const atmoFrag = /* glsl */ `
varying vec3 vN; varying vec3 vW;
void main() {
  vec3 n = normalize(vN); vec3 v = normalize(cameraPosition - vW);
  float k = pow(max(0.0, 1.0 - abs(dot(n, v))), 3.0);
  float a = smoothstep(0.0, 1.0, k) * 0.9;
  gl_FragColor = vec4(vec3(0.35, 0.58, 1.0) * a, a);
  #include <colorspace_fragment>
}`

export class Earth {
  renderer: THREE.WebGLRenderer
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(38, 16 / 9, 10, 1e6)
  ready = false
  private mat: THREE.ShaderMaterial
  private tmp = new THREE.Vector3()
  private w = 0; private h = 0

  constructor(public canvas: HTMLCanvasElement) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' }))
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    r.outputColorSpace = THREE.SRGBColorSpace
    r.setClearColor(0x000000, 1)
    const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    blank.needsUpdate = true
    this.mat = new THREE.ShaderMaterial({ vertexShader: earthVert, fragmentShader: earthFrag, uniforms: { day: { value: blank }, clouds: { value: blank }, sun: { value: new THREE.Vector3(1, 0, 0) }, ready: { value: 0 } } })
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(R_KM, 160, 80), this.mat))
    const atmo = new THREE.Mesh(new THREE.SphereGeometry(R_KM * 1.025, 96, 48), new THREE.ShaderMaterial({ vertexShader: earthVert, fragmentShader: atmoFrag, transparent: true, blending: THREE.AdditiveBlending, side: THREE.BackSide, depthWrite: false }))
    this.scene.add(atmo)
    // stars: a fixed deterministic field, dim, so space reads as space and not as a black frame
    const n = 2600, pos = new Float32Array(n * 3), col = new Float32Array(n * 3)
    let s = 7
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, q = Math.sqrt(1 - u * u)
      pos.set([q * Math.cos(t) * 5e5, u * 5e5, q * Math.sin(t) * 5e5], i * 3)
      const b = 0.25 + Math.pow(rnd(), 6) * 0.75
      col.set([b, b, b * 1.05], i * 3)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false })))
    this.setSun(new Date())
  }

  async load() {
    const L = new THREE.TextureLoader()
    const [day, clouds] = await Promise.all([L.loadAsync(MEDIA + 'earth_day_4096.jpg'), L.loadAsync(MEDIA + 'earth_bump_roughness_clouds_4096.jpg')])
    day.colorSpace = THREE.SRGBColorSpace
    for (const t of [day, clouds]) { t.anisotropy = this.renderer.capabilities.getMaxAnisotropy(); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter }
    this.mat.uniforms.day.value = day; this.mat.uniforms.clouds.value = clouds; this.mat.uniforms.ready.value = 1
    // upload now, not on the first visible frame
    this.renderer.initTexture(day); this.renderer.initTexture(clouds)
    this.renderer.compile(this.scene, this.camera)
    this.ready = true
  }

  /** the real subsolar point for a time (declination and equation of time, NOAA approximation) */
  setSun(d: Date) {
    const day = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5
    const g = ((2 * Math.PI) / 365) * (day - 1 + (d.getUTCHours() - 12) / 24)
    const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g)
    const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g))
    const utcMin = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60
    const lon = -((utcMin + eot) / 4 - 180)
    dirOf((decl * 180) / Math.PI, lon, this.mat.uniforms.sun.value)
  }

  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return
    this.w = w; this.h = h
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix()
  }

  render(p: EarthPose) {
    const c = this.camera
    const target = dirOf(p.lat, p.lon, this.tmp).multiplyScalar(R_KM)
    const up = dirOf(p.lat, p.lon)
    c.position.copy(target).addScaledVector(up, p.alt)
    const north = northOf(p.lat, p.lon)
    const east = new THREE.Vector3().crossVectors(north, up)
    const hr = (p.heading * Math.PI) / 180
    c.up.copy(north).multiplyScalar(Math.cos(hr)).addScaledVector(east, Math.sin(hr))
    c.lookAt(target)
    if (c.fov !== p.fov) { c.fov = p.fov; c.updateProjectionMatrix() }
    c.near = Math.max(1, p.alt * 0.2); c.far = p.alt + R_KM * 3 + 6e5; c.updateProjectionMatrix()
    this.renderer.render(this.scene, c)
  }
}
