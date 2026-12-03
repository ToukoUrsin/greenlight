// Screenshots and measurements of the orbit layer at 1920x1080 through the lane's GPU Chrome (CDP tunnel; never launch
// Chrome on the box).   bun world/tools/finale/orbit-shoot.ts <tag> <url> <steps>
//   url: full URL, or a path under ORBIT_BASE (default http://127.0.0.1:4780/), e.g. "?beat=orbit" or "tools/finale/orbit-test.html?bg=bright"
//   steps (comma list): wait:<ms> | key:<Key> | mark (t0 = now) | at:<ms> (wait until t0+ms) | shot:<name> | beat:<id> (wait until
//   window.__finale.beat is id, then mark) | resolved (wait until .orbit.resolved exists, then mark) | seek:<ms> (pause the arrival and drift animations at that time, for exact frames) | rseek:<ms> (the same for the wordmark's resolve) | fps:<ms> | js:<expression> (logged) | jsf:<file with one expression>
import puppeteer from 'puppeteer-core'
const [tag = 't', url = '?beat=orbit', steps = 'wait:3000,shot:a'] = process.argv.slice(2)
const BASE = process.env.ORBIT_BASE || 'http://localhost:4780/'   // localhost, not 127.0.0.1: open tabs hold 6 connections per host
const OUT = '/bulk3/runs/arctichack/review/world/finale/'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49324', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
try {
  await p.setViewport({ width: 1920, height: 1080 })
  p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
  p.on('console', (m) => { const t = m.text(); if (/error|warn/i.test(t) && /orbit/i.test(t)) console.log('[page]', t.slice(0, 300)) })
  await p.goto(/^https?:/.test(url) ? url : BASE + url, { waitUntil: 'domcontentloaded', timeout: 60000 })
  const g0 = Date.now()
  while (Date.now() - g0 < 60000) { if (await p.evaluate(() => (window as any).orbitReady || (window as any).__finale?.ready || !!document.querySelector('.orbit.on')).catch(() => false)) break; await sleep(40) }
  let t0 = Date.now()
  console.log('ready after', t0 - g0, 'ms')
  const until = async (fn: string, max = 90000) => { const s = Date.now(); while (Date.now() - s < max) { if (await p.evaluate(fn).catch(() => false)) return true; await sleep(16) } console.log('TIMEOUT', fn); return false }
  for (const s of steps.split(',')) {
    const i = s.indexOf(':'); const k = i < 0 ? s : s.slice(0, i); const v = i < 0 ? '' : s.slice(i + 1)
    if (k === 'wait') await sleep(Number(v))
    else if (k === 'key') await p.keyboard.press(v as any)
    else if (k === 'mark') t0 = Date.now()
    else if (k === 'at') { const w = t0 + Number(v) - Date.now(); if (w > 0) await sleep(w) }
    else if (k === 'beat') { await until('window.__finale && window.__finale.beat === ' + JSON.stringify(v) + ' && !!document.querySelector(".orbit.on")'); t0 = Date.now() }
    else if (k === 'resolved') { await until('!!document.querySelector(".orbit.resolved")'); t0 = Date.now() }
    else if (k === 'shot') { const at = Date.now() - t0; const f = OUT + tag + '-' + v + '.png'; await p.screenshot({ path: f as any }); console.log(f, 'at', at, 'ms') }
    else if (k === 'front') await p.bringToFront()
    else if (k === 'set') await p.evaluate((a, r) => (window as any).orbitSet?.(a, r), v[0] === '1', v[1] === '1')   // test page only: set:<active><resolved>, e.g. set:11
    else if (k === 'fps') {
      await p.bringToFront()
      const r = await p.evaluate((ms) => new Promise((res) => { const ts: number[] = []; const s = performance.now(); const f = (t: number) => { ts.push(t); if (t - s < ms) requestAnimationFrame(f); else { const d = ts.slice(1).map((x, i) => x - ts[i]).sort((a, b) => a - b); res({ fps: +((ts.length - 1) / ((ts[ts.length - 1] - ts[0]) / 1000)).toFixed(1), p50: +d[d.length >> 1].toFixed(1), p95: +d[Math.floor(d.length * .95)].toFixed(1), max: +d[d.length - 1].toFixed(1), over25ms: d.filter((x) => x > 25).length }) } }; requestAnimationFrame(f) }), Number(v) || 3000)
      console.log('FPS', JSON.stringify(r))
    }
    else if (k === 'seek' || k === 'rseek') { await p.evaluate((ms, mark) => { for (const a of document.getAnimations()) { const t = (a.effect as any)?.target as Element | null; if (t && t.closest('.orbit') && !!t.closest('.orbit-mark') === mark) { a.pause(); a.currentTime = ms } } }, Number(v), k === 'rseek'); await sleep(80) }
    else if (k === 'jsf') console.log('JSF', JSON.stringify(await p.evaluate(await (globalThis as any).Bun.file(v).text()).catch((e) => String(e))))
    else if (k === 'js') console.log('JS', v, '=>', JSON.stringify(await p.evaluate(v).catch((e) => String(e))))
  }
} finally { await p.close(); await b.disconnect() }
