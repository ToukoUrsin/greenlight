// Screenshots of lane city beats at 1920x1080 on the GPU Chrome on Verda (CDP tunnelled to 127.0.0.1:49321). NEVER launch Chrome on the box.
// bun tools/city/shot.ts [beat ...] [--wait=8] [--frames=1] [--every=1000] [--url=http://127.0.0.1:4781] [--only=city] [--q=extra=query] [--tag=x]
// --frames=N takes N shots --every ms apart (motion check). If the browser is gone:
//   ssh -i ~/.ssh/verda_render_20260922 -o BatchMode=yes root@x.x.x.x 'glchrome.sh start 9321'
import puppeteer from 'puppeteer-core'
const args = process.argv.slice(2)
const opt = (k: string, d: string) => (args.find((a) => a.startsWith('--' + k + '='))?.split('=').slice(1).join('=') ?? d)
const beats = args.filter((a) => !a.startsWith('--'))
const base = opt('url', 'http://127.0.0.1:4781')
const wait = Number(opt('wait', '8'))
const frames = Number(opt('frames', '1'))
const every = Number(opt('every', '1000'))
const only = opt('only', 'city')
const out = opt('out', '/bulk3/runs/arctichack/review/world/city')
const extra = opt('q', '')
const keys = opt('keys', '') // e.g. keys=ArrowRight@3000 : press after ms
const browser = await puppeteer.connect({ browserURL: opt('cdp', 'http://127.0.0.1:49321'), defaultViewport: { width: 1920, height: 1080 } })
try {
  for (const beat of beats.length ? beats : ['sauna']) {
    const page = await browser.newPage()
    await page.setViewport({ width: 1920, height: 1080 })
    page.on('console', (m) => { const t = m.text(); if (/error|warn|fail/i.test(t)) console.log('  console:', t.slice(0, 200)) })
    page.on('pageerror', (e) => console.log('  pageerror:', String(e).slice(0, 300)))
    const url = base + '/?' + (only ? 'only=' + only + '&' : '') + 'beat=' + beat + (extra ? '&' + extra : '')
    const t0 = Date.now()
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    if (keys) for (const k of keys.split(',')) { const [key, at] = k.split('@'); setTimeout(() => { void page.keyboard.press(key as never).catch(() => {}) }, Number(at || 0)) }
    await new Promise((r) => setTimeout(r, wait * 1000))
    for (let f = 0; f < frames; f++) {
      const s = await page.evaluate(() => { const c = (window as any).__city; const w = c?.world; return w ? { loaded: w.tilesLoaded, pending: w.pending(), failed: w.tilesFailed, flying: w.flying, alt: Math.round(w.altitude()) } : null }).catch(() => null)
      const file = out + '/' + beat + (opt('tag', '') ? '-' + opt('tag', '') : '') + (frames > 1 ? '-f' + f : '') + '.png'
      await page.screenshot({ path: file as `${string}.png` })
      console.log(beat, ((Date.now() - t0) / 1000).toFixed(1) + 's', JSON.stringify(s), file)
      if (f < frames - 1) await new Promise((r) => setTimeout(r, every))
    }
    await page.close()
  }
} finally { browser.disconnect() }
