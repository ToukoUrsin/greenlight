// Live payment proof for the finale beats 'ad'/'pay': opens the World page in the lane's GPU Chrome (CDP, never a Chrome on the box),
// pays the HERO's own /go/<slug>?plan=single&t=<token> checkout (no launch code, so EUR 99) with CREEM's sandbox test card in a phone-sized tab
// (its own browser context, so both pages stay visible and keep rendering), and times each hop on one clock:
// Pay tap -> CREEM redirect -> site markPaid (webhook) -> 'paid' on the SSE in the page -> fire -> hairline sweep -> geyser -> EUR 99 -> chip.
// Shoots the presenter screen every 300 ms for 8 s from the moment the page hears 'paid'.
// Writes RUNS/review/world/finale/pay-<tag>-live.json, pay-<tag>-seq-NN.jpg, pay-<tag>-phone-*.png. Leaves the hero PAID unless --reset.
// Usage (from world/): bun tools/finale/pay-live.ts [--tag s1] [--world http://127.0.0.1:4784] [--from revision] [--pay-at 7] [--card 4242424242424242]
//                                                   [--cdp http://127.0.0.1:49324] [--reset] [--unpay-first] [--k <world key for a keyed server>]
//   --world   a page origin whose ./glsite reaches the site (vite dev/preview proxy, world/server.ts on Fly, or pay-relay.ts).
//   --from B  the real key path: open the WHOLE app on beat B (the one before 'ad' is 'revision') and press ArrowRight into 'ad'.
//             Without it: ?only=finale&beat=ad, then one neutral key press so the audio unlocks.
//   --hold S  keep the filled-in checkout open S seconds before going on (proves the operator can prepare it minutes before the film).
//   --pay-at S  tap Pay when the film clock passes S seconds (the stage choreography: the card is typed before the film starts).
// All times are on the browser's clock; box-side marks are shifted by the measured box->browser clock offset.
// Only the hero slug of public/data/finale/finale.json can be paid by this script. Nothing is sent to the business: this is our own site and CREEM's sandbox.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import * as C from '../../../creem/index.ts'

const SITE = 'https://greenlight-arctic.fly.dev'
const KEY = readFileSync('/bulk3/runs/arctichack/env/web_key', 'utf8').trim()
const OUT = '/bulk3/runs/arctichack/review/world/finale'
mkdirSync(OUT, { recursive: true })
const argv = process.argv.slice(2)
const flag = (n: string) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined }
const has = (n: string) => argv.includes('--' + n)
const WORLD = (flag('world') || 'http://127.0.0.1:4784').replace(/\/$/, '')
const TAG = flag('tag') || 'run'
const FROM = flag('from')
const PAY_AT = flag('pay-at') != null ? Number(flag('pay-at')) : null
const CARD = (flag('card') || '4242424242424242').replace(/\s+/g, '')
const WK = flag('k')
const HOLD = flag('hold') != null ? Number(flag('hold')) : 0   // seconds the filled-in checkout waits before the World page opens (how long an operator can sit on the Pay button)
const fin = JSON.parse(readFileSync(new URL('../../public/data/finale/finale.json', import.meta.url), 'utf8'))
const slug: string = fin.hero.slug
if (fin.pay?.slug && fin.pay.slug !== slug) throw new Error('finale.json hero.slug ' + slug + ' != pay.slug ' + fin.pay.slug)
const t: string = (await (await fetch(SITE + '/api/admin/link/' + slug, { headers: { 'x-gl-key': KEY } })).json()).t
const tq = 't=' + encodeURIComponent(t)
const goUrl = SITE + '/go/' + slug + '?plan=single&' + tq
if (fin.pay?.goUrl && fin.pay.goUrl !== goUrl) console.log('WARNING finale.json pay.goUrl differs from the site link', fin.pay.goUrl.replace(t, '<t>'))
const unlock = async () => (await fetch(SITE + '/api/unlock/' + slug + '?' + tq, { cache: 'no-store' } as any)).json() as Promise<any>
const unpay = async () => (await fetch(SITE + '/api/admin/unpay/' + slug, { method: 'POST', headers: { 'x-gl-key': KEY } })).json()
const log = (...a: any[]) => console.log(new Date().toISOString().slice(11, 23), ...a)
const T: Record<string, number> = {}
const mark = (k: string, at = Date.now()) => { if (!T[k]) { T[k] = at; log('mark', k) } }
const P_ = (n: string) => OUT + '/pay-' + TAG + '-' + n

