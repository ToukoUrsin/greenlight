#!/usr/bin/env python3
"""Parent's dataset JSON ([{caption, video}]) -> musubi video_jsonl ({video_path, caption}), missing clips dropped.
usage: make_ds.py IN.json OUT.jsonl            (real dataset)
       make_ds.py --smoke N CLIPS_DIR OUT.jsonl (first N clips, placeholder caption: pipeline dry run only)"""
import json, os, sys
a = sys.argv[1:]
if a[0] == '--smoke':
    n, d, out = int(a[1]), a[2], a[3]
    rows = [{'video': os.path.join(d, f), 'caption': 'A vertical social media video ad.'} for f in sorted(os.listdir(d)) if f.endswith('.mp4')][:n]
else:
    rows, out = json.load(open(a[0])), a[1]
kept = [r for r in rows if os.path.exists(r['video']) and os.path.getsize(r['video']) > 10000 and (r.get('caption') or '').strip()]
with open(out, 'w') as f:
    for r in kept: f.write(json.dumps({'video_path': r['video'], 'caption': r['caption'].strip()}) + '\n')
print(json.dumps({'in': len(rows), 'kept': len(kept), 'out': out}))
