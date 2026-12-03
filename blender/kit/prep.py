#!/usr/bin/env python3
"""Photo -> clean cutout (BiRefNet) + relief depth (Depth Anything V2), with a guard against photos that are not one product. Runs on arctic-3d.

    python3 prep.py --image photo.jpg --out DIR [--guard product|off]      client: uses the warm server on 127.0.0.1:8791, starts it when it is not up
    /workspace/prep/bin/python prep.py --serve                             the server: keeps the models on the GPU, exits after 40 idle minutes
    /workspace/prep/bin/python prep.py --image photo.jpg --out DIR --inline     no server, models loaded for this one call

Writes DIR/cutout.png (RGBA, cropped to the product), DIR/depth.png (16-bit, white = near, filled past the edge), DIR/prep.json.
A photo the guard rejects (people, several separate subjects, subject under 5 % or over 80 % of the frame) prints "PREP_ERROR: reason" and exits 3.
"""
import argparse, json, os, sys, time, subprocess, urllib.request, urllib.error

PORT = int(os.environ.get('GL_PREP_PORT', '8791'))
PREP_PY = os.environ.get('PREP_PYTHON', '/workspace/prep/bin/python')

class Reject(Exception):
    pass

def load():
    global np, torch, cv2, Image, ImageOps
    import numpy as np, torch, cv2
    from PIL import Image, ImageOps
    os.environ.setdefault('HF_HOME', '/workspace/models/hf')
    from transformers import AutoModelForImageSegmentation, pipeline
    dev = 'cuda' if torch.cuda.is_available() else 'cpu'
    net = AutoModelForImageSegmentation.from_pretrained('ZhengPeng7/BiRefNet', trust_remote_code=True).to(dev).eval()
    if dev == 'cuda': net = net.half()
    dp = pipeline('depth-estimation', model='depth-anything/Depth-Anything-V2-Small-hf', device=0 if dev == 'cuda' else -1)
    det = None
    try:
        det = pipeline('object-detection', model='hustvl/yolos-tiny', device=0 if dev == 'cuda' else -1)
    except Exception as e:
        print('person detector not loaded:', str(e)[:200], flush=True)
    return dict(dev=dev, net=net, dp=dp, det=det)

