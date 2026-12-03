// ONE music from the hero ad to the end of the show. Lane: world-music. Notes: status/world-music.md.
// The founder, 15:44 / 15:46 EET: "the ad starts the music and then it goes on for the rest of the show". Nothing plays before the ad.
//
// Data: public/data/music/hero/<slug>/music.json + a.wav (the film part), bridge.wav (optional), loop.wav (loops on bar lines),
// end.wav (the resolve), stage.mp4 (the film with voice and effects only, no music). Written by tools/music/sync.ts.
// Levels: public/data/music/hero/levels.json. Flags: ?music=0 (off), ?music=old (the finale's own world-music as before),
// ?music=<slug> (play that folder whatever the hero is; "standin" is the test track), ?loud=world,orbit (those beats at full level).
//
// Two ways to play, decided per take by what the film element holds:
//   stage: the film is stage.mp4 (no music in it). a.wav starts with the film's first frame, then bridge, then the loop.
//   baked: no stage cut yet, the film plays its own mix. The loop comes in on the first bar line after the film is cut. Never doubled.
//
// The finale lane wired it (INTEGRATION.md 14:06 UTC) and owns the calls: preload(slug, ctx, musicGain) · start(video, in) on 'ad' ·
// join(video, in) on 'pay' · cut(ctxTime) where the film's sound ends · end() on the last key press (returns the ctx time of the bar
// line the resolve starts on; its final hit is meta.end_final_hit_at_s later) · track.play / nextBar / setLevel for its own moves.
// Levels per beat and the stop when the presenter steps back before 'ad' are done here (store subscription).
// handOver() (added 15:20 UTC for the last beat 'film', the 3D film with its own 120 BPM track): the hero track leaves on the next bar line,
// nothing after it; returns that bar line's ctx time, start the film's sound there. Unwired, the track fades out when 'film' opens (levels.json handover).
// THIS API IS IN USE: do not rename or change what a method returns.
import { BEATS } from '../beats'
import { useShow } from '../store'

export interface HeroMusicMeta {
  slug?: string; bpm?: number; bar_s: number
  a_s?: number; bridge_s?: number; loop_s?: number; end_s?: number
  files: { a?: string | null; bridge?: string | null; loop: string; end?: string | null; end_hit?: string | null }
  /** seconds from the start of end.wav to its final hit (the wordmark lands there); 0 when the hit is its first sample */
  end_final_hit_at_s?: number
  /** the film without music, relative to the folder; null while the film team has not written it */
  stage?: string | null
  /** trim of the whole track in dB (0 = as the film team mixed it) */
  gain_db?: number
  /** leave to the resolve only on every n-th bar line of the loop (1 = any bar line) */
  exit_every_bars?: number
  standin?: boolean
}
export interface Levels { film_db: number; speak_db: number; loud_db: number; end_db: number; loud: string[]; sync_bias_ms: number; /** 'end' = end.wav (groove, then the final hit); 'hit' = end_hit.wav (the final hit on the next bar line itself) */ ending: 'end' | 'hit'; /** film with its own mix: where the loop comes in after the cut: next 'beat' of the film's music (default), next 'bar', or the 'cut' itself */ baked_grid: 'beat' | 'bar' | 'cut'; /** beats on which another music takes over (the 3D film that ends the show): see handOver() */ handover: string[] }
const LEVELS: Levels = { film_db: 0, speak_db: -6, loud_db: 0, end_db: 0, loud: [], sync_bias_ms: 0, ending: 'end', baked_grid: 'beat', handover: ['film'] }

const XF_PRE = 0.003, XF_POST = 0       // the outgoing part fades over its last 3 ms before the bar line (the music agent's proved join, MUSIC.md)
const FADE_IN = 0.0005                  // a part that starts on a bar line: half a millisecond, the kick's attack begins 0.7 ms after the line
const gain = (dB: number) => Math.pow(10, dB / 20)

