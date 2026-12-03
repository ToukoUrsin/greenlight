#!/bin/bash
# Cold full vitest run of the base worktree (certifies base results). Usage: coldbase.sh [repo] [outprefix]
R=${1:-$HOME/excalidraw}; O=${2:-$HOME/base}
cd $R; s=$(date +%s%N)
CI=true pnpm test:app --watch=false > $O.out 2> $O.err; e=$?
echo "exit $e ms $(( ($(date +%s%N) - s) / 1000000 ))" > $O.done
