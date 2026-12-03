// Checks around the live payment, all in the lane's GPU Chrome over CDP (never a Chrome on the box). Usage (from world/):
//   bun tools/finale/pay-check.ts look [slug]          the buyer page /v/<slug>?t= on a phone and a desktop: stills, which film plays, the price, forbidden words
//   bun tools/finale/pay-check.ts fps [world] [from]   frames per second (requestAnimationFrame count over 3 s, no screenshots) while the film plays and while key P's sale runs;
//                                                      then a second pass that shoots key P every 300 ms. from = a beat to enter 'ad' from with ArrowRight in the whole app.
//   bun tools/finale/pay-check.ts checkout [slug]      the operator's phone: both steps of the hosted CREEM sandbox checkout and CREEM's test-card helper (nothing is paid)
//   bun tools/finale/pay-check.ts offline [world]      the venue network drops while the payment lands (a TEST mark through /api/admin/paid, unpaid again at the end): does the page recover?
import { readFileSync } from 'node:fs'
const SITE = 'https://greenlight-arctic.fly.dev'
const KEY = readFileSync('/bulk3/runs/arctichack/env/web_key', 'utf8').trim()
const OUT = '/bulk3/runs/arctichack/review/world/finale/'
const [mode = 'look', a1, a2] = process.argv.slice(2)
const fin = JSON.parse(readFileSync(new URL('../../public/data/finale/finale.json', import.meta.url), 'utf8'))
const puppeteer = (await import('puppeteer-core')).default
const br = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49324', defaultViewport: { width: 1920, height: 1080 } })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const link = async (slug: string) => (await (await fetch(SITE + '/api/admin/link/' + slug, { headers: { 'x-gl-key': KEY } })).json()) as any
const unlock = async (slug: string, t: string) => (await (await fetch(SITE + '/api/unlock/' + slug + '?t=' + encodeURIComponent(t), { cache: 'no-store' } as any)).json()) as any
const fstate = (pg: any) => pg.evaluate(() => { const f = (window as any).__finale || {}; return { ready: f.ready, beat: f.beat, stage: f.stage, paid: f.paid, live: f.live, t: f.t && +f.t.toFixed(2), fireCalls: f.fireCalls, fireSkip: f.fireSkip, sweepAt: f.sweepAt, mounts: f.mounts } })
// the counter runs in the page and is read back afterwards (an awaited in-page promise is rejected when the app rewrites its URL with history.replaceState)
const fps = async (pg: any, ms = 3000) => { await pg.evaluate((ms: number) => { const w = window as any; w.__fps = null; let n = 0, worst = 0, over20 = 0, last = performance.now(); const t0 = last; const tick = () => { const now = performance.now(); n++; const d = now - last; worst = Math.max(worst, d); if (d > 20) over20++; last = now; if (now - t0 >= ms) w.__fps = { fps: +(n / ((now - t0) / 1000)).toFixed(1), worstFrameMs: +worst.toFixed(1), framesOver20ms: over20, frames: n }; else requestAnimationFrame(tick) }; requestAnimationFrame(tick) }, ms); await sleep(ms + 150); return pg.evaluate(() => (window as any).__fps) }
const out: any = { mode, at: new Date().toISOString() }

if (mode === 'look') {
  const slug = a1 || fin.hero.slug
  const { t } = await link(slug)
  const url = SITE + '/v/' + slug + '?t=' + encodeURIComponent(t)
  const bad = /\b(AI|A\.I\.|artificial intelligence|agents?|models?|pipeline|generated|generative|LTX|Wan|Remotion|Claude|GPT|LLM|machine[- ]made|neural|prompt)\b/gi
  for (const [name, vp] of [['phone', { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }], ['desktop', { width: 1440, height: 900, deviceScaleFactor: 1 }]] as const) {
    const ctx = await (br as any).createBrowserContext(); const p = await ctx.newPage(); await p.setViewport(vp as any)
    await p.goto(url, { waitUntil: 'networkidle2', timeout: 60000 }); await sleep(2500)
    const info = async () => p.evaluate(() => ({ title: document.title, videos: [...document.querySelectorAll('video')].map((v: any) => ({ src: (v.currentSrc || v.src).split('/').slice(-2).join('/').split('?')[0], paused: v.paused, t: +v.currentTime.toFixed(1), w: v.videoWidth, h: v.videoHeight, shown: v.offsetParent !== null })), text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 900), buy: [...document.querySelectorAll('a[href*="/go/"]')].map((a: any) => a.getAttribute('href').replace(/t=[^&]+/, 't=<t>') + ' | ' + a.innerText.trim()) }))
    const i1: any = await info(); await p.screenshot({ path: OUT + 'pay-look-' + slug + '-' + name + '.png' })
    // the Wide 16:9 switch
    const clicked = await p.evaluate(() => { const b = [...document.querySelectorAll('button, a, [role=tab], label')].find((e: any) => /Wide/.test(e.innerText || '')) as HTMLElement | undefined; if (b) { b.click(); return (b as any).innerText.trim() } return null })
    await sleep(2500)
    const i2: any = await info(); await p.screenshot({ path: OUT + 'pay-look-' + slug + '-' + name + '-wide.png' })
    out[name] = { vertical: i1.videos.filter((v: any) => v.shown), wideSwitch: clicked, wide: i2.videos.filter((v: any) => v.shown), buy: i1.buy, forbiddenWords: (i1.text + ' ' + i1.title).match(bad) || [], text: i1.text, shots: [OUT + 'pay-look-' + slug + '-' + name + '.png', OUT + 'pay-look-' + slug + '-' + name + '-wide.png'] }
    await p.close(); await ctx.close()
  }
}

