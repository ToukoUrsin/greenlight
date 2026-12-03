#!/usr/bin/env bash
# The agent-order worker: gl worker, detached, one instance, logs + pid in RUNS/pipeline/.
#   pipeline/worker.sh start [--concurrency N]   |   stop   |   restart   |   status   |   log
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
RUNS="${GL_RUNS:-/bulk3/runs/arctichack}"
PID="$RUNS/pipeline/worker.pid"; LOG="$RUNS/pipeline/worker.log"
mkdir -p "$RUNS/pipeline"
running() { [[ -f "$PID" ]] && kill -0 "$(cat "$PID")" 2>/dev/null; }
case "${1:-status}" in
  start) shift || true
    if running; then echo "worker already running (pid $(cat "$PID"))"; exit 0; fi
    cd "$REPO"; setsid nohup bun pipeline/gl.ts worker "$@" >>"$LOG" 2>&1 < /dev/null &
    echo $! > "$PID"; echo "worker started (pid $(cat "$PID")), log $LOG";;
  stop) if running; then P="$(cat "$PID")"; kill -TERM "$P"; sleep 1; kill -TERM -- "-$P" 2>/dev/null || true; echo "worker stopped"; else echo "not running"; fi; rm -f "$PID";;
  restart) shift || true; "$0" stop; sleep 2; "$0" start "$@";;   # picks up new pipeline code
  status) if running; then echo "running (pid $(cat "$PID"))"; else echo "not running"; fi; tail -n 5 "$LOG" 2>/dev/null || true;;
  log) tail -n 40 "$LOG";;
  *) echo "usage: $0 start [--concurrency N] | stop | restart | status | log"; exit 2;;
esac
