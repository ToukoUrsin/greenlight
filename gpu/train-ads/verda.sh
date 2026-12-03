#!/usr/bin/env bash
# Verda API from the box. Credentials come from hsec, never from the command line.
#   gpu/train-ads/verda.sh GET /instances
#   gpu/train-ads/verda.sh POST /instances '{"instance_type":"1H200.141S.44V",...}'
set -euo pipefail
M="${1:?method}"; P="${2:?path}"; B="${3:-}"
export VM="$M" VP="$P" VB="$B"
exec hsec exec --only VERDA_CLIENT_ID --only VERDA_CLIENT_SECRET -- sh -c '
T=$(curl -s -m 30 https://api.verda.com/v1/oauth2/token -H "content-type: application/json" -d "{\"grant_type\":\"client_credentials\",\"client_id\":\"$VERDA_CLIENT_ID\",\"client_secret\":\"$VERDA_CLIENT_SECRET\"}" | python3 -c "import json,sys; print(json.load(sys.stdin)[\"access_token\"])")
if [ -n "$VB" ]; then curl -s -m 60 -X "$VM" "https://api.verda.com/v1$VP" -H "authorization: Bearer $T" -H "content-type: application/json" -d "$VB"
else curl -s -m 60 -X "$VM" "https://api.verda.com/v1$VP" -H "authorization: Bearer $T"; fi'