/** The scheduler. Pure Web Audio, so it runs the same on an AudioContext and an OfflineAudioContext (tools/music/check.ts). */
export class HeroTrack {
  readonly level: GainNode
  /** a | bridge | loop in ONE buffer: every join is the next sample, and the loop is the node's own loop */
  readonly body: AudioBuffer
  readonly endBuf: AudioBuffer | null
  readonly bar: number
  readonly step: number
  readonly loopStart: number
  readonly loopLen: number
  state: 'idle' | 'playing' | 'ending' | 'done' = 'idle'
  endAt: number | null = null
  /** counts play() calls: whoever follows the track sees when somebody else restarted it */
  plays = 0
  private voice: { src: AudioBufferSourceNode; g: GainNode } | null = null
  private endVoice: { src: AudioBufferSourceNode; g: GainNode } | null = null
  /** track position p (seconds, not wrapped by the loop) at ctx time t: p + (now - t) * r, last entry with t <= now */
  private segs: { t: number; p: number; r: number }[] = []
  /** ctx time of the latest play(): later than now while a jump is scheduled ahead */
  private jumpAt = 0

  constructor(readonly ctx: BaseAudioContext, dest: AudioNode, parts: { a?: AudioBuffer | null; bridge?: AudioBuffer | null; loop: AudioBuffer; end?: AudioBuffer | null }, meta: Pick<HeroMusicMeta, 'bar_s' | 'a_s' | 'bridge_s' | 'loop_s' | 'exit_every_bars'>) {
    const sr = ctx.sampleRate
    const len = (b: AudioBuffer | null | undefined, s?: number) => (b ? (s != null && s > 0 ? Math.round(s * sr) : b.length) : 0)
    const nA = len(parts.a, meta.a_s), nB = len(parts.bridge, meta.bridge_s), nL = len(parts.loop, meta.loop_s)
    const body = ctx.createBuffer(2, nA + nB + nL, sr)
    // Each part sits on its nominal frame, so bar lines stay exact. When the context runs at another rate than the files (44.1 against
    // 48 kHz) the decoder hands back a part a frame or two short: those frames are drawn on towards the first sample of what follows,
    // never left at zero (a one-sample hole is a tick on every join).
    const first = (b: AudioBuffer | null | undefined, c: number) => (b && b.length ? b.getChannelData(Math.min(c, b.numberOfChannels - 1))[0] : 0)
    const put = (b: AudioBuffer | null | undefined, at: number, n: number, next: AudioBuffer | null | undefined) => {
      if (!b) return
      for (let c = 0; c < 2; c++) {
        const x = body.getChannelData(c), src = b.getChannelData(Math.min(c, b.numberOfChannels - 1)), m = Math.min(n, b.length)
        x.set(src.subarray(0, m), at)
        const miss = n - m
        if (miss > 0 && miss <= 8 && m > 0) { const from = src[m - 1], to = first(next, c); for (let i = 0; i < miss; i++) x[at + m + i] = from + ((to - from) * (i + 1)) / (miss + 1) }
      }
    }
    put(parts.a, 0, nA, parts.bridge ?? parts.loop); put(parts.bridge, nA, nB, parts.loop); put(parts.loop, nA + nB, nL, parts.loop)
    this.body = body
    this.endBuf = parts.end ?? null
    this.bar = meta.bar_s
    this.step = meta.bar_s * Math.max(1, Math.round(meta.exit_every_bars ?? 1))
    // a loop start that is exactly a whole frame, so the node stays on its sample-exact path
    let ls = (nA + nB) / sr
    for (let i = 0; i < 4 && ls * sr !== nA + nB; i++) ls = ls * sr < nA + nB ? ls * (1 + Number.EPSILON) : ls * (1 - Number.EPSILON / 2)
    this.loopStart = ls
    this.loopLen = nL / sr
    this.level = ctx.createGain()
    this.level.connect(dest)
  }
  get loopEnd() { return this.loopStart + this.loopLen }

