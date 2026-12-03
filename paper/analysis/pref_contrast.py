# Contrast AUC of two adapters in the lane's held-out preference test.
# score = loss(P adapter) - loss(N adapter) per clip; AUC that performers have lower score; brand bootstrap 2000.
# usage: python3 -I pref_contrast.py RUNS/learn/ads-round2/pref/r1_p.json RUNS/learn/ads-round2/pref/r1_n.json
import json, random, sys
def load(f):
    d = json.load(open(f))
    x = [v for k, v in d.items() if isinstance(v, list) and v and isinstance(v[0], dict)][0]
    return {c['id']: c for c in x}
P, N = load(sys.argv[1]), load(sys.argv[2])
rows = [(P[i]['label'], P[i]['brand_id'], P[i]['lora'] - N[i]['lora']) for i in P if i in N]
def auc(rs):
    pos = [-s for l, b, s in rs if l == 'performer']; neg = [-s for l, b, s in rs if l != 'performer']
    if not pos or not neg: return None
    return sum((p > q) + 0.5 * (p == q) for p in pos for q in neg) / len(pos) / len(neg)
brands = sorted(set(b for _, b, _ in rows)); by = {b: [r for r in rows if r[1] == b] for b in brands}
random.seed(0); bs = sorted(v for v in (auc([r for b in random.choices(brands, k=len(brands)) for r in by[b]]) for _ in range(2000)) if v is not None)
print(json.dumps({'n': len(rows), 'brands': len(brands), 'auc': round(auc(rows), 3), 'lo': round(bs[int(.025 * len(bs))], 3), 'hi': round(bs[int(.975 * len(bs))], 3)}))
