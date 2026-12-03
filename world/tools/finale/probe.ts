// Walk the finale beats on the lane's GPU Chrome (CDP 49324, never Chrome on the box) and measure: bun tools/finale/probe.ts <tag> <url-query> "<steps>"
// steps (comma list): wait:<ms> | key:<Key> | shot:<name> | fps:<ms> (rAF rate + video frames of the page over ms) | state | burst:<n>x<ms>:<name> (n shots every ms)
// FIN_URL picks the server (default the lane dev server 4784; the shared shell is http://127.0.0.1:4780/). Shots: RUNS/review/world/finale/<tag>-<name>.jpg
import puppeteer from 'puppeteer-core'
const [tag = 't', query = 'only=finale&beat=ad', steps = 'wait:2500,shot:0'] = process.argv.slice(2)
const URL0 = process.env.FIN_URL || 'http://127.0.0.1:4784/'
const OUT = '/bulk3/runs/arctichack/review/world/finale/'
const b = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49324', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
await p.setViewport({ width: 1920, height: 1080 })
p.on('console', (m) => { const t = m.text(); if (/error|warn|fail|finale|Hierarchy|TypeError/i.test(t) && !/DevTools|\[vite\]/.test(t)) console.log('[page]', t.slice(0, 260)) })
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
p.on('requestfailed', (r) => console.log('[reqfail]', r.url().slice(0, 140), r.failure()?.errorText))
p.on('response', (r) => { if (r.status() >= 400) console.log('[http ' + r.status() + ']', r.url().slice(0, 140)) })
try {
await p.goto(URL0 + '?' + query, { waitUntil: 'domcontentloaded', timeout: 60000 })
const t0 = Date.now()
while (Date.now() - t0 < 45000) { const r = await p.evaluate(() => (window as any).__finale?.ready && (window as any).__finale?.preloaded).catch(() => false); if (r) break; await new Promise((r) => setTimeout(r, 250)) }
console.log('ready after', Date.now() - t0, 'ms')
const state = () => p.evaluate(() => { const f = (window as any).__finale || {}, w = (window as any).__glWorld || {}; const o: any = {}; for (const k of Object.keys(f)) if (typeof f[k] !== 'function' && typeof f[k] !== 'object') o[k] = typeof f[k] === 'number' ? Math.round(f[k] * 100) / 100 : f[k]; o.world = w; o.url = location.search; return o })
const shot = async (name: string) => { const f = OUT + tag + '-' + name + '.jpg'; await p.screenshot({ path: f as any, type: 'jpeg', quality: 82 }); return f }
for (const s of steps.split(',')) {
  const [k, v, w] = s.split(':')
  if (k === 'wait') await new Promise((r) => setTimeout(r, Number(v)))
  else if (k === 'key') await p.keyboard.press(v as any)
  else if (k === 'eval') console.log('eval', JSON.stringify(await p.evaluate(process.env.EVAL || '1').catch((e) => String(e))))
  else if (k === 'state') console.log('state', JSON.stringify(await state()))
  else if (k === 'shot') console.log(await shot(v), JSON.stringify(await state()))
  else if (k === 'burst') { const [n, ms] = v.split('x').map(Number); const T = Date.now(); for (let i = 0; i < n; i++) { const due = T + i * ms; const d = due - Date.now(); if (d > 0) await new Promise((r) => setTimeout(r, d)); const f = await shot(w + '-' + String(i * ms).padStart(5, '0')); console.log(f, Date.now() - T) } }
  else if (k === 'fps') {
    const r = await p.evaluate((ms) => new Promise((res) => { let n = 0, worst = 0, last = performance.now(); const t0 = last; const vids = [...document.querySelectorAll('video')].filter((v) => !v.paused); const q0 = vids.map((v) => v.getVideoPlaybackQuality?.().totalVideoFrames || 0), d0 = vids.map((v) => v.getVideoPlaybackQuality?.().droppedVideoFrames || 0)
      const f = (t: number) => { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else res({ fps: Math.round(n / (t - t0) * 10000) / 10, worstFrameMs: Math.round(worst), playingVideos: vids.length, videoFps: vids.map((v, i) => Math.round(((v.getVideoPlaybackQuality?.().totalVideoFrames || 0) - q0[i]) / (t - t0) * 10000) / 10), dropped: vids.map((v, i) => (v.getVideoPlaybackQuality?.().droppedVideoFrames || 0) - d0[i]) }) }
      requestAnimationFrame(f) }), Number(v))
    console.log('fps', JSON.stringify(r), JSON.stringify((await state()).beat))
  }
}
} finally { await p.close().catch(() => {}); await b.disconnect() }
