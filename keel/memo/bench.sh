#!/usr/bin/env bash
# memo/bench.sh [--quick]: runs memo/bench.py against keeld (URL in memo/url, token ../.keel-token). Results in memo/results/.
exec python3 "$(dirname "$0")/bench.py" "$@"
