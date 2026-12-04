#!/usr/bin/env bash
# Copy Veikka's built Times Square (github.com/silvekoski/greenlight-times-square, a static vite build) into world/public/ts/.
# Big ad videos go to the media folder (served at ./media/finale/ts/ads/); the manifest in OUR copy points there.
# Adds gl-host.js (our side of the gl:* postMessage protocol, see src/scenes/finale/world/PROTOCOL.md) to OUR copy of index.html.
# His files are otherwise copied unchanged. Usage: tools/finale/ts-sync.sh [built-dir]   (default: fresh clone into /tmp)
# GL_TS_NAME=ts-next tools/finale/ts-sync.sh <built-dir>   syncs into world/public/ts-next/ instead (a newer build beside the
# working one, used with ?ts=next); it loads the ONE shim ../ts/gl-host.js and shares the video folder (same files).
set -euo pipefail
WORLD="$(cd "$(dirname "$0")/../.." && pwd)"
# GL_TS_MEDIA: the media sub-folder for this build's videos (default ts). A build whose atlases differ from the working one MUST get its
# own (e.g. GL_TS_MEDIA=ts-new): the atlas files have the same names, and the builds' manifests cut them differently.
MNAME="${GL_TS_MEDIA:-ts}"
MEDIA="${GL_WORLD_MEDIA:-/bulk3/runs/arctichack/world/media}/finale/$MNAME"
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
python3 - "$OUT/ads/manifest.json" "$REV" "$MNAME" <<'PY'
import json, sys
p, rev, mname = sys.argv[1], sys.argv[2], sys.argv[3]
m = json.load(open(p))
fix = lambda s: s if not s or s.startswith(('http', '../')) else '../media/finale/' + mname + '/' + s
for a in m.get('ads', []) + m.get('atlases', []) + m.get('globeAtlases', []):
    for k in ('src', 'srcWebm'):
        if a.get(k): a[k] = fix(a[k])
m['glCopy'] = {'from': 'github.com/silvekoski/greenlight-times-square ' + rev, 'by': 'world/tools/finale/ts-sync.sh', 'note': 'video paths rewritten to ../media/finale/' + mname + '/ads/ (files copied there); posters stay in the build folder'}
json.dump(m, open(p, 'w'), indent=1, ensure_ascii=False)
PY
# our protocol shim must run before his module (it wraps requestAnimationFrame)
if ! grep -q gl-host.js "$OUT/index.html"; then
  sed -i "s|<script type=\"module\"|<script src=\"$SHIM\"></script>\n    <script type=\"module\"|" "$OUT/index.html"
fi
# the old product name in his interior terminal text (lead 17:40 EET): renamed in the BUILT bundle, never in his source
for f in "$OUT"/assets/*.js; do
  [ -f "$f" ] && sed -i -e 's#greenlight/web#tomorrowstudio/web#g' -e 's#github.com:greenlight/#github.com:tomorrowstudio/#g' -e 's#greenlight[.]fly[.]dev#tomorrowstudio.fly.dev#g' "$f"
done
printf '{"from":"%s","rev":"%s","syncedAt":"%s"}\n' "${GL_TS_FROM:-github.com/silvekoski/greenlight-times-square}" "${GL_TS_REV:-$REV}" "$(date -u +%FT%TZ)" > "$OUT/GL-COPY.json"
echo "synced $REV -> $OUT (videos in $MEDIA/ads)"
