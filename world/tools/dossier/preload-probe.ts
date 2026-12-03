// How long the preload takes on a fresh page (cache off), and what it covered. Usage: bun tools/dossier/preload-probe.ts [port=4782] [query, default only=dossier; pass "" for the whole show with the gate]
import puppeteer from 'puppeteer-core'
const port = process.argv[2] || '4782', q = process.argv[3] ?? 'only=dossier'
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:49322', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
const errs: string[] = []
p.on('pageerror', (e) => errs.push(String(e)))
try {
  await p.setCacheEnabled(false)
  await p.goto('http://127.0.0.1:' + port + '/' + (q ? '?' + q : ''), { waitUntil: 'domcontentloaded', timeout: 60000 })
  let out: any = null, ready: any = null
  for (let i = 0; i < 180; i++) {
    await new Promise((r) => setTimeout(r, 500))
    out = await p.evaluate(() => (window as any).__dossierPreload || null)
    ready = await p.evaluate(() => (window as any).__glReady || null)
    if (out && (q || ready?.ready)) break
  }
  console.log(JSON.stringify({ dossier: out, gate: ready }))
  if (errs.length) console.log('ERRORS:\n' + [...new Set(errs)].slice(0, 8).join('\n'))
} finally { await p.close(); b.disconnect() }
