#!/usr/bin/env python3
"""One sting on this machine: Blender Cycles -> ffmpeg. python3 sting_job.py --text "..." [--logo F] --out DIR [--material metal|gold|glass] [--palette bg,accent] [--still N]"""
import argparse, json, os, shutil, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
p = argparse.ArgumentParser()
p.add_argument('--text', default=''); p.add_argument('--logo'); p.add_argument('--out', required=True); p.add_argument('--material', default='metal'); p.add_argument('--palette')
p.add_argument('--seconds', default='2'); p.add_argument('--fps', default='30'); p.add_argument('--size', default='1080x1920'); p.add_argument('--samples', default='48')
p.add_argument('--still'); p.add_argument('--font'); p.add_argument('--sweep'); p.add_argument('--view'); p.add_argument('--exposure'); p.add_argument('--procs', type=int, default=4); p.add_argument('--blender', default=os.environ.get('BLENDER', '/workspace/blender/blender'))
a = p.parse_args()
out = os.path.abspath(a.out); os.makedirs(out, exist_ok=True)
t0 = time.time()
cmd = [a.blender, '-b', '--factory-startup', '-noaudio', '-P', os.path.join(HERE, 'sting.py'), '--', '--text', a.text, '--out', out, '--material', a.material,
       '--seconds', a.seconds, '--fps', a.fps, '--size', a.size, '--samples', a.samples]
if a.logo: cmd += ['--logo', a.logo]
if a.palette: cmd += ['--palette', a.palette]
if a.font: cmd += ['--font', a.font]
if a.sweep: cmd += ['--sweep', a.sweep]
if a.view: cmd += ['--view', a.view]
if a.exposure: cmd += ['--exposure', a.exposure]
n = int(round(float(a.seconds) * int(a.fps)))
if a.still:
    cmds = [cmd + ['--still', a.still]]
else:
    per = -(-n // max(1, a.procs))
    cmds = [cmd + ['--frames', '%d-%d' % (s, min(n, s + per - 1))] for s in range(1, n + 1, per)]
procs = [subprocess.Popen(c, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) for c in cmds]
outs = [pr.communicate()[0] for pr in procs]
if not a.still:                                    # a process that died on the shared GPU leaves a hole: render the missing frames once more
    miss = [f for f in range(1, n + 1) if not os.path.exists(os.path.join(out, 'frames', '%04d.png' % f))]
    if miss:
        o2 = subprocess.run(cmd + ['--frames', '%d-%d' % (miss[0], miss[-1])], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True).stdout
        outs = [o for o in outs if 'STING_DONE' in o] + [o2]
for o in outs:
    if 'STING_DONE' not in o:
        err = next((l.strip() for l in reversed(o.splitlines()) if 'Error' in l or 'error' in l or 'memory' in l), 'Blender stopped without a result')
        raise SystemExit('sting failed: ' + err[:300])
t1 = time.time()
if not a.still:
    r = subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', a.fps, '-start_number', '1', '-i', os.path.join(out, 'frames', '%04d.png'), '-c:v', 'libx264', '-crf', '14',
                        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', a.fps, os.path.join(out, 'sting.mp4')], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if r.returncode != 0:
        sys.stderr.write(r.stdout[-2000:]); raise SystemExit('ffmpeg failed')
    shutil.copy(os.path.join(out, 'frames', '0001.png'), os.path.join(out, 'first.png')); shutil.copy(os.path.join(out, 'frames', '%04d.png' % n), os.path.join(out, 'poster.png'))
    shutil.copy(os.path.join(out, 'frames', '%04d.png' % (n // 2)), os.path.join(out, 'mid.png'))
    shutil.rmtree(os.path.join(out, 'frames'), ignore_errors=True)
meta = json.load(open(os.path.join(out, 'sting_blender.json')))
meta['timings'] = dict(render_s=round(t1 - t0, 2), encode_s=round(time.time() - t1, 2), total_s=round(time.time() - t0, 2))
json.dump(meta, open(os.path.join(out, 'meta.json'), 'w'), indent=1)
print(json.dumps(dict(out=out, material=meta['material'], device=meta['device'], timings=meta['timings'])))
