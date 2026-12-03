// Lane dossier: find, open, timemachine, people, price. Overlays over the city scene, drawn on a 1920x1080 canvas.
import './dossier.css'
import { Component, type ReactNode } from 'react'
import type { SceneModule, SceneProps, CityId } from '../../contract'
import { useShow } from '../../store'
import { Canvas, getJSON, loadBizFont, useWorldReady, warmImage, warmVideo } from './lib'
import { PipesEngine } from '../../shared/pipes/engine'
import { Find } from './Find'
import { Price } from './Price'
import { Open } from './Open'
import { TimeMachine } from './TimeMachine'
import { People } from './People'
import { BizHead } from './BizHead'

export const BEATS_OF_LANE = ['find', 'open', 'timemachine', 'people', 'price'] as const
const STEPS = [['find', 'Find'], ['open', 'Research'], ['timemachine', 'History'], ['people', 'People'], ['price', 'Offer']] as const
const CITIES: CityId[] = ['new-york'] // Boston and Helsinki are out of the pitch (Touko 16:07 EET 3.12.2026)

/** one beat failing must not take the other four down: a failed beat draws nothing and tries again on the next business or reload */
class Beat extends Component<{ k: string; children: ReactNode }, { bad: string | null }> {
  state = { bad: null as string | null }
  static getDerivedStateFromError() { return { bad: 'x' } }
  componentDidCatch(e: unknown) { console.error('dossier beat failed:', this.props.k, e); this.setState({ bad: this.props.k }) }
  componentDidUpdate(p: { k: string }) { if (p.k !== this.props.k && this.state.bad) this.setState({ bad: null }) }
  render() { return this.state.bad ? null : this.props.children }
}

function Dossier({ beat, active }: SceneProps) {
  const city = useShow((s) => s.city)
  const show = useShow((s) => s.show)
  const world = useWorldReady()
  const id = active ? beat?.id ?? null : null
  const slug = show?.biz?.[city] || null
  const bizBeat = id === 'open' || id === 'timemachine' || id === 'people' || id === 'price'
  return (
    <div className="dz-root" style={{ visibility: active ? 'visible' : 'hidden' }}>
      <Canvas>
        {!world && <div className="dz-backdrop" />}
        <div className={'dz-sheet' + (id ? '' : ' off')}>
          <div className="dz-steps">{STEPS.map(([sid, label], i) => { const at = STEPS.findIndex(([x]) => x === id); return <span key={sid} className={i === at ? 'on' : i < at ? 'past' : ''}><b>{i + 1}</b>{label}</span> })}</div>
        </div>
        <Beat k={'find' + city}><Find on={id === 'find'} city={city} /></Beat>
        <Beat k={'head' + slug}><BizHead on={bizBeat} slug={slug} beat={id} /></Beat>
        <Beat k={'open' + slug}><Open on={id === 'open'} slug={slug} /></Beat>
        <Beat k={'tm' + slug}><TimeMachine on={id === 'timemachine'} slug={slug} /></Beat>
        <Beat k={'people' + slug}><People on={id === 'people'} slug={slug} /></Beat>
        <Beat k={'price' + slug}><Price on={id === 'price'} slug={slug} /></Beat>
      </Canvas>
    </div>
  )
}

// ---------- preload: everything the five beats need, before the show starts (Touko 16:53 EET 3.12.2026: "a way to preload everything so the full demo is super smooth and not laggy") ----------
const IMG = /\.(jpe?g|png|webp|avif|gif|svg)(\?.*)?$/i, VID = /\.(mp4|webm|mov)(\?.*)?$/i
/** every picture and film a beat's JSON points at in our own files (source links to other sites are not ours to fetch) */
function media(d: unknown, img = new Set<string>(), vid = new Set<string>()) {
  if (typeof d === 'string') { if (!/^(https?:)?\/\//.test(d) && !/\s/.test(d)) { if (IMG.test(d)) img.add(d); else if (VID.test(d)) vid.add(d) } }
  else if (Array.isArray(d)) d.forEach((x) => media(x, img, vid))
  else if (d && typeof d === 'object') Object.values(d).forEach((x) => media(x, img, vid))
  return { img, vid }
}
/** the shared 3D pipes once, off screen, with every kind of thing they draw (cards with pictures, a drop, the paid tone): their shaders are compiled and cached before the first beat mounts its own view */
async function warmPipes(thumbs: string[]) {
  const box = document.createElement('div'), gl = document.createElement('div'), lab = document.createElement('div')
  box.style.cssText = 'position:fixed;left:-4000px;top:0;width:1196px;height:596px;visibility:hidden;pointer-events:none'
  gl.style.cssText = lab.style.cssText = 'position:absolute;inset:0'
  box.append(gl, lab); document.body.append(box)
  let e: PipesEngine | null = null
  try {
    e = new PipesEngine(gl, lab)
    e.setData([{ id: 'a', label: 'a', count: 1 }, { id: 'b', label: 'b', count: 1 }, { id: 'c', label: 'c', count: 1 }], [{ from: 'a', to: 'b', rate: 6, thumbs, drop: 0.5 }, { from: 'b', to: 'c', rate: 6 }])
    e.setTone('paid'); e.setActive('b'); e.setOn(true)
    await new Promise((r) => setTimeout(r, 1500))
  } catch (err) { console.warn('dossier preload: pipes', err) }
  try { e?.setOn(false); e?.dispose() } catch { /* nothing to free */ }
  box.remove()
}

async function preload() {
  const t0 = performance.now()
  const show = await getJSON('./data/show.json').catch(() => null)
  const urls = ['./data/dossier/price.json']
  const fonts: Promise<unknown>[] = [document.fonts?.load('600 72px "Inter Tight Var"'), document.fonts?.load('500 22px "Inter Var"'), document.fonts?.load('400 24px "Inter Var"')]
  for (const c of CITIES) {
    urls.push('./data/dossier/find-' + c + '.json')
    const slug = show?.biz?.[c]
    if (slug) urls.push('./data/dossier/' + slug + '.json', './data/dossier/tm-' + slug + '.json', './data/dossier/people-' + slug + '.json')
  }
  const img = new Set<string>(), vid = new Set<string>()
  await Promise.all(urls.map((u) => getJSON(u).then((d: any) => {
    media(d, img, vid)
    if (d?.brand?.font?.files && d.slug) fonts.push(loadBizFont(d.slug, d.brand.font.files))
  }).catch(() => null)))
  const pics = [...img]
  await Promise.all([...fonts, ...pics.map(warmImage), ...[...vid].map((v) => warmVideo(v)), warmPipes(pics.slice(0, 6))])
  const took = { ms: Math.round(performance.now() - t0), data: urls.length + 1, pictures: img.size, films: vid.size }
  ;(window as any).__dossierPreload = took
  console.info('dossier preload', took)
}

const scene: SceneModule = { id: 'dossier', Component: Dossier, preload }
export default scene
