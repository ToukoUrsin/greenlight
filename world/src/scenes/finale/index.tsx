// Lane finale: beats ad, pay, world, orbit. The hero film with its watermark, the live CREEM payment (cash geyser),
// the hand-off into the Times Square game world, and the space station window over the city lane's globe. One audio chain throughout.
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from 'react'
import type { SceneModule, SceneProps } from '../../contract'
import { useShow } from '../../store'
import { audio } from './audio'
import { loadData, getData, getReplay, sfxFile, type FinaleData, type Sale } from './data'
import { Geyser } from './geyser'
import { listen, link } from './pay'
import { createPipes, type Pipes } from './creem/pipes'
// ONE music from the ad to the end (Touko, 15:44 EET): the hero's long track, delivered by the music lane into public/data/music/hero/<slug>/.
// While that folder is missing (or ?music=old) heroMusic.owns is false and the lane's own world music plays as before.
import { heroMusic } from '../../music/hero'
import { BEATS } from '../../beats'
import './finale.css'

// sibling parts built by the lane's sub-agents; mounted when their files exist
const worldMods = import.meta.glob<{ default: ComponentType<any>; preloadWorld?: () => Promise<void>; WORLD_MS?: number }>('./world/WorldLayer.tsx')
const orbitMods = import.meta.glob<{ default: ComponentType<any>; preloadOrbit?: () => Promise<void> }>('./orbit/OrbitLayer.tsx')
const loadWorld = worldMods['./world/WorldLayer.tsx']
const loadOrbit = orbitMods['./orbit/OrbitLayer.tsx']

// the last beat (Touko 17:13 EET): the all-3D film the pipeline made, full screen, with its own 120 BPM track. The show music hands over
// on a bar line (heroMusic.handOver), the film starts exactly there; our logo (Tomorrows Studio, Touko 17:26 EET) lands on the film's final hit
const HAS_FILM = BEATS.some((b) => b.id === 'film')
// copy of /bulk3/runs/bonkers/final/film-short.mp4 (16.5 s). film3d-fx.mp4 is the same picture with the film's effects stem only (no music):
// it plays under Veikka's track. tools: see status/world-finale.md, Rerun the data
const FILM3D = new URLSearchParams(location.search).get('showmusic') !== 'hero' ? './media/finale/film3d-fx.mp4?v=fx1' : './media/finale/film3d.mp4?v=short1'
const FILM3D_TAIL_S = 0.5         // the film's final hit is this long before its end (16.0 s of 16.5: the cover shuts to red, the hit, half a second of red)
// THE SHOW MUSIC FROM TIMES SQUARE ON (Touko 17:32 EET): Veikka's track. It comes in on the picture cut into Times Square, placed so that its drop
// lands on the frame the camera reaches his player (the backflip); it runs on under the station at speaking level and under the 3D film from its
// drop again. The ad and the payment keep the hero film's own track. ?showmusic=hero is the state before (hero track to the end, the film's own music)
const VMUSIC = './media/finale/music-veikka.mp3'
const V_DROP_S = 26.12            // the drop of the track (measured on the file)
const V_REACH_S = 3.0             // cut -> the camera is at the player (WorldLayer PLAY_MS)
const V_ON = new URLSearchParams(location.search).get('showmusic') !== 'hero'
let vLoaded = false
const vOK = () => V_ON && vLoaded
const vStart = (at: number, pos: number, xf = 0) => audio.startMusic(VMUSIC, at, undefined, undefined, pos, xf)
const ORBIT_UNLOOP_MS = 5000      // orbit starts where the music turns weightless; leaving the loop before its first end puts the final chord 8 s into the beat
const RESOLVE_LEAD_S = 2          // ArrowRight on orbit: the music jumps to the bar before its final chord, which lands this long after the key
const SWEEP_MS = 900              // BRAND.md: the reveal is 900 ms
// the payment (Touko 16:22 EET: show CREEM working, as architecture with motion): the film shrinks to a card on the white ground, a green puck
// runs through the pipe (checkout, tax, licence key, webhook) and reaches the card; there the watermark is swept off and EUR 99 counts up
const PIPE_IN_MS = 500            // the film becomes the card before the puck starts
const GEYSER_AT = 3100            // the puck arrives: the sweep starts, the sound lands
const SALE_AT = GEYSER_AT + 150   // EUR 99 counts up
const SALE_HOLD_MS = 3300         // then the film grows back to full screen, clean, with the paid pill
const STATIONS = ['Checkout', 'Tax', 'Licence key', 'Webhook']
const MIN_AFTER_SALE_S = 8.4      // the film runs at least this long after the payment before the cut into the world
const MAX_NATURAL_S = 12         // one music: when the track's own drop is this close after the sale the cut waits for it, else the track jumps to its bridge
const LIVE_BEATS = ['ad', 'pay']

declare global { interface Window { __finale?: Record<string, unknown> } }
const dbg = (window.__finale = window.__finale || {})

