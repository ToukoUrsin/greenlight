"""Shared loading, feature building and statistics for the Greenlight ad-performance analysis.
Everything reads the RUNS data read-only. No statsmodels on the box: within-brand effects are brand fixed-effects
linear probability models (demeaned within brand), intervals by brand-cluster bootstrap.
"""
import json, os, re, math, collections
import numpy as np

R = '/bulk3/runs/arctichack/learn'
HERE = os.path.dirname(os.path.abspath(__file__))
PAPER = os.path.dirname(HERE)
SEED = 20261203
REPS = 2000

def rd(p):
    return [json.loads(l) for l in open(p) if l.strip()]

EMOJI = re.compile('[\U0001F300-\U0001FAFF☀-➿\U0001F000-\U0001F2FF]')
PRICE = re.compile(r'(\d+[.,]?\d*\s?(€|eur|euro|kr|sek|dkk|nok|\$|£|chf|zł|pln))|([€$£]\s?\d)', re.I)
DISC = re.compile(r'(\d+\s?%|\bsale\b|discount|\boff\b|rabatt|alennus|\bale\b|tarjous|tilbud|\brea\b|korting|gratis|\bfree\b|\bdeal|angebot|kostenlos|ilmai|\bpromo|coupon|\bcode\b)', re.I)
CTA_KEEP = ['Shop now', 'Learn more', 'Order now', 'Book now', 'Visit Instagram profile', 'Send message', 'See details']

def platforms(r):
    p = r.get('publisher_platform') or []
    return p if isinstance(p, list) else [p]

def load_ads():
    """Round 2 ads (a strict superset of round 1: all 6,845 round-1 ad_ids are in round 2 with identical labels)."""
    return rd(R + '/ads-round2/meta/ads.jsonl')

def load_clips(tiktok=False):
    cl = rd(R + '/ads-round2/' + ('clips_tiktok.jsonl' if tiktok else 'clips.jsonl'))
    cap = {c['clip_id']: c for c in rd(R + '/ads-round2/' + ('captions_tiktok.jsonl' if tiktok else 'captions.jsonl'))}
    sig = {} if tiktok else {s['id']: s for s in rd(R + '/ads-round2/signal.jsonl')}
    out = []
    for c in cl:
        k = cap.get(c['clip_id'], {})
        s = sig.get(c['clip_id'], {})
        d = dict(c)
        for f in ('niche', 'content', 'text_overlay', 'face', 'dated', 'hook_type', 'camera', 'craft'):
            d['cap_' + f] = k.get(f)
        d['cap_segment'] = k.get('segment')
        d['usable'] = s.get('usable'); d['dropped_because'] = s.get('dropped_because')
        out.append(d)
    if not tiktok:
        out = [d for d in out if d.get('source') == 'meta-ad-library']
    return out

def load_pixel():
    import csv
    p = os.path.join(HERE, 'pixel.csv')
    if not os.path.exists(p): return {}
    out = {}
    for r in csv.DictReader(open(p)):
        if r['n_frames'] in ('', '0'): continue
        out[r['clip_id']] = {k: (float(v) if v not in ('', None) else None) for k, v in r.items() if k not in ('clip_id',)}
    return out

PIX = ['bright', 'sat', 'colorful', 'contrast', 'sharp', 'centre', 'motion']
HOOKS = ['person-to-camera', 'hands-with-product', 'making-or-pouring', 'text-first', 'reveal', 'product-closeup', 'eating-or-using', 'place-ambience', 'offer', 'before-after', 'other']
CAMS = ['handheld', 'static', 'push-in', 'tracking', 'pull-back', 'pan']
CONTENTS = ['people', 'product', 'hands', 'graphic', 'food', 'place', 'drink', 'screen']

def shot_feats(c, pix):
    """Features of one clip (shot). Returns dict name -> value (None = missing)."""
    f = {}
    ht = c.get('cap_hook_type'); cam = c.get('cap_camera'); co = c.get('cap_content'); ov = c.get('cap_text_overlay')
    for h in HOOKS: f['hook=' + h] = None if ht is None else float(ht == h)
    for m in CAMS: f['camera=' + m] = None if cam is None else float(cam == m)
    for m in CONTENTS: f['content=' + m] = None if co is None else float(co == m)
    f['face'] = None if c.get('cap_face') is None else float(bool(c['cap_face']))
    f['overlay=any'] = None if ov is None else float(ov != 'none')
    f['overlay=heavy'] = None if ov is None else float(ov == 'heavy')
    f['craft'] = None if c.get('cap_craft') is None else float(c['cap_craft'])
    f['shot_seconds'] = c.get('shot_seconds')
    p = pix.get(c['clip_id'])
    for k in PIX: f['px_' + k] = None if not p else p.get(k)
    return f

