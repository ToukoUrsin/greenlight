// Walks beats by the real keys on the GPU Chrome (CDP 49321, never launch) and logs fps, world state and a shot per step.
// bun tools/city/walk.ts --url=http://127.0.0.1:4780/?beat=pins --steps=wait:9000,key:ArrowRight,wait:900,shot:find-a,wait:4000,shot:find --tag=x
import puppeteer from 'puppeteer-core'
const args = process.argv.slice(2)
const opt = (k: string, d: string) => (args.find((a) => a.startsWith('--' + k + '='))?.split('=').slice(1).join('=') ?? d)
const out = opt('out', '/bulk3/runs/arctichack/review/world/city')
const tag = opt('tag', 'walk')
const browser = await puppeteer.connect({ browserURL: opt('cdp', 'http://127.0.0.1:49321'), defaultViewport: { width: 1920, height: 1080 } })
const page = await browser.newPage()
try {
  await page.setViewport({ width: Number(opt('w', '1920')), height: Number(opt('h', '1080')), deviceScaleFactor: Number(opt('dsf', '1')) })
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || /\[city\]/.test(t)) console.log('  console:', t.slice(0, 400)) })
  page.on('pageerror', (e) => console.log('  pageerror:', String(e).slice(0, 600)))
  const t0 = Date.now()
  await page.goto(opt('url', 'http://127.0.0.1:4781/?only=city&beat=sauna'), { waitUntil: 'domcontentloaded' })
  const state = () => page.evaluate(() => new Promise((res) => {
    let n = 0; const t = performance.now()
    const f = () => { n++; if (performance.now() - t > 1000) {
      const c = (window as any).__city; const w = c?.world
      res({ fps: n, beat: new URLSearchParams(location.search).get('beat'), biz: c?.biz?.length, run: w?.running, loaded: w?.tilesLoaded, pending: w?.pending?.(), failed: w?.tilesFailed, flying: w?.flying, alt: w ? Math.round(w.altitude()) : null, pose: w ? Object.fromEntries(Object.entries(w.pose).map(([k, v]) => [k, Math.round((v as number) * 1000) / 1000])) : null, perf: w?.perf ? w.perf() : undefined, pr: w?.renderer?.getPixelRatio?.() })
    } else requestAnimationFrame(f) }
    requestAnimationFrame(f)
  })).catch((e) => ({ err: String(e) }))
  const stepList = opt('steps', 'wait:8000,shot:a')
  for (const s of stepList.split(stepList.includes(';;') ? ';;' : ',')) {
    const k = s.split(':')[0], v = s.slice(k.length + 1)
    if (k === 'wait') await new Promise((r) => setTimeout(r, Number(v)))
    else if (k === 'key') await page.keyboard.press(v as never)
    else if (k === 'state') await page.bringToFront(), console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', v ?? '', JSON.stringify(await state()))
    else if (k === 'shot') { await page.bringToFront(); const file = out + '/' + tag + '-' + v + '.jpg'; await page.screenshot({ path: file as `${string}.jpg`, type: 'jpeg', quality: 82 }); console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', 'shot', file) }
    else if (k === 'idle') { const t = Date.now(); while (Date.now() - t < Number(v)) { await page.bringToFront(); const p = await page.evaluate(() => { const w = (window as any).__city?.world; return w ? (w.tilesLoaded > 8 && w.pending() === 0 && !w.warming && !w.flying) : false }).catch(() => false); if (p) break; await new Promise((r) => setTimeout(r, 500)) } console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', 'idle after', ((Date.now() - t) / 1000).toFixed(1) + 's') }
    else if (k === 'eval') console.log(JSON.stringify(await page.evaluate(v).catch((e) => String(e))))
  }
} finally { await page.close().catch(() => {}); browser.disconnect() }