def process(M, image, out, max_side=1800, guard='product'):
    t0 = time.time()
    os.makedirs(out, exist_ok=True)
    dev = M['dev']
    im = ImageOps.exif_transpose(Image.open(image))
    has_alpha = im.mode in ('RGBA', 'LA', 'PA') and np.asarray(im.convert('RGBA'))[..., 3].min() < 250
    src_alpha = np.asarray(im.convert('RGBA'))[..., 3].astype(np.float32) / 255 if has_alpha else None
    rgb = im.convert('RGB')
    if has_alpha:                                   # a cutout from another lane: flatten on white for the depth model
        flat = Image.new('RGB', im.size, (255, 255, 255)); flat.paste(im.convert('RGBA'), mask=im.convert('RGBA').split()[3]); rgb_depth = flat
    else:
        rgb_depth = rgb
    if max(rgb.size) > max_side:
        s = max_side / max(rgb.size)
        size = (round(rgb.width * s), round(rgb.height * s))
        rgb = rgb.resize(size, Image.LANCZOS); rgb_depth = rgb_depth.resize(size, Image.LANCZOS)
        if src_alpha is not None: src_alpha = cv2.resize(src_alpha, size, interpolation=cv2.INTER_AREA)
    W, H = rgb.size
    t1 = time.time()
    people = []
    if guard == 'product' and M.get('det') is not None:
        try:
            small = rgb_depth.copy(); small.thumbnail((800, 800))
            for d in M['det'](small, threshold=0.9):
                b = d['box']; frac = (b['xmax'] - b['xmin']) * (b['ymax'] - b['ymin']) / float(small.width * small.height)
                if d['label'] == 'person' and frac >= 0.03:
                    people.append(round(float(d['score']), 2))
        except Exception as e:
            print('person detector failed:', str(e)[:200], flush=True)
        if people:
            raise Reject('people in the photo (%d found): a hero or composite needs a packshot of the product alone' % len(people))
    if src_alpha is not None:
        mask = src_alpha
    else:
        x = torch.from_numpy(np.asarray(rgb.resize((1024, 1024), Image.BILINEAR))).float().div(255).permute(2, 0, 1)
        x = ((x - torch.tensor([0.485, 0.456, 0.406])[:, None, None]) / torch.tensor([0.229, 0.224, 0.225])[:, None, None])[None].to(dev)
        if dev == 'cuda': x = x.half()
        with torch.no_grad():
            m = M['net'](x)[-1].sigmoid().float().cpu()[0, 0].numpy()
        mask = cv2.resize(m, (W, H), interpolation=cv2.INTER_LINEAR)
    t2 = time.time()
    area = float((mask > 0.5).mean())
    mode = 'relief'
    ys, xs = np.where(mask > 0.5)
    hi_area = 0.97 if has_alpha else 0.80
    if area < 0.05 or area > hi_area or len(xs) == 0:
        if guard == 'product':
            raise Reject('no single product found: the subject covers %.0f %% of the photo (need 5 to %.0f %%); give one whole product on a plain background' % (100 * area, 100 * hi_area))
        mode = 'card'                               # guard off: use the whole photo as a card
        mask = np.ones((H, W), np.float32); x0, y0, x1, y1 = 0, 0, W, H
        n_big = 1
    else:
        n, lab, stats, _ = cv2.connectedComponentsWithStats((mask > 0.5).astype(np.uint8))      # keep the main body and anything sizeable, drop specks
        keep = np.zeros_like(mask, bool)
        big = stats[1:, cv2.CC_STAT_AREA].max()
        n_big = int((stats[1:, cv2.CC_STAT_AREA] >= 0.25 * big).sum())
        if guard == 'product' and n_big > 1:
            raise Reject('%d separate subjects in the photo: a hero or composite needs one product' % n_big)
        for i in range(1, n):
            if stats[i, cv2.CC_STAT_AREA] >= 0.04 * big: keep |= lab == i
        mask = mask * keep
        ys, xs = np.where(mask > 0.5)
        pad = int(0.02 * max(W, H))
        x0, x1, y0, y1 = max(0, xs.min() - pad), min(W, xs.max() + pad + 1), max(0, ys.min() - pad), min(H, ys.max() + pad + 1)
    arr = np.asarray(rgb)
    d = M['dp'](rgb_depth)['predicted_depth'].squeeze().float().cpu().numpy().astype(np.float32)      # float, larger = nearer (no 8-bit steps)
    d = cv2.resize(d, (W, H), interpolation=cv2.INTER_CUBIC)
    t3 = time.time()
    crop = np.dstack([arr, (np.clip(mask, 0, 1) * 255).astype(np.uint8)])[y0:y1, x0:x1].copy()
    m = mask[y0:y1, x0:x1]; dc = d[y0:y1, x0:x1]
    inside = m > 0.5
    if mode == 'relief' and inside.sum() > 100:
        lo, hi = np.percentile(dc[inside], [3, 97])
        dn = np.clip((dc - lo) / max(1e-6, hi - lo), 0, 1)
        k = max(3, int(0.012 * max(dn.shape)) | 1)
        w = cv2.GaussianBlur(inside.astype(np.float32), (0, 0), k)
        fill = cv2.GaussianBlur(dn * inside, (0, 0), k) / np.maximum(w, 1e-4)        # normalised blur: values continue smoothly past the silhouette
        dn = np.where(inside, cv2.GaussianBlur(dn, (0, 0), k * 0.5) * 0.7 + fill * 0.3, fill)
        edge = cv2.GaussianBlur(inside.astype(np.float32), (0, 0), k * 1.5)        # round the rim off like a bevel
        dn = dn * np.clip(edge * 2.0, 0, 1) ** 0.6
        # premultiply-safe colour past the edge so the alpha rim never shows the old background
        col = crop[..., :3].astype(np.float32)
        ext = cv2.GaussianBlur(col * inside[..., None], (0, 0), 6) / np.maximum(cv2.GaussianBlur(inside.astype(np.float32), (0, 0), 6), 1e-4)[..., None]
        crop[..., :3] = np.where(inside[..., None], col, ext).clip(0, 255).astype(np.uint8)
        am = cv2.GaussianBlur(m, (0, 0), 0.8)
        crop[..., 3] = (np.clip((am - 0.5) * 3.0 + 0.5, 0, 1) * 255).astype(np.uint8)     # tighten the matte a little
    else:
        dn = np.full(dc.shape, 0.5, np.float32)
    Image.fromarray(crop, 'RGBA').save(os.path.join(out, 'cutout.png'))
    cv2.imwrite(os.path.join(out, 'depth.png'), (dn * 65535).astype(np.uint16))
    px = arr[y0:y1, x0:x1][inside] if mode == 'relief' else arr.reshape(-1, 3)
    border = np.concatenate([arr[:8].reshape(-1, 3), arr[-8:].reshape(-1, 3), arr[:, :8].reshape(-1, 3), arr[:, -8:].reshape(-1, 3)])
    hexc = lambda c: '#%02x%02x%02x' % tuple(int(v) for v in c)
    res = dict(mode=mode, width=int(x1 - x0), height=int(y1 - y0), source=[W, H], mask_area=round(area, 4), bbox=[int(x0), int(y0), int(x1), int(y1)], subjects=n_big,
               product_mean=hexc(px.mean(0)), photo_border=hexc(np.median(border, 0)), had_alpha=bool(has_alpha), guard=guard,
               seconds=dict(detect=round(t1 - t0, 2) if False else None, cutout=round(t2 - t1, 2), depth=round(t3 - t2, 2), total=round(time.time() - t0, 2)))
    json.dump(res, open(os.path.join(out, 'prep.json'), 'w'), indent=1)
    return res

