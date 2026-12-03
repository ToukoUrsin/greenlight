#!/usr/bin/env python
"""Add and subtract LoRAs exactly, as one ordinary LoRA file:  sum_i scale_i * LoRA_i.

For every layer the update of LoRA i is B_i @ A_i. Stacking the ranks, A = [A_1; A_2; ...] and B = [s_1 B_1, s_2 B_2, ...], gives
B @ A = sum_i s_i B_i A_i exactly, so the file loads anywhere a LoRA of the summed rank loads (same keys as the official trainer).

What round 1 measured: P (performers) and N (non-performers) trained from scratch share almost no direction (mean cosine of the two
updates 0.01), so P - a N does not cancel "what both learned"; it only steers away from N. From round 2 on, both sides therefore start
from one shared LoRA S (trained on both kinds, labels mixed) and train a short way on their own side. Then P_s - N_s is a difference
measured from the same point, and the result is  S + b (P_s - N_s).  --center S prints the cosine of (P_s - S) and (N_s - S).

  python merge_diff.py --term P.safetensors 1 --term N.safetensors -0.5 --out d05.safetensors
  python merge_diff.py --term S.safetensors 1 --term Ps.safetensors 1 --term Ns.safetensors -1 --center S.safetensors --out sd10.safetensors
"""
import argparse, json, torch
from safetensors.torch import load_file, save_file

ap = argparse.ArgumentParser()
ap.add_argument('--term', action='append', nargs=2, metavar=('PATH', 'SCALE'), default=[]); ap.add_argument('--center'); ap.add_argument('--out', required=True)
ap.add_argument('--p'); ap.add_argument('--n'); ap.add_argument('--alpha', type=float, default=0.5); ap.add_argument('--p-scale', type=float, default=1.0)   # round-1 form: p_scale * P - alpha * N
a = ap.parse_args()
terms = [(p, float(s)) for p, s in a.term] or [(a.p, a.p_scale), (a.n, -a.alpha)]
L = [load_file(p) for p, _ in terms]; C = load_file(a.center) if a.center else None
assert all(set(x) == set(L[0]) for x in L), 'the LoRAs must cover the same layers'
n = len(L); G = torch.zeros(n + 1, n + 1, dtype=torch.float64); out = {}; layers = 0
# <B1 A1, B2 A2> = sum((B1^T B2) * (A1 A2^T)): the inner product of two updates without building the 4096 x 4096 matrices
inner = lambda A1, B1, A2, B2: float(((B1.T @ B2) * (A1 @ A2.T)).sum())
for k in sorted(L[0]):
    if not k.endswith('lora_A.weight'): continue
    kb = k.replace('lora_A.weight', 'lora_B.weight'); layers += 1
    out[k] = torch.cat([x[k].float() for x in L], 0).to(L[0][k].dtype)
    out[kb] = torch.cat([s * x[kb].float() for x, (_, s) in zip(L, terms)], 1).to(L[0][kb].dtype)
    AB = [(x[k].double(), x[kb].double()) for x in L] + ([(C[k].double(), C[kb].double())] if C else [])
    for i in range(len(AB)):
        for j in range(i, len(AB)): G[i, j] += inner(*AB[i], *AB[j]); G[j, i] = G[i, j]
cos = lambda i, j: round(float(G[i, j] / (G[i, i] * G[j, j]).sqrt()), 4)
info = {'layers': layers, 'rank': int(next(v.shape[0] for k, v in out.items() if k.endswith('lora_A.weight'))), 'terms': [{'path': p, 'scale': s, 'norm': round(float(G[i, i].sqrt()), 3)} for i, (p, s) in enumerate(terms)],
        'cosine': {f'{i}-{j}': cos(i, j) for i in range(n) for j in range(i + 1, n)}, 'out': a.out}
if C is not None:   # cosine of (term_i - center) and (term_j - center): do the two sides move the same way from the shared start?
    c = n; d = lambda i, j: float(G[i, j] - G[i, c] - G[c, j] + G[c, c])
    info['cosine_from_center'] = {f'{i}-{j}': round(d(i, j) / (d(i, i) * d(j, j)) ** 0.5, 4) for i in range(n) for j in range(i + 1, n) if d(i, i) > 1e-9 and d(j, j) > 1e-9}
    info['moved_from_center'] = [round(max(d(i, i), 0) ** 0.5, 3) for i in range(n)]
save_file(out, a.out, metadata={'gl': 'ads LoRA mix', 'formula': ' + '.join(f'{s} * {p.split("/")[-1]}' for p, s in terms)})
json.dump(info, open(a.out.replace('.safetensors', '.json'), 'w'), indent=1)
print(json.dumps(info))
