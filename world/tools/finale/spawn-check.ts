// Where does the player stand when the world beat opens? bun tools/finale/spawn-check.ts <tag> [url]   (GPU Chrome only)
// MID=1: open the beat WHILE the hidden warm-up ride is running (a slow laptop, a gate that gave up): load on 'pay', wait for the
// shim's warming flag, 1.5 s later PageDown. Shots at +3.4, +5, +8, +14 s with the player's position and his subway state.
import puppeteer from 'puppeteer-core'
const MID = !!process.env.MID
const [tag = 'sp', url = 'http://localhost:4784/?only=finale&beat=' + (MID ? 'pay' : 'world')] = process.argv.slice(2)
const OUT = '/bulk3/runs/arctichack/review/world/finale/'
const b = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49324', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
try {
  await p.bringToFront()
  p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 240)))
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
  const st = () => p.evaluate(() => { const w = (window as any).__glWorld || {}; let pl: any = null, where: any = null, warming: any = null, spawn: any = null; try { const fr = [...document.querySelectorAll('iframe')].find((f) => /\/ts/.test(f.src)); const cw = fr?.contentWindow as any; const pos = cw?.__game?.player?.position; if (pos) pl = [pos.x, pos.y, pos.z].map((n: number) => +n.toFixed(2)); where = cw?.__subway?.state?.().where; warming = !!cw?.__glHost?.warming; spawn = cw?.__glHost?.spawn } catch (e) { pl = String(e).slice(0, 60) } return { vis: document.visibilityState, beat: (window as any).__finale?.beat, active: w.active, ready: w.ready, warm: w.warm, playing: w.playing, build: w.build, player: pl, where, warming, spawn } })
  if (MID) {
    await p.keyboard.press('Shift')
    let seen = false
    for (let i = 0; i < 600; i++) { const s = await st(); if (s.warming) { seen = true; break } await sleep(100) }
    console.log('warming seen', seen); await sleep(1500); console.log('mid', JSON.stringify(await st()))
    await p.keyboard.press('PageDown')
  } else {
    for (let i = 0; i < 240; i++) { const s = await st(); if (s.ready) break; await sleep(250) }
    await p.keyboard.press('Shift')
  }
  for (const [n, ms] of [['a', 3400], ['b', 1600], ['c', 3000], ['d', 6000]] as const) { await sleep(ms); await p.screenshot({ path: (OUT + tag + '-' + n + '.jpg') as any, type: 'jpeg', quality: 80 }); console.log(n, JSON.stringify(await st())) }
} finally { await p.close().catch(() => {}); await b.disconnect() }
