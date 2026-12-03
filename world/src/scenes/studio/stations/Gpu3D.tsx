// A real 3D GPU on the fine-tune station (Touko 16:53 EET: "find a 3d model of a h100"). Own small WebGL canvas, draws only while on.
// No free-to-use H100 model exists (Sketchfab downloadable, Poly Pizza, Poly Haven, GitHub: none), so this is the closest honest thing:
// an Nvidia graphics card, see GPU_CREDIT and ./media/studio/gpu/CREDITS.txt. The station labels it itself; nothing is written in the canvas.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

const GLB = './media/studio/gpu/gpu.glb'
/** CC-BY needs the author named somewhere the audience can find it (credits slide, paper, footer). */
export const GPU_CREDIT = '"Nvidia RTX 3080 Founder\'s Edition" by tushar18 (sketchfab.com/tushar18), CC BY 4.0'

const SWING_S = 9 // one swing there and back
const FACE = Math.PI // the fan side to the viewer
const SWING = 0.6 // radians either side of face-on: the card stays readable as a card and large, never edge-on
const TILT_X = 0.3 // top leans to the viewer, so the turn reads as 3D
const TILT_Z = -0.08
const FOV = 24

// Loaded and parsed once for the whole app. Resolves null when the file is missing or broken: never rejects.
let model: Promise<THREE.Object3D | null> | null = null
function loadGpu(): Promise<THREE.Object3D | null> {
  if (!model) {
    model = new Promise<THREE.Object3D | null>((resolve) => {
      try {
        new GLTFLoader().load(GLB, (g) => resolve(g.scene ?? null), undefined, () => resolve(null))
      } catch { resolve(null) }
    })
  }
  return model
}
/** For the scene preload: resolves when the glb is parsed (or has failed; it never rejects). */
export function preloadGpu(): Promise<void> { return loadGpu().then(() => undefined) }

type Stage = { resize(w: number, h: number): void; step(dt: number): void; dispose(): void }

function makeStage(canvas: HTMLCanvasElement, template: THREE.Object3D, w: number, h: number): Stage {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = 1
  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const env = pmrem.fromScene(room, 0.04)
  scene.environment = env.texture
  scene.environmentIntensity = 0.75
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd9dde3, 0.3))
  const key = new THREE.DirectionalLight(0xffffff, 1.3)
  key.position.set(2.5, 4, 5)
  scene.add(key)

  // The glb's own nodes stay as they are; it is centred by its bounding box inside the turning group.
  const body = template.clone(true)
  body.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(body)
  const size = box.getSize(new THREE.Vector3())
  const centre = box.getCenter(new THREE.Vector3())
  const scale = 1 / Math.max(size.x, size.y, size.z, 1e-6)
  const holder = new THREE.Group()
  holder.add(body)
  body.position.sub(centre)
  holder.scale.setScalar(scale)
  holder.rotation.x = Math.PI // this file has the edge connector on top: turn it the way a card is shown, connector down
  const turn = new THREE.Group()
  turn.add(holder)
  const tilt = new THREE.Group()
  tilt.rotation.set(TILT_X, 0, TILT_Z)
  tilt.add(turn)
  scene.add(tilt)

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 50)
  const local = new THREE.Box3().setFromObject(holder)
  const corners: THREE.Vector3[] = []
  for (let i = 0; i < 8; i++) corners.push(new THREE.Vector3(i & 1 ? local.max.x : local.min.x, i & 2 ? local.max.y : local.min.y, i & 4 ? local.max.z : local.min.z))
  const v = new THREE.Vector3()
  // Camera distance so the whole turn stays inside the canvas: the widest the box gets over one revolution, in screen space.
  const fit = () => {
    let d = 3
    for (let pass = 0; pass < 4; pass++) {
      camera.position.set(0, 0, d)
      camera.updateMatrixWorld(true)
      camera.updateProjectionMatrix()
      let worst = 0
      for (let a = 0; a < 48; a++) {
        turn.rotation.y = FACE + (a / 47 * 2 - 1) * SWING
        tilt.updateMatrixWorld(true)
        for (const c of corners) { v.copy(c).applyMatrix4(turn.matrixWorld).project(camera); worst = Math.max(worst, Math.abs(v.x), Math.abs(v.y)) }
      }
      if (!(worst > 0) || !Number.isFinite(worst)) break
      d = Math.min(40, Math.max(0.3, d * (worst / 0.94)))
    }
    camera.position.set(0, 0, d)
    camera.updateProjectionMatrix()
  }

  let clock = 0
  let cw = 0, ch = 0
  const resize = (nw: number, nh: number) => {
    nw = Math.max(1, Math.round(nw)); nh = Math.max(1, Math.round(nh))
    if (nw === cw && nh === ch) return
    cw = nw; ch = nh
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(nw, nh, false)
    camera.aspect = nw / nh
    fit()
  }
  resize(w, h)
  return {
    resize,
    step(dt) {
      clock += dt
      turn.rotation.y = FACE - SWING * Math.cos((clock / SWING_S) * Math.PI * 2)
      renderer.render(scene, camera)
    },
    dispose() {
      // Geometry, materials and textures are shared with the cached model: dispose only frees their GPU side, a later mount uploads them again.
      body.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        m.geometry?.dispose()
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          if (!mat) continue
          for (const val of Object.values(mat)) if (val && (val as THREE.Texture).isTexture) (val as THREE.Texture).dispose()
          mat.dispose()
        }
      })
      env.dispose()
      pmrem.dispose()
      room.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}

export function Gpu3D({ on, width, height, style }: { on: boolean; width: number; height: number; style?: CSSProperties }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<Stage | null>(null)
  // undefined: still loading, null: no model (file missing, broken, or no WebGL), then nothing is rendered
  const [gpu, setGpu] = useState<THREE.Object3D | null | undefined>(undefined)

  useEffect(() => {
    let live = true
    loadGpu().then((m) => { if (live) setGpu(m) })
    return () => { live = false }
  }, [])

  useEffect(() => () => {
    try { stage.current?.dispose() } catch { /* the context may already be gone */ }
    stage.current = null
  }, [])

  // Built as soon as the model is in (the scene preload awaits the model): shaders compiled, texture uploaded, one frame drawn.
  // So the key press that opens the station compiles nothing.
  useEffect(() => {
    const el = canvas.current
    if (!gpu || !el || stage.current) return
    try { stage.current = makeStage(el, gpu, width, height); stage.current.step(0) } catch { setGpu(null) }
  }, [gpu, width, height])

  // The only loop: a requestAnimationFrame that exists while on is true.
  useEffect(() => {
    const el = canvas.current
    if (!on || !gpu || !el) return
    let raf = 0
    try {
      if (!stage.current) stage.current = makeStage(el, gpu, width, height)
      const s = stage.current
      s.resize(width, height)
      let last = performance.now()
      const tick = (now: number) => {
        raf = requestAnimationFrame(tick)
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
        last = now
        try { s.step(dt) } catch { cancelAnimationFrame(raf); setGpu(null) }
      }
      raf = requestAnimationFrame(tick)
    } catch {
      setGpu(null)
    }
    return () => cancelAnimationFrame(raf)
  }, [on, gpu, width, height])

  if (gpu === null) return null
  return <canvas ref={canvas} aria-hidden style={{ display: 'block', width, height, background: 'transparent', pointerEvents: 'none', ...style }} />
}
