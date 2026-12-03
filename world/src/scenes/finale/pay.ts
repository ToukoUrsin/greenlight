// The live payment: the same open route the buyer page listens on (GET /api/stream?slug=&t=, SSE, kind 'paid'),
// then GET /api/unlock/<slug>?t= for CREEM's licence key. Nothing is sent anywhere; this only listens.
import type { Pay, Sale } from './data'

export type SaleListener = (s: Sale) => void
export interface PayLink { connected: boolean; lastError: string | null }
export const link: PayLink = { connected: false, lastError: null }

// The site has no CORS headers: go through the app's same-origin proxy ./glsite when it exists (vite server/preview proxy), else direct.
let base: string | null = null
export async function siteBase(p: Pay): Promise<string> {
  if (base) return base
  try {
    const r = await fetch('./glsite/healthz', { cache: 'no-store' })
    const j = await r.json()
    if (j?.ok) return (base = './glsite')
  } catch { /* no proxy */ }
  return (base = p.site.replace(/\/$/, ''))
}
export const via = () => base

function tOf(p: Pay): string {
  for (const u of [p.streamUrl, p.viewUrl, p.goUrl]) { if (!u) continue; try { const t = new URL(u, p.site).searchParams.get('t'); if (t) return t } catch { /* next */ } }
  return ''
}

export async function fetchUnlock(p: Pay): Promise<Sale | null> {
  const t = tOf(p)
  const r = await fetch((await siteBase(p)) + '/api/unlock/' + encodeURIComponent(p.slug) + '?t=' + encodeURIComponent(t), { cache: 'no-store' })
  const u = await r.json()
  if (!u?.paid) return null
  return { slug: p.slug, at: u.at, license_key: u.license_key || '', order_id: u.order_id || undefined, test: !!u.test, amount: p.priceEur ?? 99, source: 'GET ' + p.site + '/api/unlock/' + p.slug, recorded: false }
}

/** listen for the hero's payment; calls on() once per payment. Returns stop(), with check(): one look at the unlock route, the safety net under
 *  the stream (a payment that landed while the stream was down, an unpay the stream did not carry). A slug already paid when the page opens is
 *  'stale': it never fires, onStale() tells the presenter dot. */
export interface Stop { (): void; check: () => Promise<void> }
export function listen(p: Pay, on: SaleListener, onState?: () => void, onUnpaid?: () => void, onStale?: () => void): Stop {
  const t = tOf(p)
  let url = ''
  let es: EventSource | null = null, stopped = false, fired = false, stale = false, busy = false, first = true
  const check = async () => {
    if (stopped || busy) return
    busy = true
    try {
      const s = await fetchUnlock(p)
      const was = first; first = false
      if (!s) { if (fired || stale) { fired = false; stale = false; onUnpaid?.() } }
      else if (was && !fired) { stale = true; onStale?.() }
      else if (!fired && !stale) { fired = true; on(s) }
    } catch { /* the stream or the next look gets it */ } finally { busy = false }
  }
  const open = async () => {
    if (stopped) return
    url = (await siteBase(p)) + '/api/stream?slug=' + encodeURIComponent(p.slug) + '&t=' + encodeURIComponent(t)
    es = new EventSource(url)
    es.onopen = () => { link.connected = true; link.lastError = null; onState?.() }
    es.onerror = () => { link.connected = false; link.lastError = 'stream error'; onState?.() }
    es.onmessage = async (m) => {
      let d: any; try { d = JSON.parse(m.data) } catch { return }
      if (d?.kind === 'unpaid' && d.slug === p.slug) { fired = false; stale = false; onUnpaid?.(); return }
      if (d?.kind !== 'paid' || d.slug !== p.slug || fired) return
      fired = true; stale = false
      // the event carries only {test, plan}; the licence key comes from the unlock route (retry: the webhook writes it a moment earlier)
      let s: Sale | null = null
      for (let i = 0; i < 6 && !s; i++) { try { s = await fetchUnlock(p) } catch { /* retry */ } if (!s) await new Promise((r) => setTimeout(r, 400)) }
      const paidEur = Number(d.data?.amount_eur ?? d.data?.amount ?? NaN)
      if (s && paidEur > 0 && paidEur < 10000) s.amount = paidEur
      on(s ?? { slug: p.slug, at: new Date(d.at || Date.now()).toISOString(), license_key: '', test: !!d.data?.test, amount: p.priceEur ?? 99, source: 'SSE ' + url.split('?')[0], recorded: false })
    }
  }
  void open(); void check()
  return Object.assign(() => { stopped = true; es?.close() }, { check })
}
