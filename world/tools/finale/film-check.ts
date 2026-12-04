// The hand-over from the show music to the 3D film (beat 'film'): bun tools/finale/film-check.ts [url]   (GPU Chrome only)
// Walks ad, sale (key P), Times Square, orbit, film by real keys and prints, every 250 ms around the cut, the hero track's state, the bar line
// it was asked to leave on, and the film element's clock.
import puppeteer from 'puppeteer-core'
const url = process.argv[2] || 'http://localhost:4784/?only=finale&beat=ad'
const b = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49324', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
try {
  await p.bringToFront()
  p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 240)))
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
  for (let i = 0; i < 400; i++) { if (await p.evaluate(() => (window as any).__finale?.preloaded).catch(() => false)) break; await sleep(250) }
  const snap = () => p.evaluate(() => { const f = (window as any).__finale, a = f.audio?.(), v = document.querySelector<HTMLVideoElement>('.fin-film3d video'); return { vis: document.visibilityState, beat: f.beat, now: a?.now != null ? +a.now.toFixed(3) : null, track: a?.one?.state, level: a?.one?.level, endAt: a?.one?.endAt, mpos: a?.music != null ? +a.music.toFixed(3) : null, mgain: a?.musicGain != null ? +a.musicGain.toFixed(2) : null, perf: Math.round(performance.now()), activeAt: f.world?.activeAt != null ? Math.round(f.world.activeAt) : null, flipAt: f.world?.flipAt != null ? Math.round(f.world.flipAt) : null, build: f.world?.build, wplay: f.world?.playing, src3: (v?.currentSrc || '').split('/').pop(), film3: f.film3, v: v ? { t: +v.currentTime.toFixed(3), paused: v.paused, muted: v.muted, vol: v.volume, rs: v.readyState } : null } })
  await p.keyboard.press('Shift'); await sleep(2000)
  await p.keyboard.press('p')
  // the cut into Times Square comes by itself after the sale
  for (let i = 0; i < 70; i++) { await sleep(200); if ((await snap()).beat === 'world') break }
  for (let i = 0; i < 9; i++) { console.log('world +' + i * 500, JSON.stringify(await snap())); if (i === 6 || i === 7) await p.screenshot({ path: ('/bulk3/runs/arctichack/review/world/finale/fc-flip' + i + '.jpg') as any, type: 'jpeg', quality: 80 }); await sleep(i === 6 || i === 7 ? 250 : 500) }
  await sleep(3000); await p.screenshot({ path: '/bulk3/runs/arctichack/review/world/finale/fc-play.jpg' as any, type: 'jpeg', quality: 80 })
  await p.keyboard.press('Enter'); await sleep(2500)
  console.log('orbit', JSON.stringify(await snap()))
  await p.keyboard.press('ArrowRight')
  for (let i = 0; i < 6; i++) { await sleep(250); console.log('film +' + (i + 1) * 250, JSON.stringify(await snap())) }
  await sleep(14800)
  for (let i = 0; i < 4; i++) { console.log('film end +' + i * 2, JSON.stringify(await snap())); await sleep(2000) }
  await p.keyboard.press('ArrowLeft'); await sleep(1200)
  console.log('back', JSON.stringify(await snap()))
} finally { await p.close().catch(() => {}); await b.disconnect() }
