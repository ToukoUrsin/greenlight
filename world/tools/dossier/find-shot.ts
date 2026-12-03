// Screenshots and fps of the find beat on the lane's GPU browser (Verda, CDP tunnelled to the box). Never launches Chrome on the box.
// bun world/tools/dossier/find-shot.ts <new-york|boston|helsinki> <ms,ms,...>     screenshots at those ms after entering the beat
// FPS=1 bun world/tools/dossier/find-shot.ts <city>                               no screenshots: rAF count over 3 s during the replay and 3 s after it
// env NAME=<prefix> (default "find"), PORT=4780 with BEAT=pins walks the real key path (ArrowRight from the city beat "pins").
// helsinki: the New York data request is swapped for Helsinki's (the show flies to New York or Boston only).
import puppeteer from 'puppeteer-core'
const city = process.argv[2] || 'new-york'
const times = (process.argv[3] || '300,1000,3000,6500,9000').split(',').map(Number)
const NAME = process.env.NAME || 'find', PORT = process.env.PORT || '4782', FPS = process.env.FPS === '1'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:49322', defaultViewport: { width: 1920, height: 1080 } })
const p = await b.newPage()
await p.setViewport({ width: 1920, height: 1080 })
await p.bringToFront()
const cdp = await p.createCDPSession(); await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {}); await cdp.send('Page.setWebLifecycleState', { state: 'active' }).catch(() => {})
if (city === 'helsinki') { await p.setRequestInterception(true); p.on('request', (r) => { const u = r.url(); if (u.includes('/data/dossier/find-new-york.json')) r.continue({ url: u.replace('find-new-york', 'find-helsinki') }); else r.continue() }) }
const errs: string[] = []
p.on('pageerror', (e) => errs.push(String(e).slice(0, 300)))
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)) })
const fps = (ms: number) => p.evaluate((ms) => new Promise<number>((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(Math.round(n / ((performance.now() - t0) / 1000) * 10) / 10) }; requestAnimationFrame(f) }), ms)
try {
  const pinsPath = process.env.BEAT === 'pins'
  await p.goto('http://127.0.0.1:' + PORT + '/?' + (pinsPath ? 'beat=pins' : 'only=dossier&beat=find'), { waitUntil: 'domcontentloaded', timeout: 60000 })
  const world = await p.waitForFunction('window.world && window.world.ready', { timeout: 90000 }).then(() => true, () => false)
  if (city === 'boston') { await p.keyboard.press('b'); await sleep(2500) }
  await sleep(Number(process.env.SETTLE || 2500))
  const base = FPS && !pinsPath ? await (async () => { await p.keyboard.press('ArrowRight'); await sleep(400); await p.keyboard.press('ArrowLeft'); await sleep(9000); return null })() : null
  if (pinsPath) await p.keyboard.press('ArrowRight')
  else { await p.keyboard.press('ArrowRight'); await sleep(1200); await p.keyboard.press('ArrowLeft') }
  const t0 = Date.now()
  // DIAG=1: no screenshots; samples the page's own clocks (JS time, the animation timeline, what has landed) every 150 ms for 7 s
  if (process.env.DIAG === '1') {
    const rows = await p.evaluate(() => new Promise<string[]>((res) => {
      const out: string[] = []; const a = performance.now(); const tl0 = Number(document.timeline.currentTime)
      const iv = setInterval(() => {
        const t = performance.now() - a
        const op = (e: Element) => Number(getComputedStyle(e).opacity)
        const stats = 'pipes ' + Array.from(document.querySelectorAll('.fd-pipes')).map((e) => op(e).toFixed(2) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height) + ' canvases ' + e.querySelectorAll('canvas').length).join(' ')
        const tiles = Array.from(document.querySelectorAll('.fd-tile')); const landed = tiles.filter((e) => op(e) > 0.5).length
        const an = tiles[0]?.getAnimations()[0]
        out.push([Math.round(t), 'timeline+' + Math.round(Number(document.timeline.currentTime) - tl0), stats, 'tiles ' + landed + '/' + tiles.length, 'tile0 anim ' + (an ? Math.round(Number(an.currentTime)) + ' ' + an.playState : 'none'), 'leader ' + document.querySelectorAll('.fd .dz-leader').length, (() => {
          // the pipes' labels in canvas px: outer bounds, and how many pairs overlap
          const cv = document.querySelector('.dz-canvas')!.getBoundingClientRect(); const k = 1920 / cv.width
          const rs = Array.from(document.querySelectorAll('.fd .gl-pipes-in')).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => ({ l: (r.left - cv.left) * k, r: (r.right - cv.left) * k, t: (r.top - cv.top) * k, b: (r.bottom - cv.top) * k }))
          let over = 0; for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) if (rs[i].l < rs[j].r && rs[j].l < rs[i].r && rs[i].t < rs[j].b && rs[j].t < rs[i].b) over++
          return rs.length ? 'labels L ' + Math.round(Math.min(...rs.map((r) => r.l))) + ' R ' + Math.round(Math.max(...rs.map((r) => r.r))) + ' T ' + Math.round(Math.min(...rs.map((r) => r.t))) + ' B ' + Math.round(Math.max(...rs.map((r) => r.b))) + ' overlaps ' + over : 'labels none'
        })()].join(' | '))
        if (t > 7000) { clearInterval(iv); res(out) }
      }, 150)
    }))
    console.log(rows.join('\n')); await p.close(); b.disconnect(); process.exit(0)
  }
  if (FPS) {
    // main-thread cost of the page from CDP (ms of script / style / layout / all tasks per second of wall time): unlike the rAF
    // count it does not depend on what the other pages of the shared GPU browser are doing
    await cdp.send('Performance.enable')
    const met = async () => { const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); return { t: Date.now(), script: m.ScriptDuration, style: m.RecalcStyleDuration, layout: m.LayoutDuration, task: m.TaskDuration } }
    const cost = (a: any, b: any) => { const s = (b.t - a.t) / 1000; const r = (k: string) => Math.round((b[k] - a[k]) * 1000 / s); return { script: r('script'), style: r('style'), layout: r('layout'), task: r('task') } }
    // PROFILE=1: who spends the script time (self ms per second of wall time by source file, top 12), sampled over the same windows
    const prof = async (ms: number) => {
      await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); await sleep(ms)
      const { profile } = await cdp.send('Profiler.stop'); const by = new Map<number, string>(); const fn = new Map<number, string>()
      for (const n of profile.nodes) { by.set(n.id, (n.callFrame.url || '(' + n.callFrame.functionName + ')').replace(/^https?:\/\/[^/]+\//, '').replace(/\?.*$/, '')); fn.set(n.id, n.callFrame.functionName) }
      const tot = new Map<string, number>(), tf = new Map<string, number>()
      profile.samples!.forEach((id, i) => { const k = by.get(id)!; const dt = profile.timeDeltas![i] / 1000; tot.set(k, (tot.get(k) || 0) + dt); if (/dossier/.test(k)) { const f = k.split('/').pop() + ':' + fn.get(id); tf.set(f, (tf.get(f) || 0) + dt) } })
      const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => k + ' ' + Math.round(v * 1000 / ms))
      return { files: top(tot), dossier_fns: top(tf) }
    }
    if (process.env.PROFILE === '1') { await sleep(500); console.log('during', JSON.stringify(await prof(3000), null, 1)); await sleep(4000); console.log('after', JSON.stringify(await prof(3000), null, 1)) ; await p.close(); b.disconnect(); process.exit(0) }
    await sleep(500); const m0 = await met(); const during = await fps(3000); const m1 = await met(); await sleep(4000); const m2 = await met(); const after = await fps(3000); const m3 = await met()
    console.log(JSON.stringify({ main_thread_ms_per_s_during: cost(m0, m1), main_thread_ms_per_s_after: cost(m2, m3) }))
    const dom = await p.evaluate(() => ({ fd: document.querySelectorAll('.fd *').length, beat: new URL(location.href).searchParams.get('beat') }))
    // where the time goes (ISOLATE=1): the same view without the find content, without the whole dossier overlay, without the city's cards
    const iso: Record<string, number | string> = {}
    if (process.env.ISOLATE === '1') {
      const hide = (sel: string, v: string) => p.evaluate((sel, v) => { document.querySelectorAll<HTMLElement>(sel).forEach((e) => { e.style.display = v }) }, sel, v)
      iso.videos_playing = await p.evaluate(() => Array.from(document.querySelectorAll('video')).filter((v) => !v.paused).length)
      iso.canvas = await p.evaluate(() => Array.from(document.querySelectorAll('canvas')).map((c) => c.width + 'x' + c.height).join(' '))
      await hide('.fd', 'none'); await sleep(300); iso.no_find_content = await fps(2000)
      await hide('.dz-root', 'none'); await sleep(300); iso.no_dossier_overlay = await fps(2000)
      await hide('.cs-scr, .cp-card', 'none'); await sleep(300); iso.no_city_cards_either = await fps(2000)
      await hide('canvas', 'none'); await sleep(300); iso.no_canvas_either = await fps(2000)
    }
    const pipes = await p.evaluate(() => (window as any).__pipesFps?.() ?? null)
    console.log(JSON.stringify({ city, world, fps_during_replay: during, fps_after: after, pipes, dom, iso, errs: errs.slice(0, 6) }))
  } else {
    for (const t of times) { const w = t - (Date.now() - t0); if (w > 0) await sleep(w); const f = '/bulk3/runs/arctichack/review/world/dossier/' + NAME + '-' + city + '-' + t + '.png'; await p.screenshot({ path: f }); console.log(f, Date.now() - t0) }
    console.log(JSON.stringify({ world, errs: errs.slice(0, 6) }))
  }
} finally { await p.close(); b.disconnect() }
