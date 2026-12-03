#!/usr/bin/env python3
"""Check a blockout scene.json without rendering. One line per problem; exit 0 when it will render, 1 when not.
    python3 validate.py scene.json [--json]
Knows this lane's schema ({objects[], camera, light, palette}) and the director's first shape ({set, product, props, camera})."""
import json, re, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import presets as P

PRIMS = ['box', 'cube', 'cylinder', 'cone', 'plane', 'sphere', 'wedge', 'sweep', 'bottle', 'can', 'jar', 'cup', 'plate', 'tube', 'bag', 'pbox']      # = blockout.py PRIMS
RIGS = ['push-in', 'orbit', 'crane', 'macro-sweep', 'top-down', 'static', 'dolly', 'keys']                                                       # = blockout.py RIG_DEFAULTS
ASPECTS = ['9:16', '16:9', '1:1', '4:5']
ROLES = ['product', 'set', 'prop']
EASES = ['linear', 'ease-in-out', 'ease-out', 'ease-in', 'ease-out-back']
MOVES = {'push-in': 'tabletop-push-in', 'orbit': 'pedestal-orbit', 'dolly': 'lineup-dolly', 'crane': 'hero-low-crane', 'macro-sweep': 'macro-sweep', 'macro': 'macro-sweep', 'top-down': 'topdown-unboxing'}
HEX = re.compile(r'^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$')

def num(x): return isinstance(x, (int, float)) and not isinstance(x, bool)
def vec(x, n): return isinstance(x, (list, tuple)) and len(x) == n and all(num(v) for v in x)

def colour_ok(c):
    if isinstance(c, (list, tuple)): return len(c) >= 3 and all(num(v) for v in c[:3])
    if not isinstance(c, str) or not c.strip(): return False
    c = c.strip()
    if '>' in c and '@' in c:
        a, rest = c.split('>', 1); b, t = rest.split('@', 1)
        try: float(t)
        except ValueError: return False
        return colour_ok(a) and colour_ok(b)
    if '*' in c:
        c, m = c.split('*', 1)
        try: float(m)
        except ValueError: return False
    return bool(re.match(r'^\$[a-z]+$', c)) or bool(HEX.match(c))

