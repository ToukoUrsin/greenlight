// retime: adopt the audio lane's measured grid (RUNS/biz/<slug>/audio/grid.json) into storyboard.json, so shots, blockouts and the edit agree on one clock.
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import type { Storyboard } from '../contracts/types.ts'
import { bizDir, loadDossier, log, readJson, writeJson } from './lib.ts'
import { validate, readSeconds } from './validate.ts'

/** What the audio grid broke in a board, judged on the board as it is now (planned = the lengths before the grid). */
export function gridProblems(sb: any, planned: number[] = []): string[] {
  const problems: string[] = [], last = sb.shots.at(-1), total = planned.reduce((a, b) => a + b, 0)
  for (const s of sb.shots) if ((s.type === 'blockout' || s.type === 'i2v') && s.dur > 5.05) problems.push(s.id + ' is a ' + s.type + ' shot of ' + s.dur.toFixed(2) + ' s; one clip is at most 5 s' + (planned.length ? ' (planned ' + planned[sb.shots.indexOf(s)].toFixed(2) + ' s)' : ''))
  if (last.dur < 2.45) problems.push('the end card ' + last.id + ' got ' + last.dur.toFixed(2) + ' s' + (planned.length ? ' (planned ' + planned.at(-1)!.toFixed(2) + ' s)' : '') + '; it needs 2.5 s')
  for (const s of sb.shots) if (s !== last && readSeconds(s) && s.dur < readSeconds(s) - 0.06) problems.push(s.id + ' carries ' + String(s.overlay.text).trim().split(/\s+/).length + ' words and got ' + s.dur.toFixed(2) + ' s; it needs ' + readSeconds(s).toFixed(1) + ' s')
  const hero = sb.shots.find((s: any) => s.role === 'hero'), heroPlanned = hero && planned.length ? planned.slice(0, sb.shots.indexOf(hero)).reduce((a, b) => a + b, 0) : null
  if (hero && heroPlanned != null && Math.abs(hero.t0 - heroPlanned) > 1.5) problems.push('the drop is at ' + hero.t0.toFixed(2) + ' s; the storyboard planned the hero at ' + heroPlanned.toFixed(2) + ' s of ' + total.toFixed(1) + ' s. Fix in the audio lane: choose the window of the track so the drop lands near ' + heroPlanned.toFixed(1) + ' s, then grid again with --endcard 2.5')
  return problems
}

