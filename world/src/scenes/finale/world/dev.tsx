// Dev harness for WorldLayer (not part of the show): /src/scenes/finale/world/dev.html
// Stands in for the lane lead: plays the hero film (public/data/finale/finale.json hero) full screen ABOVE the layer and hides it on
// onTakeover. ?auto: preload, play the film from OUT - 2 s, go active at OUT. Key G does the same by hand. ?glt=<s> freezes the beat
// clock (screenshots); window.__glWorldSeek(t) moves it.
import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import WorldLayer, { preloadWorld } from './WorldLayer'
import '../../../tokens.css'

declare global { interface Window { __dev?: { go: () => void; preloaded: boolean; takeoverAt: number; stationAt: number; activeAt: number } } }
interface HeroFilm { src: string; poster: string; slug: string; out: number }

function Dev() {
  const lead = useRef<HTMLVideoElement>(null)
  const [active, setActive] = useState(false)
  const [leadOn, setLeadOn] = useState(true)
  const [hero, setHero] = useState<HeroFilm | null>(null)
  useEffect(() => {
    void fetch('./data/finale/finale.json').then((r) => r.json()).then((d) => setHero({ src: d.hero.film, poster: d.hero.poster, slug: d.hero.slug, out: d.hero.out ?? 14 }))
  }, [])
  useEffect(() => {
    if (!hero) return
    const q = new URLSearchParams(location.search)
    const d = (window.__dev = { preloaded: false as boolean, takeoverAt: 0, stationAt: 0, activeAt: 0, go: () => {
      const v = lead.current!
      if (q.has('glt')) { v.currentTime = hero.out; d.activeAt = performance.now(); setActive(true); return }
      v.currentTime = hero.out - 2; void v.play()
      setTimeout(() => { d.activeAt = performance.now(); setActive(true) }, 2000)
    } })
    void preloadWorld().then(() => { d.preloaded = true; if (q.has('auto')) d.go() })
    const k = (e: KeyboardEvent) => { if (e.key === 'g') d.go(); if (e.key === 'ArrowLeft') { setActive(false); setLeadOn(true) } }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [hero])
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#0B0D0C' }}>
      <WorldLayer active={active} film={hero ? { src: hero.src, poster: hero.poster, slug: hero.slug, time: () => lead.current?.currentTime ?? 0 } : null}
        onTakeover={() => { window.__dev!.takeoverAt = performance.now(); setLeadOn(false) }} onStation={() => { window.__dev!.stationAt = performance.now() }} />
      {hero && <video ref={lead} src={hero.src} muted playsInline preload="auto" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: 5, visibility: leadOn ? 'visible' : 'hidden' }} />}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Dev />)
