// Walk the dossier beats by the real key path, measure fps per beat, take motion frames.
// Usage: cd world && nice -n 10 bun tools/dossier/walk.ts <tag> [port=4782] [frames ms list, default 500,1500,4000,9000] ; env KEYS=b for Boston, FROM=pins (shared shell) or find
import puppeteer from 'puppeteer-core'
const [tag = 'walk', port = '4782', fr = '500,1500,4000,9000'] = process.argv.slice(2)
const OUT = '/bulk3/runs/arctichack/review/world/dossier/'
const shared = port === '4780'
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:49322', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
await p.setViewport({ width: 1920, height: 1080 })
const errs: string[] = []
p.on('pageerror', (e) => errs.push(String(e)))
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
const cdp = await p.createCDPSession(); await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {}); await cdp.send('Page.setWebLifecycleState', { state: 'active' }).catch(() => {})
const start = process.env.FROM || (shared ? 'pins' : 'find')
await p.goto('http://127.0.0.1:' + port + '/?' + (shared ? '' : 'only=dossier&') + 'beat=' + start, { waitUntil: 'domcontentloaded', timeout: 60000 })
await p.waitForFunction(() => (window as any).world?.ready, { timeout: 40000 }).catch(() => console.log('world not ready'))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
await sleep(Number(process.env.SETTLE || 5000))
for (const k of (process.env.KEYS || '').split('').filter(Boolean)) { await p.keyboard.press(k as any); await sleep(4000) }
const fps = (ms = 3000) => p.evaluate((ms) => new Promise<number>((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(Math.round(n / (ms / 1000))) }; requestAnimationFrame(f) }), ms)
const beat = () => p.evaluate(() => new URL(location.href).searchParams.get('beat'))
const frames = fr.split(',').map(Number)
const res: Record<string, any> = {}
const want = (process.env.BEATS || 'find,open,timemachine,people,price').split(',')
res[start] = { fps: await fps() }
if (want.includes(start)) await p.screenshot({ path: OUT + tag + '-' + start + '-start.jpg', type: 'jpeg', quality: 88 })
let cur = start
for (let guard = 0; guard < 12; guard++) {
  if (cur === want[want.length - 1]) break
  await p.keyboard.press('ArrowRight'); const t0 = Date.now()
  cur = (await beat()) || cur
  if (!want.includes(cur)) { await sleep(1500); continue }
  const fp = fps(3000)
  for (const ms of frames) { await sleep(Math.max(0, ms - (Date.now() - t0))); await p.screenshot({ path: OUT + tag + '-' + cur + '-' + ms + '.jpg', type: 'jpeg', quality: 88 }) }
  res[cur] = { fps_entry: await fp, fps_settled: await fps(2000) }
}
// re-enter a beat from its right-hand neighbour: the camera stays where it is, so the fps is the overlay's own cost
if (process.env.BACK) {
  for (let g = 0; g < 6 && cur !== process.env.BACK; g++) { await p.keyboard.press('ArrowLeft'); await sleep(900); cur = (await beat()) || cur }
  await p.keyboard.press('ArrowRight'); await sleep(2500); await p.keyboard.press('ArrowLeft')
  const fp = fps(3000); await sleep(1200); await p.screenshot({ path: OUT + tag + '-' + cur + '-back1200.jpg', type: 'jpeg', quality: 88 })
  res[cur + '_static_camera'] = { fps_entry: await fp, fps_settled: await fps(2000) }
  await sleep(4500); await p.screenshot({ path: OUT + tag + '-' + cur + '-back9000.jpg', type: 'jpeg', quality: 88 })
}
console.log(JSON.stringify(res))
if (errs.length) console.log('ERRORS:\n' + [...new Set(errs)].slice(0, 12).join('\n'))
await p.close(); b.disconnect()
