// grid: cut times for N shots, snapped to beats and downbeats, with the hero reveal on the drop. The director and editor time shots from this.
import { writeFileSync, readFileSync } from "node:fs";
import { FPS, bizAudio, bizDir, round } from "./paths.ts";
import { loadMusic } from "./score.ts";
import type { MusicInfo } from "./analyze.ts";

export interface Cut { i: number; t: number; frame: number; beat_t: number; on: "start" | "downbeat" | "beat" | "drop"; err_ms: number }
export interface GridShot { id?: string; sfx?: string; i: number; t0: number; dur: number; f0: number; frames: number; beats: number; role: "open" | "build" | "hero" | "body" | "end"; accents: number[] }
export interface Grid { slug?: string; fps: number; duration_s: number; frames: number; bpm: number; beat_s: number; drop_s: number; drop_frame: number; hero_index: number; analyzer: string; cuts: Cut[]; shots: GridShot[]; beats: number[]; downbeats: number[]; note: string }
export interface GridOpts { shots?: number; hero?: number; endCardMin?: number; minShot?: number; fps?: number; plan?: { id?: string; role?: string; t0: number; dur: number; beats?: number; sfx?: string }[]; planDrop?: number }

/** Choose k cut points from cand (times) inside (a, b) so the pieces are as even as possible, downbeats preferred. */
function split(cand: { t: number; down: boolean }[], a: number, b: number, pieces: number, minDur: number, lastMin: number): number[] {
  if (pieces <= 1) return [];
  const c = cand.filter((x) => x.t > a + minDur - 1e-6 && x.t < b - Math.max(minDur, lastMin) + 1e-6), k = pieces - 1, ideal = (b - a) / pieces;
  if (c.length < k) return Array.from({ length: k }, (_, i) => a + ((i + 1) * (b - a)) / pieces);
  const cost = (d: number) => ((d - ideal) / ideal) ** 2;
  // dp[j][i]: best cost with j cuts placed, the last at candidate i
  const dp = Array.from({ length: k + 1 }, () => new Float64Array(c.length).fill(Infinity)), bk = Array.from({ length: k + 1 }, () => new Int32Array(c.length).fill(-1));
  for (let i = 0; i < c.length; i++) dp[1][i] = cost(c[i].t - a) - (c[i].down ? 0.12 : 0);
  for (let j = 2; j <= k; j++) for (let i = j - 1; i < c.length; i++) for (let p = j - 2; p < i; p++) {
    const d = c[i].t - c[p].t; if (d < minDur - 1e-6 || dp[j - 1][p] === Infinity) continue;
    const v = dp[j - 1][p] + cost(d) - (c[i].down ? 0.12 : 0);
    if (v < dp[j][i]) { dp[j][i] = v; bk[j][i] = p; }
  }
  let bi = -1, bv = Infinity;
  for (let i = 0; i < c.length; i++) { const v = dp[k][i] + cost(b - c[i].t); if (v < bv) { bv = v; bi = i; } }
  if (bi < 0) return Array.from({ length: k }, (_, i) => a + ((i + 1) * (b - a)) / pieces);
  const out: number[] = []; for (let j = k, i = bi; j >= 1; j--) { out.unshift(c[i].t); i = bk[j][i]; }
  return out;
}

