#!/usr/bin/env python3
"""Name clips by job id and cut the judge's inputs, on machine B (ffmpeg stays off the box).
usage: frames.py JOBS.jsonl SRC_DIR OUT_DIR
SRC_DIR holds musubi outputs <time>_<seed>.mp4; OUT_DIR gets <id>.mp4 plus _frames/<id>_1..6.jpg and _frames/<id>_ref.jpg
(6 frames evenly spaced, height 640, the same names learn/judge.ts frames() expects, so it skips its own ffmpeg)."""
import json, os, re, subprocess, sys
jobs = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
by_seed = {j['seed']: j for j in jobs}
src, out = sys.argv[2], sys.argv[3]
fr = os.path.join(out, '_frames'); os.makedirs(fr, exist_ok=True)
n = 0
for f in sorted(os.listdir(src)):
    m = re.match(r'.*_(\d+)\.mp4$', f)
    if not m or int(m.group(1)) not in by_seed: continue
    j = by_seed[int(m.group(1))]; cid = j['id']
    dst = os.path.join(out, cid + '.mp4')
    s = os.path.join(src, f)
    if os.path.exists(dst) and os.stat(dst).st_ino != os.stat(s).st_ino:  # a newer clip with this id (re-run eval): drop the stale link and frames
        os.remove(dst)
        for k in ['ref', 1, 2, 3, 4, 5, 6]:
            q = os.path.join(fr, f'{cid}_{k}.jpg')
            if os.path.exists(q): os.remove(q)
    if not os.path.exists(dst): os.link(s, dst)
    if os.path.exists(os.path.join(fr, f'{cid}_6.jpg')): continue
    total = int(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-count_packets','-show_entries','stream=nb_read_packets','-of','csv=p=0',dst]).decode().strip() or 49)
    idx = [round(i*(total-1)/5) for i in range(6)]
    sel = '+'.join(f'eq(n\\,{k})' for k in idx)
    subprocess.check_call(['ffmpeg','-v','error','-y','-i',dst,'-vf',f"select='{sel}',scale=-2:640",'-vsync','0','-q:v','3',os.path.join(fr, f'{cid}_%d.jpg')])
    subprocess.check_call(['ffmpeg','-v','error','-y','-i',f"/workspace/gl/photos480/{j['photo']}.jpg",'-vf','scale=-2:640','-q:v','3',os.path.join(fr, f'{cid}_ref.jpg')])
    n += 1
print(json.dumps({'new': n, 'clips': len([x for x in os.listdir(out) if x.endswith('.mp4')])}))