  /** start at ctx time 'when' from track position 'offset' (0 = the first sample of part A) */
  play(when: number, offset = 0) {
    const old = this.voice, now = this.ctx.currentTime
    let before: typeof this.segs = []
    if (old && this.state === 'playing' && when - XF_PRE > now) {
      // a jump scheduled ahead (the finale's jump to the bridge on a bar line): the outgoing part fades over its last 3 ms
      old.g.gain.cancelScheduledValues(when - XF_PRE); old.g.gain.setValueAtTime(1, when - XF_PRE); old.g.gain.linearRampToValueAtTime(0, when)
      try { old.src.stop(when + 0.005) } catch { /* already stopped */ }
      this.voice = null
      before = this.segs.filter((s) => s.t < when)     // until the jump the position is still the outgoing part's
    }
    this.kill(when, 0.03)
    this.plays++
    const ctx = this.ctx
    const src = ctx.createBufferSource(); src.buffer = this.body
    src.loop = true; src.loopStart = this.loopStart; src.loopEnd = this.body.duration + 1   // past the end = exactly the last frame
    const g = ctx.createGain()
    // from the first sample: as it is. On a bar line: half a millisecond. Anywhere else (joining a running film): 6 ms.
    const bars = (offset - this.loopStart) / this.bar, onBar = Math.abs(bars - Math.round(bars)) < 1e-6
    if (offset > 0) { g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(1, when + (onBar ? FADE_IN : 0.006)) } else g.gain.setValueAtTime(1, when)
    src.connect(g).connect(this.level)
    src.start(when, this.wrap(offset))
    this.voice = { src, g }
    this.segs = [...before, { t: when, p: offset, r: 1 }]
    this.jumpAt = when
    this.state = 'playing'; this.endAt = null
  }
  /** start on the loop (no part A): the film played its own music */
  playLoop(when: number) { this.play(when, this.loopStart) }

  wrap(p: number) { return p < this.loopEnd ? Math.max(0, p) : this.loopStart + ((p - this.loopStart) % this.loopLen) }
  /** track position at ctx time t, not wrapped */
  pos(t: number) {
    let s = this.segs[0]; if (!s) return 0
    for (const x of this.segs) { if (x.t <= t) s = x; else break }
    return s.p + (t - s.t) * s.r
  }
  /** move the track by deltaS (plus = forward) spread over overS seconds: a pitch change far below hearing, never a jump */
  nudge(now: number, deltaS: number, overS = 0.9) {
    const v = this.voice; if (!v || this.state !== 'playing' || this.jumpAt > now) return
    const t1 = now + 0.01, r = 1 + deltaS / overS, p1 = this.pos(t1)
    v.src.playbackRate.cancelScheduledValues(t1)
    v.src.playbackRate.setValueAtTime(r, t1); v.src.playbackRate.setValueAtTime(1, t1 + overS)
    this.segs = this.segs.filter((s) => s.t < t1)
    this.segs.push({ t: t1, p: p1, r }, { t: t1 + overS, p: p1 + overS * r, r: 1 })
  }
  /** back to exactly speed 1 from now on */
  steady(now: number) {
    const v = this.voice; if (!v) return
    if (this.jumpAt > now) return   // a jump scheduled ahead: the new part runs at speed 1 by itself, the old one is left as it is
    const p = this.pos(now)
    v.src.playbackRate.cancelScheduledValues(now); v.src.playbackRate.setValueAtTime(1, now)
    this.segs = this.segs.filter((s) => s.t < now)
    this.segs.push({ t: now, p, r: 1 })
  }
  /** ctx time of the first bar line at or after ctx time t (grid anchored on the loop start; speed 1 assumed from t on) */
  nextBar(t: number) {
    const p = this.pos(t)
    const k = Math.ceil((p - this.loopStart) / this.step - 1e-7)
    return t + (this.loopStart + k * this.step - p)
  }
  /** ctx time at which the track reaches position p (seconds from the first sample of part A) on its first pass; null when not playing or already past */
  timeOf(p: number, now: number): number | null {
    if (this.state !== 'playing') return null
    const cur = this.pos(now)
    return p >= cur ? now + (p - cur) : null
  }
  /** ctx time of the next start of the loop (its drop) after ctx time t */
  nextLoopStart(t: number): number | null {
    if (this.state !== 'playing') return null
    const p = this.pos(t)
    const k = Math.max(0, Math.ceil((p - this.loopStart) / this.loopLen - 1e-7))
    return t + (this.loopStart + k * this.loopLen - p)
  }
  /** leave the loop on the next bar line into the resolve (buf: another ending than end.wav); returns the ctx time of that bar line */
  end(now: number, lead = 0.05, buf: AudioBuffer | null = this.endBuf): number | null {
    if (this.state === 'ending' || this.state === 'done') return this.endAt
    const v = this.voice; if (!v || this.state !== 'playing') return null
    this.steady(now)
    const at = this.nextBar(Math.max(now, this.segs[0].t) + lead)
    v.g.gain.cancelScheduledValues(at - XF_PRE)
    v.g.gain.setValueAtTime(1, at - XF_PRE); v.g.gain.linearRampToValueAtTime(0, at + XF_POST)
    v.src.stop(at + XF_POST + 0.005)
    if (buf) {
      const src = this.ctx.createBufferSource(); src.buffer = buf
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(1, at + FADE_IN)
      src.connect(g).connect(this.level); src.start(at)
      src.onended = () => { if (this.endVoice?.src === src) { this.state = 'done'; this.endVoice = null } }
      this.endVoice = { src, g }
    }
    else v.src.onended = () => { if (this.state === 'ending' && this.endAt === at) this.state = 'done' }   // nothing after the bar line (handOver)
    this.voice = null
    this.state = 'ending'; this.endAt = at
    return at
  }
  /** stop whatever sounds with a fade */
  stop(now: number, fadeS = 0.3) { this.kill(now, fadeS); this.state = 'idle'; this.endAt = null }
  private kill(now: number, fadeS: number) {
    for (const v of [this.voice, this.endVoice]) {
      if (!v) continue
      v.src.onended = null
      try {
        v.g.gain.cancelScheduledValues(now); v.g.gain.setTargetAtTime(0, now, fadeS / 5)
        v.src.stop(now + fadeS + 0.02)
      } catch { /* never started or already stopped */ }
    }
    this.voice = null; this.endVoice = null
  }
  /** level of the whole track in dB, eased from wherever it is */
  setLevel(dB: number, at: number, ms = 600) {
    const p = this.level.gain
    p.cancelScheduledValues(at)
    if (ms <= 0) p.setValueAtTime(gain(dB), at); else p.setTargetAtTime(gain(dB), at, ms / 3000)
  }
}

