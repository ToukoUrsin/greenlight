// prep.ts: turns real pipeline output into footage slots for the film (RUNS/demo/footage/<slot>.mp4 + <slot>.marks.json).
//   bun demo/film/prep.ts ad SLUG SLOT [--from S] [--file F] [--standin]   cold-ad -> 1920x1080 master (ad centred, its own blurred frame behind, sound kept); sponsor-* -> 792x1408, silent
//   bun demo/film/prep.ts wipe SLUG SHOT N [--standin]                      blockout/<SHOT>/blockout.mp4 + shots/<SHOT>.mp4 -> blockout-N.mp4 + ltx-N.mp4 (same length, looped to 11 s)
//   bun demo/film/prep.ts wall [--studio] [--exclude a,b] [--only a,b] [--swap slug=file]  every RUNS/biz/*/final.mp4 (no stand-ins, no sponsors, not film.json wall.exclude) -> wall.mp4, 3840x2160, each ad once
//   bun demo/film/prep.ts cands [--round round1]                            six real candidate clips of the fine-tune round (3 selected, 3 not) -> cands.mp4, judge scores in cands.marks.json
//   bun demo/film/prep.ts frame SLOT FILE AT                                one frame of a video -> <slot>.jpg
//   bun demo/film/prep.ts lora --v0 F --v1 F [--loss F.png]                 -> lora-v0.mp4, lora-v1.mp4, loss-curve.png
//   bun demo/film/prep.ts put SLOT FILE [--from S] [--to S]                 any file into a slot as it is (video is re-encoded, images copied)
//   bun demo/film/prep.ts status                                            which slots are filled, from what, when
// ffmpeg runs niced with few threads: the box is shared.
import fs from 'fs'
import { spawnSync, spawn } from 'child_process'
const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack'
const OUT = RUNS + '/demo/footage'; fs.mkdirSync(OUT, { recursive: true })
const a = process.argv.slice(2), cmd = a[0]
const flag = (n: string) => { const i = a.indexOf('--' + n); return i >= 0 ? (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : '1') : undefined }
const pos = a.filter((x, i) => i > 0 && !x.startsWith('--') && !(a[i - 1].startsWith('--') && !['--standin'].includes(a[i - 1])))
// GL_FARM=1 (default since 13:20 UTC, director 14:48 EET): every ffmpeg job runs on the farm (factory/farm.ts ffmpeg), not on the box; GL_FARM=0 for the old local path
const FARMED = process.env.GL_FARM !== '0', FARM_TS = new URL('../../factory/farm.ts', import.meta.url).pathname
const ffCmd = (args: string[]): [string, string[]] => FARMED ? ['bun', [FARM_TS, 'ffmpeg', '--', '-y', '-loglevel', 'error', ...args]] : ['nice', ['-n', '10', 'ffmpeg', '-y', '-loglevel', 'error', '-threads', '8', ...args]]
const ff = (args: string[]) => { const [c, a] = ffCmd(args); const r = spawnSync(c, a, { stdio: 'inherit' }); if (r.status !== 0) throw new Error('ffmpeg failed') }
const probe = (f: string) => { const j = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', f]).stdout.toString()); return { w: j.streams[0].width as number, h: j.streams[0].height as number, dur: +j.format.duration } }
const note = (slot: string, m: any) => fs.writeFileSync(OUT + '/' + slot + '.marks.json', JSON.stringify({ slot, prepared_at: new Date().toISOString(), ...m }, null, 1))
const X = ['-c:v', 'libx264', '-preset', 'fast', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', '30', '-movflags', '+faststart']
const need = (f: string) => { if (!fs.existsSync(f)) { console.error('missing: ' + f); process.exit(1) } return f }

if (cmd === 'ad') {
  const [slug, slot] = pos; const src = need(flag('file') || RUNS + '/biz/' + slug + '/final.mp4'); const from = flag('from') || '0'
  if (slot === 'cold-ad') ff(['-ss', from, '-i', src, '-filter_complex', '[0:v]split[a][b];[a]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,gblur=sigma=48,eq=brightness=-0.22:saturation=0.85[bg];[b]scale=-2:1080:flags=lanczos[fg];[bg][fg]overlay=(W-w)/2:0,format=yuv420p[v]', '-map', '[v]', '-map', '0:a?', ...X, '-c:a', 'aac', '-b:a', '192k', OUT + '/' + slot + '.mp4'])
  else ff(['-ss', from, '-i', src, '-vf', 'scale=792:1408:force_original_aspect_ratio=increase:flags=lanczos,crop=792:1408', '-an', ...X, OUT + '/' + slot + '.mp4'])
  note(slot, { source: src, slug, from: +from, standin: !!flag('standin') || /^_|standin/.test(slug), dur: probe(OUT + '/' + slot + '.mp4').dur })
  console.log('ok', OUT + '/' + slot + '.mp4')
} else if (cmd === 'wipe') {
  const [slug, shot, n] = pos; const b = RUNS + '/biz/' + slug
  const blk = need(flag('blockout') || [b + '/blockout/' + shot + '/blockout.mp4', b + '/blockout/' + shot + '.mp4'].find((f) => fs.existsSync(f)) || b + '/blockout/' + shot + '/blockout.mp4')
  const real = need(flag('real') || b + '/shots/' + shot + '.mp4')
  const d = Math.min(probe(blk).dur, probe(real).dur), loops = String(Math.ceil(11 / d))
  for (const [src, slot] of [[blk, 'blockout-' + n], [real, 'ltx-' + n]] as const) {
    ff(['-i', src, '-vf', 'fps=30,trim=duration=' + d.toFixed(3) + ',setpts=PTS-STARTPTS,loop=loop=' + loops + ':size=' + Math.round(d * 30) + ':start=0,setpts=N/30/TB,scale=928:1650:force_original_aspect_ratio=increase:flags=lanczos,crop=928:1650', '-an', '-t', '11', ...X, OUT + '/' + slot + '.mp4'])
    note(slot, { source: src, slug, shot, loop_s: +d.toFixed(3), standin: !!flag('standin') || /^_|standin/.test(slug) })
  }
  console.log('ok blockout-' + n + ' ltx-' + n + ' loop ' + d.toFixed(2) + ' s')
} else if (cmd === 'wall') {
  // sponsors are never on the wall (they are the reveal after it); film.json wall.exclude lists ads the director took off; wall.swap points a slug at a better cut of its ad
  const filmCfg = JSON.parse(fs.readFileSync(new URL('./film.json', import.meta.url).pathname, 'utf8'))
  const ex = [...(flag('exclude') || '').split(','), ...(filmCfg.wall.exclude || []), ...filmCfg.wall.sponsors.map((s: any) => s.slot.replace('sponsor-', ''))].filter(Boolean)
  const swap: Record<string, string> = { ...(filmCfg.wall.swap || {}) }; for (const kv of (flag('swap') || '').split(',').filter(Boolean)) swap[kv.split('=')[0]] = kv.split('=')[1]
  // --studio (director, 14:00 EET): studio finals only (RUNS/biz/<slug>/studio/out/final.mp4), and never a business the hunter flagged as not showable (dossier.signals.show.ok === false, the rule the site uses)
  const studioOnly = process.argv.includes('--studio')
  const flagged = (s: string) => { try { return JSON.parse(fs.readFileSync(RUNS + '/biz/' + s + '/dossier.json', 'utf8'))?.signals?.show?.ok === false } catch { return false } }
  const srcOf = (s: string) => (swap[s] && fs.existsSync(swap[s]) ? swap[s] : studioOnly ? RUNS + '/biz/' + s + '/studio/out/final.mp4' : RUNS + '/biz/' + s + '/final.mp4')
  const first = filmCfg.wall.first || ''
  let ads = fs.readdirSync(RUNS + '/biz').filter((s) => !/^_|standin/.test(s) && !ex.includes(s) && fs.existsSync(srcOf(s)) && !(studioOnly && flagged(s))).sort()
  { const only = (flag('only') || '').split(',').filter(Boolean); if (only.length) ads = ads.filter((s) => only.includes(s)) }
  if (!ads.length) { console.error('no finished ads yet (RUNS/biz/*/final.mp4)'); process.exit(1) }
  const n = ads.length, rows = n >= 18 ? 3 : n >= 8 ? 2 : 1, cols = Math.ceil(n / rows)
  const GAP = 12, th = Math.floor((2160 - (rows + 1) * GAP) / rows), tw0 = Math.round((th * 9) / 16), tw = Math.min(tw0, Math.floor((3840 - (cols + 1) * GAP) / cols)), tH = Math.round((tw * 16) / 9 / 2) * 2, tW = Math.round(tw / 2) * 2
  const x0 = Math.round((3840 - (cols * tW + (cols - 1) * GAP)) / 2), y0 = Math.round((2160 - (rows * tH + (rows - 1) * GAP)) / 2)
  // the centre tile is where the pull-back starts: put the featured ad there
  { const ci0 = Math.floor(rows / 2) * cols + Math.floor(cols / 2); const fi = ads.indexOf(first); if (fi >= 0 && ci0 < ads.length) { ads.splice(fi, 1); ads.splice(ci0, 0, first) } }
  // two passes, so a final.mp4 that a pipeline run is rewriting cannot stall the grid: (1) copy each ad and cut it to one small 12 s tile, in parallel; (2) stack the tiles
  const TMP = RUNS + '/demo/wall-tiles'; fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true })
  const tile = (s: string, i: number) => new Promise<boolean>((res) => { const src = TMP + '/src-' + s + '.mp4'; try { fs.copyFileSync(srcOf(s), src) } catch { return res(false) }
    const pr = spawn(...ffCmd(['-threads', '4', '-stream_loop', '3', '-i', src, '-ss', (s === first ? 0 : (i * 1.7) % 6).toFixed(1), '-t', '12', '-vf', 'fps=30,scale=' + tW + ':' + tH + ':force_original_aspect_ratio=increase:flags=lanczos,crop=' + tW + ':' + tH, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p', TMP + '/' + s + '.mp4']), { stdio: 'inherit' })
    const kill = setTimeout(() => pr.kill('SIGKILL'), 240000); pr.on('close', (c) => { clearTimeout(kill); fs.rmSync(src, { force: true }); res(c === 0 && fs.existsSync(TMP + '/' + s + '.mp4') && probe(TMP + '/' + s + '.mp4').dur > 11) }) })
  const okT: boolean[] = []; for (let i = 0; i < ads.length; i += 8) okT.push(...(await Promise.all(ads.slice(i, i + 8).map((s, k) => tile(s, i + k)))))
  const bad = ads.filter((_, i) => !okT[i]); if (bad.length) { console.error('wall: could not cut a tile for ' + bad.join(', ') + ' (file being rewritten?). Run again.'); process.exit(1) }
  const lay = ads.map((_, i) => (i % cols) * (tW + GAP) + '_' + Math.floor(i / cols) * (tH + GAP)).join('|')
  ff([...ads.flatMap((s) => ['-i', TMP + '/' + s + '.mp4']), '-filter_complex', ads.map((_, i) => '[' + i + ':v]').join('') + 'xstack=inputs=' + n + ':layout=' + lay + ':fill=0x0B0D0C,pad=3840:2160:' + x0 + ':' + y0 + ':color=0x0B0D0C,format=yuv420p[v]', '-map', '[v]', '-t', '12', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p', '-r', '30', OUT + '/wall.mp4'])
  // where the centre tile sits, so the film can start zoomed on one ad
  const ci = Math.floor(rows / 2) * cols + Math.floor(cols / 2), cx = x0 + (ci % cols) * (tW + GAP) + tW / 2, cy = y0 + Math.floor(ci / cols) * (tH + GAP) + tH / 2
  note('wall', { ads, count: n, rows, cols, tile: [tW, tH], zoom_from: +(2160 / tH).toFixed(3), zoom_x: +(-((cx - 1920) / 3840) * (2160 / tH) * 100).toFixed(2), zoom_y: +(-((cy - 1080) / 2160) * (2160 / tH) * 100).toFixed(2) })
  console.log('ok wall: ' + n + ' ads, ' + cols + 'x' + rows)
} else if (cmd === 'cands') {
  // six real candidate clips of the fine-tune round with the judge's own scores: the three best that were selected and three that were not
  const round = flag('round') || 'round1', L = RUNS + '/learn/' + round
  const scores = fs.readFileSync(need(L + '/scores.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((s) => fs.existsSync(s.clip))
  const sel = JSON.parse(fs.readFileSync(need(L + '/selection_a.json'), 'utf8'))
  const picked = new Set((sel.picks || []).map((p: any) => p.id))
  const yes = scores.filter((s) => picked.has(s.id)).sort((a, b) => b.total - a.total), no = scores.filter((s) => !picked.has(s.id)).sort((a, b) => a.total - b.total)
  const seenP = new Set<string>(); const take = (xs: any[], n: number) => { const o: any[] = []; for (const x of xs) { if (o.length >= n) break; if (seenP.has(x.photo)) continue; seenP.add(x.photo); o.push(x) } return o }
  const Y = take(yes, 3), N = take(no, 3), six = [Y[0], N[0], Y[1], N[1], Y[2], N[2]].filter(Boolean)
  const W = 264, H = 470, GAP = 24
  const inp: string[] = []; let fc = 'color=c=0x0B0D0C:s=' + (six.length * W + (six.length - 1) * GAP) + 'x' + H + ':r=30:d=13[bg];', last = 'bg'
  six.forEach((s, i) => { inp.push('-stream_loop', '-1', '-i', s.clip); fc += '[' + i + ':v]fps=30,scale=' + W + ':' + H + ':force_original_aspect_ratio=increase,crop=' + W + ':' + H + '[t' + i + '];[' + last + '][t' + i + ']overlay=' + i * (W + GAP) + ':0[o' + i + '];'; last = 'o' + i })
  ff([...inp, '-filter_complex', fc.replace(/;$/, ''), '-map', '[' + last + ']', '-t', '13', '-an', ...X, OUT + '/cands.mp4'])
  note('cands', { source: L + '/scores.jsonl', tile: [W, H], gap: GAP, round, candidates: sel.candidates, passed_floor: sel.passed_floor, selected: Array.isArray(sel.selected) ? sel.selected.length : sel.selected, judge_mean_all: sel.judge_mean_all, judge_mean_selected: sel.judge_mean_selected, judge: six[0]?.judge, clips: six.map((s) => ({ id: s.id, total: s.total, fidelity: s.fidelity, motion: s.motion, ad: s.ad, selected: picked.has(s.id), reason: s.reason })) })
  console.log('ok cands: ' + six.map((s) => s.id + ' ' + s.total + (picked.has(s.id) ? ' selected' : ' rejected')).join(', '))
} else if (cmd === 'lora') {
  for (const k of ['v0', 'v1']) { const f = need(flag(k)!); ff(['-stream_loop', '4', '-i', f, '-vf', 'scale=828:1472:force_original_aspect_ratio=increase:flags=lanczos,crop=828:1472', '-an', '-t', '12', ...X, OUT + '/lora-' + k + '.mp4']); note('lora-' + k, { source: f }) }
  if (flag('loss')) { fs.copyFileSync(need(flag('loss')!), OUT + '/loss-curve.png'); note('loss-curve', { source: flag('loss') }) }
  console.log('ok lora')
} else if (cmd === 'frame') {
  const [slot, file, at] = pos; need(file)
  ff(['-ss', at || '0', '-i', file, '-frames:v', '1', '-vf', 'scale=928:1650:force_original_aspect_ratio=increase:flags=lanczos,crop=928:1650', '-q:v', '2', OUT + '/' + slot + '.jpg'])
  note(slot, { source: file, at: +(at || 0) })
  console.log('ok', slot)
} else if (cmd === 'put') {
  const [slot, file] = pos; need(file)
  if (/\.(png|jpe?g)$/i.test(file)) fs.copyFileSync(file, OUT + '/' + slot + (/\.png$/i.test(file) ? '.png' : '.jpg'))
  else ff([...(flag('from') ? ['-ss', flag('from')!] : []), ...(flag('to') ? ['-to', flag('to')!] : []), '-i', file, ...X, '-c:a', 'aac', OUT + '/' + slot + '.mp4'])
  note(slot, { source: file, standin: !!flag('standin') })
  console.log('ok', slot)
} else if (cmd === 'status') {
  const film = JSON.parse(fs.readFileSync(new URL('./film.json', import.meta.url).pathname, 'utf8'))
  for (const s of film.slots) { const f = ['mp4', 'png', 'jpg'].map((e) => OUT + '/' + s.id + '.' + e).find((f) => fs.existsSync(f)); let m: any = {}; try { m = JSON.parse(fs.readFileSync(OUT + '/' + s.id + '.marks.json', 'utf8')) } catch {} console.log((f ? (m.standin ? 'STAND-IN ' : 'ok       ') : 'MISSING  ') + s.id.padEnd(20) + (f ? (m.source || m.base || '') + '  ' + (m.prepared_at || m.captured_at || '') : s.from)) }
} else console.log('usage: bun demo/film/prep.ts ad|wipe|wall|lora|put|status ...  (see the header of this file)')
