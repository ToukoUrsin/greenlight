#!/usr/bin/env bash
# Copies the CREEM sandbox config (RUNS/env/creem.json, written by the creem lane) into Fly secrets. Values are never printed. Restarts the machine (about 10 s).
set -euo pipefail
F=/bulk3/runs/arctichack/env/creem.json
args=()
add() { v=$(jq -r "$2 // empty" "$F"); [ -n "$v" ] && args+=("$1=$v") || true; }
add CREEM_API_KEY .apiKey; add CREEM_BASE_URL .baseUrl; add CREEM_WEBHOOK_SECRET .webhookSecret; add CREEM_CLI_WEBHOOK_SECRET .cliWebhookSecret
add CREEM_PRODUCT_SINGLE .products.single; add CREEM_PRODUCT_PACK5 .products.pack5; add CREEM_PRODUCT_MONTHLY .products.monthly
[ ${#args[@]} -gt 0 ] || { echo "nothing to set"; exit 0; }
hsec exec --only FLY_API_TOKEN -- fly secrets set -a greenlight-arctic "${args[@]}" >/dev/null 2>&1 && echo "set ${#args[@]} creem secrets"
