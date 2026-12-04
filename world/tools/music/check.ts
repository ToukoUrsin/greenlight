// Checks of the hero music, in the GPU Chrome on Verda (never a Chrome on the box):
//   bun world/tools/music/check.ts offline <slug>     the scheduler on an OfflineAudioContext, compared sample by sample with the files
//   bun world/tools/music/check.ts run <slug> [paySeconds] [orbitSeconds]   one real pass ad -> pay -> world -> orbit -> resolve in the app
// FORCE=1 plays the given folder whatever the finale's hero is (?music=<slug>).
// CDP: env CDP (default http://127.0.0.1:49321); app: env WORLD_URL (default http://127.0.0.1:4784/, the dev server, reached over the tunnel).
import puppeteer from 'puppeteer-core'
import { writeFileSync, mkdirSync } from 'node:fs'
const [mode = 'offline', slug = 'swmsweets', payS = '9', orbitS = '8'] = process.argv.slice(2)
const URL0 = process.env.WORLD_URL || 'http://127.0.0.1:4784/'
const OUT = '/bulk3/runs/arctichack/review/world/music/'
mkdirSync(OUT, { recursive: true })
const b = await puppeteer.connect({ browserURL: process.env.CDP || 'http://127.0.0.1:49321', defaultViewport: { width: 1280, height: 720 }, protocolTimeout: 240000 })
const p = await b.newPage()
// the GPU Chrome is shared: in a background tab Chrome neither loads a swapped film nor runs requestAnimationFrame (the finale's cut waits on it)
await p.bringToFront()
p.on('console', (m) => { const t = m.text(); if (/error|hero music/i.test(t)) console.log('[page]', t.slice(0, 300)) })
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
p.on('framenavigated', (f) => { if (f === p.mainFrame()) console.log('[navigated]', f.url()) })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
let report: any
try {
  if (mode === 'offline') {
    await p.goto(URL0 + 'data/show.json', { waitUntil: 'domcontentloaded', timeout: 60000 })
    report = await p.evaluate(async (slug: string) => {
      const { HeroTrack } = await import(/* @vite-ignore */ location.origin + '/src/music/hero.ts')
      const dir = '/data/music/hero/' + slug + '/'
      const meta = await (await fetch(dir + 'music.json', { cache: 'no-cache' })).json()
      const sr = 48000
      const dec = new OfflineAudioContext(2, 1, sr)
      const get = async (f: string | null) => (f ? await dec.decodeAudioData(await (await fetch(dir + f)).arrayBuffer()) : null)
      const [a, bridge, loop, end] = await Promise.all([get(meta.files.a), get(meta.files.bridge), get(meta.files.loop), get(meta.files.end)])
      const A = a ? a.length : 0, B = bridge ? bridge.length : 0, L = loop!.length, E = end ? end.length : 0, bar = Math.round(meta.bar_s * sr)
      const ch = (buf: AudioBuffer | null, c: number) => (buf ? buf.getChannelData(Math.min(c, buf.numberOfChannels - 1)) : new Float32Array(0))
      const body = (c: number, n: number) => (n < A ? ch(a, c)[n] : n < A + B ? ch(bridge, c)[n - A] : ch(loop, c)[(n - A - B) % L])
      const mk = (frames: number) => { const ctx = new OfflineAudioContext(2, frames, sr); return { ctx, tr: new HeroTrack(ctx, ctx.destination, { a, bridge, loop: loop!, end }, meta) } }
      const maxDiff = (out: AudioBuffer, from: number, to: number, ref: (c: number, n: number) => number) => { let m = 0; for (let c = 0; c < 2; c++) { const x = out.getChannelData(c); for (let n = from; n < to; n++) { const d = Math.abs(x[n] - ref(c, n)); if (d > m) m = d } } return m }
      // step at a join against the steps around it: the largest sample-to-sample jump within 1 ms of the join / the 99.9th percentile of jumps in the second around it
      const join = (out: AudioBuffer, at: number) => {
        const x = out.getChannelData(0); let step = 0
        for (let n = at - 48; n <= at + 48; n++) step = Math.max(step, Math.abs(x[n] - x[n - 1]))
        const ds: number[] = []; for (let n = Math.max(1, at - sr / 2); n < Math.min(x.length, at + sr / 2); n++) ds.push(Math.abs(x[n] - x[n - 1]))
        ds.sort((p, q) => p - q)
        const p999 = ds[Math.floor(ds.length * 0.999)], mx = ds[ds.length - 1]
        return { step: +step.toFixed(4), p999_around: +p999.toFixed(4), max_around: +mx.toFixed(4), louder_than_the_music_around: step > mx * 0.999 && step > p999 * 2 }
      }
      const R: any = { slug, sr, frames: { a: A, bridge: B, loop: L, end: E, bar }, loop_bars: L / bar, loopStart_on_bar: (A + B) % bar === 0 }
      // 1) a + bridge + loop + loop + 5.3 s of the third pass, end asked mid-bar
      {
        const ask = (A + B + 2 * L) / sr + 5.3
        const { ctx, tr } = mk(A + B + 2 * L + 8 * sr + E)
        tr.play(0, 0)
        const at = tr.end(ask) as number
        const out = await ctx.startRendering()
        const eF = Math.round(at * sr), fade = Math.round(0.003 * sr), fin = Math.round(0.0005 * sr)
        R.full = {
          end_asked_s: +ask.toFixed(3), end_at_s: at, end_frame: eF, end_on_bar_line: Math.abs(at * sr - eF) < 1e-6 && (eF - A - B) % bar === 0, wait_s: +(at - ask).toFixed(3),
          maxdiff_a_bridge_two_loops_to_the_fade: maxDiff(out, 0, eF - fade, body),
          maxdiff_end_part: maxDiff(out, eF + fin, Math.min(out.length, eF + E), (c, n) => ch(end, c)[n - eF]),
          silence_after_end: maxDiff(out, eF + E, out.length, () => 0),
          joins: { a_bridge: A && B ? join(out, A) : null, into_loop: A + B ? join(out, A + B) : null, loop_wrap_1: join(out, A + B + L), loop_wrap_2: join(out, A + B + 2 * L), into_end: join(out, eF) },
        }
      }
      // 2) drift corrections: +4 ms, -4 ms, +3 ms; the bookkeeping must know where the track is, and the end still lands on a bar line of the track
      {
        const { ctx, tr } = mk(16 * sr)
        tr.play(0, 0); tr.nudge(2, 0.004); tr.nudge(4, -0.004); tr.nudge(6, 0.003)
        const predicted = tr.pos(9)
        const at = tr.end(9.1) as number
        const out = await ctx.startRendering()
        const x = out.getChannelData(0), n0 = 9 * sr
        let best = 0, bestE = Infinity
        for (let s = -400; s <= 400; s++) { let e = 0; for (let i = 0; i < 2048; i++) { const d = x[n0 + i] - body(0, n0 + s + i); e += d * d } if (e < bestE) { bestE = e; best = s } }
        const eF = Math.round(at * sr)
        // what the track was playing just before the fade: it must be the samples right before a bar line
        let bestB = 0, bestBE = Infinity
        const w0 = eF - 2400
        for (let s = -400; s <= 400; s++) { let e = 0; for (let i = 0; i < 2048; i++) { const d = x[w0 + i] - body(0, w0 + s + i); e += d * d } if (e < bestBE) { bestBE = e; bestB = s } }
        R.nudge = { predicted_pos_at_9s: +predicted.toFixed(6), measured_shift_samples: best, measured_pos_at_9s: +(9 + best / sr).toFixed(6), residual: +Math.sqrt(bestE / 2048).toExponential(2), end_at_s: +at.toFixed(6), track_pos_at_end_s: +((eF + bestB) / sr).toFixed(6), track_pos_at_end_off_bar_samples: ((eF + bestB - A - B) % bar + bar) % bar }
      }
      // 3) film with its own mix: the loop alone from a given time
      {
        const { ctx, tr } = mk(6 * sr)
        tr.playLoop(1.2345)
        const out = await ctx.startRendering()
        const sF = Math.ceil(1.2345 * sr - 1e-9)
        let first = 0; const x = out.getChannelData(0); while (first < x.length && x[first] === 0) first++
        R.loop_only = { asked_frame: +(1.2345 * sr).toFixed(2), first_sound_frame: first, maxdiff: Math.min(maxDiff(out, sF + 48, 6 * sr, (c, n) => ch(loop, c)[n - sF]), maxDiff(out, sF + 47, 6 * sr - 1, (c, n) => ch(loop, c)[n - sF + 1]), maxDiff(out, sF + 49, 6 * sr, (c, n) => ch(loop, c)[n - sF - 1])), silent_before: maxDiff(out, 0, sF - 1, () => 0) }
      }
      // 4) the finale's jump on a bar line (play scheduled ahead) and a level of -6 dB
      {
        const { ctx, tr } = mk(12 * sr)
        const J = 3 * bar / sr
        tr.play(0, 0); tr.play(J, A / sr || tr.loopStart)
        tr.setLevel(-6, 0, 0)
        const out = await ctx.startRendering()
        const jF = Math.round(J * sr), g = Math.pow(10, -6 / 20), from = A || A + B
        R.jump = { at_s: J, maxdiff_before: maxDiff(out, 0, jF - 144, (c, n) => g * body(c, n)), maxdiff_after: maxDiff(out, jF + 24, jF + 3 * sr, (c, n) => g * body(c, from + n - jF)), join: join(out, jF), level: g }
      }
      // 4b) hand-over to another music: out on the next bar line, the last 3 ms faded, nothing after it
      {
        const { ctx, tr } = mk(10 * sr)
        tr.play(0, 0)
        const at = tr.end(0, 5.3, null)
        const out = await ctx.startRendering()
        const oF = Math.round((at ?? 0) * sr)
        R.hand_over = { asked_s: 5.3, out_at_s: at, on_bar_line: at != null && Math.abs((at * sr) % bar) < 1e-6, maxdiff_to_3ms_before: maxDiff(out, 0, oF - 145, (c, n) => body(c, n)), silence_after: maxDiff(out, oF + 1, 10 * sr, () => 0), state: tr.state }
      }
      // 5) the same at 44.1 kHz (a context that does not run at the files' rate): joins only
      {
        const sr2 = 44100, dec2 = new OfflineAudioContext(2, 1, sr2)
        const get2 = async (f: string | null) => (f ? await dec2.decodeAudioData(await (await fetch(dir + f)).arrayBuffer()) : null)
        const [a2, b2, l2, e2] = await Promise.all([get2(meta.files.a), get2(meta.files.bridge), get2(meta.files.loop), get2(meta.files.end)])
        const nA = Math.round((meta.a_s || 0) * sr2), nB = Math.round((meta.bridge_s || 0) * sr2), nL = Math.round(meta.loop_s * sr2), bar2 = Math.round(meta.bar_s * sr2)
        const ctx = new OfflineAudioContext(2, nA + nB + 2 * nL + 4 * bar2, sr2)
        const tr = new HeroTrack(ctx, ctx.destination, { a: a2, bridge: b2, loop: l2!, end: e2 }, meta)
        tr.play(0, 0)
        const at = tr.end((nA + nB + nL) / sr2 + 2.2) as number
        const out = await ctx.startRendering()
        const x = out.getChannelData(0), zeros = (at: number) => { let z = 0; for (let n = at - 4; n <= at + 4; n++) if (x[n] === 0) z++; return z }
        R.at_44100 = { decoded_frames: { a: a2 ? a2.length : 0, bridge: b2 ? b2.length : 0, loop: l2!.length }, nominal_frames: { a: nA, bridge: nB, loop: nL }, end_at_s: at, end_on_bar: Math.abs((at * sr2 - nA - nB) / bar2 - Math.round((at * sr2 - nA - nB) / bar2)) < 1e-6,
          joins: { a_bridge: nA && nB ? join(out, nA) : null, into_loop: nA + nB ? join(out, nA + nB) : null, loop_wrap_1: join(out, nA + nB + nL), into_end: join(out, Math.round(at * sr2)) },
          zero_samples_at_joins: { a_bridge: nA && nB ? zeros(nA) : null, into_loop: zeros(nA + nB), loop_wrap_1: zeros(nA + nB + nL) } }
      }
      return R
    }, slug)
  } else {
    const standin = slug.startsWith('standin')   // a test folder whose film carries the same music as the track
    await p.evaluateOnNewDocument(() => {
      const orig = AudioContext.prototype.createMediaElementSource
      AudioContext.prototype.createMediaElementSource = function (el: HTMLMediaElement) { const n = orig.call(this, el); (window as any).__filmNode = n; return n }
    })
    await p.goto(URL0 + '?only=finale&beat=orbit' + (standin || process.env.FORCE ? '&music=' + slug : ''), { waitUntil: 'domcontentloaded', timeout: 60000 })
    const t0 = Date.now()
    for (;;) {
      const r = await p.evaluate(() => { const w = window as any; const v = document.querySelector('.fin-film video') as HTMLVideoElement | null; return { ready: !!v && v.readyState >= 3 && !v.seeking, track: !!w.__heroMusic?.track || w.__finale?.preloaded === true, stage: w.__heroMusic?.stageSrc?.() ?? null, log: w.__heroMusic?.log?.slice(-2) } }).catch(() => null)
      if (r?.ready && r.track) { console.log('loaded', JSON.stringify(r)); break }
      if (Date.now() - t0 > 90000) throw new Error('not ready: ' + JSON.stringify(r))
      await sleep(400)
    }
    // tap film and music separately (an AudioWorklet, so nothing is lost when the page is busy)
    await p.keyboard.press('Shift')
    const tap = await p.evaluate(async () => {
      const w = window as any, hm = w.__heroMusic, ctx: AudioContext = hm.ctx
      const filmNode: AudioNode | undefined = w.__filmNode
      const same = !!filmNode && filmNode.context === ctx
      const code = 'class R extends AudioWorkletProcessor{constructor(){super();this.b=[new Float32Array(4800),new Float32Array(4800)];this.n=0;this.f0=-1}process(i){if(this.f0<0){this.f0=currentFrame;this.port.postMessage({f0:currentFrame})}for(let k=0;k<128;k++){for(let c=0;c<2;c++){const ch=i[c]&&i[c][0];this.b[c][this.n]=ch?ch[k]:0}this.n++;if(this.n===4800){this.port.postMessage({a:this.b[0],b:this.b[1]});this.b=[new Float32Array(4800),new Float32Array(4800)];this.n=0}}return true}}registerProcessor("gl-tap",R)'
      await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'application/javascript' })))
      const node = new AudioWorkletNode(ctx, 'gl-tap', { numberOfInputs: 2, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' })
      if (same) filmNode!.connect(node, 0, 0)
      hm.track.level.connect(node, 0, 1)
      // every call the finale makes into the module after this point, with the ctx time (for the report)
      const calls: any[] = (w.__calls = [])
      for (const k of ['start', 'join', 'cut', 'end', 'stop']) { const o = hm[k].bind(hm); hm[k] = (...a: any[]) => { let r: any, err: any = null; try { r = o(...a) } catch (e) { err = String(e) } calls.push({ k, a: a.map((x) => (typeof x === 'number' ? +x.toFixed(3) : typeof x)), t: +ctx.currentTime.toFixed(3), state: hm.track?.state, beat: w.__finale?.beat, r: typeof r === 'number' ? +r.toFixed(3) : r, err }); if (err) throw new Error(err); return r } }
      const T: any = (w.__tap = { f0: -1, film: [] as Float32Array[], music: [] as Float32Array[], same })
      node.port.onmessage = (e: MessageEvent) => { if (e.data.f0 != null) T.f0 = e.data.f0; else { T.film.push(e.data.a); T.music.push(e.data.b) } }
      return { same, state: ctx.state, sr: ctx.sampleRate, baseLatency: ctx.baseLatency, outputLatency: (ctx as any).outputLatency }
    })
    console.log('tap', JSON.stringify(tap))
    const timeline: any[] = []
    const snap = async (what: string) => { const s = await p.evaluate(() => { const w = window as any; if (!w.__heroMusic) throw new Error('the page was reloaded under the check (a file changed on the dev server?): ' + location.href); const v = document.querySelector('.fin-film video') as HTMLVideoElement | null; return { ...w.__heroMusic.info(), beat: w.__finale?.beat, fin: w.__finale ? { stage: w.__finale.stage, paid: w.__finale.paid, live: w.__finale.live, alreadyPaid: w.__finale.alreadyPaid ?? null, tab: document.visibilityState } : null, film: v ? { t: +v.currentTime.toFixed(3), paused: v.paused, seeking: v.seeking, ready: v.readyState, ended: v.ended, err: v.error?.message ?? null, src: (v.currentSrc || '').split('/').pop() } : null } }); timeline.push({ what, ...s }); return s }
    await p.bringToFront()
    await snap('orbit (opened)')
    for (const _ of [1, 2, 3]) { await p.keyboard.press('ArrowLeft'); await sleep(350) }
    await snap('ad (film starts)')
    const adAt = Date.now()
    while (Date.now() - adAt < Number(payS) * 1000) { await sleep(1000); await snap('ad') }
    await p.bringToFront()
    await p.keyboard.press('p')
    await snap('P pressed (replayed sale)')
    await sleep(1200)
    console.log('after the sale', JSON.stringify(await p.evaluate(() => { const w = window as any, f = w.__finale || {}, hm = w.__heroMusic; return { cutPlan: f.cutPlan, sweepAt: f.sweepAt, fireCalls: f.fireCalls, fireSkip: f.fireSkip, now: hm.ctx.currentTime, segs: hm.track.segs, a_s: hm.meta.a_s, bridge_s: hm.meta.bridge_s, step: hm.track.step, plays: hm.track.plays, log: hm.log.slice(-3) } }).catch((e) => String(e))))
    // the finale cuts into the world on its own; then the world flies to the station or we step
    let w0 = Date.now(), inWorld = 0, inOrbit = 0, lastFin = ''
    for (;;) {
      await sleep(500); const s = await snap('after pay')
      if (JSON.stringify(s.fin) !== lastFin) { lastFin = JSON.stringify(s.fin); console.log('finale state at', s.t.toFixed(2), s.beat, lastFin) }
      if (s.beat === 'world' && !inWorld) inWorld = Date.now()
      if (s.beat === 'orbit') { inOrbit = Date.now(); break }
      if (inWorld && Date.now() - inWorld > 9000) { await p.keyboard.press('PageDown'); await sleep(300); if ((await snap('PageDown in world')).beat === 'world') await p.keyboard.press('ArrowRight'); await sleep(300); await snap('stepped to orbit'); inOrbit = Date.now(); break }
      if (Date.now() - w0 > 22000) { console.log('NO CUT by the finale within 22 s of the sale: stepping with ArrowRight'); await p.keyboard.press('ArrowRight'); w0 = Date.now() }
    }
    while (Date.now() - inOrbit < Number(orbitS) * 1000) { await sleep(1000); await snap('orbit') }
    await p.keyboard.press('ArrowRight')
    const endInfo = await snap('ArrowRight in orbit (resolve asked)')
    console.log('calls', JSON.stringify(await p.evaluate(() => (window as any).__calls).catch((e) => String(e))))
    for (let i = 0; i < 40; i++) { await sleep(500); const s = await snap('resolving'); if (s.state === 'done' || s.state === 'idle') break }
    const an = await p.evaluate(async (standin: boolean) => {
      const w = window as any, hm = w.__heroMusic, T = w.__tap, ctx: AudioContext = hm.ctx, sr = ctx.sampleRate, tr = hm.track
      const cat = (xs: Float32Array[]) => { const o = new Float32Array(xs.length * 4800); xs.forEach((x, i) => o.set(x, i * 4800)); return o }
      const film: Float32Array = cat(T.film), music: Float32Array = cat(T.music), f0: number = T.f0
      const idx = (t: number) => Math.round(t * sr) - f0
      const log: any[] = hm.log
      const R: any = { recorded_s: +(music.length / sr).toFixed(1), tap_same_engine: T.same, log: log.filter((l) => l.what !== 'sync').slice(-30), sync: log.filter((l) => l.what === 'sync').map((l) => [l.t, l.d_ms, l.corr_ms]) }
      const start = [...log].reverse().find((l) => l.what === 'start stage' || l.what === 'start baked' || l.what === 'join stage')
      const endL = [...log].reverse().find((l) => l.what === 'end')
      // film sound against the track, in samples (only when the film's sound IS the track: the stand-in)
      if (standin && start?.T0 != null) {
        const lag = (t: number) => { const n = idx(t), W = 4096, M = 4800; let best = 0, bv = -Infinity; for (let s = -M; s <= M; s += 1) { let v = 0; for (let i = 0; i < W; i += 2) v += music[n + i] * film[n + i + s]; if (v > bv) { bv = v; best = s } } return +(best / sr * 1000).toFixed(2) }
        R.film_minus_track_ms = {}
        for (const dt of [0.3, 1, 2, 3, 4, 5, 6, 7, 8]) R.film_minus_track_ms[dt] = lag(start.T0 + dt)
        // the first sample of the track against the first sound of the film
        const firstNonZero = (x: Float32Array, from: number) => { let n = Math.max(0, from); while (n < x.length && Math.abs(x[n]) < 1e-4) n++; return n }
        R.first_sound = { track_frame_planned: idx(start.T0), track_first: firstNonZero(music, idx(start.T0) - 4800), film_first: firstNonZero(film, idx(start.T0) - 4800) }
      }
      // gaps in the music between its start and the end of the resolve: any 5 ms with nothing in it
      const from = idx(start?.T0 ?? (log.find((l) => l.what === 'loop in')?.when ?? 0)), to = endL ? idx(endL.at) : music.length
      const gaps: number[] = []
      for (let n = Math.max(0, from + 240); n + 240 < Math.min(music.length, to); n += 240) { let e = 0; for (let i = 0; i < 240; i++) e += music[n + i] * music[n + i]; if (e / 240 < 1e-9) gaps.push(+((n + f0) / sr).toFixed(3)) }
      R.gaps_5ms_silent = gaps.length; R.gap_times = gaps.slice(0, 12)
      // level in dB per second of the music tap
      R.level_db_per_s = []
      for (let n = Math.max(0, from); n + sr <= music.length; n += sr) { let e = 0; for (let i = 0; i < sr; i++) e += music[n + i] * music[n + i]; R.level_db_per_s.push(+(10 * Math.log10(e / sr + 1e-12)).toFixed(1)) }
      // the time base of the tap against the plan: the first sample of the track that is not zero, in ms after T0
      if (start?.T0 != null) { let n = Math.max(0, idx(start.T0) - 4800); while (n < music.length && Math.abs(music[n]) < 1e-5) n++; R.track_first_ms_after_T0 = +((n - idx(start.T0)) / sr * 1000).toFixed(2) }
      // a hand over (the 3D film takes the music): where the track really went silent against the bar line it returned
      const ho = [...log].reverse().find((l) => l.what === 'hand over')
      if (ho) {
        const n0 = idx(ho.at); let last = Math.min(music.length - 1, n0 + 4800); while (last > 0 && Math.abs(music[last]) < 1e-5) last--
        const w = Math.round(sr * 0.002), rms: number[] = []
        for (let k = -15; k < 3; k++) { let e = 0; for (let i = 0; i < w; i++) e += (music[n0 + k * w + i] ?? 0) ** 2; rms.push(+(10 * Math.log10(e / w + 1e-12)).toFixed(0)) }
        R.hand = { note: 'the tap clock can sit a few quanta off the context clock (see track_first_ms_after_T0, measured the same way on the first sample of the track): the difference of the two is the real figure', last_sound_ms_after_at_against_the_start: R.track_first_ms_after_T0 != null ? +((last - n0) / sr * 1000 - R.track_first_ms_after_T0).toFixed(2) : null, asked_t: ho.t, at: ho.at, recorded_to: +((music.length + f0) / sr).toFixed(3), last_sound_ms_after_at: +((last - n0) / sr * 1000).toFixed(2), rms_db_2ms_windows_from_minus_30ms: rms, segs: tr.segs.slice(-4) }
      }
      if (endL) {
        // the resolve: the tap from the bar line on against end.wav (correlation), and where the bar line fell in the track
        const meta = hm.meta, bar = meta.bar_s
        R.end = { at: endL.at, hitAt: endL.hitAt, bars_from_loop_start: null as any }
        const x = music, n = idx(endL.at); let s0 = 0, s1 = 0
        for (let i = -480; i < 0; i++) s0 += x[n + i] * x[n + i]; for (let i = 0; i < 480; i++) s1 += x[n + i] * x[n + i]
        R.end.rms_db_10ms_before = +(10 * Math.log10(s0 / 480 + 1e-12)).toFixed(1); R.end.rms_db_10ms_after = +(10 * Math.log10(s1 / 480 + 1e-12)).toFixed(1)
        let step = 0; for (let i = -48; i <= 48; i++) step = Math.max(step, Math.abs(x[n + i] - x[n + i - 1])); R.end.step = +step.toFixed(4)
        void bar
      }
      return R
    }, standin)
    report = { slug, tap, endInfo, analysis: an, timeline: timeline.map((s) => [s.what, s.beat, s.t != null ? +Number(s.t).toFixed(2) : null, s.state, s.mode, s.pos, s.level, s.sync?.d_ms, s.sync?.engaged ? 'sync' : '', s.film ? s.film.t + (s.film.paused ? ' paused' : '') + (s.film.seeking ? ' seeking' : '') + ' r' + s.film.ready + (s.film.err ? ' ' + s.film.err : '') : 'no film', s.film?.src]) }
  }
} finally { await p.close().catch(() => {}); await b.disconnect() }
const f = OUT + mode + '-' + slug + '-' + new Date().toISOString().slice(11, 19).replace(/:/g, '') + '.json'
writeFileSync(f, JSON.stringify(report, null, 1))
console.log(JSON.stringify(report, null, mode === 'offline' ? 1 : 0))
console.log('report', f)
