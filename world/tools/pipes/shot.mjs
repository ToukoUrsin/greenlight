// Usage: node shot.mjs <url> <outPrefix> [frames=3] [gapMs=700] [keys,comma] [waitMs=2500]
import puppeteer from 'puppeteer-core'
const [url, out, frames = '3', gap = '700', keys = '', wait = '2500'] = process.argv.slice(2)
const browser = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49322', defaultViewport: { width: 1920, height: 1080 } })
const page = await browser.newPage()
const logs = []
page.on('console', (m) => logs.push(m.type() + ': ' + m.text()))
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message))
try {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await new Promise((r) => setTimeout(r, Number(wait)))
  for (const k of keys.split(',').filter(Boolean)) { await page.keyboard.press(k); await new Promise((r) => setTimeout(r, 1300)) }
  for (let i = 0; i < Number(frames); i++) {
    await page.screenshot({ path: out + '-' + i + '.jpg', type: 'jpeg', quality: 82 })
    await new Promise((r) => setTimeout(r, Number(gap)))
  }
  const fps = await page.evaluate(() => (window).__pipesFps ? (window).__pipesFps() : null).catch(() => null)
  console.log(JSON.stringify({ fps, logs: logs.slice(0, 30) }))
} finally { await page.close(); browser.disconnect() }
