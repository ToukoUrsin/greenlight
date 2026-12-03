// How much of a film is full-frame moving picture, and which moment makes the poster (web lane).
// Reads the clean film at 2 frames a second, 36 px wide: a frame is "picture" when no single flat colour covers much of it
// (a type card on a flat colour is mostly one colour; a shot of a pour, a hand, a room is not).
//   bun web/tools/look.ts FILE           -> {picture_share, poster_t, frames:[...]}
export type Look = { picture_share: number; poster_t: number; duration: number; frames: { t: number; flat: number; detail: number; luma: number; change: number }[] };
export async function look(file: string): Promise<Look> {
  const pr = Bun.spawn(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file], { stdout: 'pipe' });
  const j: any = JSON.parse(await new Response(pr.stdout).text()); await pr.exited;
  const W0 = Number(j.streams?.[0]?.width) || 1080, H0 = Number(j.streams?.[0]?.height) || 1920, dur = Number(j.format?.duration) || 0;
  const w = 36, h = Math.max(2, Math.round((36 * H0) / W0 / 2) * 2);
  const p = Bun.spawn(['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-threads', '2', '-i', file, '-vf', 'fps=2,scale=' + w + ':' + h + ':flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdout: 'pipe', stderr: 'ignore' });
  const buf = new Uint8Array(await new Response(p.stdout).arrayBuffer()); await p.exited;
  const N = w * h, fs = Math.floor(buf.length / (N * 3)); const frames: Look['frames'] = []; let prevY: Float32Array | null = null; const chg: number[] = [];
  for (let i = 0; i < fs; i++) {
    const o = i * N * 3; const bins = new Map<number, number>(); let lum = 0, det = 0;
    const Y = new Float32Array(N);
    for (let k = 0; k < N; k++) { const r = buf[o + k * 3], g = buf[o + k * 3 + 1], b = buf[o + k * 3 + 2]; const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4); bins.set(key, (bins.get(key) || 0) + 1); Y[k] = 0.299 * r + 0.587 * g + 0.114 * b; lum += Y[k]; }
    // the largest flat colour, with its neighbouring bins (gentle gradients and grain count as the same colour)
    let best = 0, bestKey = 0; for (const [k, n] of bins) if (n > best) { best = n; bestKey = k; }
    let flat = 0; const br = bestKey >> 8, bg = (bestKey >> 4) & 15, bb = bestKey & 15;
    for (const [k, n] of bins) if (Math.abs((k >> 8) - br) <= 1 && Math.abs(((k >> 4) & 15) - bg) <= 1 && Math.abs((k & 15) - bb) <= 1) flat += n;
    for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) det += Math.abs(Y[y * w + x] - Y[y * w + x - 1]);
    let ch = 0; if (prevY) { for (let k = 0; k < N; k++) ch += Math.abs(Y[k] - prevY[k]); ch /= N; } prevY = Y; chg.push(ch);
    frames.push({ t: i / 2, flat: flat / N, detail: det / (h * (w - 1)), luma: lum / N, change: 0 });
  }
  // a wipe or a cut sits between two very different frames: posters come from a held moment
  frames.forEach((f, i) => { f.change = Math.max(chg[i] || 0, chg[i + 1] || 0); });
  const isPic = (f: Look['frames'][number]) => f.flat < 0.4 && f.luma > 28 && f.luma < 225;
  const share = frames.length ? frames.filter(isPic).length / frames.length : 0;
  // poster: the most picture-like moment away from the first second and the end card
  const D = dur || frames.length / 2; let pick = frames.find(f => f.t >= Math.min(2, D * 0.2)) || frames[0]; let bestS = -1;
  for (const f of frames) { if (f.t < Math.min(1.5, D * 0.1) || f.t > D * 0.88) continue; const lumOK = f.luma > 45 && f.luma < 215 ? 1 : 0.4; const s = (1 - f.flat) * Math.min(1, f.detail / 14) * lumOK * (f.change > 30 ? 0.2 : f.change > 18 ? 0.6 : 1); if (s > bestS) { bestS = s; pick = f; } }
  return { picture_share: Math.round(share * 100) / 100, poster_t: pick ? pick.t : 1, duration: D, frames };
}
if (import.meta.main) { const r = await look(process.argv[2]); console.log(JSON.stringify({ picture_share: r.picture_share, poster_t: r.poster_t, duration: r.duration, frames: r.frames.map(f => f.t + ':' + f.flat.toFixed(2) + '/' + f.detail.toFixed(0)).join(' ') })); }
