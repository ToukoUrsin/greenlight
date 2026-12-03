import puppeteer from 'puppeteer-core'
const [url, wait = '6000'] = process.argv.slice(2)
const browser = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49322', defaultViewport: { width: 1920, height: 1080 } })
const page = await browser.newPage()
const logs = []
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text()) })
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message))
page.on('requestfailed', (r) => logs.push('REQFAIL: ' + r.url()))
try {
  await page.bringToFront()
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
  const out = []
  for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, Number(wait) / 3)); out.push(await page.evaluate(() => window.__pipesFps ? window.__pipesFps() : null)) }
  const info = await page.evaluate(() => ({ dpr: devicePixelRatio, canv: [...document.querySelectorAll('canvas')].map(c => c.width + 'x' + c.height), imgs: performance.getEntriesByType('resource').filter(r => /media/.test(r.name)).map(r => Math.round(r.duration)).slice(0, 60), gl: (() => { const c = document.createElement('canvas').getContext('webgl2'); const e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a' })() }))
  console.log(JSON.stringify({ out, info, logs: logs.slice(0, 20) }))
} finally { await page.close(); browser.disconnect() }
