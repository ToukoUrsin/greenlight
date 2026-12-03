// Walk the six studio beats by ArrowRight on ONE page (the real key path) in the lane's GPU Chrome (CDP 49323), shoot each beat
// at several times after the key and measure fps per beat. Usage: bun tools/studio/walk.ts [--url base] [--tag x] [--times 0.9,2.5,6] [--from beatBefore]
import puppeteer from 'puppeteer-core'
const args = process.argv.slice(2)
const opt = (k: string, d?: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d }
const base = opt('--url', 'http://127.0.0.1:4783/?only=studio')!, tag = opt('--tag', 'w')!
const times = opt('--times', '0.9,2.5,6')!.split(',').map(Number)
const only = opt('--beats')?.split(',')
const out = '/bulk3/runs/arctichack/review/world/studio/'
const IDS = ['studio', 'lines', 'blender', 'finetune', 'paper', 'revision']
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:49323', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
// other pages share this browser: keep this one treated as focused and visible so requestAnimationFrame keeps running
const cdp = await p.createCDPSession(); await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
const logs: string[] = []
p.on('console', (m) => { if (m.type() === 'error') logs.push('error: ' + m.text()) }); p.on('pageerror', (e) => logs.push('pageerror: ' + e.message))
p.on('requestfailed', (r) => !/googleapis|cesium|tile\.|favicon/.test(r.url()) && logs.push('failed: ' + r.url().replace(/^https?:\/\/[^/]+/, '') + ' ' + (r.failure()?.errorText ?? '')))
p.on('response', (r) => { if (r.status() >= 400 && !/favicon|googleapis/.test(r.url())) logs.push(r.status() + ': ' + r.url().replace(/^https?:\/\/[^/]+/, '')) })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
try {
  const start = opt('--from')
  await p.goto(base + (start ? '&beat=' + start : ''), { waitUntil: 'networkidle2', timeout: 60000 }).catch((e) => logs.push('goto ' + e))
  await sleep(3000)
  await p.evaluate(() => { (window as any).__f = 0; const f = () => { (window as any).__f++; requestAnimationFrame(f) }; requestAnimationFrame(f) })
  const fps: Record<string, number> = {}
  const first = start ? IDS.indexOf(start) + 1 : 0
  for (let i = Math.max(0, first); i < IDS.length; i++) {
    const id = IDS[i]
    if (i > 0 || start) await p.keyboard.press('ArrowRight')
    if (only && !only.includes(id)) { await sleep(300); continue }
    const t0 = Date.now(); const f0 = await p.evaluate(() => (window as any).__f)
    for (const t of times) {
      await sleep(Math.max(0, t * 1000 - (Date.now() - t0)))
      await p.screenshot({ path: out + id + '-' + tag + '-' + t + '.jpg', type: 'jpeg', quality: 86 })
    }
    // fps over a clean second with no screenshot in it
    await p.bringToFront(); await sleep(300)
    const fa = await p.evaluate(() => (window as any).__f); const ta = Date.now(); await sleep(2000)
    const fb = await p.evaluate(() => (window as any).__f); fps[id] = Math.round((fb - fa) / ((Date.now() - ta) / 1000))
    void f0
  }
  console.log(JSON.stringify({ fps, logs: [...new Set(logs)].slice(0, 40) }, null, 1))
} finally { await p.close().catch(() => {}); b.disconnect() }
