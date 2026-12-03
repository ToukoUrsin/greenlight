// Screenshots and fps of beat people, entered by the real key path (ArrowRight from timemachine).
// Usage: bun world/tools/dossier/people-shot.ts [tag] [waits...]      env FROM=timemachine|price, CITY=new-york|boston|helsinki|all (default new-york), FPS=1 (no screenshots: frames per second over the beat)
// The slug comes from public/data/show.json; the city is forced by answering show.json with show.city changed (no key needed for Helsinki).
import puppeteer from 'puppeteer-core'
const [tag = 'r1', ...w] = process.argv.slice(2)
const waits = (w.length ? w : ['3000', '6500', '13000']).map(Number)
const OUT = '/bulk3/runs/arctichack/review/world/dossier/'
const BASE = process.env.BASE || 'http://127.0.0.1:4782'
const show0 = await (await fetch(BASE + '/data/show.json')).json()
const want = process.env.CITY || 'new-york'
// the beat before (timemachine, ArrowRight: the path on stage) or the beat after (FROM=price, ArrowLeft)
const FROM = process.env.FROM || 'timemachine'
const cities = want === 'all' ? Object.keys(show0.biz) : [want]
// the lane's GPU browser on a Verda machine (never launch Chrome on the box, never close this browser)
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:49322', defaultViewport: { width: 1920, height: 1080 } })
const bs = await b.target().createCDPSession()
for (const city of cities) {
  const slug = show0.biz[city]
  // its own window: another agent bringing its tab to the front then cannot pause this page's frames, timers and animations
  const mark = 'about:blank#pp-' + Math.random().toString(36).slice(2)
  await bs.send('Target.createTarget', { url: mark, newWindow: true })
  const p = (await (await b.waitForTarget((t) => t.url() === mark, { timeout: 15000 })).page())!
  try {
    await p.setViewport({ width: 1920, height: 1080 })
    const errs: string[] = []
    p.on('pageerror', (e) => errs.push(String(e)))
    p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
    await p.setRequestInterception(true)
    p.on('request', (rq) => {
      if (rq.url().includes('/data/show.json')) return rq.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...show0, city }) })
      rq.continue()
    })
    await p.bringToFront()
    const cdp = await p.createCDPSession()
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
    await cdp.send('Page.setWebLifecycleState', { state: 'active' }).catch(() => {})
    await p.goto(BASE + '/?only=dossier&beat=' + FROM, { waitUntil: 'domcontentloaded', timeout: 90000 })
    await p.waitForSelector('.dz-canvas', { timeout: 45000 }).catch(() => console.log('no dz-canvas'))
    await p.waitForFunction(() => (window as any).world?.ready, { timeout: Number(process.env.WORLDWAIT || 25000) }).catch(() => console.log('world not ready'))
    await new Promise((r) => setTimeout(r, Number(process.env.SETTLE || 3500))); await p.evaluate(() => document.fonts.ready)
    // frames per second per second of the beat, and the longest frame, counted in the page from the key press on
    await p.evaluate(() => {
      const W = window as any; W.__pf = { secs: [] as number[], worst: 0, first: -1 }
      addEventListener('keydown', () => {
        const t0 = performance.now(); let last = t0
        const f = (now: number) => {
          const s = Math.floor((now - t0) / 1000); W.__pf.secs[s] = (W.__pf.secs[s] || 0) + 1
          if (now - last > W.__pf.worst && now - t0 > 50) W.__pf.worst = Math.round(now - last)
          if (W.__pf.first < 0 && document.querySelector('.pp-left')) W.__pf.first = Math.round(now - t0)
          last = now; if (now - t0 < 15000) requestAnimationFrame(f)
        }
        requestAnimationFrame(f)
      }, { once: true })
    })
    // the page before the beat (the beat before it, standing): what the rest of the screen costs without this beat
    let pre = ''
    if (process.env.FPS === '1') {
      await cdp.send('Performance.enable')
      const g = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m: any) => [m.name, m.value]))
      const a = await g(); await new Promise((r) => setTimeout(r, 3000)); const z = await g()
      pre = 'before the beat, per second: layouts ' + ((z.LayoutCount - a.LayoutCount) / 3).toFixed(0) + ' style recalcs ' + ((z.RecalcStyleCount - a.RecalcStyleCount) / 3).toFixed(0) + ' script ms ' + (((z.ScriptDuration - a.ScriptDuration) * 1000) / 3).toFixed(0)
    }
    await p.keyboard.press(FROM === 'price' ? 'ArrowLeft' : 'ArrowRight')
    const t0 = Date.now()
    if (process.env.FPS === '1') {
      // main-thread cost of the beat (CDP Performance metrics, whole page: the city's own frame work is in both numbers): the 10 s of the beat against the 4 s after it, when the beat stands still
      await cdp.send('Performance.enable')
      const met = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m: any) => [m.name, m.value]))
      const m0 = await met()
      await new Promise((r) => setTimeout(r, 10000 - (Date.now() - t0)))
      const m1 = await met()
      await new Promise((r) => setTimeout(r, 14000 - (Date.now() - t0)))
      const m2 = await met()
      const pf = await p.evaluate(() => (window as any).__pf)
      const secs = pf.secs.slice(0, 10), idle = pf.secs.slice(10, 14)
      const avg = (a: number[]) => (a.reduce((x, c) => x + c, 0) / a.length).toFixed(1)
      const per = (a: any, b: any, k: string, s: number) => (((b[k] - a[k]) * 1000) / s).toFixed(0)
      console.log(slug, 'fps per second of the beat', JSON.stringify(secs), 'avg', avg(secs), 'min', Math.min(...secs), '| standing still after it', JSON.stringify(idle), 'avg', avg(idle), '| longest frame ms', pf.worst, 'first frame of the board ms', pf.first, 'world', await p.evaluate(() => !!(window as any).world?.ready))
      console.log(slug, 'main thread ms per second, beat / still: script', per(m0, m1, 'ScriptDuration', 10), '/', per(m1, m2, 'ScriptDuration', 4), 'style', per(m0, m1, 'RecalcStyleDuration', 10), '/', per(m1, m2, 'RecalcStyleDuration', 4), 'layout', per(m0, m1, 'LayoutDuration', 10), '/', per(m1, m2, 'LayoutDuration', 4), 'layouts in the 10 s of the beat', m1.LayoutCount - m0.LayoutCount, 'style recalcs', m1.RecalcStyleCount - m0.RecalcStyleCount, '| in the 4 s still: layouts', m2.LayoutCount - m1.LayoutCount, 'style recalcs', m2.RecalcStyleCount - m1.RecalcStyleCount, '|', pre)
    } else {
      for (const ms of waits) { await new Promise((r) => setTimeout(r, Math.max(0, ms - (Date.now() - t0)))); const f = OUT + 'people-' + tag + '-' + slug + '-' + ms + '.png'; await p.screenshot({ path: f }); console.log(f) }
      // extent of the tilted plane on screen (nothing may leave the sheet x 660..1888, y 32..1048)
      console.log(slug, 'on-screen boxes', JSON.stringify(await p.evaluate(() => Object.fromEntries(['.pp-plane', '.pp-phone', '.pp-bubble', '.pp-film', '.pp-not', '.pp-card.pick', '.pp-chip.pick', '.pp-dock', '.pp-link', '.pp-nums', '.pp-h'].map((q) => { const e = document.querySelector(q); if (!e) return [q, null]; const r = e.getBoundingClientRect(); return [q, [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]] })))))
      console.log(slug, 'first frame of the board ms', await p.evaluate(() => (window as any).__pf.first), 'beat', await p.evaluate(() => new URL(location.href).searchParams.get('beat')))
      if (process.env.LEAVE === '1') {
        // leaving: the board must fade with its content (not vanish), and coming back must start from the top
        // sampled in the page per frame from the key press: opacity of the beat and of the tilted plane while it fades (a screenshot's own timing is too loose to tell a fade from a cut)
        await p.evaluate(() => {
          const W = window as any; W.__lv = [] as (number | string)[][]
          addEventListener('keydown', () => {
            const t0 = performance.now()
            const f = (now: number) => {
              const pl = document.querySelector('.pp-plane'), beat = pl?.closest('.dz-beat')
              W.__lv.push([Math.round(now - t0), beat ? Number(getComputedStyle(beat).opacity).toFixed(2) : 'gone', pl ? Number(getComputedStyle(pl).opacity).toFixed(2) : 'gone', pl ? document.querySelectorAll('.pp-bubble, .pp-film, .pp-card.pick').length : 0])
              if (now - t0 < 600) requestAnimationFrame(f)
            }
            requestAnimationFrame(f)
          }, { once: true })
        })
        await p.keyboard.press('ArrowRight'); await new Promise((r) => setTimeout(r, 120)); await p.screenshot({ path: OUT + 'people-' + tag + '-' + slug + '-leave.png' })
        await new Promise((r) => setTimeout(r, 600)); console.log(slug, 'leaving, per frame [ms, beat opacity, plane opacity, raised things]', JSON.stringify(((await p.evaluate(() => (window as any).__lv)) as any[]).filter((_, i) => i % 3 === 0)))
        await new Promise((r) => setTimeout(r, 300)); console.log(slug, 'after leaving: board nodes', await p.evaluate(() => document.querySelectorAll('.pp-left, .pp-phone-w').length))
        await p.keyboard.press('ArrowLeft'); await new Promise((r) => setTimeout(r, 1300)); await p.screenshot({ path: OUT + 'people-' + tag + '-' + slug + '-back.png' })
      }
    }
    if (errs.length) console.log(slug, 'ERRORS:\n' + errs.slice(0, 6).join('\n'))
  } finally { await p.close().catch(() => {}) }
}
await b.disconnect()
