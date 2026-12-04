// The ending by real keys on any build: bun tools/finale/walk.ts <tag> [url]   (GPU Chrome only; shots in RUNS/review/world/finale/)
// Waits for the shell's gate (or the finale's own preload), steps to 'ad', plays the recorded sale (key P), then Times Square (shots at
// +1.2, +3.3, +5 s, after 2.5 s of W), Enter -> orbit, next key -> film, the end. Prints the world state and where the player stands.
import puppeteer from 'puppeteer-core'
const [tag = 'walk', url = 'http://localhost:4784/?only=finale&beat=ad'] = process.argv.slice(2)
const OUT = '/bulk3/runs/arctichack/review/world/finale/'
const b = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49324', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const shot = (n: string) => p.screenshot({ path: (OUT + tag + '-' + n + '.jpg') as any, type: 'jpeg', quality: 80 })
try {
  await p.bringToFront()
  p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 240)))
  const t0 = Date.now()
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
  for (let i = 0; i < 440; i++) { const s: any = await p.evaluate(() => ({ g: (window as any).__glReady, pre: (window as any).__finale?.preloaded })).catch(() => ({})); if (s?.g?.ready || (!s?.g && s?.pre)) break; if (s?.pre && /only=|beat=|gate=0/.test(url)) break; await sleep(250) }
  console.log('ready after', Date.now() - t0, 'ms', JSON.stringify(await p.evaluate(() => ({ gate: (window as any).__glReady, pre: (window as any).__finale?.preload }))))
  const st = () => p.evaluate(() => { const f = (window as any).__finale || {}, w = (window as any).__glWorld || {}; let pl: any = null; try { const fr = [...document.querySelectorAll('iframe')].find((x) => /\/ts/.test(x.src)); const c = (fr?.contentWindow as any)?.__game; const pos = c?.player?.position; if (pos) pl = [pos.x, pos.y, pos.z].map((n: number) => +n.toFixed(2)) } catch (e) { pl = String(e).slice(0, 60) } const a = f.audio?.(); return { vis: document.visibilityState, beat: f.beat, active: f.active, build: w.build, warm: w.warm, playing: w.playing, flip: w.flip, flipMs: w.flipAt > 0 ? Math.round(w.flipAt - w.activeAt) : null, err: w.error, player: pl, mpos: a?.music != null ? +a.music.toFixed(2) : null, mgain: a?.musicGain != null ? +a.musicGain.toFixed(2) : null, ctx: a?.state } })
  await p.keyboard.press('Shift'); await sleep(1200)
  for (let i = 0; i < 40; i++) { const s = await st(); if (s.beat === 'ad' && s.active) break; await p.keyboard.press('ArrowRight'); await sleep(350) }
  await sleep(2500); console.log('ad', JSON.stringify(await st())); await shot('ad')
  await p.keyboard.press('p'); await sleep(4600); await shot('paid')
  for (let i = 0; i < 80; i++) { await sleep(150); if ((await st()).beat === 'world') break }
  await sleep(1200); await shot('w1'); console.log('world +1.2', JSON.stringify(await st()))
  await sleep(2100); await shot('w3'); console.log('world +3.3', JSON.stringify(await st()))
  await sleep(1700); await shot('w5'); console.log('world +5', JSON.stringify(await st()))
  await p.keyboard.down('w'); await sleep(2500); await p.keyboard.up('w'); await shot('walk'); console.log('walked', JSON.stringify(await st()))
  await p.keyboard.press('Enter'); await sleep(2600); await shot('orbit'); console.log('orbit', JSON.stringify(await st()))
  await p.keyboard.press('ArrowRight'); await sleep(4000); await shot('film'); console.log('film', JSON.stringify(await st()))
} finally { await p.close().catch(() => {}); await b.disconnect() }
