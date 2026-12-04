// Studio lane: how the ad is made. Six stations on one camera move through a dark sound stage.
// Beats: studio (research), lines, blender, finetune, paper, revision. Data: public/data/studio/*.json (built by world/tools/studio/*.ts).
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { SceneModule, SceneProps } from '../../contract'
import { useShow } from '../../store'
import './studio.css'
import { data, loadData, onData, pickSlug, video, warmImage } from './data'
import { Stage, N_STATIONS } from './stage'
import { Research } from './stations/Research'
import { Lines } from './stations/Lines'
import { Blender } from './stations/Blender'
import { Finetune } from './stations/Finetune'
import { Paper } from './stations/Paper'
import { Revision } from './stations/Revision'
import { Pipes, type PipeFlow, type PipeStage } from '../../shared/pipes'
import * as Gpu from './stations/Gpu3D'

const IDS = ['studio', 'lines', 'blender', 'finetune', 'paper', 'revision']
const NOPIPE = new URLSearchParams(location.search).has('st_t') // frozen-clock screenshots: no pipeline moment
// which machine of the video pipeline each beat talks about (the paper is about the model)
const AT = ['research', 'lines', 'blockout', 'model', 'model', 'revision']

/** One part failing must not blank the scene: the pipeline (another lane's component) and each station fail alone. */
class Safe extends Component<{ children: ReactNode }, { dead: boolean }> {
  state = { dead: false }
  static getDerivedStateFromError() { return { dead: true } }
  componentDidCatch(e: unknown) { console.warn('[studio] part off:', e) }
  render() { return this.state.dead ? null : this.props.children }
}

