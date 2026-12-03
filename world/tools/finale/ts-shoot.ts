// Screenshots and measurements of beat 'world' on the lane's GPU Chrome (Verda, CDP 127.0.0.1:49324; never a Chrome on the box).
//   bun tools/finale/ts-shoot.ts seek <tag> <t,t,...>     frozen-clock frames of the path (dev harness, one page, __glWorldSeek)
//   bun tools/finale/ts-shoot.ts live <tag> [ms,ms,...]   the REAL key path: ?only=finale&beat=pay, key P, the automatic cut; frames at
//                                                         ms after the cut (negative = before), fps per phase, takeover/station times
//   bun tools/finale/ts-shoot.ts idle <tag>               frame counters of the iframe over 3 s on beats ad and orbit (must be 0)
// env: BASE (http://localhost:4784; not 127.0.0.1: other tabs hold that host's 6 connections), OUT (/bulk3/runs/arctichack/review/world/finale), ALL=1 (whole app instead of ?only=finale), TSARGS, QS (extra query, e.g. ts=next)
import puppeteer from 'puppeteer-core'

const [mode = 'seek', tag = 'wl', list = ''] = process.argv.slice(2)
const BASE = process.env.BASE || 'http://localhost:4784'
const OUT = process.env.OUT || '/bulk3/runs/arctichack/review/world/finale'
const TS = (process.env.TSARGS ? '&tsargs=' + process.env.TSARGS : '') + (process.env.QS ? '&' + process.env.QS : '')   // QS=ts=next: the newer build
const browser = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49324', defaultViewport: { width: 1920, height: 1080 }, protocolTimeout: 600000 })
const page = await browser.newPage()
await page.setViewport({ width: 1920, height: 1080 })
const logs: string[] = []
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') logs.push(m.type() + ': ' + m.text().slice(0, 240)) })
page.on('pageerror', (e) => logs.push('pageerror: ' + String(e).slice(0, 300)))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const W = () => page.evaluate(() => JSON.parse(JSON.stringify((window as any).__glWorld || null)))
const shot = (name: string) => page.screenshot({ path: OUT + '/' + tag + '-' + name + '.jpg', type: 'jpeg', quality: 86 })

