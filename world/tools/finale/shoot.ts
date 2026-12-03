// Screenshots of the finale beats at 1920x1080: bun world/tools/finale/shoot.ts <tag> <beat> [steps]
// steps: comma list of  wait:<ms> | key:<Key> | shot:<name>   e.g. "wait:1500,shot:a,key:p,wait:1200,shot:b"
import puppeteer from 'puppeteer-core'
const [tag = 't', beat = 'ad', steps = 'wait:2500,shot:0', url0] = process.argv.slice(2)
const URL0 = url0 || process.env.FIN_URL || 'http://127.0.0.1:4784/'
const OUT = '/bulk3/runs/arctichack/review/world/finale/'
// the lane's GPU Chrome on Verda (CDP tunnelled to the box); never launch Chrome on the box
const b = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49324', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
await p.setViewport({ width: 1920, height: 1080 })
p.on('console', (m) => { const t = m.text(); if (/error|warn|finale/i.test(t)) console.log('[page]', t.slice(0, 300)) })
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
const only = process.env.FIN_ALL ? '' : 'only=finale&'
await p.goto(URL0 + '?' + only + 'beat=' + beat, { waitUntil: 'domcontentloaded', timeout: 60000 })
const t0 = Date.now()
while (Date.now() - t0 < 60000) { const r = await p.evaluate(() => (window as any).__finale?.ready).catch(() => false); if (r) break; await new Promise((r) => setTimeout(r, 300)) }
for (const s of steps.split(',')) {
  const [k, v] = s.split(':')
  if (k === 'wait') await new Promise((r) => setTimeout(r, Number(v)))
  else if (k === 'key') await p.keyboard.press(v as any)
  else if (k === 'still') { await p.evaluate((ms) => (window as any).__finale.still(ms), Number(v)); await new Promise((r) => setTimeout(r, 1500)) }
  else if (k === 'shot') { const f = OUT + tag + '-' + beat + '-' + v + '.png'; await p.screenshot({ path: f as any }); console.log(f, JSON.stringify(await p.evaluate(() => { const f = (window as any).__finale || {}; return { mounts: f.mounts, fireCalls: f.fireCalls, fireSkip: f.fireSkip, sweepAt: f.sweepAt, beat: f.beat, t: f.t, stage: f.stage, paid: f.paid, live: f.live, resolved: f.resolved } }))) }
}
await p.close(); await b.disconnect()