# ------------------------------------------------------------------ server and client
def serve():
    from http.server import BaseHTTPRequestHandler, HTTPServer
    import threading, fcntl
    lock = open('/tmp/gl-prep-server.lock', 'w')
    try: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        print('another prep server holds the lock'); return
    t0 = time.time()
    M = load()
    state = dict(last=time.time(), n=0, load_s=round(time.time() - t0, 1))
    class Hn(BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def _send(self, code, obj):
            b = json.dumps(obj).encode(); self.send_response(code); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
        def do_GET(self):
            self._send(200, dict(ok=True, calls=state['n'], load_s=state['load_s'], idle_s=round(time.time() - state['last'], 1)))
        def do_POST(self):
            q = json.loads(self.rfile.read(int(self.headers.get('content-length', 0))) or b'{}')
            state['last'] = time.time(); state['n'] += 1
            try:
                self._send(200, process(M, q['image'], q['out'], int(q.get('max', 1800)), q.get('guard', 'product')))
            except Reject as e:
                self._send(422, dict(error=str(e)))
            except Exception as e:
                self._send(500, dict(error='%s: %s' % (type(e).__name__, str(e)[:300])))
            state['last'] = time.time()
    srv = HTTPServer(('127.0.0.1', PORT), Hn)
    def reaper():
        while True:
            time.sleep(30)
            if time.time() - state['last'] > 40 * 60: os._exit(0)
    threading.Thread(target=reaper, daemon=True).start()
    print('prep server ready on %d after %.1f s' % (PORT, state['load_s']), flush=True)
    srv.serve_forever()

def _call(path, body=None, timeout=120):
    req = urllib.request.Request('http://127.0.0.1:%d%s' % (PORT, path), data=json.dumps(body).encode() if body is not None else None, headers={'content-type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'{}')

def client(a):
    body = dict(image=os.path.abspath(a.image), out=os.path.abspath(a.out), max=a.max, guard=a.guard)
    up = False
    try:
        up = _call('/health', timeout=3)[0] == 200
    except Exception:
        pass
    if not up and os.path.exists(PREP_PY):
        log = open('/tmp/gl-prep-server.log', 'a')
        subprocess.Popen([PREP_PY, os.path.abspath(__file__), '--serve'], stdout=log, stderr=log, stdin=subprocess.DEVNULL, start_new_session=True)
        for _ in range(240):
            time.sleep(0.5)
            try:
                if _call('/health', timeout=3)[0] == 200: up = True; break
            except Exception:
                pass
    if not up:
        return None
    code, res = _call('/prep', body)
    if code == 200:
        return res
    if code == 422:
        raise Reject(res.get('error', 'rejected'))
    raise RuntimeError(res.get('error', 'prep server error %s' % code))

def main():
    p = argparse.ArgumentParser(); p.add_argument('--image'); p.add_argument('--out'); p.add_argument('--max', type=int, default=1800)
    p.add_argument('--guard', default='product', choices=['product', 'off']); p.add_argument('--serve', action='store_true'); p.add_argument('--inline', action='store_true')
    a = p.parse_args()
    if a.serve:
        return serve()
    if not a.image or not a.out:
        raise SystemExit('give --image PHOTO --out DIR')
    t0 = time.time()
    try:
        res = None if a.inline else client(a)
        how = 'server'
        if res is None:
            how = 'inline'
            try:
                import torch  # noqa
            except ImportError:
                if os.path.exists(PREP_PY) and os.path.realpath(sys.executable) != os.path.realpath(PREP_PY):
                    os.execv(PREP_PY, [PREP_PY, os.path.abspath(__file__), '--image', a.image, '--out', a.out, '--max', str(a.max), '--guard', a.guard, '--inline'])
                raise SystemExit('PREP_ERROR: no prep models on this machine (torch missing); run on arctic-3d')
            res = process(load(), a.image, a.out, a.max, a.guard)
    except Reject as e:
        print('PREP_ERROR: %s' % e); sys.exit(3)
    except Exception as e:
        print('PREP_ERROR: %s: %s' % (type(e).__name__, str(e)[:300])); sys.exit(4)
    print('PREP_DONE', res['mode'], how, round(time.time() - t0, 1))

if __name__ == '__main__':
    main()
