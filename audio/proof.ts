// proof: a clip with a white flash on every cut frame over the finished mix, so the sync can be checked by eye and ear, plus still plots.
import { readFileSync } from "node:fs";
import { dirname, basename, resolve } from "node:path";
import { REVIEW, bizAudio, ensure, exists, sh } from "./paths.ts";
import type { MixInfo } from "./mix.ts";
import { loadMusic } from "./score.ts";

export async function proof(o: { slug?: string; mix?: string }) {
  // --mix: any mix.json (or its directory, or its mix.wav), e.g. a studio film's WORK/audio/mix.json; beats and drop are then read from the cut list that was mixed
  const jp = o.mix ? [o.mix, `${o.mix}/mix.json`, o.mix.replace(/\.wav$/, ".json"), `${dirname(o.mix)}/mix.json`].map((p) => resolve(p)).find((p) => /\.json$/.test(p) && exists(p)) : `${bizAudio(o.slug!)}/mix.json`;
  if (!jp || !exists(jp)) throw new Error(`NO MIX for ${o.slug ?? o.mix}`);
  const info: MixInfo = JSON.parse(readFileSync(jp, "utf8"));
  let m: { beats: number[]; downbeats: number[]; drop_s: number; bpm: number; analyzer: string };
  if (o.mix) { let src: any = {}; try { src = JSON.parse(readFileSync((info as any).cuts_source, "utf8")); } catch {} const q = (a: any) => (Array.isArray(a) ? a.map((v: number) => v / info.fps) : []); m = { beats: q(src.beats_frames), downbeats: q(src.downbeats_frames), drop_s: typeof src.drop_frame === "number" ? src.drop_frame / info.fps : -1, bpm: src.bpm ?? 0, analyzer: "cut list" }; }
  else m = loadMusic(o.slug!) as any;
  const name = o.slug ?? (() => { const b = /\/biz\/([^/]+)\/studio\//.exec(jp); return b ? `studio-${b[1]}` : basename(dirname(jp)); })();
  ensure(REVIEW);
  const D = info.duration_s, W = 720, H = 1280, fps = info.fps, wy = 760, wh = 360, x = (t: number) => Math.round((t / D) * W);
  const cuts = [...new Map(info.events.map((e) => [e.cut_frame, e.cut_t])).entries()].sort((a, b) => a[0] - b[0]);
  const byCut = (f: number) => info.events.filter((e) => e.cut_frame === f).map((e) => e.kind).join(" + ");
  const font = "fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
  const esc = (s: string) => s.replace(/:/g, "\\:").replace(/'/g, "");
  const f: string[] = [];
  f.push(`color=c=0x0e0e0e:s=${W}x${H}:r=${fps}:d=${D}[bg]`);
  f.push(`[0:a]showwavespic=s=${W}x${wh}:colors=0x8fd3ff:split_channels=0[wav]`);
  const marks = [...m.beats.map((b) => `drawbox=x=${x(b)}:y=0:w=1:h=40:color=white@0.35:t=fill`), ...m.downbeats.map((b) => `drawbox=x=${x(b)}:y=0:w=2:h=70:color=white@0.7:t=fill`), ...cuts.map(([, t]) => `drawbox=x=${x(t)}:y=0:w=2:h=${wh}:color=yellow@0.9:t=fill`), ...(m.drop_s >= 0 ? [`drawbox=x=${x(m.drop_s)}:y=0:w=4:h=${wh}:color=red@0.9:t=fill`] : [])];
  f.push(`[wav]${marks.join(",")}[wavm]`);
  f.push(`[bg][wavm]overlay=0:${wy}[b1]`);
  f.push(`color=c=white:s=3x${wh + 40}:r=${fps}:d=${D}[ph]`);
  f.push(`[b1][ph]overlay=x='t/${D}*${W}':y=${wy - 20}[b2]`);
  const draw: string[] = [];
  for (const [fr] of cuts) draw.push(`drawbox=x=0:y=0:w=${W}:h=700:color=white:t=fill:enable='between(n,${fr},${fr + 1})'`);
  cuts.forEach(([fr, t], i) => { const nxt = i + 1 < cuts.length ? cuts[i + 1][0] : Math.round(D * fps); draw.push(`drawtext=${font}:text='${esc(`cut ${i + 1}  ${t.toFixed(3)} s  frame ${fr}`)}':x=40:y=300:fontsize=40:fontcolor=white:enable='between(n,${fr + 2},${nxt - 1})'`, `drawtext=${font}:text='${esc(byCut(fr))}':x=40:y=360:fontsize=34:fontcolor=0xffd84d:enable='between(n,${fr + 2},${nxt - 1})'`); });
  draw.push(`drawtext=${font}:text='${esc(`${name}  ${m.bpm} BPM  drop ${m.drop_s >= 0 ? m.drop_s.toFixed(2) + " s" : "-"}  beats by ${m.analyzer === "allin1" ? "All-In-One" : m.analyzer === "fast-grid" ? "fast grid (plan tempo, own tracker)" : m.analyzer === "cut list" ? "the film's cut list" : "fallback tracker"}`)}':x=40:y=40:fontsize=24:fontcolor=white@0.8`);
  draw.push(`drawtext=${font}:text='${esc(`flash = cut frame (2 frames). worst effect peak error ${info.worst_err_ms} ms. ${info.lufs} LUFS, true peak ${info.true_peak_db} dB`)}':x=40:y=${wy + wh + 50}:fontsize=20:fontcolor=white@0.8`);
  draw.push(`drawtext=${font}:text='yellow = cuts, red = drop, ticks = beats and downbeats':x=40:y=${wy + wh + 85}:fontsize=20:fontcolor=white@0.6`);
  f.push(`[b2]${draw.join(",")}[v]`);
  const mp4 = `${REVIEW}/${name}_sync_proof.mp4`;
  let r = await sh(["ffmpeg", "-v", "error", "-y", "-i", info.file, "-filter_complex", f.join(";"), "-map", "[v]", "-map", "0:a", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", String(fps), "-c:a", "aac", "-b:a", "256k", "-t", String(D), mp4]);
  if (r.code !== 0) throw new Error("proof clip failed: " + r.err.slice(-600));
  // stills: (1) the whole mix with markers and spectrogram, (2) a ±150 ms zoom of the effects stem around every cut, cut on the centre line
  const png = `${REVIEW}/${name}_mix.png`;
  r = await sh(["ffmpeg", "-v", "error", "-y", "-i", info.file, "-filter_complex", `[0:a]showwavespic=s=1800x360:colors=0x8fd3ff:split_channels=0,${marks.map((s) => s.replace(/x=(\d+)/, (_, v) => `x=${Math.round((+v * 1800) / W)}`)).join(",")}[w];[0:a]showspectrumpic=s=1800x440:legend=0:scale=log:fscale=log[s];[w][s]vstack`, "-frames:v", "1", png]);
  const zoom = `${REVIEW}/${name}_zoom.png`, zc = cuts.filter(([f]) => info.events.some((e) => e.cut_frame === f && e.kind !== "tick")).slice(0, 8), zw = 300, zh = 150;
  const tile = (inp: number, t: number, col: string, tag: string, i: number) => `[${inp}:a]atrim=start=${Math.max(0, t - 0.15)}:end=${t + 0.15},asetpts=PTS-STARTPTS,showwavespic=s=${zw}x${zh}:colors=${col}:split_channels=0:scale=sqrt[w${tag}${i}];color=c=0x101010:s=${zw}x${zh}[b${tag}${i}];[b${tag}${i}][w${tag}${i}]overlay,drawbox=x=${t < 0.15 ? Math.round((t / (t + 0.15)) * zw) : zw / 2}:y=0:w=1:h=${zh}:color=white:t=fill,drawbox=x=0:y=0:w=${zw}:h=${zh}:color=gray:t=1[${tag}${i}]`;
  const zf = zc.map(([, t], i) => tile(i, t, "0xffd84d", "z", i) + ";" + tile(i + zc.length, t, "0x8fd3ff", "y", i));
  const r2 = await sh(["ffmpeg", "-v", "error", "-y", ...zc.flatMap(() => ["-i", info.stems.sfx]), ...zc.flatMap(() => ["-i", info.file]), "-filter_complex", `${zf.join(";")};${zc.map((_, i) => `[z${i}]`).join("")}hstack=inputs=${zc.length}[top];${zc.map((_, i) => `[y${i}]`).join("")}hstack=inputs=${zc.length}[bot];[top][bot]vstack`, "-frames:v", "1", zoom]);
  return { clip: mp4, mix_png: r.code === 0 ? png : null, zoom_png: r2.code === 0 ? zoom : r2.err.slice(-300), cuts: cuts.length };
}
