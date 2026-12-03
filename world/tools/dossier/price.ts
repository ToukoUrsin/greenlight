// Builds world/public/data/dossier/price.json for the "price" beat. Cheap to rerun (a few seconds a page):
//   bun world/tools/dossier/price.ts                 build; capture the owner's page of every show business that is live
//   bun world/tools/dossier/price.ts --no-shots      build from the captures already kept (no browser)
//   bun world/tools/dossier/price.ts --only <slug>   capture only that business
//   bun world/tools/dossier/price.ts --wait <slug>   poll every 20 s (up to 40 min) until that page is live with its film, then capture and build
// Reads (read-only): world/public/data/show.json, RUNS/env/creem.json (ids only, never keys), RUNS/creem/events/*.json,
// status/creem.md, demo/numbers.json, RUNS/brain/money.json, RUNS/hunter/monitors.json, RUNS/hunter/triggers.jsonl,
// and the owner's page /v/<slug> on our own site (screenshots in the lane's GPU browser; nothing is clicked, nothing is sent).
//
// The owner's link is private: /v/<slug>?t=TOKEN. The bare /v/<slug> answers 404 to everybody else, by design (web lane, 13:20 UTC).
// The capture opens that private link, exactly what the owner gets (lane lead 14:05 UTC: fine for the show businesses). The first
// time it is opened the site makes the 48 h launch code for that business (a real CREEM test-mode discount). The token comes from
// our own site at run time (GET /api/admin/link/<slug> with the ops key from RUNS/env/web_key) and lives only in memory, in a
// throw-away browser context: neither the key nor the token is ever written to a file. On screen the URL reads /v/<slug>.
// --console captures with the ops key instead (same HTML, but never makes a launch code). Polling (look) always uses the key.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'fs'
import { join, dirname } from 'path'

const W = join(dirname(new URL(import.meta.url).pathname), '..', '..')   // world/
const REPO = join(W, '..')
const RUNS = '/bulk3/runs/arctichack'
const MEDIA = RUNS + '/world/media/dossier/price'
const OUT = join(W, 'public/data/dossier/price.json')
const STATE = MEDIA + '/captures.json'     // last good capture per slug, so a rerun while the site is down keeps it
const URLP = './media/dossier/price/'
const argv = process.argv.slice(2)
const arg = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] || '' : null }
const noShots = argv.includes('--no-shots')
const only = arg('--only'), wait = arg('--wait'), viaConsole = argv.includes('--console')
mkdirSync(MEDIA, { recursive: true }); mkdirSync(dirname(OUT), { recursive: true })

const J = (p: string) => JSON.parse(readFileSync(p, 'utf8'))
const rel = (p: string) => p.replace(REPO + '/', '').replace(RUNS + '/', 'RUNS/')
const show = J(join(W, 'public/data/show.json'))
const SITE: string = show.site || 'https://greenlight-arctic.fly.dev'
const slugs: string[] = [...new Set(Object.values(show.biz || {}) as string[])]