if (has('unpay-first')) log('unpay first', JSON.stringify(await unpay()))
const before = await unlock()
if (before.paid) throw new Error(slug + ' is already paid (' + before.at + '); pass --unpay-first to reset it')
log('hero', slug, 'unpaid; go', goUrl.replace(t, '<t>'), 'card', CARD.slice(0, 4) + '…')

// 1. box-side SSE listener: when the site itself sends 'paid' (server time in d.at)
const ac = new AbortController()
const sse = (async () => {
  const r = await fetch(SITE + '/api/stream?slug=' + slug + '&' + tq, { signal: ac.signal })
  const rd = r.body!.getReader(); const dec = new TextDecoder(); let buf = ''
  for (;;) {
    const { value, done } = await rd.read(); if (done) break
    buf += dec.decode(value, { stream: true })
    let i; while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2)
      const line = chunk.split('\n').find((l) => l.startsWith('data: ')); if (!line) continue
      try { const d = JSON.parse(line.slice(6)); if (d.kind === 'paid' && d.slug === slug) { const a = !!d.data?.aspects; mark(a ? 'sse_paid_aspects' : 'sse_paid'); if (!a && !T.server_paid_at) T.server_paid_at = typeof d.at === 'number' ? d.at : Date.parse(d.at) } } catch {}
    }
  }
})().catch(() => {})

const puppeteer = (await import('puppeteer-core')).default
const br = await puppeteer.connect({ browserURL: flag('cdp') || 'http://127.0.0.1:49324', defaultViewport: { width: 1920, height: 1080 } })
let pg: any = null, ctx: any = null, p: any = null
const cleanup = async () => { try { await p?.close() } catch {} try { await ctx?.close() } catch {} try { await pg?.close() } catch {} try { await br.disconnect() } catch {} ac.abort() }
const die = async (msg: string) => { log('FAILED', msg); await cleanup(); process.exit(2) }

// 2. the phone: the operator's /go link -> CREEM checkout -> test card (typed before the film, as on stage)
ctx = await (br as any).createBrowserContext()
p = await ctx.newPage()
await p.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
mark('phone_open'); await p.goto(goUrl, { waitUntil: 'networkidle2', timeout: 90000 })
mark('checkout_loaded')
const bodyText = async () => (await p.evaluate(() => document.body.innerText).catch(() => '')).replace(/\s+/g, ' ')
const checkoutUrl = p.url()
const checkoutText = (await bodyText()).slice(0, 700)
log('checkout', checkoutUrl.split('?')[0], '|', checkoutText.slice(0, 260))
await p.screenshot({ path: P_('phone-1-checkout.png') })
const vis = (sel: string) => p.evaluate((s: string) => { const e = document.querySelector(s) as HTMLElement | null; return !!e && e.offsetParent !== null }, sel).catch(() => false)
const fields: string[] = []
const details = async () => {
  if (!(await vis('#email'))) return
  if (!(await p.$eval('#email', (e: any) => e.value).catch(() => ''))) { await p.type('#email', 'stage-' + Date.now().toString(36) + '@example.com', { delay: 5 }); fields.push('email') }
  if ((await vis('#name')) && !(await p.$eval('#name', (e: any) => e.value).catch(() => ''))) { await p.type('#name', 'Greenlight Test Buyer', { delay: 5 }); fields.push('name') }
  await p.click('button[type=submit]'); fields.push('continue')
}
await details()
let filled = false
for (let i = 0; i < 80 && !filled; i++) {
  await Bun.sleep(500)
  const f = p.frames().find((fr: any) => /card-form/.test(fr.url()))
  if (!f) { if (i % 10 === 9) await details().catch(() => {}); continue }
  try {
    await f.waitForSelector('input[name=number]', { visible: true, timeout: 3000 })
    await f.type('input[name=number]', CARD, { delay: 30 })
    await f.type('input[name=expirationDate]', '1230', { delay: 30 })
    await f.type('input[name=cvv]', '123', { delay: 30 })
    filled = true; fields.push('card number', 'expiry 12/30', 'cvc 123')
  } catch (e) { log('card retry', String(e).slice(0, 120)) }
}
if (!filled) { await p.screenshot({ path: P_('phone-nocard.png') }); await die('card iframe not found, see ' + P_('phone-nocard.png')) }
if (await vis('input[name=cardHolderName]')) { await p.type('input[name=cardHolderName]', 'Greenlight Test Buyer', { delay: 5 }); fields.push('card holder') }
mark('card_filled')
const payBtn = (await p.waitForFunction(() => [...document.querySelectorAll('button[type=submit]')].find((b: any) => /Pay/.test(b.innerText)) || null, { timeout: 15000, polling: 200 })).asElement() as any
const payText = (await payBtn!.evaluate((e: any) => e.innerText).catch(() => '')).trim()
const cardStepText = (await bodyText()).slice(0, 900)
await p.screenshot({ path: P_('phone-2-card.png') })
if (HOLD > 0) { log('holding the filled-in checkout for', HOLD, 's'); await Bun.sleep(HOLD * 1000); mark('hold_done'); await p.screenshot({ path: P_('phone-2b-after-hold.png') }) }