const setBeat = (id: string) => {
  useShow.getState().set({ beat: id })
  const u = new URL(location.href); u.searchParams.set('beat', id); history.replaceState(null, '', u)
}
const money = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(2))

/** Everything the four beats need, before the show starts (the shell's gate waits for this): data, both musics decoded, the hero film
 *  whole in the cache and its element at readyState 4 on the right file, watermark, fonts, the CREEM pipe's programs compiled, the way to
 *  our site open, Veikka's build warm, the station window. Nothing is loaded on a beat. dbg.preload says how long each part took. */
const until = (ok: () => boolean, ms: number) => new Promise<boolean>((r) => { const t0 = performance.now(); const t = setInterval(() => { const y = ok(); if (y || performance.now() - t0 > ms) { clearInterval(t); r(y) } }, 120) })
async function preload() {
  const t0 = performance.now(), took: Record<string, number | string> = {}
  dbg.preload = took
  const job = (name: string, p: Promise<unknown>) => p.then(() => { took[name] = Math.round(performance.now() - t0) }, (e) => { took[name] = 'failed: ' + String(e).slice(0, 80); console.warn('finale preload', name, e) })
  const d = await loadData()
  took.data = Math.round(performance.now() - t0)
  const jobs: Promise<unknown>[] = []
  if (d?.music?.file) jobs.push(job('music-old', audio.load(d.music.file)))
  let hm: Promise<unknown> = Promise.resolve()
  if (d?.hero?.slug) { audio.init(); hm = heroMusic.preload(d.hero.slug, audio.ctx!, audio.musicGain).then((ok) => { dbg.oneMusic = ok }); jobs.push(job('music', hm)) }
  const sfx = sfxFile(d); if (sfx) jobs.push(job('sfx', audio.load(sfx)))
  if (d?.hero?.watermark) jobs.push(job('watermark', new Promise((r) => { const i = new Image(); i.onload = i.onerror = r; i.src = d.hero.watermark! })))
  if (d?.hero) jobs.push(job('film', (async () => {
    await hm.catch(() => {})
    const want = new URL(heroMusic.stageSrc() || d.hero.filmSeek || d.hero.film, document.baseURI).href
    await fetch(want).then((r) => r.arrayBuffer()).catch(() => null)   // the whole file, so the film never waits for the network
    const ok = await until(() => { const v = document.querySelector<HTMLVideoElement>('.fin-film video'); return !!v && v.src === want && v.readyState >= 4 }, 30000)
    if (!ok) throw new Error('film element not at readyState 4')
  })()))
  jobs.push(job('fonts', Promise.all(['600 92px "Inter Tight Var"', '800 160px "Inter Tight Var"', '700 128px "Inter Tight Var"', '500 28px "Inter Var"'].map((f) => document.fonts.load(f))).then(() => document.fonts.ready)))
  jobs.push(job('pipe', until(() => !!dbg.pipeReady || !!dbg.pipeError, 20000)))
  if (d?.pay) jobs.push(job('site', until(() => link.connected, 8000).then((ok) => { if (!ok) throw new Error('payment stream not open') })))
  if (loadWorld) jobs.push(job('world', loadWorld().then((m) => m.preloadWorld?.())))
  if (V_ON) jobs.push(job('music-veikka', audio.load(VMUSIC).then(() => { vLoaded = true })))
  if (HAS_FILM) jobs.push(job('film3d', (async () => {
    const r = await fetch(FILM3D); if (!r.ok) throw new Error('3D film ' + r.status)
    await r.arrayBuffer()
    const ok = await until(() => { const f = document.querySelector<HTMLVideoElement>('.fin-film3d video'); return !!f && f.readyState >= 4 }, 30000)
    if (!ok) throw new Error('3D film element not at readyState 4')
  })()))
  if (loadOrbit) jobs.push(job('orbit', loadOrbit().then((m) => m.preloadOrbit?.())))
  await Promise.all(jobs)
  took.all = Math.round(performance.now() - t0)
  dbg.preloaded = true
}

function useLazy<T>(load: (() => Promise<{ default: T }>) | undefined) {
  const [C, setC] = useState<T | null>(null)
  useEffect(() => { if (load) load().then((m) => setC(() => m.default)).catch((e) => console.warn(e)) }, [load])
  return C
}

