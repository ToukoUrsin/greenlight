#!/usr/bin/env bash
# Copies the day's own records from the pitch screen's data (world/public/data, written by the team's
# lanes from RUNS/) to where the console reads them: public/data/world/. Only the files the console uses.
# Run by show.sh before each build; safe to run again. The copy is git-ignored: world/ holds the original.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="$ROOT/world/public/data"
OUT="$ROOT/frontend/public/data/world"
[ -d "$SRC" ] || { echo "no world data at $SRC; the console falls back to the snapshot"; exit 0; }
mkdir -p "$OUT"
cp "$SRC"/city/businesses.json "$SRC"/city/day.json "$SRC"/city/extra.json "$SRC"/city/screens.json "$OUT"/ 2>/dev/null || true
cp "$SRC"/dossier/find-*.json "$SRC"/dossier/people-*.json "$OUT"/ 2>/dev/null || true
cp "$SRC"/studio/research.json "$SRC"/studio/lines.json "$OUT"/ 2>/dev/null || true
cp "$SRC"/studio/revision.json "$OUT"/ 2>/dev/null || true
# The pitch's measured numbers, each with its source (written by bun demo/numbers.ts).
cp "$ROOT/demo/numbers.json" "$OUT"/numbers.json 2>/dev/null || true
# What the studio has learned, from the brain lane's own page (brain/LOOP.md): the six decisions with the
# signal each rests on, and how many films each craft fault was found in.
python3 - "$ROOT/brain/LOOP.md" "$OUT/learning.json" <<'PY' || true
import json, re, sys
src, out = sys.argv[1], sys.argv[2]
try:
    text = open(src, encoding='utf-8').read()
except OSError:
    sys.exit(0)
written = re.search(r'at (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) UTC', text)
decisions = []
for line in text.splitlines():
    cells = [c.strip() for c in line.strip().strip('|').split('|')]
    if line.startswith('|') and len(cells) == 4 and cells[0] not in ('Decision', '---') and not set(cells[0]) <= set('-'):
        decisions.append({'decision': cells[0], 'policy': cells[1], 'signal': cells[2], 'evidence': cells[3]})
faults = [{'id': m.group(1), 'fault': m.group(2).strip(), 'films': int(m.group(3))} for m in re.finditer(r'(BL-\d+) ([a-z][a-z ]+?) \((\d+)\)', text)]
seen = set(); faults = [f for f in faults if not (f['id'] in seen or seen.add(f['id']))]
learned = [re.sub(r'\*\*', '', l[2:]).strip() for l in text.split('## What it learned today')[-1].splitlines() if l.startswith('- ')][:6] if '## What it learned today' in text else []
json.dump({'written_at': written.group(1).replace(' ', 'T') + ':00Z' if written else None, 'decisions': decisions, 'faults': faults, 'learned': learned, 'source': 'brain/LOOP.md'}, open(out, 'w', encoding='utf-8'), ensure_ascii=False)
PY
# The owner tokens the pitch screen already holds (world/public/data/finale/finale.json): with one, an owner's
# page here can hear that business's real CREEM payment on the live site and fetch its key and clean files.
python3 - "$SRC/finale/finale.json" "$OUT/owner-tokens.json" <<'PY' || true
import json, sys, urllib.parse
try:
    pay = json.load(open(sys.argv[1], encoding='utf-8')).get('pay') or {}
    token = urllib.parse.parse_qs(urllib.parse.urlparse(pay.get('viewUrl', '')).query).get('t', [''])[0]
    out = {pay['slug']: token} if pay.get('slug') and token else {}
except Exception:
    out = {}
json.dump(out, open(sys.argv[2], 'w', encoding='utf-8'))
PY

# What is there, so the console asks only for files that exist.
(cd "$OUT" && ls *.json | grep -v '^manifest.json$' | python3 -c "import sys,json; print(json.dumps([l.strip() for l in sys.stdin]))" > manifest.json)
echo "world data: $(ls "$OUT" | wc -l) files in public/data/world"