export function retime(slug: string) {
  const dir = bizDir(slug)
  const gp = join(dir, 'audio', 'grid.json'), mp = join(dir, 'audio', 'music.json')
  if (!existsSync(gp)) throw new Error('no audio grid at ' + gp + ' (run: bun audio/cli.ts score --slug ' + slug + ' && bun audio/cli.ts grid --slug ' + slug + ')')
  const g = readJson<any>(gp)
  const sbPath = join(dir, 'storyboard.json')
  const sb = readJson<Storyboard>(sbPath) as any
  if (g.shots.length !== sb.shots.length) throw new Error('grid has ' + g.shots.length + ' shots, storyboard has ' + sb.shots.length + ': run the audio grid again with --shots ' + sb.shots.length)
  const before = sb.shots.map((s: any) => s.dur)
  // The grid follows the music; where that breaks a rule a film cannot break (end card under 2.5 s, one generated clip over 5 s, a price card under 1.5 s),
  // move the cut to the neighbouring beat. The cut into the hero stays on the drop.
  const bt: number[] = (g.beats ?? []).map(Number).filter((x: number) => isFinite(x))
  const cut = g.shots.map((c: any) => ({ t0: Number(c.t0), dur: Number(c.dur) }))
  const moves: string[] = []
  if (bt.length > 4) {
    const n = cut.length, heroI = sb.shots.findIndex((s: any) => s.role === 'hero')
    const isVideo = (i: number) => sb.shots[i].type === 'blockout' || sb.shots[i].type === 'i2v'
    const minDur = (i: number) => isVideo(i) ? 2.4 : readSeconds(sb.shots[i]) || 0.9
    const maxDur = (i: number) => isVideo(i) ? 5.0 : 6
    const prevBeat = (t: number) => [...bt].reverse().find(b => b < t - 0.08), nextBeat = (t: number) => bt.find(b => b > t + 0.08)
    // move the cut between shot i-1 and shot i to time nt, if both neighbours stay inside their limits and it is not the cut on the drop
    const move = (i: number, nt: number | undefined, why: string): boolean => {
      if (nt == null || i <= 0 || i >= n || i === heroI) return false
      const d = cut[i].t0 - nt, a = cut[i - 1].dur - d, b = cut[i].dur + d
      if (a < minDur(i - 1) - 0.05 || b < minDur(i) - 0.05 || (d < 0 && a > maxDur(i - 1) + 0.05) || (d > 0 && b > maxDur(i) + 0.05 && i !== n - 1)) return false
      moves.push('cut into ' + sb.shots[i].id + ' moved ' + cut[i].t0.toFixed(2) + ' -> ' + nt.toFixed(2) + ' s (' + why + ')')
      cut[i - 1].dur = a; cut[i].t0 = nt; cut[i].dur = b
      return true
    }
    for (let k = 0; k < 8 && cut[n - 1].dur < 2.5 - 0.02; k++) if (!move(n - 1, prevBeat(cut[n - 1].t0), 'end card needs 2.5 s')) break
    for (let i = 0; i < n; i++) for (let k = 0; k < 8 && isVideo(i) && cut[i].dur > 5.05; k++) {
      if (!(move(i + 1, i + 1 < n ? prevBeat(cut[i + 1].t0) : undefined, sb.shots[i].id + ' was over 5 s') || move(i, nextBeat(cut[i].t0), sb.shots[i].id + ' was over 5 s'))) break
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < 4 && cut[i].dur < minDur(i) - 0.02 && !isVideo(i); k++) {
      if (!(move(i + 1, nextBeat(cut[i + 1].t0), sb.shots[i].id + ' needs ' + minDur(i) + ' s') || move(i, prevBeat(cut[i].t0), sb.shots[i].id + ' needs ' + minDur(i) + ' s'))) break
    }
    if (moves.length) { g.shots.forEach((c: any, i: number) => { c.t0 = cut[i].t0; c.dur = cut[i].dur; c.beats = cut[i].dur / (g.beat_s || 60 / g.bpm) }); log(slug, 'retime moved cuts:', moves.join(' | ')) }
  }
  let beat = 0
  sb.shots.forEach((s: any, i: number) => {
    const c = g.shots[i]
    s.t0 = +c.t0.toFixed(4); s.dur = +c.dur.toFixed(4); s.beats = Math.round(c.beats * 2) / 2; s.beat0 = beat; beat += s.beats
    if (s.blockout && existsSync(join(dir, s.blockout))) { const sc = readJson<any>(join(dir, s.blockout)); sc.seconds = s.dur; writeJson(join(dir, s.blockout), sc) }
    if (s.scene) s.scene.seconds = s.dur
  })
  sb.duration_s = +(g.duration_s ?? (sb.shots.at(-1).t0 + sb.shots.at(-1).dur)).toFixed(4)
  // the music brief must not contradict the board it now belongs to
  const mPrompt = typeof sb.music?.prompt === 'string' ? sb.music.prompt.replace(/(drop[^.]{0,60}?\bat (?:exactly |about |around )?)(\d+(?:\.\d+)?)( ?(?:s\b|sec|seconds))/gi, (_m: string, a: string, _n: string, c: string) => a + Number(g.drop_s).toFixed(1) + c) : sb.music?.prompt
  sb.music = { ...sb.music, ...(mPrompt ? { prompt: mPrompt } : {}), bpm: +Number(g.bpm).toFixed(2), drop_s: g.drop_s, beats_file: 'audio/music.json', ...(existsSync(join(dir, 'audio', 'music.wav')) ? { file: 'audio/music.wav' } : {}) }
  const issues = validate(sb, loadDossier(slug))
  sb.director = { ...(sb.director ?? {}), retimed_at: new Date().toISOString(), retime: { analyzer: g.analyzer, drop_s: g.drop_s, planned_dur: before, moves }, valid: !issues.some(i => i.level === 'error'), issues }
  writeJson(sbPath, sb)
  const long = sb.shots.filter((s: any) => (s.type === 'blockout' || s.type === 'i2v') && s.dur > 4.05).map((s: any) => s.id + ' ' + s.dur.toFixed(2) + ' s')
  if (long.length) log(slug, 'video shots longer than a 4 s clip after retime (render 121 frames = 5 s on LTX, or the editor holds/slows the tail):', long.join(', '))
  // a grid that follows the music can break the plan (a late drop stretches the build and squeezes the end card): say so, with the fix
  const problems = gridProblems(sb, before)
  if (problems.length) log(slug, 'retime problems:', problems.join(' | '))
  sb.director.retime.problems = problems
  writeJson(sbPath, sb)
  return { slug, ok: !problems.length, problems, moves, duration_s: sb.duration_s, bpm: sb.music.bpm, drop_s: sb.music.drop_s, shots: sb.shots.map((s: any) => ({ id: s.id, t0: s.t0, dur: s.dur, beats: s.beats, role: s.role })), long_video_shots: long, issues }
}
