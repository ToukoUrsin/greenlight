// One screenshot of a URL on the GPU browser. Usage: bun tools/dossier/shot.ts <url> <out.jpg> [wait ms=4000]
import puppeteer from 'puppeteer-core'
const [url, out, wait = '4000'] = process.argv.slice(2)
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:49322', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
await p.setViewport({ width: 1920, height: 1080 })
const errs: string[] = []
p.on('pageerror', (e) => errs.push(String(e)))
await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
await new Promise((r) => setTimeout(r, Number(wait)))
await p.screenshot({ path: out, type: 'jpeg', quality: 88 })
if (errs.length) console.log('ERRORS:\n' + [...new Set(errs)].slice(0, 8).join('\n'))
await p.close(); b.disconnect()
