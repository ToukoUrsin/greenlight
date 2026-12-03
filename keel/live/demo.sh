#!/usr/bin/env bash
# live/demo.sh             LIVE: two real Claude Code terminals side by side in tmux, same model, same ticket, one key starts both.
#                          left = plain Boat default sandbox (every call cold), right = keel-shell on one shared large machine.
#                          Under each: live status bar. Bottom: comparison card (time, cold recheck, machine-seconds, $, x1000).
# live/demo.sh --record    same, starts by itself, records the window to live/demo/pair.cast (asciinema), then: python3 live/render.py
# live/demo.sh --fresh     same as live, on the next ticket of live/demo/fresh.list that this keel machine has never served (first-time numbers)
# live/demo.sh --replay [speed]   plays the recording, no network, no model (default speed 8)
# env: LIVE_TICKET (m013+m014+m041), LIVE_DEMO_SLOT (plain sandbox in live/state/plain-pool.json, 9), LIVE_VERIFY_SLOT (0),
#      KEEL_URL (default live/state/demo-keel-url), LIVE_COLS/LIVE_ROWS (200x52), LIVE_PROMPT (live/demo/ticket.txt)
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); cd "$HERE/.."
MODE=live; FRESH=0; [ "${1:-}" = "--replay" ] && MODE=--replay
for a in "$@"; do case "$a" in --fresh) FRESH=1;; --record) MODE=--record;; esac; done
if [ "$MODE" = "--replay" ]; then exec asciinema play -i 3 -s "${2:-8}" live/demo/pair.cast; fi
RUN=${LIVE_RUN:-demo-$(date -u +%H%M%S)}; S=${LIVE_TMUX:-keel-demo}; REC=${LIVE_REC_TMUX:-live-rec}; CAST=${LIVE_CAST:-live/demo/pair.cast}; CARD=${LIVE_CARD:-live/demo/card.json}; T=${LIVE_TICKET:-m013+m014+m041}; W=${LIVE_COLS:-200}; H=${LIVE_ROWS:-52}
if [ -z "${LIVE_COLS:-}" ] && [ -t 1 ]; then W=$(tput cols); H=$(tput lines); fi   # on stage: the size of the terminal it is started in
if [ $FRESH = 1 ]; then   # a ticket this keel machine has never served: nothing can come from memo
  touch live/state/fresh-used
  PICK=$(grep -v '^#' live/demo/fresh.list | grep -vxFf live/state/fresh-used | head -1)
  if [ -n "$PICK" ]; then T=$PICK; LIVE_PROMPT=live/demo/tickets/$PICK.txt; echo "$PICK" >> live/state/fresh-used; export LIVE_FRESH=1
  else echo "no unseen ticket left in live/demo/fresh.list: running the proven ticket (its suites come from memo)"; sleep 3; fi
fi
KURL=${KEEL_URL:-$(cat live/state/demo-keel-url 2>/dev/null || cat memo/url)}
PURL=$(python3 -c 'import json,sys; print(json.load(open("live/state/plain-pool.json"))[int(sys.argv[1])]["url"])' ${LIVE_DEMO_SLOT:-9})
TOK=$(cat .keel-token)
curl -s -m 8 "$PURL/health" | grep -q ok || { echo "plain sandbox $PURL is gone: bash live/mkpool.sh 1, then LIVE_DEMO_SLOT=<n>"; exit 1; }
curl -s -m 8 -H "Authorization: Bearer $TOK" "$KURL/health" | grep -q ok || { echo "keel at $KURL does not answer"; exit 1; }
# a run that was cut short can leave a cold check running on the plain sandbox: stop it, so the plain side always starts on an idle machine
curl -s -m 10 -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' -d '{"session":"live-clean","cmd":"pkill -9 -f \"[v]itest|[t]sc|[e]slint|[p]npm\"; true","cwd":".","timeout_s":8}' "$PURL/exec" >/dev/null || true
echo "preparing run $RUN (ticket $T): two checkouts, first sync to both machines..."
python3 live/pair.py prep --run $RUN --ticket $T --slot ${LIVE_DEMO_SLOT:-9} --vslot ${LIVE_VERIFY_SLOT:-0} --keel-url "$KURL" --prompt-file "${LIVE_PROMPT:-live/demo/ticket.txt}" || exit 1
AUTO=""; if [ "$MODE" = "--record" ] || [ "${LIVE_AUTOSTART:-0}" = 1 ]; then AUTO=--auto; fi
tmux kill-session -t $S 2>/dev/null
P0=$(tmux new-session -d -s $S -x $W -y $H -P -F '#{pane_id}' "live/runs/$RUN/plain-$T/pane.sh")
tmux set -t $S status off; tmux set -t $S pane-border-style 'fg=colour240'; tmux set -t $S pane-active-border-style 'fg=colour240'
PC=$(tmux split-window -t $P0 -v -l 9 -P -F '#{pane_id}' "python3 live/pair.py card --run $RUN $AUTO")
PB=$(tmux split-window -t $P0 -v -l 3 -P -F '#{pane_id}' "python3 live/pair.py bar --run $RUN --arm plain")
tmux split-window -t $PB -h "python3 live/pair.py bar --run $RUN --arm keel"
tmux split-window -t $P0 -h "live/runs/$RUN/keel-$T/pane.sh"
tmux select-pane -t $PC
echo $RUN > live/state/last-demo-run
if [ "$MODE" = "--record" ]; then
  mkdir -p live/demo; tmux kill-session -t $REC 2>/dev/null
  tmux new-session -d -s $REC -x $W -y $H "asciinema rec -q --overwrite $CAST -c 'tmux attach -r -t $S'"; tmux set -t $REC status off
  echo "recording run $RUN to $CAST (watch: tmux attach -r -t $S). Waiting for both sides + recheck..."
  while [ ! -f live/runs/$RUN/finished ]; do sleep 2; done; sleep 6
  tmux kill-session -t $REC 2>/dev/null; cp live/runs/$RUN/card.json $CARD
  tmux kill-session -t $S 2>/dev/null; echo "done: $CAST, $CARD"; python3 live/report.py $RUN | sed -n '/## Arms/,/^$/p' | head -5
elif [ "${LIVE_NOATTACH:-0}" != 1 ]; then
  exec env -u TMUX tmux attach -t $S
fi
