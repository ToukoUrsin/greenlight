// Screenshots of a reference page on the lane's GPU Chrome: bun tools/finale/ref-shot.ts <url> <tag> [scrolls]
import puppeteer from 'puppeteer-core'
const [url, tag = 'ref', n = '6'] = process.argv.slice(2)
const OUT = '/bulk3/runs/arctichack/review/world/finale/'
const b = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49324', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
try {
  await p.setViewport({ width: 1920, height: 1080 })
  await p.goto(url, { waitUntil: 'networkidle2', timeout: 45000 }).catch((e) => console.log('goto', String(e).slice(0, 120)))
  await new Promise((r) => setTimeout(r, 2500))
  const h = await p.evaluate(() => document.documentElement.scrollHeight)
  console.log('height', h)
  for (let i = 0; i < Number(n); i++) {
    await p.evaluate((y) => window.scrollTo({ top: y }), Math.round((h - 1080) * i / Math.max(1, Number(n) - 1)))
    await new Promise((r) => setTimeout(r, 1400))
    await p.screenshot({ path: (OUT + tag + '-' + i + '.jpg') as any, type: 'jpeg', quality: 80 })
  }
  console.log(await p.evaluate(() => document.body.innerText.slice(0, 1500)))
} finally { await p.close().catch(() => {}); await b.disconnect() }
