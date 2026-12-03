#!/bin/bash
# On the celld sandbox, after template warm-tsc3 exists: concurrency bench (body-only mutants), then the full cold-vs-clone verify.
cd ~/warm
T=$(cat ~/.keel-token)
for i in $(seq 1 300); do curl -s -H "Authorization: Bearer $T" localhost:7070/templates | grep -q warm-tsc3 && break; sleep 2; done
TPL=warm-tsc3 python3 bench_clones.py mutants-body 1,4,8,16 16 > bench_clones.log 2>&1
TPL=warm-tsc3 python3 bench_clones.py mutants-api 1,4 4 > bench_clones_api.log 2>&1
: > verify-tc-celld.jsonl.3
TPL=warm-tsc3 CELLD=http://127.0.0.1:7070 python3 verify.py tc mutants > verify-tc-celld3.log 2>&1
echo SUITE_DONE >> bench_clones.log