// ---- the show's wiring ----
const LEAD = 0.1            // the track is scheduled this far ahead; the film is told to play so that its first frame meets it
const MAX_CORR = 0.004      // at most 4 ms of correction per second
const DEADBAND = 0.0015
const LAT_KEY = 'gl.hero.playLatency'
type Flag = 'on' | 'off' | 'old'

class HeroMusic {
  readonly flag: Flag
  private readonly forced: string | null
  private readonly loudQ: string[]
  meta: HeroMusicMeta | null = null
  levels: Levels = { ...LEVELS }
  track: HeroTrack | null = null
  ctx: AudioContext | null = null
  mode: 'stage' | 'baked' | null = null
  private dir = ''
  private stageUrl: string | null = null      // known
  private stageOut: string | null = null      // given to the film element
  private subs = new Set<() => void>()
  private gen = 0
  private film: { v: HTMLVideoElement; in: number } | null = null
  private timer = 0 as unknown as ReturnType<typeof setInterval>
  private loading: Promise<boolean> | null = null
  private hitBuf: AudioBuffer | null = null
  /** ctx time of the final hit of the resolve (the wordmark belongs there); null until end() was called */
  hitAt: number | null = null
  /** what happened, newest last (window.__heroMusic.log) */
  log: Record<string, unknown>[] = []
  sync = { engaged: false, d_ms: null as number | null, max_abs_ms: 0, corrections: 0, first_ms: null as number | null }

