#!/usr/bin/env bun
// Builds the web lane's stand-in bundle (flagged stand-in everywhere) so the pages can be built before real ads exist.
// Real CC0 photos from Wikimedia Commons (sources kept as evidence), the director lane's stand-in music + beat grid. No invented reviews.
//   bun web/tools/standin.ts            build into RUNS/web/standin/standin-web
//   bun web/tools/standin.ts --push URL  also ingest it (stand-in flag set)
//   bun web/tools/standin.ts --remove URL  delete it from that site
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
const RUNS = '/bulk3/runs/arctichack', OUT = RUNS + '/web/standin/standin-web', SLUG = 'standin-web';
const KEY = readFileSync(RUNS + '/env/web_key', 'utf8').trim();
const arg = (n: string) => { const i = process.argv.indexOf('--' + n); return i < 0 ? '' : process.argv[i + 1] || ''; };
const sh = async (cmd: string[]) => { const p = Bun.spawn(['nice', '-n', '10', ...cmd], { stdout: 'ignore', stderr: 'pipe' }); if ((await p.exited) !== 0) throw new Error(cmd.slice(0, 4).join(' ') + ': ' + (await new Response(p.stderr).text()).slice(-400)); };
if (arg('remove')) { const r = await fetch(arg('remove').replace(/\/$/, '') + '/api/biz/' + SLUG, { method: 'DELETE', headers: { 'x-gl-key': KEY } }); console.log('remove', r.status); process.exit(0); }
const build = !existsSync(OUT + '/preview.mp4') || process.argv.includes('--rebuild');
if (build) {
  for (const d of ['shots', 'audio', 'assets']) mkdirSync(join(OUT, d), { recursive: true });
  const SRC = JSON.parse(readFileSync(RUNS + '/learn/round1/photos/SOURCES.json', 'utf8')).filter((s: any) => s.license === 'CC0');
  const grid = JSON.parse(readFileSync(RUNS + '/biz/standin-roastery/audio/grid.json', 'utf8'));
  const music = JSON.parse(readFileSync(RUNS + '/biz/standin-roastery/audio/music.json', 'utf8'));
  writeFileSync(OUT + '/audio/grid.json', JSON.stringify({ ...grid, slug: SLUG })); writeFileSync(OUT + '/audio/music.json', JSON.stringify({ ...music, slug: SLUG, file: undefined }));
  const shots = grid.shots.map((s: any, i: number) => ({ id: 's' + (i + 1), t0: s.t0, dur: s.dur, photo: SRC[i % SRC.length] }));
  const parts: string[] = [];
  for (const s of shots) {
    const fr = Math.round(s.dur * 30), f = join(OUT, 'shots', s.id + '.mp4'), bdir = join(OUT, 'blockout', s.id); mkdirSync(bdir, { recursive: true });
    const zp = "scale=1620:2880:force_original_aspect_ratio=increase,crop=1620:2880,zoompan=z='1+0.10*on/" + fr + "':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=" + fr + ':s=1080x1920:fps=30,format=yuv420p';
    await sh(['ffmpeg', '-v', 'error', '-y', '-threads', '4', '-loop', '1', '-i', join(RUNS, 'learn/round1/photos', s.photo.file), '-vf', zp, '-frames:v', String(fr), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', f]);
    // stand-in for a blockout: the same move, flattened to grey shapes (NOT a Blender render; labelled stand-in)
    await sh(['ffmpeg', '-v', 'error', '-y', '-threads', '4', '-i', f, '-vf', 'scale=540:960,format=gray,gblur=sigma=9,elbg=codebook_length=5,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', join(bdir, 'blockout.mp4')]);
    parts.push("file '" + f + "'");
  }
  writeFileSync(OUT + '/concat.txt', parts.join('\n'));
  await sh(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', OUT + '/concat.txt', '-i', RUNS + '/biz/standin-roastery/audio/music.wav', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', OUT + '/final.mp4']);
  const wm = "drawtext=text='PREVIEW  greenlight':fontcolor=white@0.30:fontsize=64:x=mod(t*40\\,w)-300:y=h*0.30,drawtext=text='PREVIEW  greenlight':fontcolor=white@0.30:fontsize=64:x=w-mod(t*40\\,w)-200:y=h*0.62,drawbox=x=40:y=h-150:w=470:h=74:color=black@0.6:t=fill,drawtext=text='PREVIEW · stand-in':fontcolor=white:fontsize=40:x=64:y=h-132";
  await sh(['ffmpeg', '-v', 'error', '-y', '-threads', '6', '-i', OUT + '/final.mp4', '-vf', wm, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-c:a', 'copy', '-movflags', '+faststart', OUT + '/preview.mp4']);
  await sh(['ffmpeg', '-v', 'error', '-y', '-ss', '8.5', '-i', OUT + '/preview.mp4', '-frames:v', '1', '-q:v', '3', OUT + '/poster.jpg']);
  const t = new Date().toISOString();
  const evidence = shots.map((s: any, i: number) => ({ id: 'ph' + (i + 1), claim: 'Photo used in shot ' + s.id + ': ' + s.photo.title.replace(/^File:/, '') + ' (' + s.photo.license + ', Wikimedia Commons)', source_url: s.photo.page, source: 'commons.wikimedia.org', fetched_at: t, via: 'keenable-fetch' }));
  const dossier = { slug: SLUG, standin: true, name: 'Stand-in Goods', url: 'https://commons.wikimedia.org/', kind: 'smb', segment: 'stand-in', city: 'Helsinki', country: 'FI', lat: 60.1675, lon: 24.9427, language: 'en', one_liner: 'Not a real business. A test bundle the web lane built from CC0 Wikimedia Commons photos so the pages can be checked before real ads exist.', brand: { colors: ['#0B0D0C', '#F3F1EA', '#2BE47A'] }, products: [], images: [], reviews: [], competitor_ads: [], own_ads: { running: 0, has_video_ads: false }, history: [], signals: { score: 0, why: ['Stand-in: not scored'] }, evidence, keenable: { calls: 0, features: [], seconds: 0 }, created_at: t };
  const storyboard = { slug: SLUG, template: 'smb-product', aspect: '9:16', fps: 30, duration_s: grid.duration_s, concept: 'Stand-in: seven slow push-ins on CC0 product photos, cut on the beat grid the audio lane measured for its stand-in track.', hook: 'Stand-in ad. The real ones open on a customer quote.', why: shots.slice(0, 4).map((s: any, i: number) => ({ decision: 'Shot ' + s.id + ' uses a real public photo, not a generated one', evidence_id: 'ph' + (i + 1) })), palette: { bg: '#0B0D0C', fg: '#F3F1EA', accent: '#2BE47A' }, music: { mood: music.prompt?.mood || '', bpm: music.bpm, drop_s: music.drop_s }, shots: shots.map((s: any) => ({ id: s.id, t0: s.t0, dur: s.dur, type: 'blockout', engine: 'ffmpeg (stand-in)' })), end_card: { headline: 'Stand-in', cta: '', url: '' }, model: { video: 'none (stand-in)', lora: 'none' } };
  const status = { slug: SLUG, stage: 'published', started_at: t, updated_at: t, timings_s: {}, costs_usd: {}, shots_done: shots.length, shots_total: shots.length };
  writeFileSync(OUT + '/dossier.json', JSON.stringify(dossier, null, 1)); writeFileSync(OUT + '/storyboard.json', JSON.stringify(storyboard, null, 1)); writeFileSync(OUT + '/status.json', JSON.stringify(status, null, 1));
  console.log('built', OUT);
}
const url = arg('push').replace(/\/$/, '');
if (url) {
  const walk = (d: string, rel = ''): string[] => readdirSync(d).flatMap(f => statSync(join(d, f)).isDirectory() ? walk(join(d, f), rel + f + '/') : [rel + f]);
  const files = walk(OUT).filter(f => /\.(json|mp4|jpg)$/.test(f));
  files.sort((a, b) => (a === 'dossier.json' ? -1 : b === 'dossier.json' ? 1 : a.endsWith('.json') ? -1 : 1));
  for (const f of files) { const fd = new FormData(); fd.append(f, new File([await Bun.file(join(OUT, f)).arrayBuffer()], basename(f))); const r = await fetch(url + '/api/ingest/' + SLUG + '?standin=1', { method: 'POST', headers: { 'x-gl-key': KEY }, body: fd }); if (!r.ok) console.error(f, r.status, await r.text()); }
  console.log('pushed', files.length, 'files to', url + '/v/' + SLUG);
}
