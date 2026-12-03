// Studio lane data: the JSON built by world/tools/studio/*.ts from the real files. Every item keeps its source.
export interface Ad { brand: string; domain?: string; days: number | null; label: 'long' | 'died' | 'mid'; running?: boolean; started?: string; stopped?: string; format?: string; image?: string; clip?: string; poster?: string; text?: string; source: string }
export interface ResearchBiz { slug: string; name: string; city?: string; segment?: string; own: { checked: boolean; running: number; hasVideo: boolean; source?: string; ads: Ad[] }; competitors: Ad[]; market: Ad[]; takeaway?: { text: string; source: string }[] }
export interface Research { generatedAt: string; rank: string[]; bySlug: Record<string, ResearchBiz>; gaps?: string[] }

export interface Candidate { text: string; score: number | null; scoreOf?: string; chosen: boolean; kind?: string; source: string }
export interface Board { id: string; role?: string; text: string; image?: string; seconds?: number; source?: string }
export interface Critic { round: number | string; at?: string; score?: number; pass?: boolean; by?: string; notes: { severity?: string; text: string; full?: string }[]; source: string }
export interface Round { n: number; at: string; kind: string; minutes?: number; note?: string; score?: number; source?: string }
export interface LinesBiz { slug: string; name: string; city?: string; candidates: Candidate[]; chosen: { text: string; why?: string; source: string }; storyboard: Board[]; critics: Critic[]; rounds: Round[]; film: { poster: string; preview: string; seconds: number } | null; passed?: { at: string; score: number; source: string } }
export interface Lines { generatedAt: string; rank: string[]; bySlug: Record<string, LinesBiz>; gaps?: string[] }

export interface Pair { id: string; slug?: string; name: string; shot?: string; pair: string; w: number; h: number; seconds: number; poster?: string; posterBefore?: string; posterBase?: string; posterOurs?: string; route?: string; prompt?: string; lora?: string; why?: string; seed?: number | string; source: unknown }
export interface Blender { generatedAt: string; pairs: Pair[]; gaps?: string[] }
export interface Clip { brand: string; domain?: string; days: number; label: 'long' | 'died'; clip: string; poster: string; segment?: string; source: string }
export interface Finetune { generatedAt: string; counts: { adsRead: number; performers: number; nonPerformers: number; rule: string; medianDaysPerformer?: number; medianDaysNon?: number; brands?: number; usableClips?: number; source: string }; long: Clip[]; died: Clip[]; pairs: Pair[]; gate?: { round: string; passed: boolean; text: string; source: string }; gaps?: string[] }
export interface Paper { generatedAt: string; title: string; authors?: string; abstract?: string; pages?: number; page1: { img: string; w: number; h: number }; figure?: { img: string; w: number; h: number; caption?: string; page?: number; source?: string }; pdfMtime?: string; gaps?: string[] }
export interface RevItem { id: string; slug: string; name: string; note: string; noteFull?: string; before: string; after: string; beforePoster?: string; afterPoster?: string; changeAt?: number; startedAt?: string; endedAt?: string; minutes: number; tokensOut?: number; usd?: number; source: unknown }
export interface Revision { generatedAt: string; items: RevItem[]; totals?: { reviseRuns: number; minMinutes: number; maxMinutes: number; source: string }; editor?: { what: string; seconds: number; source: string }; gaps?: string[] }

export interface ReviseLive { generatedAt: string; slug: string; name: string; note: string; noteAt: string; lineBefore?: string; lineAfter?: string; path: string; steps: { what: string; startedAt: string; endedAt: string; seconds: number }[]; totalSeconds: number; before: string; after: string; beforePoster?: string; afterPoster?: string; changeAt?: number; source: unknown; gaps?: string[] }
export interface StudioData { research: Research | null; lines: Lines | null; blender: Blender | null; finetune: Finetune | null; paper: Paper | null; revision: Revision | null; live: ReviseLive | null }

export const data: StudioData = { research: null, lines: null, blender: null, finetune: null, paper: null, revision: null, live: null }
let loading: Promise<StudioData> | null = null
const subs = new Set<() => void>()
export function onData(cb: () => void) { subs.add(cb); return () => { subs.delete(cb) } }

async function j<T>(name: string): Promise<T | null> {
  try { const r = await fetch('./data/studio/' + name + '.json', { cache: 'no-cache' }); return r.ok ? ((await r.json()) as T) : null } catch { return null }
}
export function loadData(): Promise<StudioData> {
  if (loading) return loading
  loading = (async () => {
    const [research, lines, blender, finetune, paper, revision, live] = await Promise.all([j<Research>('research'), j<Lines>('lines'), j<Blender>('blender'), j<Finetune>('finetune'), j<Paper>('paper'), j<Revision>('revision'), j<ReviseLive>('revise-live')])
    Object.assign(data, { research, lines, blender, finetune, paper, revision, live })
    subs.forEach((f) => f())
    return data
  })()
  return loading
}

/** One shared <video> per URL, created at preload so the first frame is decoded before the beat. */
const pool = new Map<string, HTMLVideoElement>()
export function video(src: string): HTMLVideoElement {
  let v = pool.get(src)
  if (!v) {
    v = document.createElement('video')
    v.src = src; v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'
    v.className = 'st-video'
    pool.set(src, v)
    v.load()
  }
  return v
}
export function warmImage(src: string) { const i = new Image(); i.decoding = 'async'; i.src = src; return i.decode().catch(() => {}) }

/** the business for the research and lines stations: the dossier business of the current city when we have its material, else the best one */
export function pickSlug(want: string | null | undefined): string | null {
  // ONE BUSINESS (director 15:47 EET): the slug comes from show.json only; the rank is used only when we hold nothing for it
  const L = data.lines?.bySlug ?? {}, Rr = data.research?.bySlug ?? {}
  if (want && (L[want] || Rr[want])) return want
  const rank = data.lines?.rank ?? Object.keys(L)
  return rank.find((s) => Rr[s]) ?? rank[0] ?? data.research?.rank?.[0] ?? null
}

/** clock time in Helsinki (the room) for a real timestamp */
export function hhmm(iso?: string) {
  if (!iso) return ''
  const d = new Date(iso); if (isNaN(+d)) return ''
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Helsinki' })
}
