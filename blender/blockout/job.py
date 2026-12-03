#!/usr/bin/env python3
"""Run one blockout job on this machine: N Blender processes over frame ranges, then ffmpeg encodes. Standard library only.

    python3 job.py --scene scene.json --out DIR [--aspect 9:16] [--seconds 4] [--fps 24] [--jobs 6]
    python3 job.py --script custom.py --out DIR
    python3 job.py --scene scene.json --out DIR --real photo.jpg                  # the real photo stands in for the product proxy; adds the label-true pass
    python3 job.py --scene scene.json --out DIR --real photo.jpg --passes product [--plate ltx.mp4]     # only the label-true pass (composite.json, not meta.json)
Farm use (one frame range per machine, then one encode anywhere the frame folders were gathered):
    python3 job.py --scene scene.json --out DIR --chunk 1-24        # frames only, no encode
    python3 job.py --scene scene.json --out DIR --encode-only
Outputs in DIR: blockout.mp4 depth.mp4 edges.mp4 frame0.png depth0.png edges0.png meta.json scene.json
With --real: product_rgba.webm (VP9 with alpha) product.mp4 (on black) matte.mp4 product0.png prep/cutout.png, and comp.mp4 when --plate is given.
A failure prints ONE line "blockout failed: reason" on stderr and exits 1; the full Blender log is DIR/blender.log.
"""
import argparse, json, os, re, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))

def find_blender(explicit=None):
    for c in [explicit, os.environ.get('BLENDER'), '/workspace/blender/blender', os.path.expanduser('~/.local/bin/blender'), shutil.which('blender')]:
        if c and os.path.exists(c):
            return c
    raise SystemExit('blockout failed: blender not found on this machine; pass --blender')

def err_line(out):
    lines = out.splitlines()
    for line in reversed(lines):
        if line.startswith('BLOCKOUT_ERROR'):
            return line[len('BLOCKOUT_ERROR'):].strip(': ')
    for line in reversed(lines):
        if re.match(r'^[A-Za-z_.]*(Error|Exception)\b', line.strip()):
            return line.strip()[:400]
    for line in reversed(lines):
        if 'Error' in line or 'error' in line:
            return line.strip()[:400]
    return 'Blender stopped without a result (see blender.log)'

def fail(out_dir, log, what=None):
    try: open(os.path.join(out_dir, 'blender.log'), 'w').write(log[-200000:])
    except OSError: pass
    raise SystemExit('blockout failed: ' + (what + ': ' if what else '') + err_line(log))

