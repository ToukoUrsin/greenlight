// Lane city: the persistent 3D world under the whole pitch. Beats: sauna, fly, pins, ads; the stage under find, open, timemachine,
// people, price (dossier) and orbit (finale). Owner: lane city.
import { useEffect, useRef, useState } from 'react'
import type { Beat, CityId, SceneModule, SceneProps } from '../../contract'
import { useShow } from '../../store'
import './city.css'
import type { View } from './engine'
import { Hud } from './hud'
import { S, bizFor, ensureWorld, loadData, preloadAll } from './state'
import { CITY_CENTRE, VIEWS, bizView, cityNear, cityView } from './views'

const DOSSIER = new Set(['find', 'open', 'timemachine', 'people', 'price'])
const OPEN = new Set(['open', 'timemachine', 'people', 'price'])

/** the view the camera is at or flying to: 'sauna', 'wide:<city>', 'near:<city>', 'biz:<slug>@<city>', 'orbit' */
let at = ''
const cityOf = (k: string) => (k.includes(':') ? k.slice(k.lastIndexOf(k.includes('@') ? '@' : ':') + 1) : '')
const kindOf = (k: string) => k.split(':')[0]

/** how long the move from the view we are at to the next one takes, ms */
function moveMs(from: string, to: string) {
  const a = kindOf(from), b = kindOf(to)
  if (b === 'sauna') return 3500
  if (b === 'orbit') return 3800 // the beat is 8 s: the globe is whole while the day still spreads
  if (a === 'sauna' || a === 'orbit' || a === '') return 6400 // the flight of the pitch: up, over the Atlantic, down
  if (cityOf(from) !== cityOf(to)) return 5200 // keys N and B
  if (b === 'biz') return 3200
  if (a === 'biz') return 3200
  if (a === 'wide' && b === 'near') return 9000 // the slow push in over the pins beat
  return 3000
}

function go(key: string, v: View, cut: boolean, ms?: number) {
  const w = S.world!
  w.setScreenTarget(v.sx ?? 0.5, v.sy ?? 0.5, cut)
  if (cut) w.jump(v.pose, v.spin ?? 0, v.detail ?? 1)
  else if (key !== at) void w.fly(v.pose, ms ?? moveMs(at, key), v.spin ?? 0, v.detail ?? 1)
  at = key
}

/** where the last beat starts: a few hundred kilometres over the city of the pitch */
const orbitStart = (city: CityId) => { const c = CITY_CENTRE[city]; return { lat: c.lat, lon: c.lon, h: 0, heading: 0, pitch: -90, range: 9e5 } }

