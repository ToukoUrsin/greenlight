#!/usr/bin/env python3
"""v0 | v1 comparison on held-out photos (fixed seeds, same prompts) + loss curve + pixel metrics, on machine B.
usage: [V1=eval_v1] [NAME=gl-wan-v1] [OUT=/workspace/gl/out_r1] grid.py
Reads /workspace/gl/judge/eval_v0 and /workspace/gl/judge/$V1 (<id>.mp4), optional /workspace/gl/eval_scores_map.json
({id: {v0: total, v1: total}}, so each cell shows its own judge score). Writes to $OUT:
  hero_v0_v1.mp4    1920x1080, 6 held-out inputs at once (3 x 2 pairs, left base, right LoRA), caption strip. The film shot.
  compare_v0_v1.mp4 1920x1080, every held-out input in turn, the pair large (540x936 per side), 3 s each.
  pair_<id>.mp4     each pair alone, 960x832 (480x832 per side).
  grid_v0_v1.mp4    every pair on one wall (portrait, for review only).
Hero pick is a fixed rule written before seeing v1: one clip per held-out photo (its first seed in jobs.jsonl),
business photos (kf, kg, mc) first, then Wikimedia photos in jobs order, first 6. Not the pairs where v1 looks best."""
import json, os, subprocess
V1 = os.environ.get('V1', 'eval_v1'); name = os.environ.get('NAME', 'gl-wan-v1'); o = os.environ.get('OUT', '/workspace/gl/out_r1')
J = [json.loads(l) for l in open('/workspace/gl/jobs.jsonl') if l.strip()]
ev = [j for j in J if j.get('split') == 'eval']
os.makedirs(o, exist_ok=True)
F = next((f for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'] if os.path.exists(f)), None)
font = f"fontfile={F}:" if F else ''
SM = json.load(open('/workspace/gl/eval_scores_map.json')) if os.path.exists('/workspace/gl/eval_scores_map.json') else {}
def sc(i, m):
    v = SM.get(i, {}).get(m)
    return f"   judge {v}" if v is not None else ''
def txt(t, x, y, size): return f"drawtext={font}text='{t}':x={x}:y={y}:fontsize={size}:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=8"
def ff(args): subprocess.check_call(['ffmpeg', '-v', 'error', '-y', *args])
V0 = os.environ.get('V0', 'eval_v0')
A = lambda i: f"/workspace/gl/judge/{V0}/{i}.mp4"
Bv = lambda i: f"/workspace/gl/judge/{V1}/{i}.mp4"
ids = [j['id'] for j in ev if os.path.exists(A(j['id'])) and os.path.exists(Bv(j['id']))]
ENC = ['-an', '-r', '30', '-c:v', 'libx264', '-crf', '18', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
for i in ids:  # pairs, full size
    ff(['-i', A(i), '-i', Bv(i), '-filter_complex', f"[0:v]scale=480:832,setsar=1,{txt('v0 base' + sc(i,'v0'), 12, 12, 24)}[l];[1:v]scale=480:832,setsar=1,{txt(name + sc(i,'v1'), 12, 12, 24)}[r];[l][r]hstack=inputs=2[v]", '-map', '[v]', *ENC, f"{o}/pair_{i}.mp4"])
print('pairs', len(ids))
if ids:
    # compare: one input after another, 1920x1080, sides 540x936
    parts = []
    for k, i in enumerate(ids):
        p = f"/tmp/gw_cmp_{k}.mp4"; parts.append(p)
        ff(['-i', A(i), '-i', Bv(i), '-filter_complex',
            f"[0:v]scale=540:936,setsar=1[l];[1:v]scale=540:936,setsar=1[r];[l][r]hstack=inputs=2,pad=1920:1080:(ow-iw)/2:120:color=0x111111,"
            f"{txt('held-out photo  same seed and prompt', 'w/2-tw/2', 24, 30)},{txt('base Wan 2.2' + sc(i,'v0'), 'w/2-540+10', 1030, 22)},{txt(name + sc(i,'v1'), 'w/2+10', 1030, 22)}[v]",
            '-map', '[v]', *ENC, p])
    open('/tmp/gw_cmp.txt', 'w').write(''.join(f"file '{p}'\n" for p in parts))
    ff(['-f', 'concat', '-safe', '0', '-i', '/tmp/gw_cmp.txt', '-c', 'copy', '-movflags', '+faststart', f"{o}/compare_v0_v1.mp4"])
    for p in parts: os.remove(p)
    # hero: 6 pairs at once, 1920x1080
    seen, biz, wiki = set(), [], []
    for j in ev:
        if j['id'] not in ids or j['photo'] in seen: continue
        seen.add(j['photo']); (biz if j['photo'][:2] in ('kf', 'kg', 'mc') else wiki).append(j['id'])
    hero = (biz + wiki)[:6]
    w, h, gap = 260, 450, 20
    ins = sum([['-i', A(i), '-i', Bv(i)] for i in hero], [])
    fl = ''
    for k, i in enumerate(hero):
        fl += f"[{2*k}:v]scale={w}:{h},setsar=1,{txt('v0' + sc(i,'v0'), 8, 8, 18)}[a{k}];[{2*k+1}:v]scale={w}:{h},setsar=1,{txt('v1' + sc(i,'v1'), 8, 8, 18)}[b{k}];[a{k}][b{k}]hstack=inputs=2[p{k}];"
    n = len(hero); PW = 2 * w; X0 = (1920 - 3 * PW - 2 * gap) // 2
    fl += f"color=c=0x111111:s=1920x1080:d=3.1:r=16[bg];" + ''.join(f"[p{k}]" for k in range(n))
    fl += f"xstack=inputs={n}:layout={'|'.join(f'{(k % 3) * (PW + gap)}_{(k // 3) * (h + gap)}' for k in range(n))}:fill=0x111111[g];[bg][g]overlay={X0}:84:shortest=1,"
    fl += f"{txt('Held-out product photos  same seed and prompt  left base Wan 2.2  right ' + name, 'w/2-tw/2', 24, 30)},"
    fl += f"{txt('Round 1 fine-tune on a stand-in score (Claude vision judge) not on sales', 'w/2-tw/2', 1080-52, 22)}[v]"
    if n: ff([*ins, '-filter_complex', fl, '-map', '[v]', *ENC, f"{o}/hero_v0_v1.mp4"]); ff(['-ss', '1.5', '-i', f"{o}/hero_v0_v1.mp4", '-frames:v', '1', '-q:v', '3', f"{o}/hero_v0_v1_still.jpg"])
    json.dump({'hero_ids': hero, 'rule': 'one clip per held-out photo (first seed), business photos first, then Wikimedia, first 6', 'v1_split': V1}, open(f"{o}/hero.json", 'w'))
    # review wall (all pairs, portrait)
    cols = 3; rows = (len(ids) + cols - 1) // cols; W, H = 480, 416
    ins = sum([['-i', f"{o}/pair_{i}.mp4"] for i in ids], [])
    fl = ''.join(f"[{k}:v]scale={W}:{H},setsar=1[s{k}];" for k in range(len(ids)))
    fl += ''.join(f"color=black:s={W}x{H}:d=3.1:r=30[s{len(ids)+k}];" for k in range(rows * cols - len(ids)))
    lay = '|'.join(f"{(k%cols)*W}_{(k//cols)*H}" for k in range(rows * cols))
    fl += ''.join(f"[s{k}]" for k in range(rows * cols)) + f"xstack=inputs={rows*cols}:layout={lay}:shortest=1[v]"
    ff([*ins, '-filter_complex', fl, '-map', '[v]', *ENC, f"{o}/grid_v0_v1.mp4"])
ld = f'/workspace/gl/train/{name}/logs'
if os.path.isdir(ld):
    subprocess.call(['/workspace/musubi-tuner/.venv/bin/python', '/workspace/gl/loss.py', ld, f'{o}/loss.json', f'{o}/loss.png', name])
subprocess.call(['python3', '/workspace/gl/metrics.py', V1, f'{o}/metrics.json', V0])
for f in ('gen_times.json', 'gen_times_biz.json', 'eval_times.json'):
    if os.path.exists(f'/workspace/gl/{f}'): subprocess.call(['cp', f'/workspace/gl/{f}', o])
t = f'/workspace/gl/train/{name}/times.json'
if os.path.exists(t): subprocess.call(['cp', t, f'{o}/train_times.json'])
print('ok')