function Studio({ beat, active }: SceneProps) {
  const host = useRef<HTMLDivElement>(null)
  const stage = useRef<Stage | null>(null)
  const els = useMemo(() => Array.from({ length: N_STATIONS }, () => { const d = document.createElement('div'); d.className = 'st-station is-off'; return d }), [])
  const [, force] = useState(0)
  useEffect(() => onData(() => force((x) => x + 1)), [])
  useEffect(() => { void loadData().then(() => force((x) => x + 1)) }, [])
  const idx = Math.max(0, IDS.indexOf(beat?.id ?? ''))
  const wasActive = useRef(false)

  useEffect(() => {
    const s = new Stage(host.current!, els); stage.current = s
    ;(window as any).__studio = s
    s.onMoving = (m) => host.current?.classList.toggle('is-moving', m)
    return () => { s.dispose(); stage.current = null }
  }, [els])

  useEffect(() => {
    const s = stage.current; if (!s) return
    if (!active) { s.stop(); wasActive.current = false; return }
    if (!wasActive.current) {
      // arriving from the city: the stage opens from a high crane and settles on the station
      if (idx === 0) { s.place(0); s.camera.position.y += 260; s.camera.position.x -= 900; s.camera.position.z += 900; s.from = { pos: s.camera.position.clone(), look: s.look.clone() }; s.target = 0; s.t0 = performance.now(); s.dur = 1200; s.moving = true; s.onMoving?.(true) }
      else s.go(idx, true)
      wasActive.current = true
      s.start()
    } else s.go(idx)
    ;(window as any).__studioReady = true
  }, [active, idx, els])

  // Every key press first shows the machine: the whole video pipeline full screen, the next stage lighting up. Then it shrinks
  // to the strip under the station and the station comes on. `shown` is the station on screen; it lags the beat by that moment.
  const [shown, setShown] = useState(-1)
  const [full, setFull] = useState(false)
  const entered = useRef(false), prev = useRef(-1)
  useEffect(() => {
    if (!active) { entered.current = false; prev.current = -1; setShown(-1); setFull(false); return }
    // same machine as the beat before (fine-tune to paper): no pipeline moment, the paper has three seconds
    // a page opened straight on a later beat (probes, a reload mid-show) gets the station at once
    const hold = NOPIPE || AT[prev.current] === AT[idx] || (!entered.current && idx > 0) ? 0 : 0 /* judge review 17:30 EET: the deck stays docked, only the active slab lights */
    entered.current = true; prev.current = idx
    setShown(-1); setFull(hold > 0)
    const h = window.setTimeout(() => { setFull(false); setShown(idx) }, hold)
    return () => clearTimeout(h)
  }, [active, idx])
  useEffect(() => { els.forEach((el, i) => { el.classList.toggle('is-on', i === shown); el.classList.toggle('is-off', i !== shown) }) }, [shown, els])

  const city = useShow((st) => st.city), show = useShow((st) => st.show)
  const slug = pickSlug(show?.biz?.[city])
  const research = slug ? data.research?.bySlug[slug] ?? null : null
  const lines = slug ? data.lines?.bySlug[slug] ?? null : null
  const on = (i: number) => active && shown === i
  const [extra, setExtra] = useState<{ films?: number; films4k?: number } | null>(null)
  useEffect(() => { fetch('./data/studio/pipe.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then(setExtra).catch(() => {}) }, [])
  // in the lines beat the talk moves on to the critics ("critics send the film back")
  const [atCritics, setAtCritics] = useState(false)
  useEffect(() => { setAtCritics(false); if (!active || shown !== 1) return; const h = window.setTimeout(() => setAtCritics(true), 3200); return () => clearTimeout(h) }, [active, shown])
  const pipe = useMemo(() => {
    const L = lines as any, R = research as any, B = data.blender as any, F = data.finetune as any, V = data.revision as any
    const imgs = (a: unknown[]) => a.filter((x): x is string => typeof x === 'string' && x.length > 0)
    const board = imgs((L?.storyboard ?? []).map((b: any) => b.image))
    const ads = imgs((R?.competitors ?? []).map((c: any) => c.image))
    const grey = imgs((B?.pairs ?? []).slice(0, 3).map((p: any) => p.posterBefore)), shot = imgs((B?.pairs ?? []).slice(0, 3).map((p: any) => p.poster))
    const stages: PipeStage[] = [
      { id: 'research', label: 'Research', count: F?.counts?.adsRead, unit: 'ads' },
      { id: 'lines', label: 'Lines', count: L?.candidates?.length || undefined, unit: 'pitches' },
      { id: 'blockout', label: 'Blockout', count: B?.totals?.blockouts, unit: 'blockouts' },
      { id: 'model', label: 'Video model', count: V?.editor?.renders, unit: 'renders' },
      { id: 'critics', label: 'Critics', count: L?.reviews?.[0]?.mustFix, unit: 'notes' },
      { id: 'revision', label: 'Revision', count: V?.totals?.reviseRuns, unit: 'revisions' },
      { id: 'finish', label: '4K finish', count: extra?.films4k, unit: 'films' },
    ]
    // rates follow the real proportions (424 renders, 94 revisions, 26 films in 4K), scaled to be readable
    const flows: PipeFlow[] = [
      { from: 'research', to: 'lines', rate: 3, thumbs: ads },
      { from: 'lines', to: 'blockout', rate: 1.5, thumbs: board },
      { from: 'blockout', to: 'model', rate: 2, thumbs: grey },
      { from: 'model', to: 'critics', rate: 4, thumbs: [...board, ...shot] },
      { from: 'critics', to: 'revision', rate: 1.2, thumbs: board },
      { from: 'revision', to: 'model', rate: 1.2, thumbs: board },
      { from: 'critics', to: 'finish', rate: 0.6, thumbs: board },
    ]
    return { stages, flows }
  }, [lines, research, data.blender, data.finetune, data.revision, extra])

  return (
    <div className={'st' + (active ? '' : ' is-idle')} ref={host}>
      {createPortal(<Safe><Research biz={research} on={on(0)} /></Safe>, els[0])}
      {createPortal(<Safe><Lines biz={lines} on={on(1)} /></Safe>, els[1])}
      {createPortal(<Safe><Blender d={data.blender} on={on(2)} /></Safe>, els[2])}
      {createPortal(<Safe><Finetune d={data.finetune} on={on(3)} /></Safe>, els[3])}
      {createPortal(<Safe><Paper d={data.paper} on={on(4)} /></Safe>, els[4])}
      {createPortal(<Safe><Revision d={data.revision} live={data.live} slug={show?.biz?.[city] ?? null} on={on(5)} /></Safe>, els[5])}
      {/* the video pipeline, one machine under all six beats (shared Pipes): real counts, the real stills of this business riding along */}
      {(() => { const s = pipe.stages.find((x) => x.id === (atCritics ? 'critics' : AT[idx])); return (
        <div className={'st-at' + (active && !full && shown >= 0 && s ? ' is-on' : '')}>{s?.label}</div>
      ) })()}
      <div className={'st-pipes' + (full ? '' : ' is-mini')}><Safe><Pipes stages={pipe.stages} flows={pipe.flows} active={atCritics ? 'critics' : AT[idx]} on={active} /></Safe></div>
    </div>
  )
}

const scene: SceneModule = {
  id: 'studio',
  Component: Studio,
  preload: async () => {
    // Everything the six beats can show for the business of show.json is in before this resolves: the JSON, every picture decoded,
    // every film buffered to "can play through" with its first frame decoded (pooled elements, the same ones the stations draw),
    // the fonts, the 3D GPU model. Nothing is fetched on a key press. Shape-agnostic: every ./media/studio/ path found is taken.
    // The other cities (keys N and B) are warmed after, not awaited. Result and timings: window.__studioPreload.
    const t0 = performance.now()
    const [d, show] = await Promise.all([loadData(), fetch('./data/show.json').then((r) => r.json()).catch(() => null), fetch('./data/studio/pipe.json').catch(() => null)])
    const main: string | null = pickSlug(show?.biz?.[show?.city])
    const others: string[] = show?.biz ? Object.values<string>(show.biz).filter((s) => s && s !== main) : []
    const collect = () => {
      const vids = new Set<string>(), imgs = new Set<string>()
      const walk = (o: unknown, depth = 0) => {
        if (typeof o === 'string') { if (o.startsWith('./media/studio/')) { if (/\.(mp4|webm)$/.test(o)) vids.add(o); else if (/\.(jpe?g|png|webp|svg)$/.test(o)) imgs.add(o) } return }
        if (!o || typeof o !== 'object' || depth > 8) return
        for (const [k, v] of Object.entries(o)) if (k !== 'bySlug') walk(v, depth + 1)
      }
      return { vids, imgs, walk }
    }
    const forSlug = (c: ReturnType<typeof collect>, s: string | null) => {
      if (!s) return
      c.walk(d.research?.bySlug[s]); c.walk(d.lines?.bySlug[s])
      if ((d.live as any)?.slug === s) c.walk(d.live)
      c.walk((d.revision?.items ?? []).filter((x) => x.slug === s))
    }
    const a = collect()
    forSlug(a, main)
    const f = d.finetune as any
    a.walk(d.blender); a.walk(d.paper); a.walk({ ...f, pairs: undefined }) // the old base-against-ours pairs are not on screen
    a.walk({ ...(d.revision as any), items: undefined })
    const ready = (src: string) => new Promise<boolean>((res) => {
      const v = video(src)
      if (v.readyState >= 4) return res(true)
      const done = (ok: boolean) => { clearTimeout(h); v.removeEventListener('canplaythrough', yes); v.removeEventListener('error', no); res(ok) }
      const yes = () => done(true), no = () => done(false)
      const h = window.setTimeout(() => done(v.readyState >= 2), 12000)
      v.addEventListener('canplaythrough', yes); v.addEventListener('error', no)
    })
    const fonts = (document as any).fonts
    const faces = ['600 88px "Inter Tight"', '500 24px "Inter Tight"', '400 20px Inter', '500 20px Inter', '600 20px Inter']
    const [vOk] = await Promise.all([
      Promise.all([...a.vids].map(ready)),
      Promise.all([...a.imgs].map(warmImage)),
      fonts ? Promise.all(faces.map((x) => fonts.load(x).catch(() => {}))).then(() => fonts.ready).catch(() => {}) : null,
      Promise.resolve((Gpu as any).preloadGpu?.()).catch(() => {}),
    ])
    ;(window as any).__studioPreload = { ms: Math.round(performance.now() - t0), slug: main, videos: a.vids.size, videosNotReady: vOk.filter((x) => !x).length, images: a.imgs.size }
    // the other cities: pictures and films start loading now, nobody waits for them
    const b = collect(); others.forEach((s) => forSlug(b, s))
    b.vids.forEach((m) => { if (!a.vids.has(m)) video(m) })
    void Promise.all([...b.imgs].filter((m) => !a.imgs.has(m)).map(warmImage))
  },
}
export default scene
