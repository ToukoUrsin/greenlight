#!/usr/bin/env python3
"""One hero shot on this machine: prep (cutout + depth) -> Blender Cycles -> ffmpeg. Standard library only.
    python3 hero_job.py --image photo.jpg --out DIR [--style studio-orbit|pedestal-reveal|macro-sweep] [--palette bg,accent] [--samples 40] [--still N]
Outputs DIR/hero.mp4, DIR/poster.png, DIR/cutout.png, DIR/meta.json
"""
import argparse, json, os, shutil, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
p = argparse.ArgumentParser()
p.add_argument('--image', required=True); p.add_argument('--out', required=True); p.add_argument('--style', default='studio-orbit'); p.add_argument('--palette')
p.add_argument('--seconds', default='3'); p.add_argument('--fps', default='30'); p.add_argument('--size', default='1080x1920'); p.add_argument('--samples', default='16'); p.add_argument('--procs', type=int, default=4); p.add_argument('--guard', default='product')
p.add_argument('--still'); p.add_argument('--depth-scale'); p.add_argument('--light'); p.add_argument('--keep-frames', action='store_true')
p.add_argument('--blender', default=os.environ.get('BLENDER', '/workspace/blender/blender')); p.add_argument('--python', default=os.environ.get('PREP_PYTHON', '/workspace/prep/bin/python'))
a = p.parse_args()
out = os.path.abspath(a.out); os.makedirs(out, exist_ok=True)
def run(cmd):
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if r.returncode != 0:
        sys.stderr.write(r.stdout[-4000:]); raise SystemExit('failed: ' + ' '.join(cmd[:4]))
    return r.stdout
t0 = time.time()
if not os.path.exists(os.path.join(out, 'prep.json')):       # prep.py is a client of the warm model server on this machine (starts it when it is not up)
    r = subprocess.run([sys.executable, os.path.join(HERE, 'prep.py'), '--image', a.image, '--out', out, '--guard', a.guard], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if r.returncode != 0:
        msg = next((l[len('PREP_ERROR:'):].strip() for l in reversed(r.stdout.splitlines()) if l.startswith('PREP_ERROR:')), r.stdout.strip()[-300:])
        raise SystemExit('hero rejected: ' + msg)
t1 = time.time()
cmd = [a.blender, '-b', '--factory-startup', '-noaudio', '-P', os.path.join(HERE, 'hero.py'), '--', '--prep', out, '--out', out, '--style', a.style,
       '--seconds', a.seconds, '--fps', a.fps, '--size', a.size, '--samples', a.samples]
if a.palette: cmd += ['--palette', a.palette]
if a.still: cmd += ['--still', a.still]
if a.depth_scale: cmd += ['--depth-scale', a.depth_scale]
if a.light: cmd += ['--light', a.light]
n_frames = int(round(float(a.seconds) * int(a.fps)))
if a.still or a.procs <= 1:
    outs = [run(cmd)]
else:                                              # frame ranges in parallel processes on the one GPU: the per-frame CPU work overlaps
    per = -(-n_frames // a.procs)
    ranges = [(s, min(n_frames, s + per - 1)) for s in range(1, n_frames + 1, per)]
    procs = [subprocess.Popen(cmd + ['--frames', '%d-%d' % r], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) for r in ranges]
    outs = [pr.communicate()[0] for pr in procs]
    # a process that died (the GPU is shared: out of memory happens) leaves a hole; render the missing frames once more, one range at a time
    miss = [f for f in range(1, n_frames + 1) if not os.path.exists(os.path.join(out, 'frames', '%04d.png' % f))]
    if miss:
        o2 = subprocess.run(cmd + ['--frames', '%d-%d' % (miss[0], miss[-1])], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True).stdout
        outs = [o for o in outs if 'HERO_DONE' in o] + [o2]
for o in outs:
    if 'HERO_DONE' not in o:
        open(os.path.join(out, 'blender.log'), 'w').write(o[-20000:])
        err = next((l.strip() for l in reversed(o.splitlines()) if 'Error' in l or 'error' in l or 'memory' in l), 'Blender stopped without a result')
        raise SystemExit('hero rejected: render failed: ' + err[:300])
t2 = time.time()
meta = json.load(open(os.path.join(out, 'hero_blender.json'))); meta['prep'] = json.load(open(os.path.join(out, 'prep.json')))
if not a.still:
    n = meta['frames']
    run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', a.fps, '-start_number', '1', '-i', os.path.join(out, 'frames', '%04d.png'), '-c:v', 'libx264', '-preset', 'medium', '-crf', '14',
         '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', a.fps, os.path.join(out, 'hero.mp4')])
    shutil.copy(os.path.join(out, 'frames', '%04d.png' % ((n * 2) // 3)), os.path.join(out, 'poster.png'))
    shutil.copy(os.path.join(out, 'frames', '0001.png'), os.path.join(out, 'first.png')); shutil.copy(os.path.join(out, 'frames', '%04d.png' % n), os.path.join(out, 'last.png'))
    if not a.keep_frames: shutil.rmtree(os.path.join(out, 'frames'), ignore_errors=True)
meta['timings'] = dict(prep_s=round(t1 - t0, 2), render_s=round(t2 - t1, 2), encode_s=round(time.time() - t2, 2), total_s=round(time.time() - t0, 2))
json.dump(meta, open(os.path.join(out, 'meta.json'), 'w'), indent=1)
print(json.dumps(dict(out=out, style=meta['style'], mode=meta['mode'], device=meta['device'], timings=meta['timings'])))
