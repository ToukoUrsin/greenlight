// One master chain for everything from 'ad' to the end: film, payment hit, game-world music, resolve.
// film <video> -> filmGain ┐
// music buffer -> musicGain ┼-> bus -> limiter (DynamicsCompressor, -1.5 dB ceiling-ish) -> out
// sfx buffer   -> sfxGain  ┘
class Engine {
  ctx: AudioContext | null = null
  bus!: GainNode; lim!: DynamicsCompressorNode
  filmGain!: GainNode; musicGain!: GainNode; sfxGain!: GainNode
  private filmEls = new WeakSet<HTMLMediaElement>()
  private bufs = new Map<string, AudioBuffer>()
  private music: { src: AudioBufferSourceNode; g: GainNode; t0: number; loopStart: number; loopEnd: number; looping: boolean; unloopAt: number | null } | null = null
  init() {
    if (this.ctx) return this.ctx
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    this.ctx = ctx
    this.bus = ctx.createGain(); this.bus.gain.value = 1
    this.lim = ctx.createDynamicsCompressor()
    this.lim.threshold.value = -2.5; this.lim.knee.value = 0; this.lim.ratio.value = 20; this.lim.attack.value = 0.002; this.lim.release.value = 0.12
    this.bus.connect(this.lim).connect(ctx.destination)
    this.filmGain = ctx.createGain(); this.musicGain = ctx.createGain(); this.sfxGain = ctx.createGain()
    this.filmGain.connect(this.bus); this.musicGain.connect(this.bus); this.sfxGain.connect(this.bus)
    this.sfxGain.gain.value = 0.9
    // browsers start an AudioContext only after a gesture: the presenter's first key press or click unlocks it
    const resume = () => { if (ctx.state !== 'running') void ctx.resume() }
    addEventListener('keydown', resume, true); addEventListener('pointerdown', resume, true)
    return ctx
  }
  get now() { return this.ctx?.currentTime ?? 0 }
  resume() { this.init(); if (this.ctx!.state !== 'running') void this.ctx!.resume() }
  attachFilm(el: HTMLMediaElement) {
    const ctx = this.init()
    if (this.filmEls.has(el)) return
    this.filmEls.add(el)
    ctx.createMediaElementSource(el).connect(this.filmGain)
  }
  async load(url: string) {
    if (this.bufs.has(url)) return this.bufs.get(url)!
    const ctx = this.init()
    const ab = await (await fetch(url)).arrayBuffer()
    const b = await ctx.decodeAudioData(ab)
    this.bufs.set(url, b); return b
  }
  ramp(g: GainNode, to: number, at: number, ms: number) {
    const p = g.gain; p.cancelScheduledValues(at); p.setValueAtTime(p.value, at); p.linearRampToValueAtTime(to, at + ms / 1000)
  }
  setFilm(v: number, ms = 60, at = this.now) { this.init(); this.ramp(this.filmGain, v, at, ms) }
  playSfx(url: string, at = this.now, gain = 1) {
    const b = this.bufs.get(url); if (!b || !this.ctx) return
    const s = this.ctx.createBufferSource(); s.buffer = b
    const g = this.ctx.createGain(); g.gain.value = gain; s.connect(g).connect(this.sfxGain); s.start(at)
  }
  /** start the music at ctx time 'at' from 'offset', looping [loopStart, loopEnd) until unloop(); a music already playing fades out over xfade s under it */
  startMusic(url: string, at: number, loopStart?: number, loopEnd?: number, offset = 0, xfade = 0.08) {
    const b = this.bufs.get(url); if (!b || !this.ctx) return false
    const had = !!this.music
    this.stopMusic(at, xfade)
    const s = this.ctx.createBufferSource(); s.buffer = b
    const looping = loopStart != null && loopEnd != null && loopEnd > loopStart
    if (looping) { s.loop = true; s.loopStart = loopStart!; s.loopEnd = loopEnd! }
    const g = this.ctx.createGain()
    // a start from silence is sample-exact (the hit is the first sample); over an old take it fades in
    if (had && xfade > 0.1) { g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(1, at + xfade) } else g.gain.value = 1
    s.connect(g).connect(this.musicGain)
    if (!had) { this.musicGain.gain.cancelScheduledValues(at); this.musicGain.gain.setValueAtTime(1, at) }
    s.start(at, offset)
    this.music = { src: s, g, t0: at - offset, loopStart: loopStart ?? 0, loopEnd: loopEnd ?? 0, looping, unloopAt: null }
    return true
  }
  /** position in the music file (seconds), following loops */
  musicPos(): number | null {
    const m = this.music; if (!m || !this.ctx) return null
    const el = this.ctx.currentTime - m.t0
    if (!m.looping || el < m.loopEnd) return el
    const L = m.loopEnd - m.loopStart
    if (m.unloopAt != null && this.ctx.currentTime >= m.unloopAt) {
      // after unloop, the source runs on linearly from where it was when it left the loop
      const u = m.unloopAt - m.t0
      const posAtUnloop = u < m.loopEnd ? u : m.loopStart + ((u - m.loopStart) % L)
      return posAtUnloop + (this.ctx.currentTime - m.unloopAt)
    }
    return m.loopStart + ((el - m.loopStart) % L)
  }
  /** let the music run out of its loop into the resolve; returns the ctx time when the loop end is passed (the resolve section starts) */
  unloop(): number | null {
    const m = this.music; if (!m || !this.ctx) return null
    if (!m.looping) return null
    const pos = this.musicPos()!
    m.src.loop = false
    const at = this.ctx.currentTime
    m.unloopAt = at
    // the source continues from pos to the end of the buffer; the loop end is reached after (loopEnd - pos) seconds if inside the loop
    return pos < m.loopEnd ? at + (m.loopEnd - pos) : at
  }
  duckMusic(to: number, at = this.now, ms = 500) { if (this.ctx) this.ramp(this.musicGain, to, at, ms) }
  stopMusic(at = this.now, fade = 0.08) {
    const m = this.music; if (!m || !this.ctx) return
    const t = Math.max(at, this.ctx.currentTime)
    m.g.gain.cancelScheduledValues(t); m.g.gain.setValueAtTime(m.g.gain.value, t); m.g.gain.linearRampToValueAtTime(0, t + fade)
    try { m.src.stop(t + fade + 0.02) } catch { /* already stopped */ }
    this.music = null
  }
  hasMusic() { return !!this.music }
}
export const audio = new Engine()
