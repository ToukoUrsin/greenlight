// Finale data: public/data/finale/finale.json (built by world/tools/finale/build.ts from RUNS) and replay.json (a recorded real sandbox sale).
export interface Hero {
  slug: string; name: string; city?: string; segment?: string; url?: string
  poster: string; film: string; filmSeek?: string; watermark?: string
  duration: number; lufs?: number; beats?: number[]; peakAt?: number; in: number; out: number
}
export interface Pay { slug: string; site: string; goUrl?: string; viewUrl?: string; streamUrl?: string; priceEur?: number }
export interface Music { file: string; hit?: number; spaceStart?: number; loopStart?: number; loopEnd?: number; resolveAt?: number; end?: number; lufs?: number }
export interface FinaleData { generatedAt?: string; hero: Hero; pay: Pay; music?: Music; sfx?: any; films?: any[] }
export interface Sale { slug: string; at: string; license_key: string; order_id?: string; test: boolean; amount: number; source?: string; recorded?: boolean; name?: string }

let data: FinaleData | null = null
let replay: Sale | null = null
export async function loadData(): Promise<FinaleData | null> {
  if (data) return data
  try { data = await (await fetch('./data/finale/finale.json', { cache: 'no-cache' })).json() } catch (e) { console.warn('finale.json', e) }
  try { replay = await (await fetch('./data/finale/replay.json', { cache: 'no-cache' })).json() } catch { /* optional */ }
  return data
}
export const getData = () => data
export const getReplay = () => replay
export const sfxFile = (d: FinaleData | null): string | null => { const s = d?.sfx; if (!s) return null; return s.pay?.file || s.file || (typeof s.pay === 'string' ? s.pay : null) }
