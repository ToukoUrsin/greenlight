// Geodesy on the WGS84 ellipsoid (ECEF metres, the frame Google's photoreal tiles come in). Owner: lane city.
import * as THREE from 'three'
import { WGS84_ELLIPSOID } from '3d-tiles-renderer'

export const DEG = Math.PI / 180
export const R_EARTH = 6371000
const E = WGS84_ELLIPSOID

/** ECEF position of lat, lon (degrees) at a height above the ellipsoid (metres) */
export function ecef(lat: number, lon: number, h = 0, out = new THREE.Vector3()) {
  return E.getCartographicToPosition(lat * DEG, lon * DEG, h, out)
}
/** east, north, up unit vectors at lat, lon */
export function enu(lat: number, lon: number) {
  const e = new THREE.Vector3(), n = new THREE.Vector3(), u = new THREE.Vector3()
  E.getEastNorthUpAxes(lat * DEG, lon * DEG, e, n, u)
  return { e, n, u }
}
export function cartographic(p: THREE.Vector3) {
  const c = E.getPositionToCartographic(p, {} as { lat: number; lon: number; height: number })
  return { lat: c.lat / DEG, lon: c.lon / DEG, height: c.height }
}
/** surface distance in metres (sphere) */
export function haversine(aLat: number, aLon: number, bLat: number, bLon: number) {
  const dLat = (bLat - aLat) * DEG, dLon = (bLon - aLon) * DEG
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * DEG) * Math.cos(bLat * DEG) * Math.sin(dLon / 2) ** 2
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(s)))
}
/** point at fraction t on the great circle from a to b (degrees) */
export function slerpLatLon(aLat: number, aLon: number, bLat: number, bLon: number, t: number) {
  const v = (lat: number, lon: number) => new THREE.Vector3(Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG))
  const a = v(aLat, aLon), b = v(bLat, bLon)
  const w = Math.acos(Math.min(1, Math.max(-1, a.dot(b))))
  if (w < 1e-9) return { lat: aLat, lon: aLon }
  const s = Math.sin(w)
  const p = a.multiplyScalar(Math.sin((1 - t) * w) / s).add(b.multiplyScalar(Math.sin(t * w) / s))
  return { lat: Math.asin(p.z) / DEG, lon: Math.atan2(p.y, p.x) / DEG }
}

// dev only: a saved edit of this file must not reload the page mid-pitch (the world would start cold); a reload picks the new code up
if (import.meta.hot) import.meta.hot.accept()
