#!/usr/bin/env bash
# Pre-cache VAE latents of the performer clips (they do not depend on captions) while the captions are still being written.
# Same frame/bucket settings as train.sh; shards run in parallel on GPU 3. usage: precache.sh [LABEL] [SHARDS]
set -euo pipefail
export CUDA_VISIBLE_DEVICES=3
LABEL=${1:-performer}; S=${2:-3}
W=/workspace/wan; P=$W/pool; PY=$W/musubi-tuner/.venv/bin/python; mkdir -p $P/cache $P/shards
$PY - $LABEL $S $P <<'PYEOF'
import json, os, sys
lab, S, P = sys.argv[1], int(sys.argv[2]), sys.argv[3]
rows = [json.loads(l) for l in open('/workspace/data/ads-round1/clips.jsonl') if l.strip()]
have = {f.rsplit('_', 3)[0] for f in os.listdir(P + '/cache')}
import random
todo = sorted({r['clip'] for r in rows if r.get('label') == lab and os.path.exists(r['clip']) and os.path.basename(r['clip'])[:-4] not in have})
random.Random(0).shuffle(todo)  # random order: whatever is cached when training starts is a random sample
for i in range(S):
    with open(f'{P}/shards/{i}.jsonl', 'w') as f:
        for c in todo[i::S]: f.write(json.dumps({'video_path': c, 'caption': 'placeholder'}) + '\n')
    open(f'{P}/shards/{i}.toml', 'w').write(f'''[general]
resolution = [368, 640]
batch_size = 1
enable_bucket = true
bucket_no_upscale = false

[[datasets]]
video_jsonl_file = "{P}/shards/{i}.jsonl"
cache_directory = "{P}/cache"
frame_extraction = "full"
max_frames = 33
source_fps = 24.0
num_repeats = 1
''')
print('to cache', len(todo))
PYEOF
cd $W/musubi-tuner
for i in $(seq 0 $((S-1))); do
  $PY src/musubi_tuner/wan_cache_latents.py --dataset_config $P/shards/$i.toml --vae $W/models/wan21/Wan2.1_VAE.pth --i2v --skip_existing --num_workers 4 > $W/logs/precache_$i.log 2>&1 &
done
wait
ls $P/cache | wc -l
echo PRECACHE_DONE