export function gridFrom(m: MusicInfo, o: GridOpts): Grid {
  const fps = o.fps || m.fps || FPS, D = m.duration_s, N = Math.max(2, o.plan?.length || o.shots || 6), minShot = o.minShot ?? 0.8, endMin = o.endCardMin ?? Math.min(2.5, D / 3);   // director, 11:20 UTC: never an end card under 2.5 s
  const isDown = (t: number) => m.downbeats.some((d) => Math.abs(d - t) < 0.03);
  const cand = m.beats.map((t) => ({ t, down: isDown(t) }));
  const planHero = o.plan ? o.plan.findIndex((s) => s.role === "hero") : -1;
  const hero = Math.min(N - 2 >= 1 ? N - 2 : 1, Math.max(1, o.hero ?? (planHero > 0 ? planHero : Math.round((N * m.drop_s) / D))));
  let times: number[];
  if (o.plan && o.plan.length === N) {
    // follow the storyboard: map its planned times onto the measured track (planned drop -> real drop), then snap each cut to the nearest beat
    const pd = o.plan[hero].t0 || o.planDrop || m.drop_s, pEnd = o.plan[N - 1].t0 + o.plan[N - 1].dur;
    const map = (t: number) => (t <= pd ? (t / pd) * m.drop_s : m.drop_s + ((t - pd) / Math.max(0.1, pEnd - pd)) * (Math.min(D, m.drop_s + (pEnd - pd)) - m.drop_s));
    times = [0];
    for (let i = 1; i < N; i++) {
      if (i === hero) { times.push(m.drop_s); continue; }
      const want = map(o.plan[i].t0), lo = times[i - 1] + minShot, hi = i < hero ? m.drop_s - minShot : D - (i === N - 1 ? Math.min(endMin, 1.5) : minShot);
      const ok = cand.filter((c) => c.t >= lo - 1e-6 && c.t <= hi + 1e-6 && (i > hero ? c.t > m.drop_s + minShot - 1e-6 : true));
      const best = ok.length ? ok.reduce((b, c) => (Math.abs(c.t - want) - (c.down ? 0.05 : 0) < Math.abs(b.t - want) - (b.down ? 0.05 : 0) ? c : b)) : { t: Math.max(lo, Math.min(hi, want)) };
      times.push(best.t);
    }
  } else {
    // the end card cuts in on the last beat with energy (the final hit) when that leaves it 2.5 to 5 s
    const eh = m.end_hit_s !== undefined && D - m.end_hit_s >= endMin && D - m.end_hit_s <= 5 && N - hero >= 2 ? m.end_hit_s : undefined;
    const pre = split(cand, 0, m.drop_s, hero, minShot, minShot);
    const post = eh !== undefined ? [...split(cand, m.drop_s, eh, N - hero - 1, minShot, minShot), eh] : split(cand, m.drop_s, D, N - hero, minShot, endMin);
    times = [0, ...pre, m.drop_s, ...post];
  }
  const nearestBeat = (t: number) => m.beats.reduce((b, x) => (Math.abs(x - t) < Math.abs(b - t) ? x : b), m.beats[0] ?? t);
  const cuts: Cut[] = times.map((t, i) => {
    const frame = Math.round(t * fps), bt = i === 0 ? 0 : nearestBeat(t);
    return { i, t: round(frame / fps, 4), frame, beat_t: round(bt), on: i === 0 ? "start" : i === hero ? "drop" : isDown(t) ? "downbeat" : "beat", err_ms: round((frame / fps - (i === hero ? m.drop_s : bt)) * 1000, 1) };
  });
  const frames = Math.round(D * fps), beat = 60 / m.bpm;
  const shots: GridShot[] = cuts.map((c, i) => {
    const f1 = i + 1 < cuts.length ? cuts[i + 1].frame : frames, t1 = f1 / fps;
    return { id: o.plan?.[i]?.id, sfx: o.plan?.[i]?.sfx, i, t0: c.t, dur: round((f1 - c.frame) / fps, 4), f0: c.frame, frames: f1 - c.frame, beats: round((t1 - c.t) / beat, 2), role: i === 0 ? "open" : i === hero ? "hero" : i === N - 1 ? "end" : i < hero ? "build" : "body",
      accents: m.beats.filter((b) => b > c.t + 0.05 && b < t1 - 0.05).map((b) => round(b - c.t)) };
  });
  return { slug: m.slug, fps, duration_s: D, frames, bpm: m.bpm, beat_s: round(beat, 4), drop_s: m.drop_s, drop_frame: Math.round(m.drop_s * fps), hero_index: hero, analyzer: m.analyzer, cuts, shots, beats: m.beats, downbeats: m.downbeats,
    note: "cuts[i] starts shots[i]. t is frame-exact (frame / fps). The hero shot starts on the drop. accents are beat times inside a shot, relative to its start, for type and motion hits." };
}

export function grid(o: GridOpts & { slug: string }): Grid {
  // with a storyboard on disk (and no other shot count asked for) the grid follows its shots: same count, hero on the drop, lengths as planned
  let plan = o.plan, planDrop: number | undefined;
  if (!plan) try { const sb = JSON.parse(readFileSync(`${bizDir(o.slug)}/storyboard.json`, "utf8")); if (Array.isArray(sb.shots) && sb.shots.length >= 2 && (!o.shots || o.shots === sb.shots.length)) { plan = [...sb.shots].sort((a: any, b: any) => a.t0 - b.t0); planDrop = sb.music?.drop_s; } } catch {}
  const g = gridFrom(loadMusic(o.slug), { ...o, plan, planDrop });
  (g as any).source = plan ? "storyboard shots snapped to measured beats" : "even split on measured beats";
  writeFileSync(`${bizAudio(o.slug)}/grid.json`, JSON.stringify(g, null, 1));
  return g;
}

/** Snap any time to the nearest beat (or downbeat) of the track, frame-exact. */
export function snap(m: MusicInfo, t: number, to: "beat" | "downbeat" = "beat") {
  const arr = to === "downbeat" ? m.downbeats : m.beats, fps = m.fps || FPS;
  const b = arr.reduce((p, x) => (Math.abs(x - t) < Math.abs(p - t) ? x : p), arr[0] ?? t), frame = Math.round(b * fps);
  return { t: frame / fps, frame, beat_t: b };
}
