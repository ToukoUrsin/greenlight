#!/usr/bin/env bash
# Switch the deployed site (Fly app greenlight-arctic) between CREEM test mode and live payments.
# One command, no deploy, no restart: the site reads its CREEM config from its own store (POST /api/admin/config).
#   creem/switch-mode.sh live     # real money: api.creem.io, live products, live webhook secret
#   creem/switch-mode.sh test     # ROLLBACK: test-api.creem.io, sandbox products, test secrets
#   creem/switch-mode.sh status   # what the site runs on now (no change)
# Credentials: RUNS/env/creem.live.json and RUNS/env/creem.test.json (600). The active copy RUNS/env/creem.json
# (what bun creem/cli.ts uses) follows the mode. Secret values are never printed.
set -euo pipefail
ENVD=/bulk3/runs/arctichack/env
SITE=https://greenlight-arctic.fly.dev
MODE="${1:-status}"
BASE='.baseUrl // "https://test-api.creem.io"'   # the sandbox file has no baseUrl: the client's default is the test API
hdr() { printf 'x-gl-key: %s' "$(cat "$ENVD/web_key")"; }
post() { curl -sS -m 30 -X POST "$SITE/api/admin/config" -H @<(hdr) -H 'content-type: application/json' --data @-; }
probe() { curl -sS -m 30 -o /dev/null -w '%{redirect_url}' "$SITE/go/${PROBE_SLUG:-kakkugalleria}?plan=single" | sed -E 's#(ch_[A-Za-z0-9]{4})[A-Za-z0-9]+#\1...#'; }
if [ "$MODE" = status ]; then echo '{}' | post | jq -c '.creem'; echo "active file: $(jq -r "$BASE" "$ENVD/creem.json")"; exit 0; fi
case "$MODE" in live) WANT='^https://api\.creem\.io' ;; test) WANT='^https://test-api\.creem\.io' ;; *) echo "usage: $0 live|test|status" >&2; exit 64 ;; esac
F="$ENVD/creem.$MODE.json"
[ -f "$F" ] || { echo "missing $F" >&2; exit 1; }
jq -e --arg w "$WANT" '((.baseUrl // "https://test-api.creem.io")|test($w)) and (.apiKey|length>10) and (.webhookSecret|length>5) and (.products.single|length>5)' "$F" >/dev/null || { echo "$F is not a complete $MODE config" >&2; exit 1; }
# keep what the active file holds before it is replaced (live: back into creem.live.json; test: creem.test.json stays untouched)
CUR="$(jq -r "$BASE" "$ENVD/creem.json" 2>/dev/null || true)"
if [ "$MODE" = test ] && echo "$CUR" | grep -q '^https://api\.creem\.io'; then install -m 600 "$ENVD/creem.json" "$ENVD/creem.live.json"; fi
if [ "$MODE" = live ] && echo "$CUR" | grep -q 'test-api' && ! cmp -s "$ENVD/creem.json" "$ENVD/creem.test.json"; then install -m 600 "$ENVD/creem.json" "$ENVD/creem.test.last.json"; fi
# the site: every field set, so nothing of the other mode is left behind (the pull-endpoint secret exists in test only)
jq -c '(.baseUrl // "https://test-api.creem.io") as $b | {creem:{apiKey, base:$b, baseUrl:$b, webhookSecret, cliWebhookSecret:(if ($b|test("test-api")) then (.cliWebhookSecret // "") else "" end), products:{single:.products.single, pack:.products.pack5, pack5:.products.pack5, monthly:.products.monthly}, meterId, storeId}}' "$F" | post | jq -c '.creem'
install -m 600 "$F" "$ENVD/creem.json"
GO="$(probe)"; echo "checkout opens at: $GO"
if [ "$MODE" = live ]; then case "$GO" in *creem.io/checkout/*) echo "LIVE: real payments" ;; *) echo "NOT LIVE: check the site" >&2; exit 2 ;; esac
else case "$GO" in *creem.io/test/checkout/*) echo "TEST mode: no real money moves" ;; *) echo "NOT in test mode: check the site" >&2; exit 2 ;; esac; fi
