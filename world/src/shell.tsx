// The presenter shell: loads every scene, keeps them alive, moves through BEATS. Owner: the director of this build.
// Keys: ArrowRight / Space / PageDown next, ArrowLeft / PageUp back, H shows the beat line, Home restarts.
// While store.hold is true (someone plays inside a scene) only PageDown / PageUp move the beat.
// URL: ?beat=<id> opens on that beat (reload recovers), ?only=<scene> mounts one scene (for a lane working alone), ?hud=1 shows the beat line.
// Loading gate (Touko 16:53 EET 3.12.2026: "we need a way to preload everything so the full demo is super smooth and not laggy"):
// a white cover waits for every scene's preload() and the fonts, shows Ready, and the first key press or click lifts it (that press
// also unlocks sound). Skipped with ?gate=0, ?only= or ?beat=. Escape lifts it early. window.__glReady says where it stands.
import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BEATS } from './beats'
import type { SceneId, SceneModule, Show } from './contract'
import { useShow } from './store'

const loaders = import.meta.glob<{ default: SceneModule }>('./scenes/*/index.tsx')
const ORDER: SceneId[] = ['city', 'studio', 'finale', 'dossier']
const params = new URLSearchParams(location.search)
const ONLY = params.get('only') as SceneId | null
const HUD = params.get('hud') === '1'
const GATE = !ONLY && !params.get('beat') && params.get('gate') !== '0'
const SLOW_MS = 90000

type Mark = 'loading' | 'ready' | 'slow'
declare global { interface Window { __glReady?: { ready: boolean; scenes: Record<string, Mark>; ms: number } } }
const marks: Record<string, Mark> = {}
const t0 = performance.now()
const subs = new Set<() => void>()
const allReady = () => Object.values(marks).every((m) => m !== 'loading')
function mark(id: string, m: Mark) {
  if (marks[id] === 'ready') return
  marks[id] = m
  window.__glReady = { ready: allReady(), scenes: { ...marks }, ms: Math.round(performance.now() - t0) }
  subs.forEach((f) => f())
}

class Guard extends Component<{ name: string; children: ReactNode }, { err: string | null }> {
  state = { err: null as string | null }
  static getDerivedStateFromError(e: unknown) { return { err: String(e) } }
  componentDidCatch(e: unknown) { console.error('scene ' + this.props.name, e) }
  // On stage a broken scene shows nothing rather than an error line; with ?hud=1 the line is there for the lanes.
  render() { return this.state.err ? (HUD ? <div style={{ position: 'absolute', left: 16, top: 16, font: '500 14px var(--display)', color: '#C0271D', background: '#fff', padding: '6px 10px', borderRadius: 8, zIndex: 99 }}>scene {this.props.name}: {this.state.err}</div> : null) : this.props.children }
}

const lazyScenes = Object.fromEntries(ORDER.filter((id) => loaders['./scenes/' + id + '/index.tsx'] && (!ONLY || ONLY === id || BEATS.some((b) => b.scene === ONLY && b.over === id))).map((id) => {
  const load = loaders['./scenes/' + id + '/index.tsx']
  mark(id, 'loading')
  const L = lazy(async () => {
    const slow = setTimeout(() => mark(id, 'slow'), SLOW_MS)
    try {
      const m = (await load()).default
      void Promise.resolve().then(() => m.preload?.()).catch((e) => console.warn('preload', id, e)).then(() => { clearTimeout(slow); mark(id, 'ready') })
      return { default: m.Component }
    } catch (e) { clearTimeout(slow); mark(id, 'slow'); throw e }
  })
  return [id, L] as const
}))
mark('fonts', 'loading')
void Promise.all([document.fonts.load('700 96px "Inter Tight Var"'), document.fonts.load('500 22px "Inter Var"')]).then(() => document.fonts.ready).catch(() => {}).then(() => mark('fonts', 'ready'))

