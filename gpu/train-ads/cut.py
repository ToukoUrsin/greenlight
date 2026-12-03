#!/usr/bin/env python
"""Download the labelled ads and cut them into single-shot training clips. Runs on the GPU machine's CPUs, never on the box.

For each ad: the video file (HD when Meta offers it), ffprobe, vertical only (width/height <= 0.9), scene detection
(PySceneDetect content detector), then up to --per-ad clips, each one shot with no cut inside:
  the first shot long enough (the hook: the first seconds decide whether anyone keeps watching), then the longest others.
A clip is 73 frames at 24 fps (3 s) when the shot allows it, else 49 frames (2 s). 704x1280, centre-cropped, no audio.
Also writes 4 small frames per clip for the caption step and a row per clip in clips.jsonl.

  python cut.py --ads ads.jsonl --out /workspace/data/ads-round1 --per-brand 6 --per-ad 2 --workers 48
"""
import argparse, json, os, subprocess, collections, random
from concurrent.futures import ProcessPoolExecutor   # scene detection is CPU-bound Python: processes, not threads
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument('--ads', required=True); ap.add_argument('--out', required=True)
ap.add_argument('--per-brand', type=int, default=6, help='at most this many ads per brand and label')
ap.add_argument('--per-ad', type=int, default=2); ap.add_argument('--workers', type=int, default=48)
ap.add_argument('--limit', type=int, default=0)
a = ap.parse_args()
out = Path(a.out); [ (out / d).mkdir(parents=True, exist_ok=True) for d in ('video', 'clips', 'frames') ]

def sh(cmd, timeout=180):
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)

def pick(ads):
    # labelled only; per brand and label keep the clearest cases: longest-running performers, fastest-stopped non-performers
    by = collections.defaultdict(list)
    for r in ads:
        if r.get('label'): by[(r['page_id'], r['label'])].append(r)
    keep = []
    for (pid, lab), rs in by.items():
        seen, uniq = set(), []
        for r in sorted(rs, key=lambda r: -r['days_running'] if lab == 'performer' else r['days_running']):
            k = r.get('collation_id') or r['ad_id']
            v = (r.get('video_hd_url') or r.get('video_sd_url') or '').split('?')[0]
            if k in seen or v in seen: continue
            seen.add(k); seen.add(v); uniq.append(r)
        keep += uniq[: a.per_brand]
    return keep