// ---------------- CREEM: what it did for us ----------------
const creemCfgPath = RUNS + '/env/creem.json'
const cc = J(creemCfgPath)
const creemCfg = { storeId: cc.storeId, createdAt: cc.createdAt, expiresAt: cc.expiresAt, single: cc.products?.single }
const evDir = RUNS + '/creem/events'
const events = readdirSync(evDir).filter((f) => f.endsWith('.json')).map((f) => {
  const e = J(join(evDir, f)); let b: any = {}; try { b = JSON.parse(e.body) } catch {}
  return { file: evDir + '/' + f, id: e.id, type: e.event_type, at: e.created_at, sig: e.headers?.['creem-signature'] || null, o: b.object || {} }
}).sort((a, b) => a.at.localeCompare(b.at))
const singles = events.filter((e) => e.type === 'checkout.completed' && e.o?.metadata?.plan === 'single' && e.o?.order?.status === 'paid')
// the sale we replay: the newest paid checkout of the one product with a launch code (EUR 79.20); else the newest paid one
const run = [...singles].reverse().find((e) => (e.o.order.discount_amount || 0) > 0) || singles[singles.length - 1]
const o = run?.o || {}, ord = o.order || {}, prod = o.product || {}, lic = o.feature?.license_key || o.feature?.license || o.license_keys?.[0] || null, disc = o.discount || null
const eur = (c: number) => (c / 100).toFixed(2)
const creemMd = readFileSync(REPO + '/status/creem.md', 'utf8')
const creemReadme = readFileSync(REPO + '/creem/README.md', 'utf8')
const webhookProof = (creemMd.match(/\/api\/unlock paid \*\*([\d.]+) s\*\*/) || [])[1] || null
const mor = /CREEM is the seller of record/.test(creemReadme)
const keyless = /keyless CREEM sandbox store/.test(creemReadme)
const runSrc = run ? rel(run.file) : null
const vatPct = ord.tax_amount ? (100 * ord.tax_amount / (ord.amount_paid - ord.tax_amount)).toFixed(1) : null
// every step: what CREEM did, when (its own timestamp), the proof as the file has it, and the file. Sorted by time on screen.
const creem = run ? {
  mode: ord.mode || lic?.mode || 'test',
  mode_src: runSrc + ' (order.mode, product.mode, license.mode: "test")',
  sale: { slug: o.metadata?.slug || null, request_id: o.request_id || null, note: 'a test-mode sale our creem lane ran through the real CREEM checkout (bun creem/cli.ts flow --plan single --discount), status/creem.md "single with launch code 10:40 ok, EUR 79.20 charged"' },
  replay: { from: ord.created_at, to: run.at, src: runSrc },
  steps: [
    { k: 'store', at: creemCfg.createdAt, say: 'Store opened by our agent', proof: creemCfg.storeId,
      src: rel(creemCfgPath) + ' (storeId, createdAt)' + (keyless ? '; creem/README.md line 3 (keyless CREEM sandbox store, test mode, not claimed; made by bun creem/cli.ts sandbox)' : '') },
    { k: 'product', at: prod.created_at, say: 'One product: the ad, EUR ' + (prod.price / 100).toFixed(0), proof: prod.id,
      src: runSrc + ' (object.product: id, price ' + prod.price + ' ' + prod.currency + ', billing_type ' + prod.billing_type + ', tax_mode ' + prod.tax_mode + ', created_at)' },
    { k: 'checkout', at: ord.created_at, say: disc ? 'Checkout, launch code applied' : 'Checkout opened', proof: disc ? disc.discountCode + ' · ' + disc.amount + ' % off' : o.id,
      src: runSrc + ' (object.id ' + o.id + ', order.created_at' + (disc ? ', object.discount: ' + disc.discountCode + ' ' + disc.type + ' ' + disc.amount + ' ' + disc.duration + ', order.discount_amount ' + ord.discount_amount : '') + ')' },
    { k: 'tax', at: ord.updated_at, say: 'Payment and tax, as merchant of record', proof: eur(ord.amount_paid) + ' · VAT ' + eur(ord.tax_amount),
      src: runSrc + ' (order.status paid, amount_paid ' + ord.amount_paid + ', tax_amount ' + ord.tax_amount + ' = ' + vatPct + ' % on the net, customer.country, product.tax_mode ' + prod.tax_mode + ', order.updated_at)' + (mor ? '; creem/README.md line 8 (CREEM is the seller of record: charges the VAT, issues receipt and invoice)' : '') },
    lic ? { k: 'licence', at: lic.created_at, say: 'Licence key issued', proof: lic.key, src: runSrc + ' (object.feature.license_key: key, created_at, mode ' + lic.mode + ')' } : null,
    { k: 'webhook', at: run.at, say: 'Signed webhook: watermark off', proof: 'HMAC-SHA256 ' + (run.sig ? run.sig.slice(0, 10) + '…' : ''),
      src: runSrc + ' (id ' + run.id + ', created_at, headers.creem-signature); RUNS/creem/docs_code_webhooks.md (HMAC-SHA256 of the payload with the webhook secret); web/README.md (POST /api/creem/webhook verifies it, marks paid, the page wipes the watermark)' + (webhookProof ? '; status/creem.md (webhook-proof: /api/unlock paid ' + webhookProof + ' s after the redirect)' : '') },
  ].filter(Boolean),
  events: events.length, events_src: 'RUNS/creem/events (' + events.length + ' signed webhook events of our test-mode store, 10:13 to 10:57 UTC)',
} : null
// the same sale as a pipe for the shared architecture view (world/src/shared/pipes): each station carries a value the recorded sale holds,
// with its source; "at" is CREEM's own timestamp (the screen replays them in this order). No ids, hashes or event names go on screen.
// the view prints a count as a whole number, so money with cents is written in the label; every plate is one line (what happened, and
// the amount where the sale has one)
const eurLabel = (c: number) => 'EUR ' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100))
if (creem) (creem as any).pipe = {
  stages: [
    { id: 'checkout', label: 'Checkout ' + eurLabel(prod.price), amount_eur: prod.price / 100, at: ord.created_at,
      src: runSrc + ' (object.product.price ' + prod.price + ' ' + prod.currency + ': the price the checkout opened with; order.created_at)' },
    { id: 'tax', label: 'Tax ' + eurLabel(ord.tax_amount), amount_eur: ord.tax_amount / 100, at: ord.updated_at,
      src: runSrc + ' (order.tax_amount ' + ord.tax_amount + ' = ' + vatPct + ' % on the net, product.tax_mode ' + prod.tax_mode + ', order.updated_at)' + (mor ? '; creem/README.md line 8 (CREEM is the seller of record: charges the VAT)' : '') },
    { id: 'paid', label: 'Paid ' + eurLabel(ord.amount_paid), amount_eur: ord.amount_paid / 100, at: ord.updated_at,
      src: runSrc + ' (order.status ' + ord.status + ', order.amount_paid ' + ord.amount_paid + ', order.updated_at)' },
    lic ? { id: 'licence', label: 'Licence key', at: lic.created_at, src: runSrc + ' (object.feature.license_key: one key, created_at, mode ' + lic.mode + ')' } : null,
    { id: 'webhook', label: 'Signed webhook', at: run.at, src: runSrc + ' (one event, id ' + run.id + ', created_at, headers.creem-signature)' },
    { id: 'film', label: 'Watermark off', at: null,
      src: 'web/README.md (POST /api/creem/webhook verifies the signature, marks the business paid, the page wipes the watermark)' + (webhookProof ? '; status/creem.md (webhook-proof)' : '') + '; no timestamp of its own in the sale: it follows the webhook' },
  ].filter(Boolean),
  rate: 1.5,
  rate_src: 'one sale: the one payment passes every link once, so every link gets the same rate (1.5 is only the readable scale)',
}

