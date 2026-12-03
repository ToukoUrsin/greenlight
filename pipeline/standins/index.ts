// Pipeline stand-ins: used only when the owning lane's CLI is missing or fails. Every output they make is marked
// standin (status.json standins[], ledger standin:true, dossier/storyboard "standin" field). Real data only:
// the stand-in dossier holds only what the business's own site says, with its URL as the source.
import { join, extname } from 'path';
import { writeFileSync } from 'fs';
import { bizDir, mkdirp, nowIso, readJSON, writeJSON, exists, normUrl, nonEmpty } from '../lib/common.ts';
import { run } from '../lib/proc.ts';

const FONT_BOLD = '/home/ubuntu/.local/share/fonts/inter/Inter-Bold.otf';
const FONT = exists(FONT_BOLD) ? FONT_BOLD : '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const attr = (tag: string, a: string) => tag.match(new RegExp(a + '\\s*=\\s*["\']([^"\']*)["\']', 'i'))?.[1];
const decode = (s = '') => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
function meta(html: string, key: string) {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const t = m[0]; const k = (attr(t, 'property') || attr(t, 'name') || '').toLowerCase();
    if (k === key) return decode(attr(t, 'content'));
  }
}

export async function probe(file: string): Promise<{ w: number; h: number; dur?: number }> {
  const r = await run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file]);
  try { const j = JSON.parse(r.stdout); return { w: j.streams?.[0]?.width || 0, h: j.streams?.[0]?.height || 0, dur: Number(j.format?.duration) || undefined }; } catch { return { w: 0, h: 0 }; }
}

