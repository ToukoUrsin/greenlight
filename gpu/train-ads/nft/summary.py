#!/usr/bin/env python3
"""Numbers from an NFT run's loss.jsonl: python3 summary.py RUN_DIR [RUN_DIR ...]
improvement = fm_old - fm (base error minus LoRA error, same noise and t); split by r (high r >= 0.75, low r <= 0.25)."""
import json, sys
import numpy as np
for d in sys.argv[1:]:
    L = [json.loads(l) for l in open(f'{d}/loss.jsonl')]
    L = [x for x in L if 'nft/r' in x]
    def m(xs): return round(float(np.mean(xs)), 5) if len(xs) else None
    out = {'run': d, 'steps': len(L), 'loss_first50': m([x['train/loss'] for x in L[:50]]), 'loss_last50': m([x['train/loss'] for x in L[-50:]]),
           'fm_first50': m([x['nft/fm'] for x in L[:50]]), 'fm_last50': m([x['nft/fm'] for x in L[-50:]]),
           'delta_rel_first50': m([x['nft/delta_rel'] for x in L[:50]]), 'delta_rel_last50': m([x['nft/delta_rel'] for x in L[-50:]]),
           'median_step_s': round(float(np.median([x['step_time'] for x in L])), 3)}
    for lo, hi, name in ((300, 10**9, 'steps301_600'), (0, 10**9, 'all')):
        S = [x for x in L if lo < x['step'] <= hi]
        imp = np.array([x['nft/fm_old'] - x['nft/fm'] for x in S]); r = np.array([x['nft/r'] for x in S])
        out[name] = {'improve_high_r': m(imp[r >= 0.75]), 'n_high': int((r >= 0.75).sum()), 'improve_low_r': m(imp[r <= 0.25]), 'n_low': int((r <= 0.25).sum()),
                     'improve_mid': m(imp[(r > 0.25) & (r < 0.75)]), 'corr_r_improve': round(float(np.corrcoef(r, imp)[0, 1]), 4),
                     'corr_r_improve_rel': round(float(np.corrcoef(r, imp / np.array([x['nft/fm_old'] for x in S]))[0, 1]), 4)}
    print(json.dumps(out))
