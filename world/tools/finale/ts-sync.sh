#!/usr/bin/env bash
# Copy Veikka's built Times Square (github.com/silvekoski/greenlight-times-square, a static vite build) into world/public/ts/.
# Big ad videos go to the media folder (served at ./media/finale/ts/ads/); the manifest in OUR copy points there.
# Adds gl-host.js (our side of the gl:* postMessage protocol, see src/scenes/finale/world/PROTOCOL.md) to OUR copy of index.html.
# His files are otherwise copied unchanged. Usage: tools/finale/ts-sync.sh [built-dir]   (default: fresh clone into /tmp)
# GL_TS_NAME=ts-next tools/finale/ts-sync.sh <built-dir>   syncs into world/public/ts-next/ instead (a newer build beside the
# working one, used with ?ts=next); it loads the ONE shim ../ts/gl-host.js and shares the video folder (same files).
set -euo pipefail
WORLD="$(cd "$(dirname "$0")/../.." && pwd)"
MEDIA="${GL_WORLD_MEDIA:-/bulk3/runs/arctichack/world/media}/finale/ts"
SRC="${1:-}"
if [ -z "$SRC" ]; then
  SRC=/tmp/gts
  rm -rf "$SRC"
  git clone --depth 1 https://github.com/silvekoski/greenlight-times-square "$SRC" >/dev/null 2>&1
fi
REV="$(git -C "$SRC" log -1 --format='%h %ci %s' 2>/dev/null || echo unknown)"
NAME="${GL_TS_NAME:-ts}"
OUT="$WORLD/public/$NAME"
SHIM="./gl-host.js"; [ "$NAME" = ts ] || SHIM="../ts/gl-host.js"
mkdir -p "$OUT" "$MEDIA/ads"
# keep our own files (gl-host.js) across syncs
rsync -a --delete --exclude .git --exclude 'ads/*.mp4' --exclude 'ads/*.webm' --exclude gl-host.js --exclude GL-COPY.json "$SRC"/ "$OUT"/
rsync -a "$SRC"/ads/*.mp4 "$MEDIA/ads/" 2>/dev/null || true
rsync -a "$SRC"/ads/*.webm "$MEDIA/ads/" 2>/dev/null || true
python3 - "$OUT/ads/manifest.json" "$REV" <<'PY'
import json, sys
p, rev = sys.argv[1], sys.argv[2]
m = json.load(open(p))
fix = lambda s: s if not s or s.startswith(('http', '../')) else '../media/finale/ts/' + s
for a in m.get('ads', []) + m.get('atlases', []):
    for k in ('src', 'srcWebm'):
        if a.get(k): a[k] = fix(a[k])
m['glCopy'] = {'from': 'github.com/silvekoski/greenlight-times-square ' + rev, 'by': 'world/tools/finale/ts-sync.sh', 'note': 'video paths rewritten to ../media/finale/ts/ads/ (files copied there); posters stay in ts/ads/'}
json.dump(m, open(p, 'w'), indent=1, ensure_ascii=False)
PY
# our protocol shim must run before his module (it wraps requestAnimationFrame)
if ! grep -q gl-host.js "$OUT/index.html"; then
  sed -i "s|<script type=\"module\"|<script src=\"$SHIM\"></script>\n    <script type=\"module\"|" "$OUT/index.html"
fi
printf '{"from":"%s","rev":"%s","syncedAt":"%s"}\n' "${GL_TS_FROM:-github.com/silvekoski/greenlight-times-square}" "${GL_TS_REV:-$REV}" "$(date -u +%FT%TZ)" > "$OUT/GL-COPY.json"
echo "synced $REV -> $OUT (videos in $MEDIA/ads)"