try {
  if (mode === 'seek') {
    const times = (list || '0,0.5,1,1.5,2,2.5,3.2,4.2,5,5.6,6.3,7,7.8,8.6,9.2,9.7,10,10.2,10.4').split(',').map(Number)
    await page.goto(BASE + '/src/scenes/finale/world/dev.html?auto&glt=' + times[0] + TS, { waitUntil: 'domcontentloaded', timeout: 90000 })
    await page.waitForFunction(() => (window as any).__glWorld?.takeover, { timeout: 70000, polling: 200 })
    for (const t of times) {
      const m0 = await page.evaluate((t: number) => { (window as any).__glWorldSeek(t); return (window as any).__glWorld.mirrored }, t)
      if (t < 10.4) await page.waitForFunction((m0: number) => (window as any).__glWorld.mirrored >= m0 + 4, { timeout: 20000, polling: 50 }, m0).catch(() => logs.push('few frames at ' + t))
      await sleep(350)
      await shot('t' + t.toFixed(2).replace('.', '_'))
    }
    console.log(JSON.stringify({ st: await W(), logs: logs.slice(0, 12) }))
  } else if (mode === 'live') {
    const at = (list || '-100,50,150,300,600,1000,2000,3200,5000,7000,9000,10000,10300,10600,11200,12000,13000,13700,13950,14100').split(',').map(Number)
    // DEV=1: the dev harness instead (dev.html?auto: the film's last 2 s, then the cut, in real time; no key, no other scene)
    const dev = !!process.env.DEV
    await page.goto(dev ? BASE + '/src/scenes/finale/world/dev.html?auto' + TS : BASE + '/?' + (process.env.ALL ? '' : 'only=finale&') + 'beat=' + (process.env.FROM || 'pay') + TS, { waitUntil: 'domcontentloaded', timeout: 90000 })
    // frame meter in the page: rAF timestamps of the top window for the whole run
    const meter = () => page.evaluate(() => { const w = window as any; w.__fr = []; const f = (ts: number) => { w.__fr.push(ts); requestAnimationFrame(f) }; requestAnimationFrame(f) })
    if (dev) await meter()
    else {
      await page.waitForFunction(() => (window as any).__finale?.ready && (window as any).__glWorld?.warm, { timeout: 180000, polling: 200 })
      await sleep(1500)
      await meter()
      if (process.env.KEY !== 'none') await page.keyboard.press((process.env.KEY || 'p') as any)
    }
    const pressed = Date.now()
    // the cut: beat 'world' turns active
    const first = dev ? [] : at.filter((x) => x < 0)
    if (first.length) {
      // frames before the cut: taken when the film is that far from its cut time
      for (const ms of first) {
        await page.waitForFunction((ms: number) => { const f = (window as any).__finale, w = (window as any).__glWorld; return w.active || (f.cutAt && f.t >= f.cutAt + ms / 1000) }, { timeout: 60000, polling: 'raf' }, ms).catch(() => {})
        await shot('live-m' + Math.abs(ms))
      }
    }
    await page.waitForFunction(() => (window as any).__glWorld?.active, { timeout: 90000, polling: 'raf' })
    const cut = await page.evaluate(() => performance.now() - (window as any).__glWorld.t * 1000)
    const shots: unknown[] = []
    for (const ms of at.filter((x) => x >= 0)) {
      await page.waitForFunction((cut: number, ms: number) => performance.now() - cut >= ms, { timeout: 60000, polling: 'raf' }, cut, ms)
      const real = await page.evaluate((cut: number) => Math.round(performance.now() - cut), cut)
      await shot('live-p' + String(ms).padStart(5, '0'))
      shots.push([ms, real, await page.evaluate(() => (window as any).__finale?.beat)])
    }
    await sleep(600)
    const fps = await page.evaluate((cut: number) => {
      const fr: number[] = (window as any).__fr
      const ph: [string, number, number][] = [['hold 0-1', 0, 1000], ['pull 1-4.2', 1000, 4200], ['sweep 4.2-8.6', 4200, 8600], ['dive 8.6-10.4', 8600, 10400], ['subway 10.4-14', 10400, 14000], ['14-23 (native ride only)', 14000, 23000]]
      return ph.map(([n, a, b]) => { const x = fr.filter((t) => t - cut >= a && t - cut < b); let worst = 0; for (let i = 1; i < x.length; i++) worst = Math.max(worst, x[i] - x[i - 1]); return n + ': ' + (x.length / ((b - a) / 1000)).toFixed(1) + ' fps, worst gap ' + worst.toFixed(0) + ' ms' })
    }, cut)
    console.log(JSON.stringify({ pressedToCutMs: Math.round(Date.now() - pressed), shots, fps, st: await W(), beat: await page.evaluate(() => (window as any).__finale?.beat), logs: logs.slice(0, 12) }, null, 1))
  } else if (mode === 'idle') {
    const res: Record<string, unknown> = {}
    for (const beat of ['ad', 'orbit']) {
      await page.goto(BASE + '/?' + (process.env.ALL ? '' : 'only=finale&') + 'beat=' + beat + TS, { waitUntil: 'domcontentloaded', timeout: 90000 })
      await page.waitForFunction(() => (window as any).__glWorld?.warm, { timeout: 180000, polling: 200 })
      await sleep(2500)
      res[beat] = await page.evaluate(async () => {
        const fw = (document.querySelector('iframe[title="Times Square"]') as HTMLIFrameElement).contentWindow as any
        const h = fw.__glHost, r = fw.__game.renderer
        const vids = () => [...fw.document.querySelectorAll('video'), ...(fw.__adsInternals?.atlases || []).map((a: any) => a.video), h.film?.video].filter(Boolean)
        const f0 = h.frames, c0 = r.info?.render?.frame ?? r.info?.frame ?? -1, m0 = (window as any).__glWorld.mirrored
        await new Promise((res) => setTimeout(res, 3000))
        const dock = (document.querySelector('iframe[title="Times Square"]') as HTMLElement).parentElement!
        return { framesIn3s: h.frames - f0, rendererFramesIn3s: (r.info?.render?.frame ?? r.info?.frame ?? -1) - c0, mirroredIn3s: (window as any).__glWorld.mirrored - m0, paused: h.paused, videosPlaying: vids().filter((v: HTMLVideoElement) => !v.paused).length, videos: vids().length, dock: getComputedStyle(dock).visibility + ' op ' + getComputedStyle(dock).opacity, focusInFrame: document.activeElement?.tagName }
      })
      await shot('idle-' + beat)
    }
    console.log(JSON.stringify({ res, st: await W(), logs: logs.slice(0, 12) }, null, 1))
  }
} catch (e) {
  console.log('ERR', String(e), JSON.stringify({ st: await W().catch(() => null), fin: await page.evaluate(() => { const f = (window as any).__finale || {}; return { beat: f.beat, ready: f.ready, fireCalls: f.fireCalls, fireSkip: f.fireSkip, cutAt: f.cutAt, t: f.t } }).catch(() => null), logs: logs.slice(0, 6) }))
  await shot('error').catch(() => {})
} finally { await page.close().catch(() => {}); browser.disconnect() }