def one(r):
    vid = out / 'video' / f"{r['ad_id']}.mp4"
    res = []
    try:
        if not vid.exists() or vid.stat().st_size < 20000:
            ok = False
            for u in (r.get('video_hd_url'), r.get('video_sd_url')):
                if not u: continue
                p = sh(['curl', '-sL', '-m', '120', '-A', 'Mozilla/5.0', '-o', str(vid), u])
                if vid.exists() and vid.stat().st_size >= 20000: ok = True; break
            if not ok: return [{'ad_id': r['ad_id'], 'skip': 'download failed'}]
        pr = json.loads(sh(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,duration:format=duration', '-of', 'json', str(vid)]).stdout or '{}')
        st = (pr.get('streams') or [{}])[0]; w, h = st.get('width', 0), st.get('height', 0)
        dur = float((pr.get('format') or {}).get('duration') or st.get('duration') or 0)
        if not w or not h: return [{'ad_id': r['ad_id'], 'skip': 'no video stream'}]
        if w / h > 0.9: return [{'ad_id': r['ad_id'], 'skip': f'not vertical ({w}x{h})', 'w': w, 'h': h, 'duration': dur}]
        if dur < 2.2: return [{'ad_id': r['ad_id'], 'skip': f'too short ({dur:.1f}s)'}]
        from scenedetect import detect, ContentDetector
        scenes = [(s.get_seconds(), e.get_seconds()) for s, e in detect(str(vid), ContentDetector(threshold=27.0), end_time=min(dur, 90.0))] or [(0.0, dur)]
        cand = []
        for i, (s, e) in enumerate(scenes):
            L = e - s - 0.25           # stay clear of the cut on both sides
            if L >= 3.1: cand.append((i, s + 0.12, 73, e - s))
            elif L >= 2.1: cand.append((i, s + 0.12, 49, e - s))
        if not cand: return [{'ad_id': r['ad_id'], 'skip': f'no shot of 2 s or more ({len(scenes)} shots in {dur:.0f}s)', 'shots': len(scenes), 'duration': dur}]
        first = cand[0]; rest = sorted(cand[1:], key=lambda c: (-c[2], -c[3]))
        for k, (i, s, nf, slen) in enumerate([first] + rest[: a.per_ad - 1]):
            cid = f"{r['ad_id']}_s{i:02d}"
            clip = out / 'clips' / f'{cid}.mp4'
            if not clip.exists():
                p = sh(['ffmpeg', '-y', '-loglevel', 'error', '-ss', f'{s:.3f}', '-i', str(vid), '-vf', 'fps=24,scale=704:1280:force_original_aspect_ratio=increase,crop=704:1280,setsar=1', '-frames:v', str(nf), '-an', '-c:v', 'libx264', '-crf', '14', '-preset', 'fast', '-pix_fmt', 'yuv420p', str(clip)])
                if p.returncode != 0: res.append({'ad_id': r['ad_id'], 'skip': 'ffmpeg: ' + p.stderr[-200:]}); continue
            n = int(sh(['ffprobe', '-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', str(clip)]).stdout.strip() or 0)
            if n != nf: clip.unlink(missing_ok=True); res.append({'ad_id': r['ad_id'], 'skip': f'clip has {n} frames, wanted {nf}'}); continue
            fr = []
            for j, fi in enumerate([0, nf // 3, 2 * nf // 3, nf - 1]):
                fp = out / 'frames' / f'{cid}_{j}.jpg'
                if not fp.exists(): sh(['ffmpeg', '-y', '-loglevel', 'error', '-i', str(clip), '-vf', f"select=eq(n\\,{fi}),scale=352:640", '-frames:v', '1', '-q:v', '4', str(fp)])
                fr.append(str(fp))
            res.append({'clip_id': cid, 'ad_id': r['ad_id'], 'clip': str(clip), 'frames': fr, 'num_frames': nf, 'shot_index': i, 'is_hook': i == 0, 'shot_seconds': round(slen, 2), 'ad_seconds': round(dur, 1), 'ad_shots': len(scenes), 'src_w': w, 'src_h': h,
                        'label': r['label'], 'tier': r.get('tier'), 'why': r['why'], 'signal': r['signal'], 'brand': r.get('page_name'), 'page_id': r['page_id'], 'paired_brand': r.get('paired_brand'), 'segment': r.get('segment'), 'country': r.get('country'),
                        'ad_text': r.get('body'), 'ad_title': r.get('title'), 'cta': r.get('cta'), 'link_url': r.get('link_url'), 'page_like_count': r.get('page_like_count'), 'source': r.get('source', 'meta-ad-library'), 'source_url': r['source_url'], 'search_url': r.get('search_url')})
    except Exception as e:
        res.append({'ad_id': r['ad_id'], 'skip': f'{type(e).__name__}: {str(e)[:160]}'})
    return res

ads = [json.loads(l) for l in open(a.ads) if l.strip()]
todo = pick(ads)
random.Random(7).shuffle(todo)
if a.limit: todo = todo[: a.limit]
print(f'[cut] {len(ads)} ads, {len(todo)} picked for download', flush=True)
clips, skips = [], []
with ProcessPoolExecutor(a.workers) as ex:
    for n, rs in enumerate(ex.map(one, todo, chunksize=2)):
        for x in rs: (clips if 'clip_id' in x else skips).append(x)
        if n % 50 == 49: print(f'[cut] {n + 1}/{len(todo)} ads, {len(clips)} clips', flush=True)
with open(out / 'clips.jsonl', 'w') as f:
    for c in clips: f.write(json.dumps(c) + '\n')
with open(out / 'skips.jsonl', 'w') as f:
    for c in skips: f.write(json.dumps(c) + '\n')
c = collections.Counter(x['label'] for x in clips); s = collections.Counter(x['skip'].split(' (')[0].split(':')[0] for x in skips)
print(json.dumps({'ads_picked': len(todo), 'clips': len(clips), 'performer': c['performer'], 'non_performer': c['non_performer'], 'skipped': dict(s)}))
