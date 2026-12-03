// capture.ts: records the real product for the demo film. One command per shot, rerun whenever the product improves.
//   bun demo/capture/capture.ts <shot> [--base URL] [--slug SLUG] [--headed]      -> RUNS/demo/footage/<shot>.mp4 (+ .marks.json), contact sheet in RUNS/review/demo/
//   bun demo/capture/capture.ts all                                                -> every shot in shots.json
// How: real Chrome (H.264 video plays), CDP screencast frames with their own timestamps, encoded to constant 60 fps.
// A shot is a list of steps (shots.json). "mark" stamps a named moment (the film syncs to marks, e.g. paid_at). "cut" drops waiting time as an honest jump cut.
import fs from 'fs'
import { spawnSync } from 'child_process'
const HERE = new URL('.', import.meta.url).pathname
const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack'
const OUT = RUNS + '/demo/footage', TMP = RUNS + '/demo/tmp/cap', REVIEW = RUNS + '/review/demo'
const args = process.argv.slice(2)
const flag = (n: string) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : undefined }
const cfg = JSON.parse(fs.readFileSync(HERE + 'shots.json', 'utf8'))
const BASE = (flag('base') || (fs.existsSync(RUNS + '/env/web_url') ? fs.readFileSync(RUNS + '/env/web_url', 'utf8').trim() : cfg.base)).replace(/\/$/, '')
const SLUG = flag('slug') || cfg.slug
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const log = (...a: any[]) => console.log(new Date().toISOString().slice(11, 19), ...a)
const sub = (s: string) => s.replace(/\{slug\}/g, SLUG).replace(/\{base\}/g, BASE)
const { chromium } = await import(process.env.PLAYWRIGHT_PATH ?? '/home/ubuntu/.local/lib/node_modules/playwright/index.mjs')