def main():
    p = argparse.ArgumentParser()
    p.add_argument('--scene'); p.add_argument('--script'); p.add_argument('--out', required=True)
    p.add_argument('--aspect'); p.add_argument('--seconds', type=float); p.add_argument('--fps', type=int); p.add_argument('--size')
    p.add_argument('--depth', default='disparity', choices=['disparity', 'linear']); p.add_argument('--jobs', type=int, default=6)
    p.add_argument('--threads', type=int, default=3); p.add_argument('--blender'); p.add_argument('--chunk'); p.add_argument('--encode-only', action='store_true')
    p.add_argument('--keep-frames', action='store_true'); p.add_argument('--save-blend', action='store_true')
    p.add_argument('--depth-engine', default='auto', choices=['auto', 'eevee', 'cycles'])
    p.add_argument('--edge-low', type=float, default=0.04); p.add_argument('--edge-high', type=float, default=0.12)
    p.add_argument('--real'); p.add_argument('--prep'); p.add_argument('--passes'); p.add_argument('--plate'); p.add_argument('--lay', default='auto')
    p.add_argument('--yaw-clamp'); p.add_argument('--guard', default='product'); p.add_argument('--scene-sha')
    a = p.parse_args()
    out = os.path.abspath(a.out)
    os.makedirs(out, exist_ok=True)
    if not a.scene and not a.script:
        raise SystemExit('blockout failed: give --scene scene.json or --script scene.py')
    real = bool(a.real or a.prep)
    passes = (a.passes or ('beauty,edges,depth,product' if real else 'beauty,edges,depth')).split(',')
    if 'product' in passes and not real:
        raise SystemExit('blockout failed: the product pass needs --real PHOTO')
    full = 'beauty' in passes
    t0 = time.time()
    blender = find_blender(a.blender)
    base = [blender, '-b', '--factory-startup', '-noaudio', '--python-exit-code', '1', '-P', os.path.join(HERE, 'blockout.py'), '--']
    src = ['--scene', os.path.abspath(a.scene)] if a.scene else ['--script', os.path.abspath(a.script)]
    common = src + ['--out', out, '--depth', a.depth, '--threads', str(a.threads), '--depth-engine', a.depth_engine, '--passes', ','.join(passes)]
    for k in ('aspect', 'seconds', 'fps', 'size'):
        if getattr(a, k) is not None:
            common += ['--' + k, str(getattr(a, k))]
    if a.scene and os.path.abspath(a.scene) != os.path.join(out, 'scene.json'):
        shutil.copy(a.scene, os.path.join(out, 'scene.json'))
    timings = {}
    if real and not a.encode_only:
        tp = time.time()
        prep_dir = os.path.abspath(a.prep) if a.prep else os.path.join(out, 'prep')
        if not os.path.exists(os.path.join(prep_dir, 'prep.json')):
            r = subprocess.run([sys.executable, os.path.join(HERE, '..', 'kit', 'prep.py'), '--image', os.path.abspath(a.real), '--out', prep_dir, '--guard', a.guard],
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            if r.returncode != 0:
                msg = next((l[len('PREP_ERROR:'):].strip() for l in reversed(r.stdout.splitlines()) if l.startswith('PREP_ERROR:')), r.stdout.strip()[-300:])
                raise SystemExit('blockout failed: photo rejected: ' + msg)
        common += ['--real', prep_dir, '--lay', a.lay] + (['--yaw-clamp', a.yaw_clamp] if a.yaw_clamp else [])
        timings['prep_s'] = round(time.time() - tp, 2)
    # at most GL_BLOCKOUT_SLOTS jobs render at once on one machine (a queue, so a batch of ads does not thrash the GPU and CPU)
    import fcntl
    slots = int(os.environ.get('GL_BLOCKOUT_SLOTS', '3'))
    held = None
    tq = time.time()
    while held is None and not a.encode_only and not a.chunk:
        for i in range(slots):
            fh = open('/tmp/gl-blockout-slot-%d' % i, 'w')
            try:
                fcntl.flock(fh, fcntl.LOCK_EX | fcntl.LOCK_NB); held = fh; break
            except OSError:
                fh.close()
        if held is None:
            time.sleep(0.25)
    timings['queued_s'] = round(time.time() - tq, 2)
    t0b = time.time()
    mb = os.path.join(out, 'meta_blender.json')
    if not a.encode_only:
        if os.path.exists(mb): os.remove(mb)
        r = subprocess.run(base + common + ['--meta-only'] + (['--save-blend'] if a.save_blend else []), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)   # builds once, writes meta_blender.json
        if r.returncode != 0 or not os.path.exists(mb):
            fail(out, r.stdout)
        timings['build_s'] = round(time.time() - t0b, 2)
    if not os.path.exists(mb):
        raise SystemExit('blockout failed: no meta_blender.json in %s (render the frames first)' % out)
    meta = json.load(open(mb))
    n, fps = meta['frames'], meta['fps']
    W, H = meta['width'], meta['height']
    if not a.encode_only:
        t1 = time.time()
        if a.chunk:
            ranges = [tuple(int(x) for x in a.chunk.split('-'))]
        else:
            j = max(1, min(a.jobs, n // 4))
            per = -(-n // j)
            ranges = [(s, min(n, s + per - 1)) for s in range(1, n + 1, per)]
        procs = [subprocess.Popen(base + common + ['--frames', '%d-%d' % r], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) for r in ranges]
        depth_engine = None
        bad = None
        for pr, r in zip(procs, ranges):
            o, _ = pr.communicate()
            if 'DEPTH_ENGINE eevee' in o: depth_engine = 'BLENDER_EEVEE emission override (GPU)'
            elif 'DEPTH_ENGINE cycles' in o: depth_engine = 'CYCLES emission override (CPU)'
            if (pr.returncode != 0 or 'BLOCKOUT_DONE' not in o) and bad is None:
                bad = (o, r)
        if bad:
            fail(out, bad[0], 'frames %d-%d' % bad[1])
        timings['render_s'] = round(time.time() - t1, 2)
        timings['render_procs'] = len(ranges)
        json.dump(dict(depth_engine=depth_engine), open(os.path.join(out, 'engine.json'), 'w'))
        if a.chunk:
            print(json.dumps(dict(out=out, chunk=a.chunk, timings=timings)))
            return
    t2 = time.time()
    dirs = [d for d, ps in (('beauty', 'beauty'), ('depth', 'depth'), ('edgesrc', 'edges'), ('product', 'product')) if ps in passes]
    missing = [f for f in range(1, n + 1) for d in dirs if not os.path.exists(os.path.join(out, d, '%04d.png' % f))]
    if missing:
        raise SystemExit('blockout failed: %d frames missing after the render, first %s' % (len(missing), missing[0]))
    ff = ['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(fps), '-start_number', '1']
    enc = ['-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', str(fps)]
    edge = 'edgedetect=low=%g:high=%g' % (a.edge_low, a.edge_high)
    jobs = []
    if 'beauty' in passes: jobs.append(ff + ['-i', os.path.join(out, 'beauty', '%04d.png')] + enc + ['-crf', '14', os.path.join(out, 'blockout.mp4')])
    if 'depth' in passes:  jobs.append(ff + ['-i', os.path.join(out, 'depth', '%04d.png')] + enc + ['-crf', '12', os.path.join(out, 'depth.mp4')])
    if 'edges' in passes:
        jobs.append(ff + ['-i', os.path.join(out, 'edgesrc', '%04d.png'), '-vf', edge] + enc + ['-crf', '14', os.path.join(out, 'edges.mp4')])
        jobs.append(['ffmpeg', '-y', '-loglevel', 'error', '-i', os.path.join(out, 'edgesrc', '0001.png'), '-vf', edge, os.path.join(out, 'edges0.png')])
    files = {}
    if 'product' in passes:
        pf = os.path.join(out, 'product', '%04d.png')
        jobs.append(ff + ['-i', pf, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '20', '-row-mt', '1', '-cpu-used', '5', '-threads', '8', '-auto-alt-ref', '0', '-r', str(fps), os.path.join(out, 'product_rgba.webm')])
        jobs.append(ff + ['-i', pf, '-filter_complex', 'color=black:s=%dx%d:r=%d[bg];[bg][0:v]overlay=shortest=1,format=yuv420p' % (W, H, fps)] + enc + ['-crf', '12', os.path.join(out, 'product.mp4')])
        jobs.append(ff + ['-i', pf, '-vf', 'alphaextract,format=yuv420p'] + enc + ['-crf', '12', os.path.join(out, 'matte.mp4')])
        files.update(product_rgba='product_rgba.webm', product='product.mp4', matte='matte.mp4', product0='product0.png', product_mid='product_mid.png', cutout='prep/cutout.png')
        if a.plate:
            jobs.append(['ffmpeg', '-y', '-loglevel', 'error', '-i', os.path.abspath(a.plate), '-framerate', str(fps), '-start_number', '1', '-i', pf, '-filter_complex',
                         '[0:v]fps=%d,scale=%d:%d:flags=lanczos[p];[p][1:v]overlay=shortest=1,format=yuv420p' % (fps, W, H)] + enc + ['-crf', '14', os.path.join(out, 'comp.mp4')])
            files['comp'] = 'comp.mp4'
            # three frames of the take (top) over the same frames with the real product laid in (bottom), to look at before using it
            pick = "select='eq(n,%d)+eq(n,%d)+eq(n,%d)'" % (max(0, n // 10), n // 2, n - 1 - n // 10)
            jobs.append(['ffmpeg', '-y', '-loglevel', 'error', '-i', os.path.abspath(a.plate), '-framerate', str(fps), '-start_number', '1', '-i', pf, '-filter_complex',
                         '[0:v]fps=%d,scale=%d:%d:flags=lanczos,split[p0][p1];[p1][1:v]overlay=shortest=1[c];[p0]%s,scale=360:-2,tile=3x1[a];[c]%s,scale=360:-2,tile=3x1[b];[a][b]vstack' % (fps, W, H, pick, pick),
                         '-frames:v', '1', '-q:v', '3', os.path.join(out, 'comp_sheet.jpg')])
            files['comp_sheet'] = 'comp_sheet.jpg'
    ps = [subprocess.Popen(j, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) for j in jobs]
    for pr, j in zip(ps, jobs):
        o, _ = pr.communicate()
        if pr.returncode != 0:
            raise SystemExit('blockout failed: ffmpeg could not write %s: %s' % (os.path.basename(j[-1]), o.strip()[-300:]))
    mid, last = '%04d.png' % ((n + 1) // 2), '%04d.png' % n
    if 'beauty' in passes:
        shutil.copy(os.path.join(out, 'beauty', '0001.png'), os.path.join(out, 'frame0.png'))
        shutil.copy(os.path.join(out, 'beauty', mid), os.path.join(out, 'frame_mid.png'))
        shutil.copy(os.path.join(out, 'beauty', last), os.path.join(out, 'frame_last.png'))
    if 'depth' in passes:
        shutil.copy(os.path.join(out, 'depth', '0001.png'), os.path.join(out, 'depth0.png'))
    if 'product' in passes:
        fv = meta.get('first_visible_f') or 1
        shutil.copy(os.path.join(out, 'product', '%04d.png' % fv), os.path.join(out, 'product0.png'))
        shutil.copy(os.path.join(out, 'product', mid), os.path.join(out, 'product_mid.png'))
    timings['encode_s'] = round(time.time() - t2, 2)
    timings['total_s'] = round(time.time() - t0b, 2)
    if full:
        files.update(blockout='blockout.mp4', depth='depth.mp4', edges='edges.mp4', frame0='frame0.png', depth0='depth0.png', edges0='edges0.png',
                     frame_mid='frame_mid.png', frame_last='frame_last.png', scene='scene.json' if a.scene else os.path.basename(a.script))
        meta.update(edges=dict(method='ffmpeg edgedetect (Canny) on a smooth-shaded, shadowless render', low=a.edge_low, high=a.edge_high, white='edge'),
                    engine=dict(beauty='BLENDER_WORKBENCH', depth=(json.load(open(os.path.join(out, 'engine.json'))).get('depth_engine') if os.path.exists(os.path.join(out, 'engine.json')) else None)))
    warns = list((meta.get('real_product') or {}).get('warnings', []))
    if meta.get('track') and meta.get('first_visible_f') is None:
        warns.append('the product is never in view in this shot (hidden behind or inside another object, or out of frame): no product_box, not for i2v')
    elif meta.get('track') and not meta.get('i2v_ok'):
        warns.append('the product is first in view at frame %s (%.2f s): frame 0 has no product, use the shot as control only or start i2v from that frame' % (meta.get('first_visible_f'), meta.get('first_visible_s') or 0))
    meta['warnings'] = warns
    meta.update(files=files, timings=timings, host=os.uname().nodename, made_at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()))
    if a.scene_sha: meta['scene_sha'] = a.scene_sha
    json.dump(meta, open(os.path.join(out, 'meta.json' if full else 'composite.json'), 'w'), indent=1)
    if not a.keep_frames:
        for d in ('beauty', 'depth', 'edgesrc', 'product'):
            shutil.rmtree(os.path.join(out, d), ignore_errors=True)
        for f in ('meta_blender.json', 'engine.json'):
            try: os.remove(os.path.join(out, f))
            except OSError: pass
        try: os.remove(os.path.join(out, 'prep', 'depth.png'))
        except OSError: pass
    print(json.dumps(dict(out=out, name=meta.get('name'), frames=n, fps=fps, width=W, height=H, timings=timings, first_visible_f=meta.get('first_visible_f'), i2v_ok=meta.get('i2v_ok'),
                          warnings=meta.get('warnings', []))))

if __name__ == '__main__':
    main()
