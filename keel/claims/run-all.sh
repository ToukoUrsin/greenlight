#!/usr/bin/env bash
# claims/run-all.sh: run claims/run.sh <id> (cheap mode: fresh copy, recompute from raw data, compare) for every measured claim
# and write claims/reruns.md. No sandboxes. Box load rule: ONE niced copy of the repo (rsync once), claims run one at a time
# against it (P=1, nice -n 15). P>1 only with KEEL_FRESH=1 (a fresh copy per claim, as before).
set -uo pipefail
cd "$(dirname "$0")/.."
P=${P:-1}
ROWS=$(mktemp -d /tmp/keel-runall-XXXXXX)
if [ -z "${KEEL_FRESH:-}" ]; then
  KEEL_CLAIM_COPY=$(mktemp -d /tmp/keel-claim-shared-XXXXXX)
  nice -n 15 rsync -a --exclude .git --exclude-from=docs/gitignore.proposed ./ "$KEEL_CLAIM_COPY/" || { rc=$?; [ $rc -eq 24 ] || exit $rc; }
  export KEEL_CLAIM_COPY; P=1
  trap 'rm -rf "$KEEL_CLAIM_COPY"' EXIT
fi
one() {
  n=$1; id=$2
  out=$(timeout 300 nice -n 15 bash claims/run.sh "$id" 2>&1); rc=$?
  res=$(echo "$out" | grep '^RESULT:' | sed 's/^RESULT: //'); how=$(echo "$out" | grep -q 'no summarising step' && echo "re-read raw result file" || echo "recomputed with owner's script")
  [ -z "$res" ] && res="ERROR rc=$rc: $(echo "$out" | tail -1 | cut -c1-120)"
  echo "| $id | $res | $how |" > "$ROWS/$(printf %04d "$n")"
  rm -rf "$(echo "$out" | sed -n 's/^fresh copy: \([^ ]*\).*/\1/p')"
}
export -f one; export ROWS
python3 -c "import json; [print(n, c['id']) for n, c in enumerate(json.load(open('claims/claims.json'))['claims']) if c['status']=='measured']" \
  | xargs -P "$P" -n 2 bash -c 'one "$0" "$1"'
{
  echo "# claims/run.sh <id> on every measured claim ($(date -u +%Y-%m-%dT%H:%MZ), cheap mode: one copy of the repo, recompute from raw data)"
  echo
  echo "| id | result | how |"
  echo "|---|---|---|"
  cat "$ROWS"/*
  echo
  echo "$(grep -c 'REPRODUCED' "$ROWS"/* | awk -F: '{s+=$2} END {print s}') of $(ls "$ROWS" | wc -l) REPRODUCED."
  echo
  echo "DIFFERS while owners are still writing results means the raw inputs changed between the last claims/build.py and the rerun"
  echo "(race/micro.sh appends runs; owners rewrite result files): run claims/refresh.sh, then rerun the id."
} > claims/reruns.md
rm -rf "$ROWS"
cat claims/reruns.md