type Phase = 'idle' | 'run' | 'done'
/** the amount rolls up from zero as the column of light tops out */
function Roll({ to, phase }: { to: number; phase: Phase }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = ref.current; if (!el) return
    if (phase !== 'run') { el.textContent = money(phase === 'done' ? to : 0); return }
    let raf = 0; const t0 = performance.now(), D = 720
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / D), e = 1 - Math.pow(2, -9 * k)
      el.textContent = k >= 1 ? money(to) : Number.isInteger(to) ? String(Math.round(to * e)) : (to * e).toFixed(2)
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [phase, to])
  return <span ref={ref}>{money(phase === 'idle' ? 0 : to)}</span>
}
function Finale({ beat, active }: SceneProps) {
  const id = beat?.id ?? ''
  const [d, setD] = useState<FinaleData | null>(getData())
  const vid = useRef<HTMLVideoElement>(null)
  const vid3 = useRef<HTMLVideoElement>(null)
  const [mark3, setMark3] = useState(false)
  const [film3On, setFilm3On] = useState(false)
  const filmBox = useRef<HTMLDivElement>(null)
  const wm = useRef<HTMLDivElement>(null)
  const sweep = useRef<HTMLDivElement>(null)
  const gcan = useRef<HTMLCanvasElement>(null)
  const flare = useRef<HTMLDivElement>(null)
  const geyser = useRef<Geyser | null>(null)
  const [sale, setSale] = useState<Sale | null>(null)
  const [stage, setStage] = useState<'none' | 'dim' | 'big' | 'chip'>('none')
  const [paidShown, setPaidShown] = useState(false)    // watermark is off
  const [filmHidden, setFilmHidden] = useState(false)  // world layer took over
  const [made, setMade] = useState(false)
  const [live, setLive] = useState(false)
  const [stale, setStale] = useState(false)            // the slug was already paid when the app loaded (presenter-only warning dot)
  const [resolved, setResolved] = useState(false)
  const World = useLazy(loadWorld)
  const Orbit = useLazy(loadOrbit)
  const stageSrc = useSyncExternalStore(heroMusic.subscribe, heroMusic.stageSrc)   // the film with voice and effects only, once the music lane has it
  const st = useRef({ cutAudio: 0, cutFilm: 0, cutWall: 0, cutScheduled: false, cutTimer: 0 as any, pendingSale: null as Sale | null, firing: false, timers: [] as any[], orbitTimer: 0 as any, resolving: false, sweepRaf: 0 })
  const beatRef = useRef(id); beatRef.current = id
  const activeRef = useRef(active); activeRef.current = active

  useEffect(() => { if (!d) loadData().then(setD) }, [d])
  useEffect(() => { dbg.mounts = ((dbg.mounts as number) || 0) + 1 }, [])
  const hero = d?.hero
  const later = (fn: () => void, ms: number) => { const t = setTimeout(fn, ms); st.current.timers.push(t); return t }

  /** back to the watermarked film: a new take (a replay never sticks; a live sale is undone by the site's unpay) */
  const reset = () => {
    const S = st.current
    S.timers.forEach(clearTimeout); S.timers = []; clearTimeout(S.cutTimer); cancelAnimationFrame(S.sweepRaf)
    S.firing = false; S.cutWall = 0; S.cutAudio = 0; S.cutScheduled = false
    setSale(null); setPaidShown(false); setStage('none'); setStale(false); setPassed(0); pipes.current?.stop()
    if (wm.current) wm.current.style.clipPath = 'inset(0 0 0 0)'
    if (sweep.current) sweep.current.style.opacity = '0'
    geyser.current?.stop()
    useShow.getState().set({ paid: false })
  }

  // ---- the payment ----
  const fire = (s: Sale) => {
    const v = vid.current; const S = st.current
    dbg.fireCalls = ((dbg.fireCalls as number) || 0) + 1
    if (S.firing || !v) { dbg.fireSkip = S.firing ? 'firing' : 'novid'; return }
    S.firing = true
    setSale(s)
    useShow.getState().set({ paid: true })
    if (beatRef.current === 'ad') setBeat('pay')
    // land on the music: wait for the next beat of the film's own grid (at most 0.6 s)
    const beats = hero?.beats ?? []
    const now = v.currentTime
    const next = beats.find((b) => b > now + 0.05 && b - now < 0.6)
    let wait = next != null ? (next - now) * 1000 : 0
    const tr = one()
    if (tr) { const bs = tr.bar / 4, p = tr.pos(audio.now); let w = Math.ceil(p / bs) * bs - p; if (w < 0.05) w += bs; wait = w * 1000 }
    const t0 = audio.now + wait / 1000
    // the boom lands with the eruption (the hairline is silent light), the shimmer rises with the column
    const tBoom = t0 + GEYSER_AT / 1000
    const sfx = sfxFile(d); if (sfx) audio.playSfx(sfx, Math.max(audio.now, tBoom - ((d?.sfx as any)?.peakAt ?? 0.05)), 1)
    audio.ramp(audio.filmGain, 0.72, tBoom - 0.05, 80); audio.ramp(audio.filmGain, 1, tBoom + 1.4, 900)
    later(() => runSweep(v.currentTime), wait)
  }
  const runSweep = (filmT: number) => {
    const S = st.current
    dbg.sweepAt = filmT
    const line = sweep.current, mark = wm.current, box = filmBox.current
    const t0 = performance.now()
    // after the sale the film runs on to the cut: OUT on the film's music, at least MIN_AFTER_SALE_S after the payment. Wall clock, so a
    // payment in the film's last seconds holds on the end card instead of cutting under the number
    const dur = hero?.duration || vid.current?.duration || 0
    S.cutWall = t0 + Math.max((hero?.out ?? dur) - filmT, MIN_AFTER_SALE_S) * 1000
    S.cutAudio = 0
    const tr = one()
    const bar0 = heroMusic.owns ? heroMusic.track?.bar : 0
    if (!tr && bar0) {
      // one music, film still with its own mix: the long track comes in on a bar line of the film, so the cut waits for that bar line
      const i0 = hero?.in ?? 0, rel = Math.max(hero?.out ?? dur, filmT + MIN_AFTER_SALE_S) - i0
      S.cutFilm = i0 + Math.ceil(rel / bar0 - 1e-6) * bar0
      S.cutWall = t0 + (S.cutFilm - filmT) * 1000
    } else S.cutFilm = 0
    if (tr) {
      // one music: Times Square opens on the track's drop (the first sample of the loop). Near enough: wait for it. Else the track jumps
      // on a bar line into its bridge (the short breath before the drop), so the drop lands 4.6 to 6.6 s after the payment
      const now = audio.now, p = tr.wrap(tr.pos(now))
      const until = p < tr.loopStart ? tr.loopStart - p : tr.loopEnd - p
      const br = heroMusic.meta?.bridge_s ?? 0, a = heroMusic.meta?.a_s ?? 0
      if (until >= MIN_AFTER_SALE_S && until <= MAX_NATURAL_S) S.cutAudio = now + until
      else if (br > 0 && a > 0) { const B = tr.nextBar(now + Math.max(0.25, MIN_AFTER_SALE_S - br)); tr.play(B, a); S.cutAudio = B + br }
      else { const B = tr.nextBar(now + MIN_AFTER_SALE_S); tr.play(B, tr.loopStart); S.cutAudio = B }
      S.cutWall = t0 + (S.cutAudio - now) * 1000
      dbg.cutPlan = { p, until, cutIn: S.cutAudio - now }
    }
    S.cutScheduled = false
    void box
    const H = innerHeight
    const step = () => {
      const k = Math.min(1, Math.max(0, (performance.now() - t0 - GEYSER_AT) / SWEEP_MS))
      const e = 1 - Math.pow(1 - k, 2.2)
      const y = e * (H + 4)
      if (line) { line.style.opacity = k < 0.96 ? '1' : String((1 - k) * 25); line.style.transform = 'translateY(' + y + 'px)' }
      if (mark) mark.style.clipPath = 'inset(' + y + 'px 0 0 0)'
      if (k < 1) S.sweepRaf = requestAnimationFrame(step)
      else { setPaidShown(true); if (line) line.style.opacity = '0' }
    }
    setStage('dim'); setPassed(0)
    ensurePipes()
    pipes.current?.run(PIPE_IN_MS, GEYSER_AT - PIPE_IN_MS)
    later(() => { S.sweepRaf = requestAnimationFrame(step) }, GEYSER_AT)
    later(() => setStage('big'), SALE_AT)
    later(() => setStage('chip'), SALE_AT + SALE_HOLD_MS)
  }

  // the CREEM pipe: drawn only while the payment is shown
  const pcan = useRef<HTMLCanvasElement>(null)
  const pipes = useRef<Pipes | null>(null)
  const labs = useRef<(HTMLDivElement | null)[]>([])
  const [passed, setPassed] = useState(0)
  const [pipeGl, setPipeGl] = useState(false)
  const ensurePipes = () => {
    if (pipes.current || !pcan.current || dbg.pipeError) return
    try {
      pipes.current = createPipes(pcan.current, { onPass: setPassed, place: (i, x, y) => { const el = labs.current[i]; if (el) el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + (y + 50).toFixed(1) + 'px) translateX(-50%)' } })
      setPipeGl(true); dbg.pipeReady = true
    } catch (e) { dbg.pipeError = String(e) }
  }
  // built once at load, under the shell's cover (its first frame compiles the programs); it draws nothing more until a payment
  useEffect(() => {
    const t = setTimeout(ensurePipes, 400)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d])
  useEffect(() => { if (stage !== 'dim' && stage !== 'big') pipes.current?.stop() }, [stage])
  useEffect(() => () => { pipes.current?.dispose(); pipes.current = null }, [])
  dbg.pipeStill = (k: number) => { const r = getReplay(); if (r) setSale({ ...r, recorded: true }); setStage(k >= 1 ? 'big' : 'dim'); setPaidShown(k >= 1); setTimeout(() => { pipes.current?.still(k); setPassed(k >= 1 ? 4 : Math.floor(k * 5)) }, 900) }

  // the safety net under the stream, only while the payment can land (beats ad and pay): one look at the unlock route every 3 s
  const payCheck = useRef<null | (() => Promise<void>)>(null)
  useEffect(() => {
    if (!active || !LIVE_BEATS.includes(id)) return
    void payCheck.current?.()
    const t = setInterval(() => void payCheck.current?.(), 1500)
    return () => clearInterval(t)
  }, [active, id])

  // live: the same SSE route the buyer page uses (an open EventSource; no timers, no rendering while off screen)
  useEffect(() => {
    if (!d?.pay) return
    const stop = listen(d.pay, (s) => {
      if (activeRef.current && LIVE_BEATS.includes(beatRef.current)) fire(s)
      else st.current.pendingSale = s
    }, () => setLive(link.connected), () => { st.current.pendingSale = null; reset() },
    // a slug that is already paid stays paid until the site's unpay: the presenter-only dot turns amber
    () => { dbg.alreadyPaid = true; setStale(true) })
    payCheck.current = stop.check
    return () => { payCheck.current = null; stop() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d])

  // keys, only while one of our beats is on screen: P plays the recorded real sandbox sale (venue network down); ArrowRight on orbit resolves
  useEffect(() => {
    if (!active) return
    const k = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.key === 'p' || e.key === 'P') && LIVE_BEATS.includes(beatRef.current)) {
        const r = getReplay(); if (r) fire({ ...r, recorded: true })
      }
      if (!HAS_FILM && (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') && beatRef.current === 'orbit') resolve(true)
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  })

  // (the green geyser is retired with the dark look, Touko 16:07 EET: the sale is white light and one number; the canvas stays unused)

  // ---- beats ----
  /** the hero's long track while it is playing (one music), else null */
  const one = () => (heroMusic.owns && heroMusic.track?.state === 'playing' ? heroMusic.track : null)
  const startMusic = (atCtx: number, fromMarker?: number) => {
    if (heroMusic.owns) { heroMusic.cut(atCtx); return }
    const m = d?.music; if (!m?.file) return
    const hit = m.hit ?? 0
    let startAt = atCtx - hit, offset = 0
    if (fromMarker != null) { startAt = audio.now; offset = fromMarker }
    else if (startAt < audio.now) { offset = audio.now - startAt; startAt = audio.now }
    audio.startMusic(m.file, startAt, m.loopStart, m.loopEnd, offset)
  }
  /** the music leaves its loop and lands its final chord; the wordmark arrives on it. now: the presenter asked for it (key) */
  const resolve = (now = false) => {
    const S = st.current, m = d?.music
    if (heroMusic.owns) {
      // one music: the resolve starts on the next bar line; its final hit is where the wordmark arrives
      if (S.resolving) return
      const at = heroMusic.end()
      if (at == null) { setResolved(true); return }
      S.resolving = true
      const hit = Number((heroMusic.meta as any)?.end_final_hit_at_s ?? (heroMusic.meta?.bar_s ?? 2) * 2)
      clearTimeout(S.cutTimer)
      S.cutTimer = setTimeout(() => setResolved(true), Math.max(0, at + hit - audio.now) * 1000)
      return
    }
    if (!m || m.resolveAt == null) { setResolved(true); return }
    clearTimeout(S.orbitTimer)
    let pos = audio.musicPos()
    if (now && pos != null && pos < m.resolveAt - RESOLVE_LEAD_S - 0.3 && m.file) {
      // jump (short crossfade, pads into pads) to the bar before the chord: it lands RESOLVE_LEAD_S after the key
      audio.startMusic(m.file, audio.now, undefined, undefined, m.resolveAt - RESOLVE_LEAD_S, 0.28)
      pos = m.resolveAt - RESOLVE_LEAD_S
    } else if (S.resolving) return
    else audio.unloop()
    S.resolving = true
    const wait = pos != null ? Math.max(0, m.resolveAt - pos) : 0
    // the music comes back up into the chord
    audio.duckMusic(1, audio.now + Math.max(0, wait - 0.5), 600)
    clearTimeout(S.cutTimer)
    S.cutTimer = setTimeout(() => setResolved(true), wait * 1000)
  }

  useEffect(() => {
    const v = vid.current; const S = st.current
    if (!active || !hero || !v) {
      // off screen: stop everything, keep it loaded
      v?.pause(); vid3.current?.pause(); audio.stopMusic(); heroMusic.stop(200); clearTimeout(S.orbitTimer); clearTimeout(S.cutTimer); geyser.current?.stop()
      return
    }
    audio.attachFilm(v); audio.resume()
    if (id === 'ad') {
      // fresh take: the film from IN with its watermark. A replayed sale never sticks; a live one stays until the site's unpay
      audio.stopMusic(); audio.duckMusic(1, audio.now, 60); setFilmHidden(false); setResolved(false); S.resolving = false
      if (sale?.recorded || !sale) reset()
      audio.setFilm(1, 30)
      // one music: the track starts with the film's first frame (stage cut) or comes in on the cut (film with its own mix)
      if (!heroMusic.start(v, hero.in)) { v.currentTime = hero.in; void v.play().catch(() => {}) }
      // never let the picture wait on the sound (an audio context that has not been unlocked yet)
      const t3 = setTimeout(() => { if (v.paused && beatRef.current === 'ad') void v.play().catch(() => {}) }, 700)
      setMade(true); const t = setTimeout(() => setMade(false), 4200)
      let t2: any = 0
      if (S.pendingSale) { const s = S.pendingSale; S.pendingSale = null; t2 = setTimeout(() => fire(s), 4000) }
      return () => { clearTimeout(t); clearTimeout(t2); clearTimeout(t3) }
    }
    if (id === 'pay') {
      audio.stopMusic(); audio.duckMusic(1, audio.now, 60); setFilmHidden(false); setMade(false); setResolved(false); S.resolving = false
      if (v.paused) { if (v.ended || v.currentTime < hero.in || v.currentTime >= (v.duration || 1e9) - 0.2) v.currentTime = hero.in + 6; void v.play().catch(() => {}) }
      audio.setFilm(1, 200); heroMusic.join(v, hero.in)
      if (S.pendingSale) { const s = S.pendingSale; S.pendingSale = null; fire(s) }
      return
    }
    if (id === 'world') {
      setMade(false); setStage((s) => (s === 'big' || s === 'dim' ? 'chip' : s)); setResolved(false); S.resolving = false
      if (!S.cutScheduled) {
        // the presenter cut early (or opened ?beat=world): the music hits now and the film fades under it
        const T = audio.now + 0.02
        const tr = one()
        if (vOK()) vStart(T, V_DROP_S - V_REACH_S)             // Veikka's track: its drop lands when the camera reaches the player
        else if (tr) tr.play(T, tr.loopStart); else startMusic(T)   // the drop lands on the cut either way
        audio.setFilm(0, 160, T)
        if (v.paused && !v.ended) { v.currentTime = Math.min(hero.out, (v.duration || hero.out) - 0.1); void v.play().catch(() => {}) }
      }
      S.cutScheduled = false; S.cutWall = 0; S.cutAudio = 0
      // the ride through the square is the loud part of the show
      if (vOK()) { heroMusic.stop(60); audio.duckMusic(1, audio.now, 120) }
      else if (heroMusic.owns) heroMusic.track?.setLevel((heroMusic.meta?.gain_db ?? 0) + heroMusic.levels.loud_db, audio.now, 150)
      // no game world loaded: the film stays on its last frame and the music carries on
      return
    }
    if (id === 'orbit') {
      const m = d?.music, pos = audio.musicPos()
      audio.setFilm(0, 80)
      setFilmHidden(true); v.pause()
      setResolved(false); S.resolving = false
      if (vOK()) {
        heroMusic.stop(60)
        if (!audio.hasMusic()) vStart(audio.now + 0.02, V_DROP_S)
        audio.duckMusic(0.5, audio.now + 0.1, 700)   // the presenter speaks over this beat
        return
      }
      if (heroMusic.owns) {
        // one music: the same track loops on under the presenter (the music lane sets the speaking level); the last key press resolves it
        const tr = heroMusic.track
        if (tr && tr.state !== 'playing') tr.play(audio.now + 0.02, tr.loopStart)   // back from the film beat: the loop again
        heroMusic.cut(audio.now)
        return
      }
      // the music must be in its weightless part here; when the presenter skipped ahead, bring it there
      if (!audio.hasMusic() || (m?.spaceStart != null && pos != null && pos < m.spaceStart - 0.75)) startMusic(audio.now, m?.spaceStart ?? 0)
      audio.duckMusic(0.4, audio.now + 0.25, 900)    // the presenter speaks over this beat
      if (!HAS_FILM) S.orbitTimer = setTimeout(() => resolve(false), ORBIT_UNLOOP_MS)
      return () => clearTimeout(S.orbitTimer)
    }
    if (id === 'film') {
      const f = vid3.current
      audio.setFilm(0, 80); setFilmHidden(true); v.pause(); setResolved(false); S.resolving = false; setMark3(false); setFilm3On(false)
      clearTimeout(S.orbitTimer); clearTimeout(S.cutTimer)
      if (!f) return
      const v2 = vOK()
      f.pause(); f.muted = false; f.volume = 1
      try { f.currentTime = 0 } catch { /* not seekable yet */ }
      // Veikka's track runs on under the film from its drop (the film's own sound off). Without it: the hero track leaves on its next bar line and
      // the film's own track starts exactly there (both 120 BPM)
      const at = !v2 && heroMusic.owns ? heroMusic.handOver(0.08) : null
      const wait = at == null ? 0.06 : Math.max(0, at - audio.now)
      if (v2) { heroMusic.stop(60); vStart(audio.now + wait, V_DROP_S, 0.05); audio.duckMusic(1, audio.now + wait, 80) } else audio.stopMusic()
      dbg.film3 = { wait: +wait.toFixed(3), handOver: at, veikka: v2 }
      const t = setTimeout(() => { setFilm3On(true); void f.play().catch(() => { f.muted = true; void f.play().catch(() => {}) }) }, wait * 1000)
      let raf = 0
      const tick = () => { const dur = f.duration || 0; if (dur && f.currentTime >= dur - FILM3D_TAIL_S) { setMark3(true); if (v2) audio.duckMusic(0, audio.now + 2.5, 3000) } else raf = requestAnimationFrame(tick) }
      raf = requestAnimationFrame(tick)
      return () => { clearTimeout(t); cancelAnimationFrame(raf); f.pause(); setMark3(false); setFilm3On(false) }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, id, hero])

  // the cut into the game world, scheduled on the audio clock so the music's hit lands exactly on it
  useEffect(() => {
    if (!active || !(id === 'ad' || id === 'pay')) return
    let raf = 0
    const tick = () => {
      const v = vid.current, S = st.current
      if (v && hero) {
        const nowW = performance.now()
        // (film with its own mix: the bar line is read off the film's clock, which can lag the wall clock)
        const due = S.cutFilm && !v.paused && !v.ended ? v.currentTime >= S.cutFilm - 0.3 : nowW >= S.cutWall - 300
        if (S.cutWall && !S.cutScheduled && due) {
          S.cutScheduled = true
          const lead = S.cutFilm && !v.paused && !v.ended ? Math.max(0.02, S.cutFilm - v.currentTime) : S.cutAudio ? Math.max(0.02, S.cutAudio - audio.now) : Math.max(0.02, (S.cutWall - nowW) / 1000)
          const T = audio.now + lead
          if (vOK()) { vStart(T, V_DROP_S - V_REACH_S); heroMusic.track?.setLevel(-80, Math.max(audio.now, T - 0.04), 40) } else startMusic(T)
          audio.setFilm(0, 140, T)
          S.cutTimer = setTimeout(() => setBeat('world'), lead * 1000)
        }
        // no sale before the end of the film: go round again from IN rather than stop on a black frame
        if (!S.cutWall && !S.firing && v.duration && v.currentTime >= v.duration - 0.12) { v.currentTime = hero.in; if (v.paused) void v.play().catch(() => {}) }
      }
      dbg.t = v?.currentTime
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, id, hero])

  // stills for review: __finale.still(ms after the payment lands), sale from the replay
  dbg.still = (ms: number) => {
    const r = getReplay(); if (r) setSale({ ...r, recorded: true })
    vid.current?.pause()
    const k = Math.min(1, ms / SWEEP_MS), y = (1 - Math.pow(1 - k, 2.2)) * (innerHeight + 4)
    if (sweep.current) { sweep.current.style.opacity = k > 0 && k < 1 ? '1' : '0'; sweep.current.style.transform = 'translateY(' + y + 'px)' }
    if (wm.current) wm.current.style.clipPath = 'inset(' + y + 'px 0 0 0)'
    setPaidShown(k >= 1)
    setStage(ms <= 0 ? 'none' : ms < SALE_AT ? 'dim' : ms < SALE_AT + SALE_HOLD_MS ? 'big' : 'chip')
    geyser.current?.at(ms / 1000 - GEYSER_AT / 1000)
    if (flare.current) { const f = (ms - GEYSER_AT) / 1400; flare.current.style.opacity = String(f < 0 ? 0 : f < 0.08 ? f / 0.08 : Math.max(0, 1 - (f - 0.08) / 0.92)) }
  }
  dbg.ready = !!hero && !!vid.current && (vid.current?.readyState ?? 0) >= 2
  dbg.beat = id; dbg.stage = stage; dbg.paid = paidShown; dbg.resolved = resolved; dbg.live = live; dbg.active = active
  dbg.audio = () => ({ one: heroMusic.info(), state: audio.ctx?.state, now: audio.now, music: audio.musicPos(), film: audio.ctx ? audio.filmGain.gain.value : null, musicGain: audio.ctx ? audio.musicGain.gain.value : null })

  const showFilm = active && !filmHidden && (id === 'ad' || id === 'pay' || id === 'world')
  const amount = sale?.amount ?? d?.pay?.priceEur ?? 99
  const phase: Phase = stage === 'big' ? 'run' : stage === 'chip' ? 'done' : 'idle'
  const who = sale?.name || hero?.name || sale?.slug || ''
  const pipeOn = active && (id === 'ad' || id === 'pay') && (stage === 'dim' || stage === 'big')
  const tax = Number((sale as any)?.tax_amount) || 0
  // what each of CREEM's parts did for this sale; only what the sale record says
  const stationNote = [sale?.test ? 'test card' : '', tax ? '€' + tax.toFixed(2) + ' VAT' : 'VAT handled', sale?.license_key ? 'issued' : '', 'film unlocked']
  return (
    <div className={'fin' + (active && id !== 'orbit' ? ' solid' : '') + (active && (id === 'ad' || id === 'pay') ? ' lit' : '') + (pipeOn ? ' pipe' : '') + (active && id === 'film' ? ' film' : '')} data-finale={id} style={{ visibility: active ? 'inherit' : 'hidden', display: active ? undefined : 'none' }}>
      {World && hero && (
        <div className="fin-world" style={{ display: active && id === 'world' ? undefined : 'none' }}>
          <World active={active && id === 'world'} film={{ src: hero.film, poster: hero.poster, slug: hero.slug, time: () => vid.current?.currentTime ?? 0 }}
            onTakeover={() => setFilmHidden(true)} onStation={() => setBeat('orbit')} />
        </div>
      )}
      <div className={'fin-pipe' + (pipeGl ? ' gl' : '') + (pipeOn ? ' on' : '') + (pipeOn && stage === 'big' ? ' paid' : '')} style={{ display: active && (id === 'ad' || id === 'pay') ? undefined : 'none' }}>
        <canvas ref={pcan} className="fin-pipe-gl" />
        <div className="fin-pipe-h"><em>Paid</em> with CREEM</div>
        <div className="fin-pipe-sub">{who} bought its ad.</div>
        {STATIONS.map((s, i) => (
          <div key={s} ref={(el) => { labs.current[i] = el }} className={'fin-pipe-st' + (passed > i || stage === 'big' ? ' ok' : '')}><b>{s}</b><span>{stationNote[i]}</span></div>
        ))}
        <div className="fin-pipe-amt">
          <div className="amt"><small>€</small><Roll to={amount} phase={phase} /></div>
          <div className="lab"><i />{[sale?.test ? 'Test payment' : 'Paid', sale?.recorded ? 'replay' : ''].filter(Boolean).join(', ')}</div>
        </div>
      </div>
      <div className="fin-cardshadow" />
      <div ref={filmBox} className="fin-film" style={{ visibility: showFilm ? 'visible' : 'hidden' }}>
        {hero && <video ref={vid} src={stageSrc || hero.filmSeek || hero.film} poster={hero.poster} preload="auto" playsInline crossOrigin="anonymous" onLoadedData={(e) => { const v = e.currentTarget; if (v.currentTime < hero.in) v.currentTime = hero.in }} />}
        <div ref={wm} className="fin-wm-wrap" style={{ position: 'absolute', inset: 0, overflow: 'hidden', visibility: paidShown || !showFilm ? 'hidden' : 'inherit' }}>
          {hero?.watermark
            ? <img className="fin-wm" src={hero.watermark} alt="" />
            : <><div className="fin-wm-css">{Array.from({ length: 40 }, (_, i) => <span key={i}><i />Tomorrows Studio</span>)}</div><div className="fin-wm-chip">PREVIEW · Tomorrows Studio</div></>}
        </div>
        <div ref={sweep} className="fin-sweep" />
      </div>
      <div ref={flare} className="fin-flare" />
      {hero && (
        <div className={'fin-made' + (made && active && id === 'ad' ? ' on' : '')}>
          {hero.name}<span className="fin-made-city">{hero.city ? ', ' + hero.city : ''}</span>
        </div>
      )}
      {/* presenter-only: a 6 px dot, top right. Green: the payment stream is open. Amber: this slug is already paid on the site (unpay it). Red: no stream (key P) */}
      {active && (id === 'ad' || id === 'pay') && !sale && <div style={{ position: 'absolute', right: 10, top: 10, width: 6, height: 6, borderRadius: 3, background: stale ? '#E4B62B' : live ? 'var(--go)' : '#7a3b3b', opacity: 0.8 }} />}
      <div className={'fin-scrim' + ((stage === 'big' || stage === 'dim') && active && id !== 'orbit' ? ' on' : '')} />
      <div className={'fin-ring' + (stage === 'big' && active ? ' on' : '')} /><div className={'fin-ring b' + (stage === 'big' && active ? ' on' : '')} />
      <canvas ref={gcan} className="fin-geyser" style={{ visibility: active && id !== 'orbit' ? 'visible' : 'hidden' }} />
      {sale && active && id !== 'orbit' && (
        <>
          <div className={'fin-chip' + (stage === 'chip' && (id === 'ad' || id === 'pay') ? ' on' : '')}>
            <i /><b>€{money(amount)} paid</b><span>{who}</span>
          </div>
        </>
      )}
      {HAS_FILM && (
        <div className={'fin-film3d' + (film3On ? ' on' : '')} style={{ visibility: active && id === 'film' ? 'visible' : 'hidden' }}>
          <video ref={vid3} src={FILM3D} preload="auto" playsInline />
          <img className={'fin-film3d-mark' + (mark3 && active && id === 'film' ? ' on' : '')} src="./brand/tomorrow-studio-logo-white.svg" alt="Tomorrows Studio" />
        </div>
      )}
      {active && id === 'orbit' && Orbit && <div className="fin-orbit"><Orbit active resolved={resolved} /></div>}
      {active && id === 'orbit' && !Orbit && resolved && (
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: '12%', display: 'flex', justifyContent: 'center' }}>
          <span className="fin-mark" style={{ font: '700 128px/1 var(--l-title)', letterSpacing: '-.035em', color: '#fff' }}>Tomorrows Studio</span>
        </div>
      )}
    </div>
  )
}

const scene: SceneModule = { id: 'finale', Component: Finale, preload }
export default scene
