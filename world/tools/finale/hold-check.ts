// Touko's v6 fault: a second ArrowRight 0.9 s into Times Square must NOT leave it. bun tools/finale/hold-check.ts <tag> [url]
import puppeteer from 'puppeteer-core'
const [tag = 'hc', url = 'http://localhost:4784/?only=finale&beat=ad'] = process.argv.slice(2)
const OUT = '/bulk3/runs/arctichack/review/world/finale/'
const b = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49324', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
try {
  await p.bringToFront()
  p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 240)))
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
  const st = () => p.evaluate(() => { const f = (window as any).__finale || {}, w = (window as any).__glWorld || {}; let where: any = null, tsargs = ''; try { const fr = [...document.querySelectorAll('iframe')].find((x) => /\/ts/.test(x.src)); where = (fr?.contentWindow as any)?.__subway?.state?.().where; tsargs = fr ? fr.src.split('?')[1] || '' : '' } catch {} return { vis: document.visibilityState, beat: f.beat, pre: !!f.preloaded, active: w.active, playing: w.playing, warm: w.warm, where, tsargs } })
  for (let i = 0; i < 400; i++) { const s = await st(); if (s.pre) break; await sleep(250) }
  await p.keyboard.press('Shift'); await sleep(1500)
  for (let i = 0; i < 30; i++) { if ((await st()).beat === 'ad') break; await p.keyboard.press('ArrowRight'); await sleep(350) }
  await sleep(1500); await p.keyboard.press('ArrowRight'); await sleep(1500); console.log('after 1st', JSON.stringify(await st()))
  await p.keyboard.press('ArrowRight'); await sleep(900); console.log('after 2nd', JSON.stringify(await st()))
  await p.keyboard.press('ArrowRight'); await sleep(400); await p.keyboard.press('Space'); await sleep(600); console.log('arrow+space at 0.9 s', JSON.stringify(await st()))
  await sleep(2500); await p.screenshot({ path: (OUT + tag + '-a.jpg') as any, type: 'jpeg', quality: 80 }); console.log('+4.4', JSON.stringify(await st()))
  await p.keyboard.press('ArrowRight'); await sleep(1500); await p.screenshot({ path: (OUT + tag + '-b.jpg') as any, type: 'jpeg', quality: 80 }); console.log('arrow in play', JSON.stringify(await st()))
  await p.keyboard.press('PageDown'); await sleep(2600); await p.screenshot({ path: (OUT + tag + '-c.jpg') as any, type: 'jpeg', quality: 80 }); console.log('PageDown', JSON.stringify(await st()))
  await p.keyboard.press('ArrowRight'); await sleep(3500); await p.screenshot({ path: (OUT + tag + '-d.jpg') as any, type: 'jpeg', quality: 80 }); console.log('next', JSON.stringify(await st()))
  await p.keyboard.press('PageUp'); await sleep(600); await p.keyboard.press('PageUp'); await sleep(1500); console.log('PageUp x2', JSON.stringify(await st()), JSON.stringify(await p.evaluate(() => ({ hold: (window as any).__show?.getState?.().hold }))))
} finally { await p.close().catch(() => {}); await b.disconnect() }
