// The 'orbit' beat: the inside of the ISS Cupola, drawn over the city lane's globe. Owner: lane finale (orbit).
// The frame is a Cycles render (world/tools/finale/orbit-cupola.py) in two RGBA layers with every window transparent:
// far = the nadir window's bolted ring, the ribs and the trapezoid side windows; near = camera, laptop, cables (moves
// more, for parallax). The middle 70% of the screen (1344x756 at 1920x1080) holds no pixel of ours: no glass, no tint.
// Arrival: the subway's bloom (pure white) is our first frame; it fades in 850 ms into the sunlight in the window while
// the camera settles. Resolve: the word "Greenlight", white, one line, rises 20 px and fades in (600 ms). Every animation runs only under .orbit.on, and only transform and opacity animate.
import './orbit.css'

export interface OrbitLayerProps {
  /** beat 'orbit' on screen: the camera settles at the window, then drifts. false: nothing animates, nothing shows */
  active: boolean
  /** false -> true on the music resolve: the Greenlight wordmark arrives */
  resolved: boolean
}

const V = '11'
const BASE = './media/finale/orbit/'
const SRC = {
  far: BASE + 'cupola-far.webp?v=' + V,
  near: BASE + 'cupola-near.webp?v=' + V,
}

let ready: Promise<void> | null = null
const keep: HTMLImageElement[] = []
/** fetch and decode every image of the layer (and the wordmark's font), so 'orbit' shows its first frame at once */
export function preloadOrbit(): Promise<void> {
  if (!ready) {
    const imgs = Object.values(SRC).map(async (src) => {
      const img = new Image(); img.decoding = 'async'; img.src = src
      try { await img.decode() } catch { /* a missing layer must not block the show */ }
      keep.push(img)
    })
    const font = (async () => { try { await document.fonts.load("700 128px 'Schibsted Grotesk'", 'Greenlight') } catch { /* falls back */ } })()
    ready = Promise.all([...imgs, font]).then(() => undefined)
  }
  return ready
}

export default function OrbitLayer({ active, resolved }: OrbitLayerProps) {
  // the arrival restarts by itself whenever .on comes back: CSS animations only exist under .orbit.on
  return (
    <div className={'orbit' + (active ? ' on' : '') + (resolved && active ? ' resolved' : '')} aria-hidden={!active}>
      <div className="orbit-cam">
        <img className="orbit-far" src={SRC.far} alt="" draggable={false} decoding="sync" />
        <img className="orbit-near" src={SRC.near} alt="" draggable={false} decoding="sync" />
      </div>
      <div className="orbit-sun" />
      <div className="orbit-cover" />
      <div className="orbit-mark" role="img" aria-label="Tomorrows Studio">
        <span className="orbit-word">Tomorrows Studio</span>
      </div>
    </div>
  )
}