def ad_feats(r):
    body = r.get('body') or ''
    f = {}
    f['body_chars_log'] = math.log1p(len(body))
    f['body_emoji'] = float(bool(EMOJI.search(body)))
    f['body_question'] = float('?' in body)
    f['body_price'] = float(bool(PRICE.search(body)))
    f['body_discount'] = float(bool(DISC.search(body)))
    f['body_hashtag'] = float('#' in body)
    f['has_title'] = float(bool((r.get('title') or '').strip()) and '{{' not in (r.get('title') or ''))
    cta = r.get('cta')
    for c in CTA_KEEP: f['cta=' + c] = float(cta == c)
    f['cta=none'] = float(cta in (None, 'No button'))
    f['n_platforms'] = float(len(platforms(r)))
    pl = set(platforms(r))
    f['on_instagram'] = float('INSTAGRAM' in pl)
    f['on_audience_network'] = float('AUDIENCE_NETWORK' in pl)
    fmt = r.get('display_format')
    f['format=DCO'] = float(fmt == 'DCO'); f['format=VIDEO'] = float(fmt == 'VIDEO')
    f['multi_video'] = float((r.get('n_videos') or 0) > 1)
    lu = (r.get('link_url') or '').lower()
    f['link=instagram/facebook'] = float(('instagram.com' in lu) or ('facebook.com' in lu) or ('fb.me' in lu) or ('m.me' in lu))
    f['link=app_store'] = float(('play.google' in lu) or ('apps.apple' in lu))
    return f

# brand-level (constant within brand): only pooled
def brand_feats(r):
    return {'page_likes_log10': math.log10((r.get('page_like_count') or 0) + 1),
            'country=ALL': float(r.get('country') == 'ALL'),
            'segment=bakery': float(r.get('segment') == 'bakery'), 'segment=cafe': float(r.get('segment') == 'cafe'),
            'segment=coffee-roastery': float(r.get('segment') == 'coffee-roastery')}

# ---------- statistics ----------
def boot_counts(nb, reps=REPS, seed=SEED):
    rng = np.random.default_rng(seed + nb)
    return rng.multinomial(nb, np.full(nb, 1.0 / nb), size=reps).astype(np.float64)

def _groups(g):
    u, inv = np.unique(np.asarray(g), return_inverse=True)
    return u, inv

def within_brand(y, x, g, reps=REPS, cl=None):
    """Brand fixed-effects LPM of y (1=performer) on x: within-brand change in P(performer) per unit of x.
    Also the reverse (x on y): within-brand difference in mean x, performers minus non-performers.
    Brand-cluster bootstrap (resample brands). Only brands with both labels and variation contribute."""
    # g = strata used for demeaning (brand, or brand x start month); cl = bootstrap cluster (brand). Default cl = g.
    y = np.asarray(y, float); x = np.asarray(x, float); u, gi = _groups(g)
    B = len(u)
    n = np.bincount(gi, minlength=B); sy = np.bincount(gi, y, B); sx = np.bincount(gi, x, B)
    yb = (sy / n)[gi]; xb = (sx / n)[gi]
    yd = y - yb; xd = x - xb
    if cl is not None:
        uc, gi = _groups(cl); B = len(uc)
    n = np.bincount(gi, minlength=B)
    Sxy = np.bincount(gi, xd * yd, B); Sxx = np.bincount(gi, xd * xd, B); Syy = np.bincount(gi, yd * yd, B)
    keep = (Syy > 1e-12)  # brands with both labels
    nbr = int(keep.sum()); ninfo = int(((Syy > 1e-12) & (Sxx > 1e-12)).sum())
    if nbr < 5 or Sxx[keep].sum() <= 1e-12:
        return None
    Sxy, Sxx, Syy, nk = Sxy[keep], Sxx[keep], Syy[keep], n[keep]
    b_yx = Sxy.sum() / Sxx.sum(); b_xy = Sxy.sum() / Syy.sum()
    C = boot_counts(nbr, reps)
    with np.errstate(invalid='ignore', divide='ignore'):
        by = (C @ Sxy) / (C @ Sxx); bx = (C @ Sxy) / (C @ Syy)
    by = by[np.isfinite(by)]; bx = bx[np.isfinite(bx)]
    def summ(est, bs):
        se = float(np.std(bs, ddof=1)); lo, hi = np.percentile(bs, [2.5, 97.5])
        z = est / se if se > 0 else 0.0
        p = float(math.erfc(abs(z) / math.sqrt(2)))
        return {'est': float(est), 'lo': float(lo), 'hi': float(hi), 'se': se, 'p': p}
    return {'n_rows': int(nk.sum()), 'n_brands': nbr, 'n_brands_x_varies': ninfo,
            'dP_per_unit': summ(b_yx, by), 'dmean_perf_minus_non': summ(b_xy, bx)}

