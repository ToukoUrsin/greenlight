// Frames and contact sheets from video files (ffmpeg), for the model to look at.
import { mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { sh } from './lib.ts'

const esc = (s: string) => s.replace(/[\\':%,\[\]=;]/g, ' ')

/** One labelled frame at time t, scaled to width w. */
export function frame(file: string, t: number, out: string, w = 360, label?: string): boolean {
  const vf = ['scale=' + w + ':-2']
  if (label) vf.push("drawtext=text='" + esc(label) + "':fontcolor=white:fontsize=" + Math.max(14, Math.round(w / 16)) + ':box=1:boxcolor=black@0.65:boxborderw=5:x=6:y=6')
  const r = sh('ffmpeg', ['-v', 'error', '-y', '-ss', Math.max(0, t).toFixed(3), '-i', file, '-frames:v', '1', '-update', '1', '-vf', vf.join(','), '-q:v', '3', out])
  return r.ok && existsSync(out)
}

/** A contact sheet: frames at the given times, tiled cols wide. Returns the sheet path or null. */
export function sheet(file: string, times: { t: number; label: string }[], out: string, opts: { cols?: number; w?: number } = {}): string | null {
  const cols = opts.cols ?? Math.min(times.length, 6), w = opts.w ?? 300
  const tmp = out.replace(/\.jpg$/, '') + '.frames'
  mkdirSync(tmp, { recursive: true })
  const ok: string[] = []
  times.forEach((x, i) => { const f = join(tmp, String(i).padStart(3, '0') + '.jpg'); if (frame(file, x.t, f, w, x.label)) ok.push(f) })
  if (!ok.length) return null
  // re-number so the image2 pattern has no gaps
  const rows = Math.ceil(ok.length / cols)
  const args = ['-v', 'error', '-y']
  for (const f of ok) args.push('-i', f)
  const r = sh('ffmpeg', [...args, '-filter_complex', ok.map((_, i) => '[' + i + ':v]').join('') + 'xstack=inputs=' + ok.length + ':layout=' + layout(ok.length, cols) + ':fill=black[v]', '-map', '[v]', '-frames:v', '1', '-update', '1', '-q:v', '3', out])
  if (ok.length === 1) { sh('cp', [ok[0], out]); return out }
  return r.ok && existsSync(out) ? out : (void rows, null)
}

// xstack layout for a grid of equal tiles
function layout(n: number, cols: number): string {
  const parts: string[] = []
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols)
    const x = c === 0 ? '0' : Array.from({ length: c }, (_, k) => 'w' + k).join('+')
    const y = r === 0 ? '0' : Array.from({ length: r }, (_, k) => 'h' + (k * cols)).join('+')
    parts.push(x + '_' + y)
  }
  return parts.join('|')
}

export function loudness(file: string): { mean_db: number | null; max_db: number | null } {
  const r = sh('ffmpeg', ['-v', 'info', '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-'])
  const m = r.out.match(/mean_volume: (-?[\d.]+) dB/), x = r.out.match(/max_volume: (-?[\d.]+) dB/)
  return { mean_db: m ? Number(m[1]) : null, max_db: x ? Number(x[1]) : null }
}