// ---------------- the business case ----------------
const numbers = J(REPO + '/demo/numbers.json')
const tok = numbers.tokens || {}
const money = J(RUNS + '/brain/money.json')
const studio = (money.modes || []).find((m: any) => /studio/.test(m.mode))
const mons = J(RUNS + '/hunter/monitors.json').monitors || {}
const monList = Object.entries(mons).map(([k, v]: any) => ({ k, ...v }))
const trig = readFileSync(RUNS + '/hunter/triggers.jsonl', 'utf8').trim().split('\n').map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
const hit = [...trig].reverse().find((t: any) => t.via === 'keenable-monitor')
const caseNums = {
  cost: tok.COST_PER_AD?.value ? { value: tok.COST_PER_AD.value, say: 'what one ad costs us to make', note: 'measured mean per ad: GPU seconds, Keenable calls, tokens at list price', src: 'demo/numbers.json COST_PER_AD (' + tok.COST_PER_AD.source + '; ' + (tok.COST_PER_AD.how || '') + '; measured ' + numbers.measured_at + ')' } : null,
  studio: studio ? { value: 'USD ' + studio.cost_usd_mean, n: studio.finished, src: 'RUNS/brain/money.json modes[studio].cost_usd_mean (' + money.signal_note + ')' } : null,
  monitors: {
    value: monList.length, search: monList.filter((m) => !m.k.startsWith('page:')).length, pages: monList.filter((m) => m.k.startsWith('page:')).length,
    since: monList.map((m) => m.created_at).sort()[0], src: 'RUNS/hunter/monitors.json (monitors: ' + monList.filter((m) => m.k.startsWith('page:')).length + ' watch a business site, ' + monList.filter((m) => !m.k.startsWith('page:')).length + ' watch a search)',
    hit: hit ? { short: (hit.summary || '').replace(/^New (.*?) have been added to the selection.*$/i, 'new $1').replace(/bakery and pastry products/, 'bakery items').replace(/\.$/, ''), at: hit.at, monitor: mons[hit.monitor]?.id || hit.monitor, slug: hit.slug, url: hit.url, summary: hit.summary, src: 'RUNS/hunter/triggers.jsonl (' + hit.result_id + ', via keenable-monitor)' } : null,
  },
}