export async function standinDossier(slug: string, url: string, opts: { maxImages?: number } = {}) {
  const dir = mkdirp(bizDir(slug)); mkdirp(join(dir, 'assets'));
  const u = normUrl(url); const t0 = Date.now();
  const res = await fetch(u, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
  const html = await res.text(); const finalUrl = res.url || u; const fetched_at = nowIso();
  const title = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const siteName = meta(html, 'og:site_name') || title.split(/[|\-–—:]/)[0].trim() || slug;
  const desc = meta(html, 'description') || meta(html, 'og:description') || '';
  const theme = meta(html, 'theme-color');
  const lang = (html.match(/<html[^>]*\blang=["']([a-z]{2})/i)?.[1] || 'en').toLowerCase();
  // candidate images: og/twitter first, then <img> in page order
  const cands: string[] = [];
  for (const k of ['og:image', 'og:image:url', 'twitter:image']) { const v = meta(html, k); if (v) cands.push(v); }
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const t = m[0]; const src = attr(t, 'src') || attr(t, 'data-src') || (attr(t, 'srcset') || '').split(',').pop()?.trim().split(' ')[0];
    if (src && !/\.svg|data:|pixel|spacer|tracking|facebook\.com\/tr/i.test(src)) cands.push(decode(src));
  }
  const images: any[] = []; const seen = new Set<string>();
  for (const c of cands) {
    if (images.length >= (opts.maxImages ?? 6)) break;
    let abs: string; try { abs = new URL(c, finalUrl).href; } catch { continue; }
    if (seen.has(abs)) continue; seen.add(abs);
    try {
      const r = await fetch(abs, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) continue; const buf = new Uint8Array(await r.arrayBuffer()); if (buf.length < 15000) continue;
      const ct = r.headers.get('content-type') || ''; const ext = ct.includes('png') ? '.png' : ct.includes('webp') ? '.webp' : ct.includes('avif') ? '.avif' : '.jpg';
      const rel = `assets/site-${images.length + 1}${ext}`; writeFileSync(join(dir, rel), buf);
      let { w, h } = await probe(join(dir, rel));
      if (ext !== '.jpg' && w) { // normalise to jpg so every tool can read it
        const jr = rel.replace(extname(rel), '.jpg'); await run(['ffmpeg', '-y', '-v', 'error', '-i', join(dir, rel), '-frames:v', '1', '-q:v', '2', join(dir, jr)]);
        if (nonEmpty(join(dir, jr))) { images.push({ file: jr, source_url: abs, kind: 'product', w, h, note: 'stand-in: image from the site, kind not classified' }); continue; }
      }
      if (w < 300 || h < 300) continue;
      images.push({ file: rel, source_url: abs, kind: 'product', w, h, note: 'stand-in: image from the site, kind not classified' });
    } catch {}
  }
  const evidence: any[] = [];
  if (desc) evidence.push({ id: 'e1', claim: 'How the business describes itself on its own site', quote: desc, source_url: finalUrl, source: new URL(finalUrl).hostname, fetched_at, via: 'standin-fetch' });
  if (title) evidence.push({ id: 'e2', claim: 'Site title', quote: title, source_url: finalUrl, source: new URL(finalUrl).hostname, fetched_at, via: 'standin-fetch' });
  const d = {
    slug, name: siteName, url: finalUrl, kind: 'smb', segment: 'unknown', language: lang,
    one_liner: desc.slice(0, 160), brand: { colors: theme ? [theme] : [] }, products: [], images, reviews: [], competitor_ads: [],
    own_ads: { running: 0, has_video_ads: false }, history: [], signals: { score: 0, why: ['stand-in dossier: not scored'] },
    evidence, keenable: { calls: 0, cost_usd: 0, features: [], seconds: (Date.now() - t0) / 1000 }, created_at: nowIso(),
    standin: 'pipeline stand-in dossier (plain fetch of the homepage; no Keenable, no reviews). Replace with bun hunter/cli.ts dossier.',
  };
  writeJSON(join(dir, 'dossier.json'), d);
  return d;
}

export function standinStoryboard(slug: string, opts: { shots?: number } = {}) {
  const dir = bizDir(slug); const d = readJSON<any>(join(dir, 'dossier.json'));
  const imgs = (d.images || []).filter((i: any) => i.kind !== 'logo' && i.kind !== 'screenshot');
  const n = Math.max(3, Math.min(opts.shots ?? 4, 6));
  const shots: any[] = []; let t = 0; const dur = 3;
  const review = (d.reviews || [])[0];
  for (let i = 0; i < n - 1; i++) {
    const img = imgs.length ? imgs[i % imgs.length] : undefined;
    const overlay = i === 0 ? (review ? { kind: 'quote', text: review.quote.slice(0, 90), attribution: review.author || review.source, evidence_id: review.evidence_id } : { kind: 'title', text: d.name })
      : i === 1 && d.one_liner ? { kind: 'title', text: d.one_liner.split(/[.!?]/)[0].slice(0, 60), evidence_id: d.evidence?.[0]?.id } : { kind: 'none' };
    shots.push({ id: 's' + (i + 1), t0: t, dur, type: img ? 'i2v' : 'mg', source_image: img?.file, prompt: 'slow push in, soft natural light, small physical motion', camera: 'slow push in', overlay });
    t += dur;
  }
  shots.push({ id: 's' + n, t0: t, dur, type: 'mg', overlay: { kind: 'cta', text: d.name } }); t += dur;
  const sb = {
    slug, template: d.kind === 'tech' ? 'tech-launch' : 'smb-product', aspect: '9:16', fps: 30, duration_s: t,
    concept: 'stand-in: their own photos, their own words', hook: shots[0].overlay.text || d.name,
    why: (d.evidence || []).slice(0, 2).map((e: any) => ({ decision: 'copy comes from the business\'s own site', evidence_id: e.id })),
    palette: { bg: '#111111', fg: '#F5F2EA', accent: d.brand?.colors?.[0] || '#E8C547' },
    music: { mood: 'warm, unhurried' }, shots, end_card: { headline: d.name, cta: 'Visit', url: d.url.replace(/^https?:\/\//, '').replace(/\/$/, '') },
    model: { video: 'standin-ffmpeg-moving-still', lora: 'none' },
    standin: 'pipeline stand-in storyboard (no director). Replace with bun director/cli.ts storyboard.',
  };
  writeJSON(join(dir, 'storyboard.json'), sb);
  return sb;
}

/** Moving still (slow push) from a photo, 1080x1920, 30 fps. Stand-in for i2v / blockout / 3d shots. */
export async function movingStill(image: string, out: string, seconds: number, opts: { log?: string; seed?: number } = {}) {
  // slow lateral drift across a 1.12x scaled photo (crop pan: an order of magnitude faster than zoompan on a loaded box)
  const frames = Math.round(seconds * 30); const dir = (opts.seed || 0) % 2 ? -1 : 1; const T = seconds.toFixed(3);
  const x = `(iw-ow)/2+${dir}*(iw-ow)/2*(2*t/${T}-1)*0.9`;
  // decode and scale the (often huge) photo once, then loop the small frame
  const small = out.replace(/\.mp4$/, '') + '.still.png';
  const pre = await run(['ffmpeg', '-y', '-v', 'error', '-i', image, '-frames:v', '1', '-vf', 'scale=1210:2150:force_original_aspect_ratio=increase,crop=1210:2150', small], { log: opts.log });
  if (pre.code !== 0) return pre;
  const vf = `crop=1080:1920:x='${x}':y='(ih-oh)/2',format=yuv420p`;
  return run(['ffmpeg', '-y', '-v', 'error', '-loop', '1', '-framerate', '30', '-i', small, '-vf', vf, '-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-r', '30', out], { log: opts.log, nice: true, timeoutMs: 120000 });
}

/** A flat colour card (stand-in for Remotion mg shots); text is drawn later by the edit stand-in. */
export async function colorCard(color: string, out: string, seconds: number, log?: string) {
  const c = color.replace('#', '0x');
  return run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=${c}:s=1080x1920:r=30:d=${seconds}`, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', out], { log, nice: true });
}

function wrap(text: string, n = 22) {
  const words = text.split(/\s+/); const lines: string[] = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > n) { if (cur) lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
  if (cur) lines.push(cur); return lines.slice(0, 5).join('\n');
}

/** Stand-in editor: concat shots, real type via drawtext, music if present, watermark preview, poster. */
export async function standinEdit(slug: string, opts: { log?: string; draft?: boolean } = {}) {
  const dir = bizDir(slug); const sb = readJSON<any>(join(dir, 'storyboard.json'));
  const tmp = mkdirp(join(dir, 'edit-standin')); const parts: string[] = [];
  const fg = (sb.palette?.fg || '#F5F2EA').replace('#', '0x'); const bg = sb.palette?.bg || '#111111';
  for (const s of sb.shots) {
    let src = s.file && exists(s.file) ? s.file : exists(join(dir, 'shots', s.id + '.mp4')) ? join(dir, 'shots', s.id + '.mp4') : '';
    if (!src) { src = join(tmp, s.id + '-card.mp4'); await colorCard(bg, src, s.dur, opts.log); }
    const text = s.overlay && s.overlay.kind !== 'none' ? (s.overlay.text || '') + (s.overlay.attribution ? '\n- ' + s.overlay.attribution : '') : '';
    const tf = join(tmp, s.id + '.txt'); writeFileSync(tf, wrap(text));
    const isCard = !s.file && !exists(join(dir, 'shots', s.id + '.mp4'));
    const draw = text ? `,drawtext=fontfile=${FONT}:textfile=${tf}:fontcolor=${fg}:fontsize=${isCard ? 84 : 68}:line_spacing=18:x=(w-text_w)/2:y=${isCard ? '(h-text_h)/2' : 'h*0.68'}:box=${isCard ? 0 : 1}:boxcolor=black@0.35:boxborderw=28` : '';
    const out = join(tmp, s.id + '.mp4');
    const r = await run(['ffmpeg', '-y', '-v', 'error', '-i', src, '-t', String(s.dur), '-vf', `scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,tpad=stop_mode=clone:stop_duration=${s.dur}${draw},format=yuv420p`, '-t', String(s.dur), '-an', '-c:v', 'libx264', '-preset', opts.draft ? 'ultrafast' : 'veryfast', '-crf', '20', out], { log: opts.log, nice: true });
    if (r.code !== 0) throw new Error('standin edit shot ' + s.id + ' failed: ' + r.stderr.slice(-300));
    parts.push(out);
  }
  const list = join(tmp, 'list.txt'); writeFileSync(list, parts.map(p => `file '${p}'`).join('\n'));
  const music = [join(dir, 'audio', 'mix.mp3'), join(dir, 'audio', 'music.mp3'), sb.music?.file].find(p => p && exists(p));
  const total = sb.shots.reduce((a: number, s: any) => a + s.dur, 0);
  const final = join(dir, 'final.mp4');
  const args = ['ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list];
  if (music) args.push('-i', music, '-map', '0:v', '-map', '1:a', '-af', `afade=t=out:st=${Math.max(0, total - 1)}:d=1`, '-c:a', 'aac', '-b:a', '192k', '-shortest');
  args.push('-c:v', 'copy', '-movflags', '+faststart', final);
  let r = await run(args, { log: opts.log }); if (r.code !== 0) throw new Error('standin concat failed: ' + r.stderr.slice(-300));
  const wm = join(tmp, 'wm.txt'); writeFileSync(wm, 'PREVIEW  GREENLIGHT');
  r = await run(['ffmpeg', '-y', '-v', 'error', '-i', final, '-vf', `drawtext=fontfile=${FONT}:textfile=${wm}:fontcolor=white@0.55:fontsize=64:x=(w-text_w)/2:y=h*0.12,drawtext=fontfile=${FONT}:textfile=${wm}:fontcolor=white@0.55:fontsize=64:x=(w-text_w)/2:y=h*0.86`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-c:a', 'copy', '-movflags', '+faststart', join(dir, 'preview.mp4')], { log: opts.log, nice: true });
  if (r.code !== 0) throw new Error('standin watermark failed: ' + r.stderr.slice(-300));
  await run(['ffmpeg', '-y', '-v', 'error', '-ss', '1', '-i', final, '-frames:v', '1', '-q:v', '3', join(dir, 'poster.jpg')], { log: opts.log });
  return { final, preview: join(dir, 'preview.mp4'), poster: join(dir, 'poster.jpg'), music: !!music };
}