def check(d):
    E, Wn = [], []
    if not isinstance(d, dict):
        return ['the file must hold one JSON object'], Wn, 'none'
    if not isinstance(d.get('objects'), list):                    # the director's first shape
        s = d.get('set') or {}
        names = [x for x in (s.get('preset'), d.get('preset'), d.get('name')) if isinstance(x, str)]
        known = next((x for x in names if x in P.PRESETS), None)
        move = (d.get('camera') or {}).get('move')
        if not ('product' in d or 'set' in d or 'camera' in d):
            E.append('no "objects" list and no set / product / camera: this is not a blockout scene')
        if names and not known and move not in MOVES:
            E.append('set.preset: unknown preset %r (have: %s)' % (names[0], ', '.join(P.PRESETS)))
        elif not known:
            if move not in MOVES: Wn.append('no set.preset and camera.move %r is not one of %s: built on tabletop-push-in' % (move, ', '.join(MOVES)))
        proxy = (d.get('product') or {}).get('proxy')
        if proxy is not None and proxy not in P.PROD:
            E.append('product.proxy: unknown shape %r (have: %s)' % (proxy, ', '.join(P.PROD)))
        for i, p in enumerate(d.get('props') or []):
            if not isinstance(p, dict): E.append('props[%d]: must be an object' % i); continue
            if 'size_cm' in p and not vec(p['size_cm'], 3): E.append('props[%d].size_cm: must be [x, y, z] in cm, got %r' % (i, p['size_cm']))
            if 'at' in p and not vec(p['at'], 3): E.append('props[%d].at: must be [x, y, z], got %r' % (i, p['at']))
            if p.get('shape') and p['shape'] not in PRIMS: Wn.append('props[%d].shape %r is not a prim: drawn as a box' % (i, p['shape']))
        lens = (d.get('camera') or {}).get('lens_mm')
        if lens is not None and not (num(lens) and 8 <= lens <= 300): E.append('camera.lens_mm: must be a number from 8 to 300, got %r' % (lens,))
        return E, Wn, 'director shape, built on preset %s' % (known or MOVES.get(move, 'tabletop-push-in'))
    objs = d['objects']
    if not objs: E.append('objects: the list is empty')
    names = set()
    for i, o in enumerate(objs):
        at = 'objects[%d]' % i
        if not isinstance(o, dict): E.append(at + ': must be an object'); continue
        if o.get('name'): at += ' (%s)' % o['name']; names.add(o['name'])
        elif isinstance(o.get('prim'), str): names.add(o['prim'])
        if o.get('prim') not in PRIMS: E.append('%s.prim: unknown prim %r (have: %s)' % (at, o.get('prim'), ', '.join(PRIMS)))
        if 'size' in o and not (num(o['size']) or vec(o['size'], 3) or vec(o['size'], 2)): E.append('%s.size: must be a number or [x, y, z] in metres, got %r' % (at, o['size']))
        elif 'size' in o and any(v < 0 or v > 200 for v in ([o['size']] if num(o['size']) else o['size'])): E.append('%s.size: %r is outside 0 to 200 m (sizes are metres, not cm)' % (at, o['size']))
        for k in ('pos', 'rot'):
            if k in o and not vec(o[k], 3): E.append('%s.%s: must be [x, y, z], got %r' % (at, k, o[k]))
        if 'scale' in o and not (num(o['scale']) or vec(o['scale'], 3)): E.append('%s.scale: must be a number or [x, y, z], got %r' % (at, o['scale']))
        for k in ('color', 'color2'):
            if k in o and o[k] is not None and not colour_ok(o[k]): E.append('%s.%s: %r is not a colour (#rrggbb, $bg, $fg, $accent, "$accent*0.8", "$bg>$fg@0.3")' % (at, k, o[k]))
        if 'role' in o and o['role'] not in ROLES: E.append('%s.role: %r is not one of %s' % (at, o['role'], ', '.join(ROLES)))
        if 'anim' in o:
            if not isinstance(o['anim'], list): E.append('%s.anim: must be a list of keys {t, pos|rot|scale}' % at)
            else:
                for j, k in enumerate(o['anim']):
                    if not isinstance(k, dict) or not num(k.get('t')): E.append('%s.anim[%d]: needs a number t (seconds)' % (at, j)); continue
                    for f in ('pos', 'rot'):
                        if f in k and not vec(k[f], 3): E.append('%s.anim[%d].%s: must be [x, y, z]' % (at, j, f))
                    if 'scale' in k and not (num(k['scale']) or vec(k['scale'], 3)): E.append('%s.anim[%d].scale: must be a number or [x, y, z]' % (at, j))
                    if 'ease' in k and k['ease'] not in EASES: Wn.append('%s.anim[%d].ease %r is unknown: linear is used' % (at, j, k['ease']))
    for i, o in enumerate(objs):
        if isinstance(o, dict) and o.get('parent') and o['parent'] not in names: Wn.append('objects[%d].parent %r names no object: ignored' % (i, o['parent']))
    if not any(isinstance(o, dict) and o.get('role') == 'product' for o in objs):
        Wn.append('no object has role "product": the camera frames the first object and meta.json has no product_box')
    c = d.get('camera', {})
    if not isinstance(c, dict): E.append('camera: must be an object')
    else:
        rig = c.get('rig', 'push-in')
        if rig not in RIGS: E.append('camera.rig: unknown rig %r (have: %s)' % (rig, ', '.join(RIGS)))
        if rig == 'keys' and not (isinstance(c.get('keys'), list) and c['keys'] and all(isinstance(k, dict) and num(k.get('t')) for k in c['keys'])):
            E.append('camera.keys: rig "keys" needs a list of {t, pos, look_at}')
        if 'lens' in c and not (num(c['lens']) and 8 <= c['lens'] <= 300): E.append('camera.lens: must be a number from 8 to 300 mm, got %r' % (c['lens'],))
        for k in ('from', 'to'):
            if k in c and not isinstance(c[k], dict): E.append('camera.%s: must be an object' % k)
            elif k in c:
                for f, v in c[k].items():
                    if f == 'pos' or f == 'target' or f == 'target_offset':
                        if not vec(v, 3): E.append('camera.%s.%s: must be [x, y, z]' % (k, f))
                    elif not num(v): E.append('camera.%s.%s: must be a number, got %r' % (k, f, v))
        if 'subject' in c and not (isinstance(c['subject'], list) and len(c['subject']) == 2 and all(vec(v, 3) for v in c['subject'])): E.append('camera.subject: must be [[x,y,z],[x,y,z]]')
    for k, lo, hi in (('fps', 1, 120), ('seconds', 0.2, 30), ('frames', 2, 2000)):
        if k in d and d[k] is not None and not (num(d[k]) and lo <= d[k] <= hi): E.append('%s: must be a number from %g to %g, got %r' % (k, lo, hi, d[k]))
    if 'aspect' in d and d['aspect'] not in ASPECTS: E.append('aspect: %r is not one of %s' % (d['aspect'], ', '.join(ASPECTS)))
    if 'palette' in d:
        if not isinstance(d['palette'], dict): E.append('palette: must be {bg, fg, accent} with #rrggbb values')
        else:
            for k, v in d['palette'].items():
                if not (isinstance(v, str) and HEX.match(v.strip())): E.append('palette.%s: %r is not #rrggbb' % (k, v))
    if 'light' in d and isinstance(d['light'], dict) and 'dir' in d['light'] and not vec(d['light']['dir'], 2): E.append('light.dir: must be [azimuth, elevation] in degrees')
    fps = d.get('fps', 24); sec = d.get('seconds', 4)
    info = '%d objects, rig %s' % (len(objs), c.get('rig', 'push-in') if isinstance(c, dict) else '?')
    if num(fps) and num(sec): info += ', %d frames at %g fps' % (int(d.get('frames') or round(sec * fps) + 1), fps)
    return E, Wn, info

def main():
    if len(sys.argv) < 2:
        print('usage: validate.py scene.json [--json]'); sys.exit(2)
    path = sys.argv[1]
    try:
        d = json.load(open(path))
    except OSError as e:
        E, Wn, info = ['cannot read %s: %s' % (path, e.strerror)], [], 'none'
    except ValueError as e:
        E, Wn, info = ['not JSON: %s' % e], [], 'none'
    else:
        E, Wn, info = check(d)
    if '--json' in sys.argv:
        print(json.dumps(dict(ok=not E, errors=E, warnings=Wn, info=info)))
    else:
        for e in E: print('error: ' + e)
        for w in Wn: print('warning: ' + w)
        print(('ok: ' if not E else 'invalid: %d error%s; ' % (len(E), '' if len(E) == 1 else 's')) + info)
    sys.exit(1 if E else 0)

if __name__ == '__main__':
    main()
