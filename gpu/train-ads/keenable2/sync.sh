#!/bin/bash
# pull new complete lines of the remote account-videos.jsonl (arctic-ads4) into the box file, every 90 s, until 14:16 UTC
O=/bulk3/runs/arctichack/learn/ads-round3/keenable; R=/workspace/keenable2/out
SSH="ssh -i /home/ubuntu/.ssh/verda_render_20260922 -o BatchMode=yes root@x.x.x.x"
OFF=$(cat $O/.remote_offset 2>/dev/null || echo 0)
while [ $(date -u +%H%M) -lt 1416 ]; do
  if timeout 120 $SSH "tail -c +$((OFF+1)) $R/account-videos.jsonl | head -c 400000000" > $O/.chunk 2>/dev/null; then
    SZ=$(stat -c %s $O/.chunk)
    if [ "$SZ" -gt 0 ]; then
      if [ "$(tail -c 1 $O/.chunk | od -An -tx1 | tr -d ' ')" = "0a" ]; then KEEP=$SZ; else KEEP=$(( SZ - $(tail -n 1 $O/.chunk | wc -c) )); fi
      if [ "$KEEP" -gt 0 ]; then head -c $KEEP $O/.chunk >> $O/account-videos.jsonl; OFF=$((OFF+KEEP)); echo $OFF > $O/.remote_offset; fi
    fi
    timeout 60 $SSH "cat $R/ledger.json" > $O/ledger-remote-hunt.json.tmp 2>/dev/null && mv $O/ledger-remote-hunt.json.tmp $O/ledger-remote-hunt.json
    timeout 60 $SSH "cat $R/ledger-yt.json" > $O/ledger-remote-yt.json.tmp 2>/dev/null && mv $O/ledger-remote-yt.json.tmp $O/ledger-remote-yt.json
    echo "$(date -u +%T) offset $OFF"
  fi
  rm -f $O/.chunk; sleep 90
done