if (mode === 'fps') {
  const WORLD = (a1 || 'http://localhost:4784').replace(/\/$/, ''); const from = a2
  const open = async () => { const pg = await br.newPage(); await pg.setViewport({ width: 1920, height: 1080 }); console.error('[open]'); await pg.goto(WORLD + '/?' + (from ? 'beat=' + from : 'only=finale&beat=ad'), { waitUntil: 'domcontentloaded', timeout: 120000 })
    for (let i = 0; i < 120; i++) { const f: any = await fstate(pg).catch(() => ({})); const hv = await pg.evaluate(() => [...document.querySelectorAll('video')].some((v: any) => /\/film(-seek)?\.mp4/.test(v.currentSrc) && v.readyState >= 2)).catch(() => false); if (f.live !== undefined && hv && (from || f.ready)) break; await sleep(500) }
    await sleep(from ? 6000 : 500); await pg.keyboard.press(from ? 'ArrowRight' : 'a'); return pg }
  // the dev server reloads the page whenever a lane saves a file: a pass that hits a reload is run again (up to 5 times)
  const again = async (name: string, f: () => Promise<void>) => { for (let i = 1; i <= 5; i++) { let pg: any; try { pg = await open(); let nav = 0; const u0 = pg.url().split('?')[0]; pg.on('load', () => nav++); await f.call(null, pg as never); if (nav) throw new Error('page reloaded during the pass'); await pg.close(); out[name + '_attempts'] = i; return } catch (e) { console.error('[' + name + ' attempt ' + i + ']', String(e).slice(0, 120)); try { await pg?.close() } catch {} await sleep(1500) } } out[name + '_attempts'] = 'failed 5 times' }
  await again('fps', (async (pg: any) => {
    await sleep(2500)
    out.url = pg.url(); out.replay = await pg.evaluate(async () => (await fetch('./data/finale/replay.json', { cache: 'no-store' })).json())
    out.film_playing = { ...(await fps(pg)), state: await fstate(pg) }
    await pg.keyboard.press('p')
    out.keyP_first_3s = { ...(await fps(pg)), state: await fstate(pg) }
    out.keyP_next_3s = { ...(await fps(pg)), state: await fstate(pg) }
    out.saleText = await pg.evaluate(() => (document.querySelector('.fin-sale') as HTMLElement)?.innerText || '')
    out.smallestText = await pg.evaluate(() => { const els = [...document.querySelectorAll('.fin-sale *, .fin-chip *')] as HTMLElement[]; return els.filter((e) => e.children.length === 0 && (e.innerText || '').trim()).map((e) => ({ text: e.innerText.trim().slice(0, 40), px: parseFloat(getComputedStyle(e).fontSize), color: getComputedStyle(e).color, opacity: getComputedStyle(e).opacity })).sort((a, b) => a.px - b.px).slice(0, 8) })
  }) as any)
  // second pass: key P shot every 300 ms
  await again('frames', (async (pg: any) => {
    await sleep(2500); await pg.keyboard.press('p'); const t0 = Date.now(); out.frames = []
    for (let n = 0; n < 16; n++) { const due = t0 + n * 300; if (due > Date.now()) await sleep(due - Date.now()); const f = OUT + 'pay-P-' + (from ? 'app-' : '') + String(n).padStart(2, '0') + '.jpg'; const st: any = await fstate(pg); await pg.screenshot({ path: f, type: 'jpeg', quality: 85 }); out.frames.push([f.split('/').pop(), Date.now() - t0, st.beat, st.stage, st.paid, st.t].join(' ')) }
  }) as any)
}