function stage(beat: Beat, city: CityId, cut: boolean) {
  const w = ensureWorld()
  const pins = S.pins!
  const id = beat.id
  w.start()
  pins.cities = null
  pins.markOn = id === 'sauna' || id === 'fly' || id === 'orbit'
  S.screens3?.setOn(id === 'pins' || id === 'find')
  // the business of the pitch comes from show.json (bizFor), never from a list of the lane's own
  ;(pins as unknown as { setHero?: (s: string | null) => void }).setHero?.(bizFor(city)?.slug ?? null)
  const here = cityOf(at) === city && kindOf(at) !== 'biz'
  if (id === 'sauna') {
    go('sauna', VIEWS.sauna, cut)
    w.setSway(9)
    pins.setMode('full')
    pins.landNow('helsinki')
  } else if (id === 'fly' || id === 'ads') {
    const v = cityView(city, S.biz)
    // already over this city: keep turning the way the orbit turns
    if (here && !cut) v.pose.heading = w.pose.heading + 12
    if (cut && id === 'fly') { w.jump(VIEWS.sauna.pose, 0, VIEWS.sauna.detail); at = 'sauna'; cut = false }
    const key = 'wide:' + city
    const fresh = key !== at && cityOf(at) !== city
    const ms = moveMs(at, key)
    go(key, v, cut)
    pins.setMode(id === 'ads' ? 'ads' : 'full')
    // the next key opens the business: its building is loaded again now (the cache may have dropped it over the city beats)
    if (id === 'ads' && !w.warming) { const hb = bizFor(city); if (hb) { const bv = bizView(hb, pins.roofOf(hb.slug)); w.warm(bv.pose, bv.detail) } }
    if (id === 'fly') pins.landNow('helsinki')
    if (cut) pins.landNow(city)
    else if (fresh) pins.land(city, performance.now() + ms * 0.6, 2400, (a, b) => Math.hypot(a.lat - v.pose.lat, a.lon - v.pose.lon) - Math.hypot(b.lat - v.pose.lat, b.lon - v.pose.lon))
    else pins.land(city, performance.now(), 900)
  } else if (id === 'pins' || id === 'find') {
    const v = cityNear(city, S.biz, bizFor(city))
    if (here && !cut) v.pose.heading = w.pose.heading + 26
    // under the find overlay only the left strip of the screen is clear: the city slides there
    if (id === 'find') { v.sx = 0.2; v.sy = 0.5 }
    const key = 'near:' + city
    // the flight from Startup Sauna is still coming down: land in the near view instead, in one move
    const ms = w.flying && kindOf(at) === 'wide' && cityOf(at) === city ? Math.max(4200, (1 - w.flightT()) * 6400 + 2600) : undefined
    if (key === at) w.setScreenTarget(v.sx ?? 0.5, v.sy ?? 0.5)
    go(key, v, cut, ms)
    if (cut) pins.landNow(city)
    else pins.land(city, performance.now(), 900)
    pins.setMode('full')
  } else if (OPEN.has(id)) {
    const b = bizFor(city)
    if (!b) return
    const v = bizView(b, pins.roofOf(b.slug))
    if (here && !cut) v.pose.heading = w.pose.heading + 20
    go('biz:' + b.slug + '@' + city, v, cut)
    pins.landNow(city)
    pins.setMode('focus', b.slug)
  } else if (id === 'orbit') {
    // from the station window: start a few hundred kilometres over the city of the pitch and pull out to the whole globe
    if (cut || kindOf(at) !== 'orbit') {
      if (!cut) w.jump(orbitStart(city), 0, 0.6)
    }
    go('orbit', VIEWS.orbit, cut)
    pins.setMode('dots')
  }
}

function City({ beat, active }: SceneProps) {
  const host = useRef<HTMLDivElement>(null)
  const city = useShow((s) => s.city)
  const biz = useShow((s) => s.biz)
  const show = useShow((s) => s.show)
  const [ok, setOk] = useState(!!S.world)
  /** the first view after load is a cut, and so is anything that changes in the first seconds (show.json arriving): no flights nobody asked for */
  const t0 = useRef(0)
  const staged = useRef(false)

  useEffect(() => {
    let dead = false
    void loadData().then(() => { if (dead) return; ensureWorld(); host.current?.appendChild(S.root!); setOk(true) })
    return () => { dead = true }
  }, [])

  // the beat, the city (keys N and B fly to the other one at any time) or the business changed
  useEffect(() => {
    if (!ok) return
    const w = S.world!
    if (!active || !beat) {
      w.stop(); S.screens3?.setOn(false)
      // while the studio and the film are on screen: the two views of the last beat are loaded again (the cache may have dropped
      // them during the city beats), then the world does nothing
      if (staged.current && !w.warming) { w.warm(VIEWS.orbit.pose, VIEWS.orbit.detail); w.warm(orbitStart(city), 0.6) }
      return
    }
    const cut = !staged.current || (performance.now() - t0.current < 2500 && beat.id !== 'sauna' && beat.id !== 'fly' && !w.flying)
    if (!staged.current) { staged.current = true; t0.current = performance.now() }
    stage(beat, city, cut)
  }, [ok, active, beat?.id, city, biz, show])

  // the roof of the opened business is found on the tiles a moment after arriving: settle on it
  useEffect(() => {
    if (!ok || !active || !beat || !OPEN.has(beat.id)) return
    const id = window.setInterval(() => {
      const w = S.world!, b = bizFor(city)
      const roof = b ? S.pins?.roofOf(b.slug) : null
      if (b && roof != null && !w.flying && Math.abs(w.pose.h - roof) > 2) w.pose.h += (roof - w.pose.h) * 0.2
    }, 50)
    return () => clearInterval(id)
  }, [ok, active, beat?.id, city])

  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      {/* the world's own DOM (canvas, pins, screens) lives in a node React never puts children in */}
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      {ok && active && beat && <Hud beat={beat} city={city} dossier={DOSSIER.has(beat.id)} />}
    </div>
  )
}

const scene: SceneModule = {
  id: 'city',
  Component: City,
  // resolves when every beat of the lane can show without a wait (state.ts preloadAll; what and how long: window.__city.ready)
  preload: () => preloadAll(),
}
export default scene
