#!/bin/sh
O=/bulk3/runs/arctichack/learn/ads-round3/keenable; S=$(dirname "$0")/state; mkdir -p "$S"
grep -o '"handle":"[^"]*"' $O/account-videos.jsonl | sort -u | sed 's/^/{/; s/$/}/' > $S/done.jsonl
grep -o '"channel_name":"[^"]*"' $O/account-videos.jsonl | sort -u | sed 's/^/{/; s/$/}/' >> $S/done.jsonl
grep -o '"handle":"[^"]*"' /bulk3/runs/arctichack/learn/ads-round1/keenable/account-videos.jsonl | sort -u | sed 's/^/{/; s/$/}/' > $S/r1.jsonl
cp $O/candidates.jsonl $O/queries.jsonl $O/skipped.jsonl $O/queries-yt.jsonl $O/skipped-yt.jsonl $S/