if (mode === 'checkout') {
  // what the operator's phone shows: the hosted CREEM sandbox checkout of the hero, both steps, and CREEM's own "Pay with a test card" helper. Nothing is paid.
  const slug = a1 || fin.hero.slug; const { t } = await link(slug)
  const ctx = await (br as any).createBrowserContext(); const p = await ctx.newPage()
  await p.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await p.goto(SITE + '/go/' + slug + '?plan=single&t=' + encodeURIComponent(t), { waitUntil: 'networkidle2', timeout: 90000 }); await sleep(800)
  const text = async () => (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 900)
  const inputs = async () => p.evaluate(() => [...document.querySelectorAll('input, button, select')].filter((e: any) => e.offsetParent !== null).map((e: any) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.name ? '[name=' + e.name + ']' : '') + (e.type ? ':' + e.type : '') + ' ' + JSON.stringify((e.placeholder || e.innerText || e.value || '').trim().slice(0, 40))))
  out.step1 = { url: p.url().split('?')[0], text: await text(), inputs: await inputs() }; await p.screenshot({ path: OUT + 'pay-checkout-1-details.png', fullPage: true })
  await p.type('#email', 'stage-' + Date.now().toString(36) + '@example.com', { delay: 5 }); if (await p.$('#name')) await p.type('#name', 'Greenlight Test Buyer', { delay: 5 })
  await p.click('button[type=submit]')
  for (let i = 0; i < 40; i++) { await sleep(500); if (p.frames().some((fr: any) => /card-form/.test(fr.url()))) break }
  await sleep(1500)
  out.step2 = { text: await text(), inputs: await inputs() }; await p.screenshot({ path: OUT + 'pay-checkout-2-card.png', fullPage: true })
  const opened = await p.evaluate(() => { const b = [...document.querySelectorAll('button, [role=button], summary, div')].filter((e: any) => /^\s*Pay with a test card\s*$/.test(e.innerText || '')).pop() as HTMLElement | undefined; if (b) { b.click(); return true } return false })
  await sleep(1200)
  out.testCardHelper = { opened, text: await text(), inputs: await inputs() }; await p.screenshot({ path: OUT + 'pay-checkout-3-testcards.png', fullPage: true })
  await p.close(); await ctx.close()
}

if (mode === 'offline') {
  const WORLD = (a1 || 'http://localhost:4784').replace(/\/$/, ''); const slug = fin.hero.slug; const { t } = await link(slug)
  const before = await unlock(slug, t); if (before.paid) { console.log(slug + ' is paid; reset it first'); await br.disconnect(); process.exit(2) }
  const pg = await br.newPage(); await pg.setViewport({ width: 1920, height: 1080 })
  await pg.goto(WORLD + '/?only=finale&beat=ad', { waitUntil: 'domcontentloaded', timeout: 120000 })
  for (let i = 0; i < 120; i++) { const f: any = await fstate(pg).catch(() => ({})); if (f.ready && f.live) break; await sleep(500) }
  await pg.keyboard.press('a'); await sleep(1500)
  const cdp = await pg.createCDPSession(); await cdp.send('Network.enable')
  out.before = await fstate(pg)
  await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); await sleep(2500)
  out.offline = await fstate(pg)
  const r = await fetch(SITE + '/api/admin/paid/' + slug, { method: 'POST', headers: { 'x-gl-key': KEY } }); out.testMark = r.status
  await sleep(3000)
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  out.timeline = []
  for (let i = 0; i < 10; i++) { await sleep(1000); const f: any = await fstate(pg); out.timeline.push([i + 1 + ' s back online', 'live ' + f.live, 'fireCalls ' + (f.fireCalls || 0), 'stage ' + f.stage].join(', ')) }
  await pg.screenshot({ path: OUT + 'pay-offline-after.jpg', type: 'jpeg', quality: 85 })
  out.recovered = !!(await fstate(pg)).fireCalls
  await pg.close()
  await fetch(SITE + '/api/admin/unpay/' + slug, { method: 'POST', headers: { 'x-gl-key': KEY } }); out.after = await unlock(slug, t)
}
console.log(JSON.stringify(out, null, 2))
await br.disconnect(); process.exit(0)
