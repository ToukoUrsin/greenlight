#!/usr/bin/env python
"""The proof a judge reads in ten seconds: the same shot from the base model and from ours, side by side.

Same input photo, same prompt, same seed, same sampler; the only difference is the LoRA. Runs where the clips are (a GPU machine).

  python proof.py --base /workspace/out/ads-round1/eval_v0 --ours /workspace/out/ads-round1/eval_d05 \\
      --left "LTX-2.3 base" --right "ours: tuned on ads that ran" --out /workspace/out/ads-round1/proof_d05 [--ids a,b,c] [--top 6]

Writes <out>/pairs/<id>.mp4 (1408x1360, one per shot), <out>/proof.mp4 (1920x1080, the chosen shots one after another, each played twice)
and <out>/proof_vertical.mp4 (1408x1360). No clip is dropped or retaken: --ids only chooses which of the pairs go into the montage.
"""
import argparse, os, subprocess, sys

FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
ap = argparse.ArgumentParser()
ap.add_argument('--base', required=True); ap.add_argument('--ours', required=True); ap.add_argument('--out', required=True)
ap.add_argument('--left', default='LTX-2.3 base'); ap.add_argument('--right', default='ours'); ap.add_argument('--ids', default=''); ap.add_argument('--top', type=int, default=6)
ap.add_argument('--foot', default='same photo, same prompt, same seed')
a = ap.parse_args()
os.makedirs(a.out + '/pairs', exist_ok=True)
ids = sorted(f[:-4] for f in os.listdir(a.base) if f.endswith('.mp4') and '.tmp.' not in f and os.path.exists(f'{a.ours}/{f}'))
esc = lambda s: s.replace(':', '\\:').replace("'", '')
def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode: print(r.stderr[-800:], file=sys.stderr); raise SystemExit(1)
def txt(t, x, y, size=34, color='white'):
    return f"drawtext=fontfile={FONT}:text='{esc(t)}':x={x}:y={y}:fontsize={size}:fontcolor={color}"
for i in ids:
    dst = f'{a.out}/pairs/{i}.mp4'
    if os.path.exists(dst): continue
    fc = (f"[0:v]scale=704:1280,setsar=1[l];[1:v]scale=704:1280,setsar=1[r];[l][r]hstack=inputs=2,pad=1408:1360:0:80:color=0x0b0b0c,"
          + txt(a.left, '(704-text_w)/2', 22) + ',' + txt(a.right, '704+(704-text_w)/2', 22, color='0x7CFC9A') + '[v]')
    run(['ffmpeg', '-v', 'error', '-y', '-i', f'{a.base}/{i}.mp4', '-i', f'{a.ours}/{i}.mp4', '-filter_complex', fc, '-map', '[v]', '-an', '-r', '24', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', dst])
pick = [i for i in a.ids.split(',') if i in ids] if a.ids else ids[: a.top]
def montage(dst, w, h, vf):
    lst = f'{a.out}/_list.txt'
    open(lst, 'w').write(''.join(f"file '{a.out}/pairs/{i}.mp4'\n" * 2 for i in pick))
    run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-vf', vf, '-an', '-r', '24', '-c:v', 'libx264', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', dst])
montage(f'{a.out}/proof_vertical.mp4', 1408, 1360, 'null')
montage(f'{a.out}/proof.mp4', 1920, 1080, 'scale=-2:1010,pad=1920:1080:(ow-iw)/2:14:color=0x0b0b0c,' + txt(a.foot, '(w-text_w)/2', 'h-48', 30, '0xB8B8B8'))
print({'pairs': len(ids), 'montage': pick, 'out': a.out})