// ---------------- the owner's page ----------------
const state: Record<string, any> = existsSync(STATE) ? J(STATE) : {}
const KEY = (() => { try { return readFileSync(RUNS + '/env/web_key', 'utf8').trim() } catch { return '' } })()
/** how the page stands on the site right now, read from its HTML on the box (no browser) */
async function look(slug: string) {
  const at = new Date().toISOString()
  try {
    const bare = await fetch(SITE + '/v/' + slug, { redirect: 'manual' }).then((r) => r.status).catch(() => 0)
    const r = await fetch(SITE + '/v/' + slug, { headers: { 'x-gl-key': KEY }, redirect: 'manual' })
    const html = r.status === 200 ? await r.text() : ''
    const film = /<video id="wm"[^>]*\ssrc="/.test(html)
    const paid = /"paid":\s*(true|\{)/.test(html) || /<body class="[^"]*\bpaid\b/.test(html)
    return { status: r.status, bare_status: bare, film, paid, offer: (html.match(/<code>([A-Z0-9]+)<\/code>/) || [])[1] || null, at }
  } catch (e) { return { status: 0, bare_status: 0, film: false, paid: false, offer: null, at, error: String(e) } }
}
let browser: any = null
const secrets: string[] = []   // link tokens seen this run: stripped from everything written
async function shoot(slug: string) {
  const puppeteer = (await import('puppeteer-core')).default
  // the lane's GPU browser on a Verda machine (CDP tunnelled to the box). Never launch Chrome on the box; never close this browser, only disconnect.
  browser ||= await puppeteer.connect({ browserURL: 'http://127.0.0.1:49322', defaultViewport: { width: 1920, height: 1080 } })
  const ctx = await browser.createBrowserContext()   // own cookies, thrown away below: nothing of ours stays in the shared browser
  try {
    const url = SITE + '/v/' + slug
    const t = viaConsole ? '' : await fetch(SITE + '/api/admin/link/' + slug, { headers: { 'x-gl-key': KEY } }).then((r) => r.json()).then((j: any) => j.t || '').catch(() => '')
    if (t) secrets.push(t)
    const p = await ctx.newPage()
    // our key goes only to our own site; the page's own analytics beacons are dropped, so our look is not counted as the owner's
    await p.setRequestInterception(true)
    p.on('request', (r: any) => {
      const u = r.url()
      if (/\/api\/events/.test(u)) return r.abort()
      if (!t && u.startsWith(SITE + '/')) return r.continue({ headers: { ...r.headers(), 'x-gl-key': KEY } })   // console view: our key, to our own site only
      r.continue()
    })
    await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await p.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')
    await p.goto(url + (t ? '?t=' + t : ''), { waitUntil: 'networkidle2', timeout: 60000 })
    // the film stands on its poster, the web lane's pick of its most picture-like held moment (watermarked), the same every run
    await p.evaluate(async () => {
      const v = document.querySelector('video#wm') as HTMLVideoElement | null
      if (!v || !v.poster) return
      v.removeAttribute('autoplay'); v.autoplay = false; v.pause(); v.play = () => Promise.resolve()
      v.load()
      await new Promise<void>((res) => { const i = new Image(); i.onload = i.onerror = () => res(); i.src = v.poster; setTimeout(res, 6000) })
    }).catch(() => {})
    await new Promise((r) => setTimeout(r, 1200))
    const read = () => p.evaluate(() => {
      const q = (s: string) => document.querySelector(s) as HTMLElement | null
      const vis = (el: HTMLElement | null) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
      const r = (el: HTMLElement | null) => { if (!vis(el)) return null; const b = el!.getBoundingClientRect(); return { x: b.x, y: b.y + scrollY, w: b.width, h: b.height } }
      const btn = q('.buy a.btn.cta'), buy = q('#buy'), unl = q('#unl')
      const paid = document.body.classList.contains('paid') || (vis(unl) && !vis(buy))
      return {
        h1: q('h1')?.innerText || null, line: q('.bp-head .line')?.innerText || null, paid, ready: !!q('video#wm')?.getAttribute('src'),
        price: vis(buy) ? q('.buy .price b')?.innerText || null : null, list: vis(buy) ? q('.buy .price s')?.innerText || null : null,
        offer: vis(buy) ? q('.buy .offer')?.innerText?.replace(/\s+/g, ' ').trim() || null : null,
        code: vis(buy) ? q('.buy .offer code')?.innerText || null : null, until: vis(buy) ? (q('#left') as any)?.dataset?.until || null : null,
        button: vis(btn) ? btn!.innerText.trim() : null, button_to: vis(btn) ? ((btn as any).getAttribute('href') || '').replace(/[?&]t=[^&#]*/, '').replace(/^([^?]*)&/, '$1?') : null,
        gets: vis(buy) ? [...document.querySelectorAll('.buy .gets li')].map((l) => (l as HTMLElement).innerText) : [],
        paid_at: vis(unl) ? q('#paidat')?.innerText || null : null, test_payment: vis(q('#testpay')),
        fine: q('.fine')?.innerText?.replace(/\s+/g, ' ').trim() || null,
        rects: { price: r(q('.buy .price')), offer: r(q('.buy .offer')), button: r(btn), film: r(q('#frame')), unl: r(unl) },
        page: { w: innerWidth, h: document.documentElement.scrollHeight },
      }
    })
    let info = await read()
    const v = '?v=' + Date.now().toString(36)
    const phoneJpg = slug + '-phone.jpg', btnPng = slug + '-button.png'
    // a tall viewport instead of fullPage: fullPage freezes the fixed buy bar mid-page; with the whole page in view the bar steps aside as it does for the owner
    await p.setViewport({ width: 390, height: Math.ceil(info.page.h), deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await new Promise((r) => setTimeout(r, 900))
    info = await read()
    await p.screenshot({ path: MEDIA + '/' + phoneJpg, type: 'jpeg', quality: 88 })
    // the page's one button, lifted at 3x so it stays sharp at twice its size on the wall
    let button_img: string | null = null
    const b = info.rects.button
    if (b) {
      await p.setViewport({ width: 390, height: Math.ceil(info.page.h), deviceScaleFactor: 3, isMobile: true, hasTouch: true })
      await new Promise((r) => setTimeout(r, 700))
      const b3 = (await read()).rects.button || b
      await p.screenshot({ path: MEDIA + '/' + btnPng, type: 'png', clip: { x: b3.x, y: b3.y, width: b3.w, height: b3.h } })
      button_img = URLP + btnPng + v
    }
    await p.close()
    // what the phone shows after its scroll: the film, the price and the button in one screen (the button 96 css px above the bottom edge)
    const bt = info.rects.button, un = info.rects.unl
    const scroll_to = Math.round(Math.max(0, Math.min(info.page.h - 844, bt ? bt.y + bt.h + 96 - 844 : un ? un.y - 330 : 0)))
    return { slug, url, at: new Date().toISOString(), by: 'world/tools/dossier/price.ts (the lane\'s GPU browser, 390 x 844 phone viewport, nothing clicked; ' + (t ? 'opened by the owner\'s private link, token left out' : 'the page as our console sees it, same HTML as the owner\'s private link') + ')', via: t ? 'private link' : 'console key',
      phone: { img: URLP + phoneJpg + v, button_img, ...info, scroll_to } }
  } finally { await ctx.close().catch(() => {}) }
}

const live: Record<string, any> = {}
if (wait) {
  const t0 = Date.now()
  for (;;) {
    live[wait] = await look(wait)
    console.log(new Date().toISOString().slice(11, 19), wait, JSON.stringify(live[wait]))
    if (live[wait].status === 200 && live[wait].film) break
    if (Date.now() - t0 > 40 * 60e3) { console.log('gave up after 40 min'); break }
    await new Promise((r) => setTimeout(r, 20000))
  }
}
for (const s of slugs) live[s] ||= await look(s)
if (!noShots) {
  for (const s of slugs) {
    if ((only && s !== only) || (wait && s !== wait)) continue
    if (live[s].status !== 200 || !live[s].film) { console.log('not captured', s, JSON.stringify(live[s])); continue }
    try {
      const c = await shoot(s)
      for (const k of [s, s + ':paid', s + ':notready']) delete state[k]   // one capture per business: the page as it is now
      state[c.phone.paid ? s + ':paid' : c.phone.ready ? s : s + ':notready'] = c
      console.log('captured', s, c.phone.paid ? 'PAID' : 'unpaid', c.phone.price, c.phone.code, c.phone.button)
    } catch (e) { console.warn('shot failed', s, String(e)) }
  }
}
if (browser) browser.disconnect()

// never keep a private link token or the key in a file
const clean = (s: string) => { let t = s.replace(/([?&])t=[A-Za-z0-9_-]{8,}&?/g, '$1').replace(/[?&]"/g, '"'); for (const x of [KEY, ...secrets]) if (x) t = t.split(x).join(''); return t }
writeFileSync(STATE, clean(JSON.stringify(state, null, 1)))

const nameOf = (s: string) => { try { return J(RUNS + '/biz/' + s + '/dossier.json').name || s } catch { return s } }
const biz: Record<string, any> = {}
for (const s of slugs) {
  // ONLY this business's own page: unpaid as the owner gets it, else its own page after a test payment. Never another business's page.
  const cap = state[s] || state[s + ':paid'] || null
  const l = live[s]
  const missing = cap ? null
    : l.status !== 200 ? 'no page on ' + SITE.replace('https://', '') + ' for this business yet (answers ' + l.status + ' with our key): its bundle has not been pushed (web/tools/sync.ts)'
    : !l.film ? 'the page exists but has no film yet: preview.mp4 is not on the site (web/tools/sync.ts makes it from final.mp4)'
    : 'the page is live but has not been captured: run bun world/tools/dossier/price.ts --only ' + s
  const monitor = mons['page:' + s] ? { id: mons['page:' + s].id, since: mons['page:' + s].created_at, src: 'RUNS/hunter/monitors.json (page:' + s + ')' } : null
  biz[s] = { slug: s, name: nameOf(s), live: { ...l, how: 'GET ' + SITE + '/v/' + s + ' with our console key (bare_status is the same URL with neither the key nor the owner\'s private token)' }, page: cap, missing, monitor }
}
// the film on the offer card: the watermarked preview and its poster exactly as the owner's page serves them before the purchase, fetched
// as any visitor would (no key, no token). Only the business the show opens (show.json city).
const showSlug: string = (show.biz || {})[show.city] || ''
for (const s of slugs.filter((x) => x === showSlug)) {
  const got: Record<string, any> = {}
  for (const [k, f] of [['video', 'preview-16x9.mp4'], ['poster', 'poster-16x9.jpg']] as const) {
    const url = SITE + '/m/' + s + '/' + f, to = s + '-' + f
    try {
      const r = await fetch(url)
      if (!r.ok) throw new Error('HTTP ' + r.status)
      const buf = Buffer.from(await r.arrayBuffer())
      writeFileSync(MEDIA + '/' + to, buf)
      got[k] = './media/dossier/price/' + to + '?v=' + buf.length.toString(36); got[k + '_bytes'] = buf.length; got[k + '_src'] = url
    } catch (e) { if (existsSync(MEDIA + '/' + to)) { got[k] = './media/dossier/price/' + to; got[k + '_src'] = url + ' (kept from an earlier run: ' + String(e) + ')' } }
  }
  biz[s].film = got.poster || got.video
    ? { ...got, at: new Date().toISOString(), how: 'plain GET of the two files the owner\'s page ' + SITE + '/v/' + s + ' offers as the wide preview (watermarked, before the purchase); no key and no token' }
    : null
}
const warm = [...new Set(Object.values(biz).flatMap((b: any) => (b.film?.poster ? [b.film.poster] : [])).filter(Boolean))]
const out = {
  built_at: new Date().toISOString(), by: 'world/tools/dossier/price.ts', site: SITE,
  price: { list_eur: 99, launch_eur: 79.2, hours: 48, src: 'README.md (Price, Touko 3.12.2026); creem/README.md (launchOffer: 20 %, 48 h, one use, per business); the owner\'s page itself (biz[slug].page.phone.price / list / offer)' },
  creem, case: caseNums, biz, warm,
}
writeFileSync(OUT, clean(JSON.stringify(out, null, 1)))
console.log('wrote', OUT, Object.entries(biz).map(([k, v]: any) => k + ':' + v.live.status + (v.page ? (v.page.phone.paid ? ' own page (paid)' : ' own page') : ' NO PAGE (' + v.missing + ')')).join(' | '))
