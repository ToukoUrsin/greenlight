// Opens a beat on the GPU Chrome (CDP 127.0.0.1:49321) and prints the world state every second. bun tools/city/probe.ts <beat> [seconds] [query]
import puppeteer from 'puppeteer-core'
const [beat = 'sauna', secs = '10', q = ''] = process.argv.slice(2)
const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:49321', defaultViewport: { width: 1920, height: 1080 } })
const page = await browser.newPage()
page.on('pageerror', (e) => console.log('pageerror:', String(e).slice(0, 400)))
page.on('console', (m) => { const t = m.text(); if (/error|fail/i.test(t)) console.log('console:', t.slice(0, 300)) })
await page.goto('http://127.0.0.1:4781/?only=city&beat=' + beat + (q ? '&' + q : ''), { waitUntil: 'domcontentloaded' })
for (let i = 0; i < Number(secs); i++) {
  await new Promise((r) => setTimeout(r, 1000))
  console.log(JSON.stringify(await page.evaluate(() => {
    const S = (window as any).__city; const w = S?.world; if (!w) return null
    return { loaded: w.tilesLoaded, pend: w.pending(), alt: Math.round(w.altitude()), flying: w.flying, pose: w.pose, failed: w.tilesFailed }
  }).catch((e) => String(e))))
}
await page.close()
browser.disconnect()