// 3. the World page, as the presenter screen shows it
pg = await br.newPage()
await pg.setViewport({ width: 1920, height: 1080 })
const pageLog: string[] = []
pg.on('pageerror', (e: any) => { pageLog.push('pageerror ' + String(e).slice(0, 200)); log('[pageerror]', String(e).slice(0, 200)) })
pg.on('console', (m: any) => { if (m.type() === 'error') pageLog.push('console.error ' + m.text().slice(0, 200)) })
await pg.evaluateOnNewDocument(() => {
  const w = window as any; w.__payT = { frames: 0 }; w.__acs = []
  const now = () => performance.timeOrigin + performance.now()
  const AC = w.AudioContext
  if (AC) w.AudioContext = class extends AC { constructor(...a: any[]) { super(...a); w.__acs.push(this) } }
  const ES = w.EventSource
  w.EventSource = function (u: string, o?: any) { const es = new ES(u, o); w.__payT.esUrl = u; es.addEventListener('message', (m: any) => { try { const d = JSON.parse(m.data); if (d.kind === 'paid' && !w.__payT.page_paid) { w.__payT.page_paid = now(); w.__payT.frames_at_paid = w.__payT.frames } } catch {} }); es.addEventListener('open', () => { w.__payT.es_open = w.__payT.es_open || now() }); es.addEventListener('error', () => { w.__payT.es_errors = (w.__payT.es_errors || 0) + 1 }); return es } as any
  w.EventSource.prototype = ES.prototype
  const f = w.fetch.bind(w)
  w.fetch = async (i: any, o?: any) => { const u = String(i?.url || i); const t0 = now(); const r = await f(i, o); if (/api\/unlock/.test(u)) { const c = r.clone(); c.json().then((j: any) => { (w.__payT.unlock ||= []).push({ t0, t1: now(), paid: !!j?.paid }) }).catch(() => {}) } return r }
  const tick = () => { const F = w.__finale || {}; const P = w.__payT; P.frames++
    if (F.fireCalls && !P.fire) { P.fire = now(); P.film_at_fire = F.t }
    if (F.sweepAt != null && !P.sweep) P.sweep = now()
    if (F.stage === 'dim' && !P.dim) P.dim = now()
    if (F.stage === 'big' && !P.big) P.big = now()
    if (F.paid && !P.wm_off) P.wm_off = now()
    if (F.stage === 'chip' && !P.chip) P.chip = now()
    if (F.beat === 'world' && !P.world) P.world = now()
    if (P.page_paid && !P.fps3 && now() - P.page_paid >= 3000) P.fps3 = +((P.frames - P.frames_at_paid) / ((now() - P.page_paid) / 1000)).toFixed(1)
    requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
})
const kq = WK ? '&k=' + encodeURIComponent(WK) : ''
const worldUrl = WORLD + '/?' + (FROM ? 'beat=' + FROM : 'only=finale&beat=ad') + kq
mark('world_open'); await pg.goto(worldUrl, { waitUntil: 'domcontentloaded', timeout: 120000 })
const fstate = () => pg.evaluate(() => { const f = (window as any).__finale || {}; const v = [...document.querySelectorAll('video')].map((x: any) => ({ paused: x.paused, muted: x.muted, t: +x.currentTime.toFixed(2), rs: x.readyState, src: (x.currentSrc || '').split('/').slice(-2).join('/') })); return { ready: f.ready, beat: f.beat, stage: f.stage, paid: f.paid, live: f.live, t: f.t, fireCalls: f.fireCalls, fireSkip: f.fireSkip, sweepAt: f.sweepAt, alreadyPaid: f.alreadyPaid, preloaded: f.preloaded, video: v, audio: ((window as any).__acs || []).map((a: any) => a.state) } })
// in the whole app the finale scene is mounted but inactive on beat FROM: __finale.ready is only refreshed when it renders, so there wait for the stream and the hero film element instead
const heroLoaded = (f: any) => (f?.video || []).some((v: any) => /\/film(-seek)?\.mp4$/.test(v.src) && v.rs >= 2)
for (let i = 0; i < 160; i++) { const f: any = await fstate().catch(() => ({})); if (f?.live && (FROM ? heroLoaded(f) && f?.preloaded : f?.ready)) { log('world ready', JSON.stringify({ ...f, video: (f.video || []).filter((v: any) => !v.paused || /finale|film/.test(v.src)) })); break } if (i % 20 === 19) log('waiting world', JSON.stringify({ ...f, video: (f.video || []).length + ' videos' })); await Bun.sleep(500) }
mark('world_ready')
// box clock -> browser clock (best of 7 round trips)
let off = 0, rtt = 1e9
for (let i = 0; i < 7; i++) { const a = Date.now(); const r = await pg.evaluate(() => performance.timeOrigin + performance.now()); const b = Date.now(); if (b - a < rtt) { rtt = b - a; off = r - (a + b) / 2 } }
log('clock offset browser-box', Math.round(off), 'ms, rtt', rtt, 'ms')
const beforeKey = await fstate()
if (FROM) { await Bun.sleep(1500); await pg.keyboard.press('ArrowRight'); log('ArrowRight from', FROM) } else { await pg.keyboard.press('a'); log('neutral key a (audio unlock)') }
mark('key')
await Bun.sleep(1200)
const afterKey = await fstate()
log('after key', JSON.stringify(afterKey))
await pg.screenshot({ path: P_('0-waiting.jpg'), type: 'jpeg', quality: 88 })
if (afterKey.beat !== 'ad' && afterKey.beat !== 'pay') log('WARNING beat after key is', afterKey.beat)

// the presenter screen is shot every 300 ms for 8 s from the moment the page hears 'paid'
let watching = true; const seq: any[] = []
const watcher = (async () => {
  while (watching) {
    const pp: number | undefined = await pg.evaluate(() => (window as any).__payT.page_paid).catch(() => undefined)
    if (pp) {
      for (let n = 0; n < 27; n++) {
        const due = pp - off + n * 300; const w = due - Date.now(); if (w > 0) await Bun.sleep(w)
        const f = P_('seq-' + String(n).padStart(2, '0') + '.jpg')
        const st: any = await pg.evaluate(() => { const f = (window as any).__finale || {}; return { ms: Math.round(performance.timeOrigin + performance.now() - (window as any).__payT.page_paid), beat: f.beat, stage: f.stage, paid: f.paid, t: f.t && +f.t.toFixed(2) } }).catch(() => ({}))
        await pg.screenshot({ path: f, type: 'jpeg', quality: 85 }).catch((e: any) => log('shot', String(e).slice(0, 80)))
        seq.push({ file: f, ...st })
      }
      return
    }
    await Bun.sleep(50)
  }
})()

// 4. tap Pay (at film second PAY_AT when asked)
if (PAY_AT != null) {
  for (let i = 0; i < 600; i++) { const ft: number = await pg.evaluate(() => (window as any).__finale?.t ?? -1); if (ft >= PAY_AT && ft < PAY_AT + 1.5) break; await Bun.sleep(40) }
}
const filmAtTap: number = await pg.evaluate(() => (window as any).__finale?.t ?? -1)
const startUrl = p.url()
mark('pay_click'); await payBtn!.click()
log('Pay tapped at film', filmAtTap?.toFixed?.(2), 's; button:', payText)
await p.waitForFunction((s: string) => location.href !== s && !/creem\.io/.test(location.href), { timeout: 90000, polling: 100 }, startUrl).catch(() => {})
const landed = p.url()
if (/creem\.io/.test(landed)) { await p.screenshot({ path: P_('phone-declined.png') }); const tx = (await bodyText()).slice(0, 500); watching = false; await die('no redirect 90 s after Pay; checkout says: ' + tx + ' | ' + P_('phone-declined.png')) }
mark('phone_redirected')
await Bun.sleep(1500)
await p.screenshot({ path: P_('phone-3-landed.png') })
await Bun.sleep(2500)
await p.screenshot({ path: P_('phone-4-unlocked.png') })
const phoneText = (await bodyText()).slice(0, 800)

// 5. the presenter screen: the sweep, EUR 99, the key, the chip
for (let i = 0; i < 300; i++) { const P: any = await pg.evaluate(() => (window as any).__payT); if (P.chip || P.world) break; await Bun.sleep(100) }
watching = false; await watcher
const P: any = await pg.evaluate(() => (window as any).__payT)
const F: any = await fstate()
const saleText = await pg.evaluate(() => (document.querySelector('.fin-sale') as HTMLElement)?.innerText || '')
const chipText = await pg.evaluate(() => (document.querySelector('.fin-chip') as HTMLElement)?.innerText || '')
await pg.screenshot({ path: P_('9-end.jpg'), type: 'jpeg', quality: 88 })
const after = await unlock()
ac.abort(); await sse
// the real order: amount from CREEM's own transaction for this order id
let tx: any = null
try { const r: any = await C.creem('GET', '/v1/transactions/search', undefined, { page_size: 50 }); tx = (r.items || []).find((x: any) => x.order === after.order_id) || null } catch (e) { tx = { error: String(e) } }
const B = (k: string) => (T[k] ? T[k] + off : undefined)           // box mark on the browser clock
const base = T.pay_click + off
const rel = (x?: number) => (x ? +((x - base) / 1000).toFixed(2) : null)
const srv = T.server_paid_at ? T.server_paid_at + off : undefined   // the site's clock is taken as equal to the box's (both NTP)
const since = (x?: number) => (x && srv ? Math.round(x - srv) : null)
const res = {
  slug, tag: TAG, at: new Date().toISOString(), worldUrl: worldUrl.replace(/k=[^&]+/, 'k=<key>'), keyPath: FROM ? 'ArrowRight from ' + FROM : 'direct ?beat=ad + neutral key', goUrl: goUrl.replace(t, '<t>'), via: P.esUrl ? P.esUrl.split('?')[0] : null,
  card: CARD.replace(/(\d{4})(?=\d)/g, '$1 '), checkout: { url: checkoutUrl.split('?')[0], text: checkoutText, cardStepText, payButton: payText, typed: fields }, landed: landed.replace(t, '<t>').replace(/signature=[^&]+/, 'signature=<sig>'),
  film_s: { at_pay_tap: filmAtTap, at_fire: P.film_at_fire, at_sweep: F.sweepAt, payAt_planned: fin.hero.payAt ?? null, out: fin.hero.out },
  seconds_after_pay_tap: { phone_redirected: rel(B('phone_redirected')), site_markPaid: rel(srv), sse_paid_on_box: rel(B('sse_paid')), sse_paid_in_page: rel(P.page_paid), fire: rel(P.fire), sweep_starts: rel(P.sweep), geyser_dim: rel(P.dim), EUR_on_screen: rel(P.big), watermark_fully_off: rel(P.wm_off), chip: rel(P.chip), cut_to_world: rel(P.world) },
  ms_after_site_markPaid: { sse_paid_in_page: since(P.page_paid), fire: since(P.fire), sweep_starts: since(P.sweep), geyser: since(P.dim), EUR_on_screen: since(P.big) },
  held_filled_in_s: HOLD,
  checkout_seconds: { open_to_loaded: +((T.checkout_loaded - T.phone_open) / 1000).toFixed(1), loaded_to_card_filled: +((T.card_filled - T.checkout_loaded) / 1000).toFixed(1) },
  page_unlock_fetches: (P.unlock || []).map((u: any) => ({ at: rel(u.t0), ms: Math.round(u.t1 - u.t0), paid: u.paid })),
  fps_first_3s_after_paid_while_shooting: P.fps3 ?? null, es_errors: P.es_errors || 0,
  clock: { browser_minus_box_ms: Math.round(off), rtt_ms: rtt }, phoneText, frames: seq,
  world: { beforeKey, afterKey, end: F }, saleText, chipText, pageLog: pageLog.slice(0, 12),
  unlock: { paid: after.paid, test: after.test, at: after.at, license_key: after.license_key, order_id: after.order_id },
  creem_transaction: tx && !tx.error ? { id: tx.id, order: tx.order, amount: tx.amount, amount_paid: tx.amount_paid, currency: tx.currency, discount_amount: tx.discount_amount ?? 0, tax_amount: tx.tax_amount, mode: tx.mode, status: tx.status, created_at: tx.created_at } : tx,
  raw_ms: T,
}
writeFileSync(P_('live.json'), JSON.stringify(res, null, 2) + '\n')
console.log(JSON.stringify({ ...res, frames: seq.map((s) => [s.file.split('/').pop(), s.ms, s.beat, s.stage, s.paid, s.t].join(' ')) }, null, 2)); log('wrote', P_('live.json'))
await cleanup()
if (has('reset')) { log('reset', JSON.stringify(await unpay()), 'unlock now', JSON.stringify(await unlock())) }
process.exit(0)
