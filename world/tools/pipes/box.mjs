// Usage: node box.mjs <url> <out.jpg> <w> <h> [waitMs] : one shot of the page in a w x h window (the pipes in a strip)
import puppeteer from 'puppeteer-core'
const [url, out, w = '1600', h = '260', wait = '3500'] = process.argv.slice(2)
const browser = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49322', defaultViewport: { width: Number(w), height: Number(h) } })
const page = await browser.newPage()
const logs = []
page.on('pageerror', (e) => logs.push(String(e).slice(0, 300)))
try {
  await page.bringToFront(); await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await new Promise((r) => setTimeout(r, Number(wait)))
  await page.screenshot({ path: out, type: 'jpeg', quality: 85 })
  console.log(JSON.stringify({ nums: await page.evaluate(() => [...document.querySelectorAll('.gl-pipes-st')].map((e) => e.className.replace('gl-pipes-st', '').trim() + ':' + (e.querySelector('.gl-pipes-num')?.textContent ?? '-'))), fps: await page.evaluate(() => (window.__pipesFps ? window.__pipesFps() : null)), logs }))
} finally { await page.close(); browser.disconnect() }
