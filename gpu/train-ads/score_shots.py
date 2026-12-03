#!/usr/bin/env python
"""Rank shot descriptions with the text critic, on the CPU, in milliseconds (no GPU, no language model).
Uses the word model of critic_text.py (fitted on real ads labelled by run time; AUC 0.63 on brands never seen).
For the director: write a few versions of a shot, keep the one on top.

  python score_shots.py "version one ..." "version two ..."            # prints them ranked, best first
  python score_shots.py --jobs jobs.jsonl [--out scores.json]          # jobs: {id, prompt}
"""
import argparse, json, pickle, re, sys
import numpy as np
CRITIC = '/bulk3/runs/arctichack/learn/ads-round2/critic_text/critic_text.pkl'
STRIP = re.compile(r'^(High|Low)-performing ad shot\. ')
ap = argparse.ArgumentParser(); ap.add_argument('texts', nargs='*'); ap.add_argument('--jobs'); ap.add_argument('--out'); ap.add_argument('--critic', default=CRITIC); a = ap.parse_args()
jobs = [json.loads(l) for l in open(a.jobs) if l.strip()] if a.jobs else [{'id': str(i + 1), 'prompt': t} for i, t in enumerate(a.texts)]
if not jobs: sys.exit('give shot descriptions or --jobs')
C = pickle.load(open(a.critic, 'rb'))
p = C['clfs']['words'].predict_proba(np.array([STRIP.sub('', j['prompt']) for j in jobs], dtype=object))[:, 1]
res = sorted(({'id': j['id'], 'p': round(float(x), 4), 'prompt': j['prompt']} for j, x in zip(jobs, p)), key=lambda r: -r['p'])
if a.out: json.dump(res, open(a.out, 'w'), indent=1)
for r in res: print(f"{r['p']:.3f}  {r['id']}  {r['prompt'][:110]}")