async function shoot(name: string) {
  const shot = cfg.shots[name]; if (!shot) throw new Error('no shot ' + name + ' in shots.json; have: ' + Object.keys(cfg.shots).join(', '))
  const [W, H] = shot.viewport || [1920, 1080], DSF = shot.dsf || 1, FPS = shot.fps || 60
  const dir = TMP + '/' + name + '-' + process.pid; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(REVIEW, { recursive: true })
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: !args.includes('--headed'), args: ['--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', '--force-device-scale-factor=' + DSF, '--disable-features=PaintHolding'] })
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DSF, isMobile: !!shot.mobile, hasTouch: !!shot.mobile, userAgent: shot.mobile ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' : undefined, locale: 'en-GB', timezoneId: 'Europe/Helsinki', reducedMotion: 'no-preference', colorScheme: 'dark' })
  const page = await ctx.newPage()
  page.on('pageerror', (e: any) => log('[pageerror]', String(e).slice(0, 200)))
  const cdp = await ctx.newCDPSession(page)
  const frames: { f: string; ts: number }[] = []
  let recording = false, n = 0
  cdp.on('Page.screencastFrame', (ev: any) => {
    cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {})
    if (!recording) return
    const f = 'f' + String(++n).padStart(6, '0') + '.jpg'
    fs.writeFileSync(dir + '/' + f, Buffer.from(ev.data, 'base64'))
    frames.push({ f, ts: ev.metadata.timestamp })
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: DSF > 1 ? 90 : 96, maxWidth: W * DSF, maxHeight: H * DSF, everyNthFrame: 1 })
  // a small invisible repaint every frame keeps the screencast at the display rate even when the page is still
  const ticker = () => page.evaluate(() => { if ((window as any).__glTick) return; const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:.01;z-index:2147483647;pointer-events:none'; document.documentElement.appendChild(d); let k = 0; (window as any).__glTick = 1; const f = () => { d.style.transform = 'translateX(' + (k++ % 2) + 'px)'; requestAnimationFrame(f) }; requestAnimationFrame(f) }).catch(() => {})
  const now = () => (frames.length ? frames.at(-1)!.ts : 0)
  const marks: Record<string, number> = {}, cuts: [number, number][] = []
  let cutIn: number | null = null, t0 = 0
  const tap = async (x: number, y: number) => page.evaluate(([x, y]: number[]) => { const r = document.createElement('div'); r.style.cssText = 'position:fixed;left:' + (x - 28) + 'px;top:' + (y - 28) + 'px;width:56px;height:56px;border-radius:50%;background:rgba(243,241,234,.28);border:2px solid rgba(243,241,234,.7);z-index:2147483646;pointer-events:none;transition:transform .35s ease-out,opacity .35s ease-out'; document.documentElement.appendChild(r); requestAnimationFrame(() => { r.style.transform = 'scale(1.5)'; r.style.opacity = '0' }); setTimeout(() => r.remove(), 500) }, [x, y]).catch(() => {})
  const run = async (steps: any[]) => {
    for (const st of steps) {
      if (st.goto) { await page.goto(sub(st.goto).startsWith('http') ? sub(st.goto) : BASE + sub(st.goto), { waitUntil: st.until || 'load', timeout: 60000 }); await ticker() }
      else if (st.record) { await ticker(); recording = true; await sleep(120); t0 = now() }
      else if (st.wait != null) await sleep(st.wait)
      else if (st.waitFor) await page.waitForSelector(sub(st.waitFor), { timeout: st.timeout || 30000, state: st.state || 'visible' }).catch((e: any) => { log('waitFor failed', st.waitFor); if (!st.optional) throw e })
      else if (st.waitForFn) await page.waitForFunction(st.waitForFn, null, { timeout: st.timeout || 60000, polling: 50 }).catch((e: any) => { log('waitForFn failed', st.waitForFn); if (!st.optional) throw e })
      else if (st.mark) { marks[st.mark] = now(); log('mark', st.mark) }
      else if (st.cut === 'in') cutIn = now()
      else if (st.cut === 'out') { if (cutIn != null) cuts.push([cutIn, now()]); cutIn = null; await ticker() }
      else if (st.click) { const el = page.locator(sub(st.click)).first(); await el.scrollIntoViewIfNeeded().catch(() => {}); const b = await el.boundingBox(); if (!b) { log('click: not found', st.click); if (!st.optional) throw new Error('not found ' + st.click); continue } await tap(b.x + b.width / 2, b.y + b.height / 2); await sleep(st.before ?? 180); await el.click({ timeout: 10000, noWaitAfter: true }) }
      else if (st.scroll) await page.evaluate(async ({ to, dur }: any) => { const y0 = scrollY; let y1 = typeof to === 'number' ? to : 0; if (typeof to === 'string') { const el = document.querySelector(to); if (el) y1 = el.getBoundingClientRect().top + scrollY - innerHeight * 0.18 } y1 = Math.max(0, Math.min(y1, document.documentElement.scrollHeight - innerHeight)); const e = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2); await new Promise<void>((res) => { const s = performance.now(); const f = (n: number) => { const t = Math.min(1, (n - s) / dur); scrollTo(0, y0 + (y1 - y0) * e(t)); t < 1 ? requestAnimationFrame(f) : res() }; requestAnimationFrame(f) }) }, { to: typeof st.scroll.to === 'string' ? sub(st.scroll.to) : st.scroll.to, dur: st.scroll.dur || 1200 })
      else if (st.eval) log('[eval]', JSON.stringify(await page.evaluate(sub(st.eval)).catch((e: any) => 'ERR ' + e)))
      else if (st.checkout) await creemCheckout(st.checkout)
      else if (st.unpay) { // put the slug back to unpaid on our own site so the sale can be recorded again (test payments only; key from RUNS/env/web_key, never printed)
        const key = fs.existsSync(RUNS + '/env/web_key') ? fs.readFileSync(RUNS + '/env/web_key', 'utf8').trim() : ''
        const r = await fetch(BASE + '/api/admin/unpay/' + SLUG, { method: 'POST', headers: { 'x-gl-key': key } }).catch((e: any) => ({ status: String(e) } as any)); log('unpay', SLUG, r.status)
      }
      else if (st.log) log(st.log)
    }
  }
  // The CREEM hosted checkout in test mode: contact step, card in the processor's iframes, Pay. Card 4242 4242 4242 4242 (sandbox only).
  const creemCheckout = async (o: any) => {
    await page.waitForURL(/creem\.io/, { timeout: 30000 }); await page.waitForLoadState('domcontentloaded'); await ticker()
    await page.waitForSelector('#email', { timeout: 20000, state: 'visible' }).catch(() => log('checkout: no #email step')); await sleep(o.settle ?? 900)
    // the buyer's typing of contact details is dropped as a jump cut: the film shows the checkout arriving, then the card going in
    let formCut: number | null = o.cut_form === false ? null : now()
    if (await page.locator('#email').isVisible().catch(() => false)) {
      // a fresh sandbox buyer each run, the same way creem/cli.ts does it
      if (await page.locator('#email').isEditable().catch(() => false)) await page.locator('#email').pressSequentially(o.email || 'gl-test-buyer-' + Date.now().toString(36) + '@example.com', { delay: 18 })
      if (await page.locator('#name').isEditable().catch(() => false)) await page.locator('#name').pressSequentially('Greenlight Test Buyer', { delay: 18 })
      await page.click('button[type=submit]').catch(() => {}); await sleep(600)
    }
    let filled = false
    for (let tries = 0; tries < 40 && !filled; tries++) {
      await sleep(500)
      const f = page.frames().find((fr: any) => /card-form/.test(fr.url())); if (!f) continue
      try { await f.locator('input[name=number]').waitFor({ state: 'visible', timeout: 3000 }); await f.locator('input[name=number]').scrollIntoViewIfNeeded().catch(() => {}); if (formCut != null) { await sleep(250); cuts.push([formCut, now()]); formCut = null; await ticker(); await sleep(500) }
        await f.locator('input[name=number]').pressSequentially((o.card || '4111111111111111').replace(/ /g, ''), { delay: 35, timeout: 3000 }); await f.locator('input[name=expirationDate]').pressSequentially('1230', { delay: 35 }); await f.locator('input[name=cvv]').pressSequentially('123', { delay: 35 }); filled = true } catch { try { await f.fill('input[name=number]', '') } catch {} }
    }
    if (!filled) { await page.screenshot({ path: REVIEW + '/capture-' + 'checkout-nocard.png' }).catch(() => {}); throw new Error('card iframe not found, see ' + REVIEW + '/capture-checkout-nocard.png') }
    const holder = page.locator('input[name=cardHolderName]'); if (await holder.isVisible().catch(() => false)) await holder.pressSequentially('Greenlight Test Buyer', { delay: 15 })
    await sleep(500); marks['pay_click'] = now()
    const start = page.url()
    await page.locator('button[type=submit]', { hasText: /Pay/ }).click({ noWaitAfter: true })
    if (o.cut_wait !== false) cutIn = now() // the processor takes a few seconds: cut from the click to the redirect
    await page.waitForURL((u: URL) => u.toString() !== start && !/creem\.io\/test\/checkout/.test(u.toString()), { timeout: 90000 })
    await page.waitForLoadState('domcontentloaded'); await ticker()
    if (cutIn != null) { await sleep(150); cuts.push([cutIn, now()]); cutIn = null }
  }
  let err: any = null
  try { await run(shot.steps) } catch (e) { err = e; log('FAILED', String(e).slice(0, 300)) }
  recording = false; await sleep(100)
  await cdp.send('Page.stopScreencast').catch(() => {}); await browser.close()
  if (frames.length < 2) throw new Error('no frames recorded for ' + name)
  // drop the cut stretches, shift later frames and marks back
  const shift = (t: number) => t - cuts.filter(([a]) => a < t).reduce((s, [a, b]) => s + (Math.min(b, t) - a), 0) - t0
  const kept = frames.filter((fr) => fr.ts >= t0 && !cuts.some(([a, b]) => fr.ts > a && fr.ts < b))
  let list = '', total = 0
  for (let i = 0; i < kept.length; i++) { const d = i < kept.length - 1 ? Math.max(0.001, shift(kept[i + 1].ts) - shift(kept[i].ts)) : 1 / FPS; list += "file '" + dir + '/' + kept[i].f + "'\nduration " + d.toFixed(5) + '\n'; total += d }
  list += "file '" + dir + '/' + kept.at(-1)!.f + "'\n"
  fs.writeFileSync(dir + '/list.txt', list)
  const out = OUT + '/' + name + '.mp4'
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', dir + '/list.txt', '-vf', 'fps=' + FPS + ',scale=' + (shot.out?.[0] || W * DSF) + ':' + (shot.out?.[1] || H * DSF) + ':flags=lanczos:in_range=pc:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '14', '-t', total.toFixed(3), '-movflags', '+faststart', out], { stdio: 'inherit' })
  if (r.status !== 0) throw new Error('ffmpeg failed')
  const m: any = { shot: name, base: BASE, slug: SLUG, captured_at: new Date().toISOString(), seconds: +total.toFixed(2), frames: kept.length, source_fps: +(kept.length / total).toFixed(1), cuts: cuts.map(([a, b]) => +(b - a).toFixed(2)), failed: err ? String(err).slice(0, 200) : undefined }
  for (const [k, v] of Object.entries(marks)) m[k] = +shift(v).toFixed(3)
  fs.writeFileSync(OUT + '/' + name + '.marks.json', JSON.stringify(m, null, 1))
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', out, '-vf', 'fps=' + Math.max(0.2, 12 / total).toFixed(3) + ',scale=480:-2,tile=6x2', '-frames:v', '1', REVIEW + '/capture-' + name + '.jpg'])
  log('done', JSON.stringify(m))
  fs.rmSync(dir, { recursive: true, force: true })
  return m
}
const which = args[0] === 'all' ? Object.keys(cfg.shots).filter((k) => k !== 'probe') : args.filter((x, i) => !x.startsWith('--') && !(i > 0 && ['--base', '--slug'].includes(args[i - 1])))
if (!args[0] || args[0].startsWith('--')) { console.log('usage: bun demo/capture/capture.ts <shot|all> [--base URL] [--slug SLUG]\nshots: ' + Object.keys(cfg.shots).join(', ')); process.exit(1) }
let bad = 0
for (const w of which) { try { const m = await shoot(w); if (m.failed) bad++ } catch (e) { bad++; log(w, 'ERROR', String(e).slice(0, 300)) } }
process.exit(bad ? 1 : 0)
