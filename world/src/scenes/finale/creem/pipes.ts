// The payment's way through CREEM, drawn as one glass pipe on the white ground (Touko 16:22 EET: show the real architecture with things
// moving through it, 3D pipes, in the white look). A green puck is the payment: it runs through the four things CREEM does for us
// (checkout, tax, licence key, webhook) and ends under the film card, where the watermark comes off.
// Renders only between run() and stop(); nothing runs while the beat is off screen.
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

export interface Pipes { run(delayMs: number, travelMs: number): void; stop(): void; still(k: number): void; dispose(): void }
export interface PipeOpts { onPass: (n: number) => void; place: (i: number, x: number, y: number) => void }

export const STATION_U = [0.25, 0.41, 0.565, 0.715]   // along the pipe, 0..1 by length
export const END_U = 0.9                               // under the left edge of the film card
const START_U = 0.03
const PAID = 0x0e9f4f

export function createPipes(canvas: HTMLCanvasElement, o: PipeOpts): Pipes {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' })
  r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
  r.outputColorSpace = THREE.SRGBColorSpace
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.12
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap
  r.setClearColor(0xffffff, 1)
  const scene = new THREE.Scene()
  const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose()
  const cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 100)
  const CAM = new THREE.Vector3(0.1, 12.1, 14.2), AIM = new THREE.Vector3(0.1, 0.3, 1.0)

  const sun = new THREE.DirectionalLight(0xffffff, 2.4)
  sun.position.set(-5, 11, 4); sun.target.position.set(-2, 0, 1); sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 9; sun.shadow.blurSamples = 16; sun.shadow.bias = -0.0005
  const sc = sun.shadow.camera; sc.left = -11; sc.right = 7; sc.top = 6; sc.bottom = -6; sc.near = 1; sc.far = 30
  scene.add(sun, sun.target)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.ShadowMaterial({ opacity: 0.17 }))
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground)

  // the pipe: comes in from the left, bends, climbs over one bridge and runs in under the film card
  const Y = 0.46
  const pts: [number, number, number][] = [[-10.2, Y, 2.3], [-7.6, Y, 1.9], [-6.0, Y, 0.5], [-4.3, Y + 0.25, 0.1], [-2.9, Y + 0.6, 1.0], [-1.6, Y + 0.25, 2.0], [-0.2, Y, 1.7], [0.9, Y, 0.95], [2.2, Y, 0.85], [4.2, Y, 0.85]]
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.5)
  const SEG = 420, RAD = 20
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xdfe5ee, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, transparent: true, opacity: 0.3, depthWrite: false, envMapIntensity: 1.7 })
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, SEG, 0.21, RAD, false), glass); tube.castShadow = true; tube.renderOrder = 3; scene.add(tube)
  const core = new THREE.Mesh(new THREE.TubeGeometry(curve, SEG, 0.055, 10, false), new THREE.MeshStandardMaterial({ color: 0x8f96a1, roughness: 0.45 })); core.renderOrder = 1; scene.add(core)
  const fillGeo = new THREE.TubeGeometry(curve, SEG, 0.085, 12, false)
  const fill = new THREE.Mesh(fillGeo, new THREE.MeshBasicMaterial({ color: PAID, toneMapped: false })); fill.renderOrder = 2; scene.add(fill)
  const fillTo = (u: number) => fillGeo.setDrawRange(0, Math.max(0, Math.floor(u * SEG)) * 12 * 6)

  const collarM = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.2 })
  const ringM = new THREE.MeshStandardMaterial({ color: 0xc98a5e, metalness: 1, roughness: 0.22 })
  const postM = new THREE.MeshStandardMaterial({ color: 0xd9dbe0, metalness: 0.2, roughness: 0.4 })
  const up = new THREE.Vector3(0, 1, 0)
  const stations = STATION_U.map((u) => {
    const g = new THREE.Group(); const p = curve.getPointAt(u), t = curve.getTangentAt(u)
    g.position.copy(p)
    const body = new THREE.Group(); body.quaternion.setFromUnitVectors(up, t.clone().normalize())
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.74, 40), collarM); drum.castShadow = true
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.034, 12, 48), ringM), r2 = r1.clone()
    r1.rotation.x = r2.rotation.x = Math.PI / 2; r1.position.y = 0.3; r2.position.y = -0.3
    body.add(drum, r1, r2); g.add(body)
    const lampM = new THREE.MeshBasicMaterial({ color: 0xc9ccd3, toneMapped: false })
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.06, 20, 14), lampM); lamp.position.y = 0.39; g.add(lamp)
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, p.y, 14), postM); post.position.y = -p.y / 2; post.castShadow = true; g.add(post)
    scene.add(g)
    return { g, body, lampM, lamp, u, p, pop: -1e9 }
  })
  // the pipe's mouth at the far left and two slim supports, so it reads as a built thing
  for (const u of [0.1, 0.5, 0.67, 0.83]) { const p = curve.getPointAt(u); const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, p.y, 12), postM); post.position.set(p.x, p.y / 2, p.z); post.castShadow = true; scene.add(post) }

  const puck = new THREE.Mesh(new THREE.SphereGeometry(0.15, 28, 20), new THREE.MeshBasicMaterial({ color: PAID, toneMapped: false })); puck.renderOrder = 2; scene.add(puck)
  const gc = document.createElement('canvas'); gc.width = gc.height = 128
  const g2 = gc.getContext('2d')!; const gr = g2.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(14,159,79,.55)'); gr.addColorStop(0.4, 'rgba(14,159,79,.18)'); gr.addColorStop(1, 'rgba(14,159,79,0)'); g2.fillStyle = gr; g2.fillRect(0, 0, 128, 128)
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(gc), transparent: true, depthWrite: false, depthTest: false, toneMapped: false })); glow.scale.setScalar(1.5); glow.renderOrder = 4; scene.add(glow)

  // the puck's way: a leg to each station with a short stop there, then the last leg in under the film card
  const stops = [START_U, ...STATION_U, END_U]
  const DWELL = 0.1   // share of one leg spent standing at a station
  const uAt = (k: number): { u: number; passed: number } => {
    if (k <= 0) return { u: START_U, passed: 0 }
    if (k >= 1) return { u: END_U, passed: STATION_U.length }
    const legs = stops.length - 1, f = k * legs, i = Math.min(legs - 1, Math.floor(f)), x = Math.min(1, (f - i) / (1 - DWELL))
    const e = x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
    return { u: stops[i] + (stops[i + 1] - stops[i]) * e, passed: i + (x >= 1 && i < STATION_U.length ? 1 : 0) }
  }

  let raf = 0, t0 = 0, delay = 0, travel = 1, passed = 0, W = 0, H = 0
  const v = new THREE.Vector3(), grey = new THREE.Color(0xc9ccd3), green = new THREE.Color(PAID)
  const size = () => { const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight; if (w !== W || h !== H) { W = w; H = h; r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix() } }
  const frame = (now: number, k: number) => {
    size()
    const s = now / 1000
    cam.position.set(CAM.x + Math.sin(s * 0.42) * 0.16, CAM.y + Math.sin(s * 0.31) * 0.06, CAM.z); cam.lookAt(AIM)
    const { u, passed: n } = uAt(k)
    curve.getPointAt(u, v); puck.position.copy(v); glow.position.copy(v)
    const pulse = k >= 1 ? 1 + Math.sin(s * 5) * 0.06 : 1
    puck.visible = glow.visible = k > 0 && k < 1.0001 ? true : k >= 1
    puck.scale.setScalar(pulse); glow.scale.setScalar(1.5 * pulse)
    fillTo(k > 0 ? u : 0)
    if (n !== passed) { for (let i = passed; i < n; i++) stations[i].pop = now; passed = n; o.onPass(n) }
    stations.forEach((st, i) => {
      const a = Math.max(0, 1 - (now - st.pop) / 380), on = i < passed
      st.body.scale.setScalar(1 + 0.16 * a * a); st.lamp.scale.setScalar(on ? 1.15 + 1.2 * a * a : 1)
      st.lampM.color.copy(on ? green : grey)
      v.copy(st.p).project(cam); o.place(i, (v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H)
    })
    r.render(scene, cam)
  }
  const loop = (now: number) => { frame(now, (now - t0 - delay) / travel); raf = requestAnimationFrame(loop) }
  // compile the programs and place the labels once, so the first frame of the payment is not the slow one
  passed = 0; frame(performance.now(), 0)

  return {
    run(delayMs, travelMs) { cancelAnimationFrame(raf); passed = 0; stations.forEach((s) => (s.pop = -1e9)); o.onPass(0); t0 = performance.now(); delay = delayMs; travel = Math.max(1, travelMs); raf = requestAnimationFrame(loop) },
    stop() { cancelAnimationFrame(raf); raf = 0 },
    still(k) { cancelAnimationFrame(raf); raf = 0; passed = 0; stations.forEach((s) => (s.pop = -1e9)); frame(performance.now(), k) },
    dispose() { cancelAnimationFrame(raf); scene.traverse((m: any) => { m.geometry?.dispose?.(); if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x: any) => { x.map?.dispose?.(); x.dispose?.() }) }); scene.environment?.dispose(); r.dispose() },
  }
}
