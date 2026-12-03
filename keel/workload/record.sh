#!/bin/bash
# Resumable session recorder. Keeps 4 sessions running (box limit), follows newly published mutants,
# stops at TARGET done sessions.  JOBS=4 TARGET=100 MODEL=haiku bash workload/record.sh
# To retry a session that died: rm workload/raw/sNNN/claimed (only if there is no 'done' next to it).
cd "$(dirname "$0")"
exec python3 record.py run --all --follow --jobs "${JOBS:-4}" --target "${TARGET:-100}" --model "${MODEL:-haiku}" ${SHARD:+--shard $SHARD}