function Gate({ state }: { state: 'up' | 'lifting' }) {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick((n) => n + 1); subs.add(f); return () => { subs.delete(f) } }, [])
  const ids = Object.keys(marks)
  const ready = allReady()
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 100, background: '#FFFFFF', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 36, opacity: state === 'lifting' ? 0 : 1, transition: 'opacity 500ms ease', pointerEvents: state === 'lifting' ? 'none' : 'auto' }}>
      <div style={{ font: '700 132px/1 var(--l-title)', letterSpacing: '-0.035em', color: 'var(--l-ink)' }}>Greenlight</div>
      <div style={{ display: 'flex', gap: 10 }}>
        {ids.map((id) => <div key={id} style={{ width: 64, height: 5, borderRadius: 3, background: marks[id] === 'ready' ? 'var(--l-ink)' : marks[id] === 'slow' ? 'var(--l-ink-3)' : 'var(--l-hair)', transition: 'background 400ms ease' }} />)}
      </div>
      <div style={{ font: '500 24px/1 var(--l-body)', color: ready ? 'var(--l-ink)' : 'var(--l-ink-3)', height: 24 }}>{ready ? 'Ready' : 'Loading'}</div>
    </div>
  )
}

export function Shell() {
  const beatId = useShow((s) => s.beat)
  const set = useShow((s) => s.set)
  const [hud, setHud] = useState(HUD)
  const [gate, setGate] = useState<'up' | 'lifting' | 'gone'>(GATE ? 'up' : 'gone')
  const gateRef = useRef(gate)
  gateRef.current = gate
  const list = useMemo(() => (ONLY ? BEATS.filter((b) => b.scene === ONLY) : BEATS), [])

  useEffect(() => {
    fetch('./data/show.json').then((r) => r.json()).then((show: Show) => set({ show, city: show.city })).catch(() => {})
    const want = params.get('beat')
    set({ beat: want && list.some((b) => b.id === want) ? want : list[0].id })
  }, [list, set])

  useEffect(() => {
    const go = (d: number) => {
      const i = list.findIndex((b) => b.id === useShow.getState().beat)
      const n = list[Math.max(0, Math.min(list.length - 1, i + d))]
      set({ beat: n.id })
      const u = new URL(location.href); u.searchParams.set('beat', n.id); history.replaceState(null, '', u)
    }
    const lift = (force: boolean) => {
      if (gateRef.current !== 'up' || !(force || allReady())) return
      gateRef.current = 'lifting'; setGate('lifting')
      setTimeout(() => setGate('gone'), 520)
    }
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (gateRef.current !== 'gone') { e.preventDefault(); lift(e.key === 'Escape'); return }
      if (e.key === 'PageDown') { e.preventDefault(); go(1); return }
      if (e.key === 'PageUp') { e.preventDefault(); go(-1); return }
      if (useShow.getState().hold) return
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); go(1) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1) }
      else if (e.key === 'Home') go(-999)
      else if (e.key === 'h' || e.key === 'H') setHud((v) => !v)
    }
    const click = () => { if (gateRef.current === 'up') lift(false) }
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', click)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', click) }
  }, [list, set])

  const cur = list.find((b) => b.id === beatId) ?? list[0]
  const i = list.indexOf(cur)
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'var(--l-bg)' }}>
      {Object.entries(lazyScenes).map(([id, L]) => {
        const active = cur.scene === id || cur.over === id
        const isOverlay = cur.scene === id && !!cur.over
        return (
          <div key={id} data-scene={id} style={{ position: 'absolute', inset: 0, zIndex: isOverlay ? 3 : active ? 2 : 1, visibility: active ? 'visible' : 'hidden', pointerEvents: active ? 'auto' : 'none' }}>
            <Guard name={id}><Suspense fallback={null}><L beat={active ? cur : null} active={active} /></Suspense></Guard>
          </div>
        )
      })}
      {gate !== 'gone' && <Gate state={gate} />}
      {hud && (
        <div style={{ position: 'absolute', left: 16, right: 16, bottom: 12, zIndex: 101, font: '500 14px/1.4 var(--display)', color: 'var(--l-ink-2)', background: 'rgba(255,255,255,.92)', border: '1px solid var(--l-hair)', borderRadius: 10, padding: '8px 14px', pointerEvents: 'none' }}>
          <span style={{ color: 'var(--l-ink)', fontWeight: 600 }}>{i + 1}/{list.length} {cur.id} {cur.at}</span> &nbsp; {cur.say}
        </div>
      )}
    </div>
  )
}
