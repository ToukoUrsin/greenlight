// What the finale's preload() covers and how long each part takes, and the film on a screen that is not 16:9.
// bun tools/finale/pre-check.ts <tag> [url] [width] [height]   (GPU Chrome only; shots in RUNS/review/world/finale/)
import puppeteer from 'puppeteer-core'
const [tag = 'pre', url = 'http://localhost:4784/?only=finale&beat=ad', w = '1728', h = '1080'] = process.argv.slice(2)
const OUT = '/bulk3/runs/arctichack/review/world/finale/'
const b = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49324', defaultViewport: { width: Number(w), height: Number(h) } })
const p = await b.newPage()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
try {
  await p.setViewport({ width: Number(w), height: Number(h) })
  await p.bringToFront()
  p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
  const t0 = Date.now()
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
  for (let i = 0; i < 400; i++) { if (await p.evaluate(() => (window as any).__finale?.preloaded).catch(() => false)) break; await sleep(250) }
  console.log('preloaded after', Date.now() - t0, 'ms', JSON.stringify(await p.evaluate(() => ({ preload: (window as any).__finale?.preload, gate: (window as any).__glReady, video: [...document.querySelectorAll('.fin-film video')].map((v: any) => ({ rs: v.readyState, buffered: v.buffered.length ? +v.buffered.end(v.buffered.length - 1).toFixed(1) : 0, dur: +v.duration.toFixed(1), box: (({ x, y, width, height }) => [x, y, width, height].map(Math.round))(v.getBoundingClientRect()) })) }))))
  await p.keyboard.press('Shift'); await sleep(2500)
  await p.screenshot({ path: (OUT + tag + '-ad.jpg') as any, type: 'jpeg', quality: 82 })
  await p.keyboard.press('p'); await sleep(4400)
  await p.screenshot({ path: (OUT + tag + '-paid.jpg') as any, type: 'jpeg', quality: 82 })
  console.log(JSON.stringify(await p.evaluate(() => { const f = (window as any).__finale; return { beat: f.beat, stage: f.stage, mounts: f.mounts } })))
} finally { await p.close().catch(() => {}); await b.disconnect() }
