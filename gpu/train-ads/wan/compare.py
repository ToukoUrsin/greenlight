#!/usr/bin/env python3
"""Side-by-side on held-out photos, same prompts and seeds: base left, LoRA right, labelled. Runs on arctic-ads4.
usage: compare.py PROMPTS BASE_DIR LORA_DIR OUT_DIR LORA_LABEL
musubi names clips <time>_<seed>.mp4; the seed (--d) of each prompt line pairs them.
Writes pair_<photo>_<seed>.mp4 (480x832 per side) and compare.mp4 (all pairs one after another)."""
import os, re, subprocess, sys
P, A, B, O, LAB = sys.argv[1:6]
os.makedirs(O, exist_ok=True)
F = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
font = f"fontfile={F}:" if os.path.exists(F) else ''
def lab(t, y=14, s=24): return f"drawtext={font}text='{t}':x=14:y={y}:fontsize={s}:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=8"
def by_seed(d):
    m = {}
    for f in os.listdir(d):
        r = re.match(r'.*_(\d+)\.mp4$', f)
        if r: m[int(r.group(1))] = os.path.join(d, f)
    return m
a, b = by_seed(A), by_seed(B)
pairs = []
for line in open(P):
    if not line.strip(): continue
    seed = int(re.search(r'--d (\d+)', line).group(1)); photo = os.path.splitext(os.path.basename(re.search(r'--i (\S+)', line).group(1)))[0]
    if seed not in a or seed not in b: continue
    motion = 'push-in' if 'push-in' in line else 'arc' if 'arcs' in line else 'light sweep' if 'sweeps' in line else ''
    p = f"{O}/pair_{photo}_{seed}.mp4"
    subprocess.check_call(['ffmpeg','-v','error','-y','-i',a[seed],'-i',b[seed],'-filter_complex',
        f"[0:v]scale=480:832,{lab('BASE Wan 2.2')},{lab(f'{photo} {motion} seed {seed}', 790, 18)}[l];[1:v]scale=480:832,{lab(LAB)}[r];[l][r]hstack=inputs=2,format=yuv420p[v]",
        '-map','[v]','-c:v','libx264','-crf','18','-preset','fast','-r','16',p])
    pairs.append(p)
print('pairs', len(pairs))
if pairs:
    lst = f"{O}/pairs.txt"; open(lst, 'w').write(''.join(f"file '{p}'\n" for p in pairs))
    subprocess.check_call(['ffmpeg','-v','error','-y','-f','concat','-safe','0','-i',lst,'-c:v','libx264','-crf','20','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart',f"{O}/compare.mp4"])
    subprocess.check_call(['ffmpeg','-v','error','-y','-ss','1.5','-i',pairs[0],'-frames:v','1','-q:v','3',f"{O}/compare_still.jpg"])
print('ok')