  constructor() {
    const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search)
    const m = q.get('music')
    this.flag = m === '0' || m === 'off' ? 'off' : m === 'old' ? 'old' : 'on'
    this.forced = m && this.flag === 'on' && m !== '1' && m !== 'on' ? m : null
    this.loudQ = (q.get('loud') || '').split(',').filter(Boolean)
    if (typeof window !== 'undefined') {
      ;(window as unknown as { __heroMusic: HeroMusic }).__heroMusic = this
      useShow.subscribe((s, p) => { if (s.beat !== p.beat) this.onBeat(s.beat) })
    }
  }
  private note(what: string, more: Record<string, unknown> = {}) { this.log.push({ what, t: this.ctx ? +this.ctx.currentTime.toFixed(4) : null, ...more }); if (this.log.length > 400) this.log.shift() }

  /** true: this module is the music of the finale (or music is switched off); the finale must not start its own */
  get owns() { return this.flag === 'off' || (this.flag === 'on' && !!this.track) }
  /** the film without music, once the track is loaded; null = play the film's own mix. Stable for useSyncExternalStore. */
  stageSrc = () => this.stageOut
  subscribe = (cb: () => void) => { this.subs.add(cb); return () => { this.subs.delete(cb) } }

  /** load the track of this hero. ctx and dest: the finale's AudioContext and bus, so film and music run on one clock. */
  preload(slug: string, ctx?: AudioContext, dest?: AudioNode): Promise<boolean> {
    if (this.flag !== 'on') return Promise.resolve(false)
    return (this.loading ??= this.load(this.forced || slug, ctx, dest).catch((e) => { console.warn('hero music', e); return false }))
  }
  private async load(slug: string, ctx0?: AudioContext, dest?: AudioNode) {
    const dir = './data/music/hero/' + slug + '/'
    const r = await fetch(dir + 'music.json', { cache: 'no-cache' })
    if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) { this.note('no track for ' + slug); return false }
    const meta = (await r.json()) as HeroMusicMeta
    if (!meta?.files?.loop || !(meta.bar_s > 0)) { this.note('bad music.json'); return false }
    try { const l = await fetch('./data/music/hero/levels.json', { cache: 'no-cache' }); if (l.ok) this.levels = { ...LEVELS, ...(await l.json()) } } catch { /* defaults */ }
    let ctx = ctx0
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: 'interactive' })
      const c = ctx, resume = () => { if (c.state !== 'running') void c.resume() }
      addEventListener('keydown', resume, true); addEventListener('pointerdown', resume, true)
    }
    const get = async (f?: string | null) => (f ? await ctx!.decodeAudioData(await (await fetch(dir + f)).arrayBuffer()) : null)
    const [a, bridge, loop, end, hit] = await Promise.all([get(meta.files.a), get(meta.files.bridge), get(meta.files.loop), get(meta.files.end), get(meta.files.end_hit).catch(() => null)])
    this.hitBuf = hit
    if (this.levels.ending === 'hit' && hit) meta.end_final_hit_at_s = 0     // the short ending: the hit is the bar line itself
    this.ctx = ctx; this.meta = meta; this.dir = dir
    this.track = new HeroTrack(ctx, dest ?? ctx.destination, { a, bridge, loop: loop!, end }, meta)
    this.track.setLevel(this.levelFor(useShow.getState().beat), 0, 0)
    this.stageUrl = meta.stage ? dir + meta.stage : null
    this.note('loaded', { slug, a_s: a?.duration, loop_s: loop!.duration, end_s: end?.duration, loopStart: this.track.loopStart, stage: this.stageUrl })
    this.publish()
    return true
  }
  /** hand the stage cut to the film element, but never while the film is on screen (it would reload under the audience) */
  private publish() {
    if (this.stageOut === this.stageUrl) return
    if (['ad', 'pay', 'world'].includes(useShow.getState().beat)) return
    this.stageOut = this.stageUrl
    this.subs.forEach((f) => f())
  }
  private isStage(v: HTMLVideoElement) {
    if (!this.stageOut) return false
    try { return new URL(this.stageOut, location.href).href === (v.currentSrc || v.src) } catch { return false }
  }

  private levelFor(beatId: string) {
    const L = this.levels, g = this.meta?.gain_db ?? 0
    if (beatId === 'ad' || beatId === 'pay') return g + L.film_db
    const b = BEATS.find((x) => x.id === beatId) as (typeof BEATS[number] & { loud?: boolean }) | undefined
    const loud = L.loud.includes(beatId) || this.loudQ.includes(beatId) || b?.loud === true
    return g + (loud ? L.loud_db : L.speak_db)
  }
  private onBeat(id: string) {
    const tr = this.track; if (!tr || !this.ctx) return
    const i = BEATS.findIndex((b) => b.id === id), ad = BEATS.findIndex((b) => b.id === 'ad')
    if (i < ad) { this.stop(300); this.film = null; this.publish(); return }
    if (id !== 'ad' && id !== 'pay') this.release()
    if ((this.levels.handover ?? []).includes(id)) {
      // another music owns this beat. Whoever starts it calls handOver() and starts on the bar line it returns; if nobody has by now,
      // the track goes at once, so two musics never sound together
      const g = this.gen
      setTimeout(() => {
        // (a resolve that is still sounding goes too; after handOver() there is nothing to do: hitAt is null and the loop ends on its bar line)
        const sounding = tr.state === 'playing' || (tr.state === 'ending' && this.hitAt != null)
        if (g !== this.gen || !sounding || useShow.getState().beat !== id || !this.ctx) return
        this.stop(250); tr.setLevel(-80, this.ctx.currentTime, 60)     // the level is set again by the next start(), join() or cut()
        this.note('left for beat ' + id + ' (nobody handed over)')
      }, 120)
      return
    }
    if (tr.state !== 'ending' && tr.state !== 'done') tr.setLevel(this.levelFor(id), this.ctx.currentTime, 700)
  }

  /** beat 'ad': a fresh take. Starts the film from 'inS' and, on the stage cut, part A with its first frame. false = not ours, play the film yourself. */
  start(v: HTMLVideoElement, inS = 0): boolean {
    const tr = this.track, ctx = this.ctx
    if (this.flag !== 'on' || !tr || !ctx) return false
    const g = ++this.gen
    this.release(); tr.stop(ctx.currentTime, 0.05)
    this.film = { v, in: inS }
    const stage = this.isStage(v)
    this.mode = stage ? 'stage' : 'baked'
    tr.setLevel(this.levelFor('ad'), ctx.currentTime, 0)
    const go = () => {
      if (g !== this.gen) return
      if (!stage) { void v.play().catch(() => {}); this.note('start baked'); return }
      if (!v.paused) v.pause()
      const lat = this.latency()
      const T0 = ctx.currentTime + LEAD
      tr.play(T0, 0)
      setTimeout(() => { if (g === this.gen) void v.play().catch(() => {}) }, Math.max(0, (LEAD - lat) * 1000))
      this.note('start stage', { T0, lat_ms: Math.round(lat * 1000) })
      this.follow(v, inS, g, true)
    }
    const seeked = () => {
      // the film must sit on its first frame before both are let go; a seek of an earlier beat may still be in flight (it is replaced),
      // and somebody else's play() during the wait is taken back
      const at = () => !v.seeking && Math.abs(v.currentTime - inS) <= 0.02
      let n = 0
      const tick = () => {
        if (g !== this.gen) return
        if (!at() && !v.paused) v.pause()
        if (at() || ++n > 60) {
          if (!at()) this.note('film not on its first frame after 3 s, started anyway', { t: v.currentTime })
          return go()
        }
        if (!v.seeking) v.currentTime = inS
        setTimeout(tick, 50)
      }
      if (!at()) { v.pause(); v.currentTime = inS }
      tick()
    }
    if (ctx.state === 'running') seeked(); else void ctx.resume().then(seeked)
    return true
  }
  /** beat 'pay' opened with the film already running and no music yet (stage cut): come in at the film's position */
  join(v: HTMLVideoElement, inS = 0): boolean {
    const tr = this.track, ctx = this.ctx
    if (this.flag !== 'on' || !tr || !ctx) return false
    if (tr.state === 'playing' || tr.state === 'ending') return true
    const g = ++this.gen
    this.film = { v, in: inS }
    const stage = this.isStage(v)
    this.mode = stage ? 'stage' : 'baked'
    if (!stage) return true
    tr.setLevel(this.levelFor('pay'), ctx.currentTime, 0)
    let n = 0
    const wait = setInterval(() => {
      if (g !== this.gen || ++n > 100) return clearInterval(wait)
      if (ctx.state !== 'running' || v.paused || v.seeking || v.readyState < 3) return
      clearInterval(wait)
      const p = Math.max(0, v.currentTime - inS) + 0.03
      tr.play(ctx.currentTime + 0.03, p)
      this.note('join stage', { p })
      this.follow(v, inS, g, false)
    }, 30)
    return true
  }
  /** the film's sound is gone from ctx time 'at' on (the cut into the world, or a later beat opened directly): music must be running */
  cut(at: number): boolean {
    if (!this.owns) return false
    const tr = this.track, ctx = this.ctx
    if (!tr || !ctx) return true
    this.release()
    if (tr.state === 'playing' || tr.state === 'ending') return true
    this.gen++
    const now = ctx.currentTime
    let when = Math.max(at, now + 0.005)
    const f = this.film
    if (f && this.mode === 'baked' && !f.v.paused && this.levels.baked_grid !== 'cut') {
      // the film's own music runs on the same grid: come in on its first beat (or bar line) after the cut, 30 ms of grace for a cut on the line
      const step = this.levels.baked_grid === 'bar' ? tr.bar : tr.bar / 4
      const ft = f.v.currentTime - f.in + (when - now)
      const g0 = ((tr.loopStart % step) + step) % step
      const fb = g0 + Math.ceil((ft - 0.03 - g0) / step) * step
      when = Math.max(now + 0.005, when + (fb - ft))
    }
    tr.setLevel(this.levelFor(useShow.getState().beat === 'ad' || useShow.getState().beat === 'pay' ? 'world' : useShow.getState().beat), now, 0)
    tr.playLoop(when)
    this.note('loop in', { when, mode: this.mode })
    return true
  }
  /** the last step of the show: the resolve starts on the next bar line, at full level. Returns the ctx time of that bar line
   *  (null: nothing is playing); the final hit is meta.end_final_hit_at_s later (this.hitAt). */
  end(): number | null {
    const tr = this.track, ctx = this.ctx
    if (this.flag !== 'on' || !tr || !ctx) return null
    this.release()
    if (tr.state === 'ending' || tr.state === 'done') return tr.endAt
    const short = this.levels.ending === 'hit' && !!this.hitBuf
    const at = tr.end(ctx.currentTime, 0.05, short ? this.hitBuf : tr.endBuf)
    if (at == null) return null
    this.hitAt = at + (this.meta?.end_final_hit_at_s ?? 0)
    tr.setLevel((this.meta?.gain_db ?? 0) + this.levels.end_db, Math.max(ctx.currentTime, at - 0.35), 300)
    this.note('end', { at, hitAt: this.hitAt, ending: short ? 'hit' : 'end' })
    return at
  }
  /** another music takes over (the 3D film that ends the show): the track leaves on the next bar line at least leadS ahead, its last 3 ms faded,
   *  nothing after it. Returns the ctx time of that bar line: start the other music exactly there (null: nothing was playing). */
  handOver(leadS = 0.05): number | null {
    const tr = this.track, ctx = this.ctx
    if (this.flag !== 'on' || !tr || !ctx) return null
    this.release()
    if (tr.state === 'ending' || tr.state === 'done') return tr.endAt
    const at = tr.end(ctx.currentTime, leadS, null)
    if (at != null) { this.hitAt = null; this.note('hand over', { at }) }
    return at
  }
  /** ctx time when the track reaches 'trackS' seconds (first pass; e.g. the second drop = the loop's first sample) */
  timeOf(trackS: number): number | null { return this.track && this.ctx ? this.track.timeOf(trackS, this.ctx.currentTime) : null }
  /** ctx time of the next drop (the loop starts with it, and again at every repeat) */
  nextDrop(): number | null { return this.track && this.ctx ? this.track.nextLoopStart(this.ctx.currentTime) : null }
  /** stop with a short fade (the presenter stepped back before the ad) */
  stop(fadeMs = 300) {
    const tr = this.track, ctx = this.ctx
    if (!tr || !ctx) return
    this.gen++; this.release()
    if (tr.state !== 'idle') { tr.stop(ctx.currentTime, fadeMs / 1000); this.note('stop') }
  }

  private latency() { let s = NaN; try { s = Number(localStorage.getItem(LAT_KEY)) } catch { /* private mode */ } return Number.isFinite(s) && s > 0 && s < LEAD ? s : 0.03 }
  private release() {
    clearInterval(this.timer)
    if (this.sync.engaged) { this.sync.engaged = false; if (this.track && this.ctx) this.track.steady(this.ctx.currentTime) }
  }
  /** once a second: how far is the track from the film, and at most 4 ms of it is taken out over the next second */
  private follow(v: HTMLVideoElement, inS: number, g: number, calibrate: boolean) {
    const tr = this.track!, ctx = this.ctx!
    clearInterval(this.timer)
    this.sync = { engaged: true, d_ms: null, max_abs_ms: 0, corrections: 0, first_ms: null }
    let ds: number[] = [], first = true, lastVt = -1, caught = false
    let plays = tr.plays
    this.timer = setInterval(() => {
      if (g !== this.gen || tr.state !== 'playing') return this.release()
      if (tr.plays !== plays) { this.note('track moved by the finale, sync released'); return this.release() }   // e.g. its jump to the bridge after the payment
      if (v.paused || v.seeking || v.ended) { ds = []; return }
      const vt = v.currentTime - inS, p = tr.pos(ctx.currentTime)
      if (vt < 0.03 || p < 0.03 || vt === lastVt) return
      if (vt < lastVt - 0.5) { this.note('film went back, sync released'); return this.release() }   // the film went round again: the music carries on
      lastVt = vt
      // ctx.currentTime moves in render quanta of 128 frames: on average it is half a quantum behind (measured against the film's own
      // sound in the GPU Chrome, 3 Dec: with half the device buffer here instead, the track sat 3 to 4.5 ms late)
      ds.push(p + 64 / ctx.sampleRate - vt)
      if (ds.length < (first ? 8 : 20)) return
      ds.sort((x, y) => x - y)
      const d = ds[ds.length >> 1] - this.levels.sync_bias_ms / 1000
      ds = []
      this.sync.d_ms = +(d * 1000).toFixed(2)
      if (Math.abs(d) > 1.5) { this.note('film and track apart, sync released', { d }); return this.release() }
      if (first && !caught && Math.abs(d) > 0.08) {
        // the start missed (the film was held up, or let go by someone else): the track goes to where the film is, once
        caught = true; calibrate = false
        const now = ctx.currentTime
        tr.play(now + 0.03, Math.max(0, v.currentTime - inS + 0.03 - 64 / ctx.sampleRate + this.levels.sync_bias_ms / 1000))
        plays = tr.plays; lastVt = -1
        this.note('start missed, track put on the film', { d_ms: this.sync.d_ms })
        return
      }
      if (first) {
        first = false; this.sync.first_ms = this.sync.d_ms
        // d > 0: the film came late, tell it to play earlier next time
        // (the first start on a machine takes most of the error, later ones half: one reading is good to a few ms only)
        if (calibrate && Math.abs(d) < 0.08) try { const had = localStorage.getItem(LAT_KEY) != null; localStorage.setItem(LAT_KEY, String(Math.min(LEAD - 0.005, Math.max(0.001, this.latency() + d * (had ? 0.5 : 0.8))))) } catch { /* private mode */ }
      } else this.sync.max_abs_ms = Math.max(this.sync.max_abs_ms, Math.abs(this.sync.d_ms))
      if (Math.abs(d) > DEADBAND) {
        const c = -Math.sign(d) * Math.min(Math.abs(d), MAX_CORR)
        tr.nudge(ctx.currentTime, c, 0.9); this.sync.corrections++
        this.note('sync', { d_ms: this.sync.d_ms, corr_ms: +(c * 1000).toFixed(2) })
      } else this.note('sync', { d_ms: this.sync.d_ms, corr_ms: 0 })
    }, 50)
  }
  info() { const tr = this.track, t = this.ctx?.currentTime ?? 0; return { flag: this.flag, owns: this.owns, mode: this.mode, state: tr?.state ?? null, t, pos: tr ? +tr.wrap(tr.pos(t)).toFixed(3) : null, endAt: tr?.endAt ?? null, level: tr ? +tr.level.gain.value.toFixed(3) : null, stage: this.stageOut, sync: this.sync, slug: this.meta?.slug, standin: !!this.meta?.standin } }
}

export const heroMusic = new HeroMusic()
