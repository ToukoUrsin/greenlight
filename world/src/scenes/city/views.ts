// Named camera views of the pitch. Owner: lane city.
import type { CityId, Biz } from '../../contract'
import type { Pose, View } from './engine'
import { haversine } from './geo'

/** Startup Sauna, Puumiehenkuja 5, Espoo (hackathon-info.md). OSM node 6395957201 "Startup Sauna" in building way 156903284 "Viima". */
export const SAUNA = { lat: 60.1878675, lon: 24.824219, building: { lat: 60.1882569, lon: 24.8240328 }, source: 'hackathon-info.md (address); OpenStreetMap node 6395957201 and way 156903284 (coordinates)' }
/** ground of Otaniemi above the WGS84 ellipsoid: about 10 m above sea level + 18 m geoid */
const SAUNA_H = 30

export const CITY_CENTRE: Record<CityId, { lat: number; lon: number; h: number; name: string }> = {
  helsinki: { lat: 60.1699, lon: 24.9384, h: 20, name: 'Helsinki' },
  'new-york': { lat: 40.7265, lon: -73.975, h: -30, name: 'New York' },
  boston: { lat: 42.352, lon: -71.062, h: -25, name: 'Boston' },
}

export const VIEWS: Record<string, View> = {
  sauna: { pose: { lat: SAUNA.lat, lon: SAUNA.lon, h: SAUNA_H + 10, heading: 82, pitch: -23, range: 700 }, spin: 0, sx: 0.5, sy: 0.7, detail: 0.75 },
  globe: { pose: { lat: 50, lon: -30, h: 0, heading: 0, pitch: -90, range: 1.55e7 }, detail: 0.6 },
  // centred south of the Helsinki - New York line, so both cities and the arcs between them sit in the upper half, clear of the card
  orbit: { pose: { lat: 30, lon: -34, h: 0, heading: 0, pitch: -90, range: 1.75e7 }, spin: 0, detail: 0.6 },
}

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1] }

/** the wide view over a city: all of its pins in frame, a little tilted, looking north */
export function cityView(city: CityId, biz: Biz[]): View {
  const c = CITY_CENTRE[city]
  const mine = biz.filter((b) => b.city === city)
  let lat = c.lat, lon = c.lon
  if (mine.length) { lat = median(mine.map((b) => b.lat)); lon = median(mine.map((b) => b.lon)) }
  const range = city === 'helsinki' ? 9000 : 7800
  return { pose: { lat: lat - 0.012, lon, h: c.h, heading: 18, pitch: -38, range }, spin: 1.1, detail: 1 }
}

/** the look-around view of the pins beat: closer, over the part of the city where most of the businesses are (and the one the pitch opens) */
export function cityNear(city: CityId, biz: Biz[], hero: Biz | null): View {
  const c = CITY_CENTRE[city]
  const mine = biz.filter((b) => b.city === city)
  let lat = c.lat, lon = c.lon
  if (mine.length) {
    let best = -1
    for (const p of mine) {
      const near = mine.filter((q) => haversine(p.lat, p.lon, q.lat, q.lon) < 1700)
      const score = near.length + (hero && haversine(p.lat, p.lon, hero.lat, hero.lon) < 1300 ? 4 : 0)
      if (score > best) { best = score; lat = near.reduce((s, q) => s + q.lat, 0) / near.length; lon = near.reduce((s, q) => s + q.lon, 0) / near.length }
    }
    if (hero && haversine(lat, lon, hero.lat, hero.lon) < 2600) { lat += (hero.lat - lat) * 0.35; lon += (hero.lon - lon) * 0.35 }
  }
  return { pose: { lat, lon, h: c.h + 10, heading: 42, pitch: -33, range: 3300 }, spin: 1.5, detail: 1 }
}

/** per-business framing where the default does not show the storefront well (checked by eye on the tiles) */
const BIZ_LOOK: Record<string, Partial<Pose>> = {}

/** the view on one business: its building in the clear left strip of the dossier (x about 17% of the screen), a slow orbit */
export function bizView(b: Biz, roofH: number | null): View {
  const h = roofH ?? CITY_CENTRE[b.city].h + 15
  return { pose: { lat: b.lat, lon: b.lon, h, heading: 35, pitch: -36, range: 270, ...BIZ_LOOK[b.slug] }, spin: 2, sx: 0.17, sy: 0.56, detail: 1.15 }
}

export const startPose = (): Pose => ({ ...VIEWS.sauna.pose })

// dev only: a saved edit of this file must not reload the page mid-pitch (the world would start cold); a reload picks the new code up
if (import.meta.hot) import.meta.hot.accept()
