// Usage: node seq.mjs <url> <outPrefix> <key> <steps>  : presses the key, shoots at +300 ms and +1300 ms, for each step
import puppeteer from 'puppeteer-core'
const [url, out, key = 'ArrowRight', steps = '3'] = process.argv.slice(2)
const browser = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49322', defaultViewport: { width: 1920, height: 1080 } })
const page = await browser.newPage()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
try {
  await page.bringToFront()
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await sleep(4000)
  for (let i = 0; i < Number(steps); i++) {
    await page.keyboard.press(key)
    await sleep(300); await page.screenshot({ path: out + '-' + i + 'a.jpg', type: 'jpeg', quality: 80 })
    await sleep(1000); await page.screenshot({ path: out + '-' + i + 'b.jpg', type: 'jpeg', quality: 80 })
  }
  console.log(JSON.stringify(await page.evaluate(() => window.__pipesFps ? window.__pipesFps() : null)))
} finally { await page.close(); browser.disconnect() }
