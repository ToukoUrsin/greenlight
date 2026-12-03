// The shell's loading gate seen from the finale: bun tools/finale/gate-check.ts [url]  (GPU Chrome only). Prints window.__glReady and the
// finale's own preload times every 5 s until the gate is ready (or 95 s), then closes the page.
import puppeteer from 'puppeteer-core'
const url = process.argv[2] || 'http://localhost:4780/'
const b = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49324', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
try {
  await p.bringToFront()
  p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 240)))
  const t0 = Date.now()
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
  for (let i = 0; i < 19; i++) {
    await new Promise((r) => setTimeout(r, 5000))
    const s: any = await p.evaluate(() => ({ gate: (window as any).__glReady, fin: (window as any).__finale?.preload, pre: (window as any).__finale?.preloaded })).catch((e) => ({ err: String(e) }))
    console.log(Math.round((Date.now() - t0) / 1000) + ' s', JSON.stringify(s))
    if (s?.gate?.ready || (!s?.gate && s?.pre)) break
  }
} finally { await p.close().catch(() => {}); await b.disconnect() }
