#!/usr/bin/env python3
"""Pixel metrics with ffmpeg, no judge: how much each eval clip moves and how much its exposure pumps.
usage: metrics.py V1_SPLIT OUT_JSON
motion_amount   mean absolute luma change between consecutive frames (0-255, at 240x416)
exposure_swing  max - min of the per-frame mean luma (0-255): a light sweep or flash shows up here
These check the two ways a LoRA trained on light-sweep clips could fool the judge or hurt ads."""
import json, os, re, subprocess, sys
v1, out = sys.argv[1], sys.argv[2]; v0 = sys.argv[3] if len(sys.argv) > 3 else 'eval_v0'
def stats(p):
    o = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-vf', 'scale=240:416,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'], capture_output=True, text=True).stdout
    y = [float(x) for x in re.findall(r'YAVG=([\d.]+)', o)]
    o2 = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-vf', 'scale=240:416,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'], capture_output=True, text=True).stdout
    d = [float(x) for x in re.findall(r'YAVG=([\d.]+)', o2)][1:]
    return {'exposure_swing': round(max(y) - min(y), 2) if y else None, 'motion_amount': round(sum(d) / len(d), 3) if d else None}
res = {}
for m, sp in (('v0', v0), ('v1', v1)):
    d = f'/workspace/gl/judge/{sp}'
    if not os.path.isdir(d): continue
    res[m] = {f[:-4]: stats(os.path.join(d, f)) for f in sorted(os.listdir(d)) if f.endswith('.mp4')}
json.dump(res, open(out, 'w'), indent=1)
for m, r in res.items():
    vals = [x for x in r.values()]
    print(m, len(vals), 'motion', round(sum(v['motion_amount'] or 0 for v in vals) / max(1, len(vals)), 3), 'swing', round(sum(v['exposure_swing'] or 0 for v in vals) / max(1, len(vals)), 2))