def pooled(y, x, g, reps=REPS):
    """Pooled difference in mean x (performer minus non-performer), brand-cluster bootstrap CI."""
    y = np.asarray(y, float); x = np.asarray(x, float); u, gi = _groups(g); B = len(u)
    n1 = np.bincount(gi, y, B); n0 = np.bincount(gi, 1 - y, B); s1 = np.bincount(gi, x * y, B); s0 = np.bincount(gi, x * (1 - y), B)
    est = s1.sum() / n1.sum() - s0.sum() / n0.sum()
    C = boot_counts(B, reps)
    with np.errstate(invalid='ignore', divide='ignore'):
        bs = (C @ s1) / (C @ n1) - (C @ s0) / (C @ n0)
    bs = bs[np.isfinite(bs)]
    se = float(np.std(bs, ddof=1)); lo, hi = np.percentile(bs, [2.5, 97.5])
    p = float(math.erfc(abs(est / se) / math.sqrt(2))) if se > 0 else 1.0
    with np.errstate(invalid='ignore', divide='ignore'):
        m1 = (C @ s1) / (C @ n1); m0 = (C @ s0) / (C @ n0)
    m1 = m1[np.isfinite(m1)]; m0 = m0[np.isfinite(m0)]
    return {'n_rows': int(len(y)), 'n_brands': int(B), 'mean_perf': float(s1.sum() / n1.sum()), 'mean_non': float(s0.sum() / n0.sum()),
            'mean_perf_ci': [float(v) for v in np.percentile(m1, [2.5, 97.5])], 'mean_non_ci': [float(v) for v in np.percentile(m0, [2.5, 97.5])],
            'diff': {'est': float(est), 'lo': float(lo), 'hi': float(hi), 'se': se, 'p': p}}

def bh(ps):
    ps = np.asarray(ps, float); m = len(ps)
    if m == 0: return []
    o = np.argsort(ps); q = np.empty(m); prev = 1.0
    for rank, i in reversed(list(enumerate(o, 1))):
        prev = min(prev, ps[i] * m / rank); q[i] = prev
    return q.tolist()

def auc(y, s):
    y = np.asarray(y); s = np.asarray(s, float)
    from scipy.stats import rankdata
    r = rankdata(s); n1 = y.sum(); n0 = len(y) - n1
    if n1 == 0 or n0 == 0: return float('nan')
    return float((r[y == 1].sum() - n1 * (n1 + 1) / 2) / (n1 * n0))

def auc_ci(y, s, g, reps=REPS):
    y = np.asarray(y); s = np.asarray(s, float); u, gi = _groups(g); B = len(u)
    rng = np.random.default_rng(SEED + 7)
    idx_by = [np.where(gi == b)[0] for b in range(B)]
    out = []
    for _ in range(reps):
        pick = rng.integers(0, B, B)
        ii = np.concatenate([idx_by[b] for b in pick])
        a = auc(y[ii], s[ii])
        if np.isfinite(a): out.append(a)
    lo, hi = np.percentile(out, [2.5, 97.5])
    return {'auc': auc(y, s), 'lo': float(lo), 'hi': float(hi), 'n': int(len(y)), 'n_pos': int(y.sum()), 'n_brands': int(B)}

def pairwise_within(y, s, g, reps=REPS):
    """Within-brand pairwise accuracy: for each brand with both labels, share of (performer, non-performer) pairs where the
    performer scores higher (ties 0.5); averaged over brands with equal weight; brand bootstrap CI."""
    y = np.asarray(y); s = np.asarray(s, float); g = np.asarray(g)
    accs = []
    for b in np.unique(g):
        m = g == b; yy = y[m]; ss = s[m]
        if yy.min() == yy.max(): continue
        p = ss[yy == 1][:, None]; q = ss[yy == 0][None, :]
        accs.append(float(((p > q) + 0.5 * (p == q)).mean()))
    accs = np.array(accs)
    if len(accs) < 3: return None
    rng = np.random.default_rng(SEED + 11)
    bs = [accs[rng.integers(0, len(accs), len(accs))].mean() for _ in range(reps)]
    lo, hi = np.percentile(bs, [2.5, 97.5])
    return {'acc': float(accs.mean()), 'lo': float(lo), 'hi': float(hi), 'n_brands': int(len(accs))}
