#!/bin/bash
# Tomorrows Studio night line: the film worker machines (Boat sandboxes) that pipeline/night-remote.sh sends films to.
#   night-remote-worker.sh new NAME [--account boat|boat-second] [--type xlarge|large|default] [--max N] [--id bx_...]
#                                      create a sandbox (or adopt --id), install everything, start its tender; the worker then takes films
#   night-remote-worker.sh setup NAME  install or refresh everything on the worker (safe to run again)
#   night-remote-worker.sh deps NAME   send node_modules and the binaries again (after a dependency changed on the box)
#   night-remote-worker.sh tend NAME   start or restart the worker's tender (systemd user unit glw-tender-NAME)
#   night-remote-worker.sh tender NAME the tender itself: keeps the ssh connection and the Claude gateway tunnel (worker 127.0.0.1:8317 -> box 127.0.0.1:8317) up,
#                                      sends repo changes and the video endpoints every minute, brings new ledger and GPU usage lines home
#   night-remote-worker.sh off NAME    no new films there (running ones finish);  on NAME  takes films again;  max NAME N  films at once
#   night-remote-worker.sh rm NAME [--force]   off, stop the tender, delete the sandbox (refuses while films run there)
#   night-remote-worker.sh list        every worker: films now / max, load, free memory, tunnel
# Files: RUNS/pipeline/night/remote/{ssh_config,ssh.d/,workers/NAME.conf|.ready|.ok|.stat|.off,slots/NAME/SLUG}.
set -u
REPO="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"; RUNS=/bulk3/runs/arctichack
RD="$RUNS/pipeline/night/remote"; CFG="$RD/ssh_config"; BOAT=/home/ubuntu/.ascii/bin/boat
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
mkdir -p "$RD/workers" "$RD/ssh.d" "$RD/slots" /tmp/glw-ssh; chmod 700 /tmp/glw-ssh
if [ ! -f "$CFG" ]; then cat > "$CFG" <<EOF
Include $RD/ssh.d/*.conf
Host glw-*
  User user
  IdentityFile /home/ubuntu/.ssh/ascii_box_ed25519
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
  UserKnownHostsFile $RD/known_hosts
  GlobalKnownHostsFile /dev/null
  BatchMode yes
  ConnectTimeout 15
  ServerAliveInterval 10
  ServerAliveCountMax 6
  ControlPath /tmp/glw-ssh/%n
  ControlMaster no
  LogLevel ERROR
EOF
fi
cmd="${1:-list}"; NAME="${2:-}"; shift; shift
case "$cmd" in list) ;; *) case "$NAME" in ''|*[!a-z0-9-]*) echo "worker name: a-z 0-9 -" >&2; exit 2;; esac;; esac
C="$RD/workers/$NAME.conf"; H="glw-$NAME"; S=(ssh -F "$CFG"); RSH="ssh -F $CFG"
conf() { sed -n "s/^$1=//p" "$C" 2>/dev/null | head -1; }
boatc() { if [ "$1" = boat-second ]; then shift; ( cd /tmp && XDG_CONFIG_HOME=/home/ubuntu/.config/boat-second "$BOAT" --no-update "$@" ); else shift; ( cd /tmp && "$BOAT" --no-update "$@" ); fi; }
films() { local n=0 f pid; for f in "$RD/slots/$1"/*; do [ -f "$f" ] || continue; pid="$(cat "$f" 2>/dev/null)"; [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && n=$((n+1)); done; echo $n; }
REPO_EXC=(--exclude=.git --exclude=node_modules --exclude=/world --exclude=/demo --exclude=/frontend --exclude=/paper --exclude=/slides --exclude=/transcripts --exclude=/ideas --exclude=/orders)
sync_repo() { rsync -a -e "$RSH" "${REPO_EXC[@]}" "$REPO/" "$H:/home/ubuntu/work/arctichack/"; }
sync_gpu() { rsync -a --delete -e "$RSH" "$RUNS/gpu/endpoints.d/" "$H:$RUNS/gpu/endpoints.d/" && rsync -a -e "$RSH" "$RUNS/gpu/machines.json" "$H:$RUNS/gpu/machines.json"; }
deps() {
  # node_modules of the lanes a film uses, as one tar stream (150,000 small files: rsync would take minutes)
  ( cd / && tar -cf - home/ubuntu/work/arctichack/director/node_modules home/ubuntu/work/arctichack/editor/node_modules home/ubuntu/work/arctichack/studio/node_modules home/ubuntu/work/arctichack/studio/scaffold/node_modules home/ubuntu/work/arctichack/hunter/node_modules 2>/dev/null ) | "${S[@]}" "$H" 'tar -C / -xf -' || return 1
  # the browsers studio/capture.ts launches (PLAYWRIGHT_BROWSERS_PATH on the box)
  "${S[@]}" "$H" 'sudo mkdir -p /company/cache/ms-playwright && sudo chown -R user:user /company' && ( cd / && tar -cf - company/cache/ms-playwright/chromium-1248 company/cache/ms-playwright/chromium_headless_shell-1248 company/cache/ms-playwright/ffmpeg-1011 company/cache/ms-playwright/ffmpeg-1013 2>/dev/null ) | "${S[@]}" "$H" 'tar -C / -xf -' || return 1
  # the box's own bun, node and claude, so the film runs on the same versions
  rsync -a -L -e "$RSH" /usr/local/bin/bun /usr/bin/node /home/ubuntu/.local/bin/transcribe "$H:/opt/gl/bin/" && rsync -a -L -e "$RSH" "$(readlink -f /home/ubuntu/.local/bin/claude)" "$H:/opt/gl/bin/claude"
}

case "$cmd" in
new)
  ACCOUNT=boat-second; TYPE=xlarge; MAX=""; ID=""
  while [ $# -gt 0 ]; do case "$1" in --account) ACCOUNT="$2"; shift 2;; --type) TYPE="$2"; shift 2;; --max) MAX="$2"; shift 2;; --id) ID="$2"; shift 2;; *) shift;; esac; done
  [ -f "$C" ] && { echo "worker $NAME exists" >&2; exit 1; }
  [ -n "$MAX" ] || case "$TYPE" in xlarge) MAX=6;; large) MAX=6;; *) MAX=3;; esac
  if [ -z "$ID" ]; then
    out="$(boatc "$ACCOUNT" new --type "$TYPE" --no-auto-stop --no-snapshots --no-monitoring --no-env --name "glw-$NAME" --json 2>&1)"
    ID="$(echo "$out" | grep -o '"id":"bx_[a-z0-9]*"' | head -1 | cut -d'"' -f4)"
    [ -n "$ID" ] || { echo "boat new failed: $(echo "$out" | tail -c 400)" >&2; exit 1; }
  fi
  ep=""; for try in 1 2 3 4 5 6; do ep="$(boatc "$ACCOUNT" info "$ID" --json 2>/dev/null | python3 -I -c 'import json,sys; print(json.load(sys.stdin)["sandbox"].get("sshEndpoint") or "")' 2>/dev/null)"; [ -n "$ep" ] && break; sleep 5; done
  [ -n "$ep" ] || { echo "no ssh endpoint for $ID" >&2; exit 1; }
  printf 'KIND=boat\nACCOUNT=%s\nID=%s\nTYPE=%s\nHOST=%s\nPORT=%s\nMAX=%s\n' "$ACCOUNT" "$ID" "$TYPE" "${ep%:*}" "${ep##*:}" "$MAX" > "$C"
  printf 'Host %s\n  HostName %s\n  Port %s\n  HostKeyAlias %s-%s\n' "$H" "${ep%:*}" "${ep##*:}" "$H" "$ID" > "$RD/ssh.d/$NAME.conf"
  echo "worker $NAME = $ID ($ACCOUNT, $TYPE, max $MAX films) at $ep"
  "$0" setup "$NAME" && "$0" tend "$NAME";;
setup)
  [ -f "$C" ] || { echo "no worker $NAME" >&2; exit 1; }
  # a new sandbox accepts our ssh key only after the Boat CLI has opened one session to it
  for try in 1 2 3 4 5 6; do "${S[@]}" "$H" true 2>/dev/null && break; [ "$(conf KIND)" = boat ] && boatc "$(conf ACCOUNT)" ssh "$(conf ID)" true >/dev/null 2>&1; sleep 5; done
  "${S[@]}" "$H" 'bash -s' <<'EOS' || { echo "setup: base step failed on the worker" >&2; exit 1; }
set -e
sudo mkdir -p /home/ubuntu/work/arctichack /bulk3/runs/arctichack /opt/gl/bin
sudo chown -R user:user /home/ubuntu /bulk3 /opt/gl; sudo chmod 755 /home/ubuntu
R=/bulk3/runs/arctichack
mkdir -p $R/biz $R/review/studio $R/gpu/endpoints.d $R/env $R/farm/slots $R/offbox $R/pipeline/night-remote $R/tmp $R/learn/ads-round2/critic_text ~/.config/gl/secrets ~/.claude ~/.ssh /tmp/glfarm-ssh
chmod 700 ~/.config/gl ~/.config/gl/secrets
printf 'MaxSessions 300\nMaxStartups 300:30:600\nClientAliveInterval 15\nClientAliveCountMax 4\n' | sudo tee /etc/ssh/sshd_config.d/00-glw.conf >/dev/null
sudo systemctl reload ssh 2>/dev/null || sudo systemctl reload sshd 2>/dev/null || true
cat > /opt/gl/bin/hsec <<'EOF'
#!/bin/bash
# Worker stand-in for the box's hsec: "hsec exec --only A,B [--only C] -- CMD" puts the named values (files in ~/.config/gl/secrets) into CMD's environment.
[ "$1" = exec ] || { echo "hsec (film worker): only 'exec --only NAME -- CMD' works here" >&2; exit 2; }; shift
names=()
while [ $# -gt 0 ]; do case "$1" in --only) IFS=, read -ra a <<<"$2"; names+=("${a[@]}"); shift 2;; --only=*) IFS=, read -ra a <<<"${1#--only=}"; names+=("${a[@]}"); shift;; --) shift; break;; *) break;; esac; done
for n in "${names[@]}"; do f="$HOME/.config/gl/secrets/$n"; [ -s "$f" ] || { echo "hsec (film worker): $n is not on this machine" >&2; exit 1; }; export "$n=$(cat "$f")"; done
exec "$@"
EOF
cat > /opt/gl/bin/claude-gateway <<'EOF'
#!/bin/sh
# the Claude gateway through the box (ssh tunnel on 127.0.0.1:8317). Use: hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway CMD...
export ANTHROPIC_API_KEY="${CLAUDE_GATEWAY_KEY:?CLAUDE_GATEWAY_KEY missing}" ANTHROPIC_BASE_URL=http://127.0.0.1:8317
unset CLAUDE_GATEWAY_KEY
exec "$@"
EOF
chmod +x /opt/gl/bin/hsec /opt/gl/bin/claude-gateway
sudo ln -sf /opt/gl/bin/hsec /usr/local/bin/hsec; sudo ln -sf /opt/gl/bin/claude-gateway /usr/local/bin/claude-gateway
# transcribe (speech to text, ElevenLabs Scribe): FILM_AGENT.md has the film agent check its voice-over with it; missing on the workers until 4 Dec 03:20 UTC
[ -f /opt/gl/bin/transcribe ] && { chmod +x /opt/gl/bin/transcribe; sudo ln -sf /opt/gl/bin/transcribe /usr/local/bin/transcribe; }
python3 -c 'import numpy, scipy, soundfile, librosa, PIL, sklearn' 2>/dev/null || pip install -q --break-system-packages numpy scipy soundfile librosa pillow scikit-learn >/tmp/glw-pip.log 2>&1 || echo "pip: some analysis libraries did not install (see /tmp/glw-pip.log)"
fc-list | grep -qi dejavu || { sudo apt-get update -qq >/dev/null 2>&1; sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq fonts-dejavu fonts-liberation fonts-noto-core fonts-noto-color-emoji >/dev/null 2>&1 || echo "apt: fonts did not install"; }
echo base-ok
EOS
  sync_repo || { echo "setup: repo sync failed" >&2; exit 1; }
  deps || { echo "setup: deps failed" >&2; exit 1; }
  sync_gpu || { echo "setup: endpoints sync failed" >&2; exit 1; }
  rsync -a -e "$RSH" "$RUNS/env/gpu_token" "$RUNS/env/web_key" "$RUNS/env/web_url" "$H:$RUNS/env/" && "${S[@]}" "$H" "chmod 600 $RUNS/env/*"
  rsync -a -e "$RSH" "$RUNS/learn/ads-round2/critic_text/critic_text.pkl" "$H:$RUNS/learn/ads-round2/critic_text/" 2>/dev/null
  rsync -a -e "$RSH" /home/ubuntu/.ssh/verda_render_20260922 "$H:.ssh/verda_render_20260922" && "${S[@]}" "$H" 'chmod 600 ~/.ssh/verda_render_20260922'
  # secrets: straight from the vault into 0600 files on the worker, never on a command line or in a log
  hsec exec --only CLAUDE_GATEWAY_KEY,ELEVENLABS_API_KEY -- bash -c 'for n in CLAUDE_GATEWAY_KEY ELEVENLABS_API_KEY; do printf %s "${!n}" | ssh -F "$0" "$1" "umask 077; cat > ~/.config/gl/secrets/$n"; done' "$CFG" "$H" || { echo "setup: secrets step failed" >&2; exit 1; }
  # claude: the box's settings without its hooks and key helper, the output style, the film skills
  python3 -I - <<'EOP' | "${S[@]}" "$H" 'cat > ~/.claude/settings.json'
import json
s = json.load(open('/home/ubuntu/.claude/settings.json'))
for k in ('hooks', 'apiKeyHelper', 'autoMemoryDirectory', 'enableAllProjectMcpServers'): s.pop(k, None)
s.setdefault('env', {})['CLAUDE_CODE_SUBAGENT_MODEL'] = 'claude-fable-5-2'
print(json.dumps(s, indent=1))
EOP
  rsync -a -L -e "$RSH" /home/ubuntu/.claude/output-styles "$H:.claude/" 2>/dev/null
  "${S[@]}" "$H" 'mkdir -p ~/.claude/skills'
  for sk in /home/ubuntu/.claude/skills/remotion-* /home/ubuntu/.claude/skills/hyperframes* /home/ubuntu/.claude/skills/media-use; do [ -e "$sk" ] && rsync -a -L -e "$RSH" "$sk" "$H:.claude/skills/" 2>/dev/null; done
  touch "$RD/workers/$NAME.ready"; echo "setup done: $NAME";;
deps) deps && echo "deps sent: $NAME";;
tend)
  # KillMode=process: stopping or restarting the tender never takes the ssh connection with it (the films' model calls run through it)
  systemctl --user stop "glw-tend-$NAME" 2>/dev/null; systemctl --user reset-failed "glw-tend-$NAME" 2>/dev/null
  systemd-run --user --quiet --unit "glw-tend-$NAME" --collect -p KillMode=process -p Restart=always -p RestartSec=5 -p Nice=10 --setenv=PATH="$PATH" --setenv=HOME="$HOME" bash "$REPO/pipeline/night-remote-worker.sh" tender "$NAME" && echo "tender started: glw-tend-$NAME";;
tender)
  [ -f "$C" ] || exit 1
  last=0; fails=0; trap 'exit 0' TERM INT
  while :; do
    if ! "${S[@]}" -O check "$H" 2>/dev/null; then
      rm -f "/tmp/glw-ssh/$H"
      "${S[@]}" -o ControlMaster=yes -o ControlPersist=no -o ExitOnForwardFailure=yes -N -f -R 127.0.0.1:8317:127.0.0.1:8317 "$H" 2>>"$RD/workers/$NAME.log" || { echo "$(date -u +%FT%TZ) master did not come up" >> "$RD/workers/$NAME.log"; sleep 10; continue; }
    fi
    st="$("${S[@]}" "$H" 'c=$(curl -s -m 20 -o /dev/null -w "%{http_code}" http://127.0.0.1:8317/v1/models); e=$?; echo "$c $e $(cut -d" " -f1-3 /proc/loadavg) $(awk "/MemAvailable/{print int(\$2/1048576)}" /proc/meminfo) $(bash /home/ubuntu/work/arctichack/pipeline/remote/run-film.sh count) $(df --output=avail -BG /bulk3 | tail -1 | tr -d " ")"' 2>/dev/null)"
    code="${st%% *}"; ce=""; [ -n "$st" ] && { ce="${st#* }"; ce="${ce%% *}"; st="$code ${st#* * }"; }
    if [ -n "$st" ] && [ "$code" != 000 ] && [ "$code" != "" ]; then fails=0; echo "$(date -u +%H:%M:%S) $st" > "$RD/workers/$NAME.stat"; touch "$RD/workers/$NAME.ok"
    else
      # A failed check never closes the connection by itself: every film's running model call on that worker would break with it (seen 23:51 UTC, 3 storyboards lost).
      # Only when the forward is really gone (connection refused on the worker, twice in a row) or the worker has not answered six checks is the connection made again.
      fails=$((fails+1)); echo "$(date -u +%FT%TZ) tunnel check failed ($fails, curl exit '$ce'): '$st'" >> "$RD/workers/$NAME.log"
      if { [ "$ce" = 7 ] && [ "$fails" -ge 2 ]; } || { [ -z "$st" ] && [ "$fails" -ge 6 ]; }; then "${S[@]}" -O exit "$H" 2>/dev/null; fails=0; sleep 5; continue; fi
      [ "$ce" = 28 ] && [ "$fails" -le 10 ] && touch "$RD/workers/$NAME.ok"   # the pool on the box answered slowly: the worker itself is fine
    fi
    now=$(date +%s)
    if [ $(( now - last )) -ge 60 ]; then last=$now
      sync_repo 2>>"$RD/workers/$NAME.log"; sync_gpu 2>>"$RD/workers/$NAME.log"
      for f in ledger.jsonl gpu/usage.jsonl; do
        k="$RD/workers/$NAME.ship-$(echo "$f" | tr '/.' '--')"; off="$(cat "$k" 2>/dev/null || echo 0)"; t="$(mktemp /tmp/glw-ship.XXXXXX)"
        if "${S[@]}" "$H" "f=$RUNS/$f; s=\$(stat -c %s \$f 2>/dev/null || echo 0); echo \$s; [ \$s -gt $off ] && tail -c +$((off + 1)) \$f | head -c \$((s - $off))" > "$t" 2>/dev/null; then
          size="$(head -n1 "$t")"; case "$size" in ''|*[!0-9]*) ;; *) [ "$size" -gt "$off" ] && tail -n +2 "$t" >> "$RUNS/$f"; echo "$size" > "$k";; esac
        fi; rm -f "$t"
      done
    fi
    sleep 30 & wait $!
  done;;
off) touch "$RD/workers/$NAME.off"; echo "$NAME takes no new films";;
on) rm -f "$RD/workers/$NAME.off"; echo "$NAME takes films";;
max) [ -f "$C" ] && sed -i "s/^MAX=.*/MAX=$1/" "$C" && echo "$NAME max $1";;
rm)
  [ -f "$C" ] || { echo "no worker $NAME" >&2; exit 1; }
  touch "$RD/workers/$NAME.off"; n="$(films "$NAME")"
  if [ "$n" -gt 0 ] && [ "${1:-}" != --force ]; then echo "$NAME still runs $n films: it takes no new ones now; run rm again when they are done (or --force)" >&2; exit 1; fi
  systemctl --user stop "glw-tend-$NAME" 2>/dev/null; systemctl --user kill -s KILL "glw-tender-$NAME" 2>/dev/null; systemctl --user stop "glw-tender-$NAME" 2>/dev/null; "${S[@]}" -O exit "$H" 2>/dev/null
  # --yes: the CLI refuses a delete without a terminal otherwise (4 Dec 07:24 UTC: w5 was taken off the books here while its sandbox lived on). The books are cleared only when the delete went through.
  dout="$(boatc "$(conf ACCOUNT)" delete "$(conf ID)" --yes --json 2>&1 | tail -2)"; echo "$dout"
  if echo "$dout" | grep -q '"error"' && ! echo "$dout" | grep -qi 'not found'; then echo "$NAME NOT removed: the sandbox delete failed; it stays off" >&2; exit 1; fi
  rm -f "$C" "$RD/ssh.d/$NAME.conf" "$RD/workers/$NAME".{ready,ok,stat,off,log} "$RD/workers/$NAME".ship-*; rm -rf "$RD/slots/$NAME"; echo "removed $NAME";;
list)
  tot=0; cap=0
  for c in "$RD"/workers/*.conf; do [ -f "$c" ] || continue; w="$(basename "$c" .conf)"; C="$c"
    n="$(films "$w")"; m="$(conf MAX)"; age=$(( $(date +%s) - $(stat -c %Y "$RD/workers/$w.ok" 2>/dev/null || echo 0) ))
    state=ok; [ -f "$RD/workers/$w.ready" ] || state=setup; [ "$age" -gt 150 ] && [ "$state" = ok ] && state="NO-TUNNEL(${age}s)"; [ -f "$RD/workers/$w.off" ] && state="$state,off"
    echo "$w $(conf ID) $(conf ACCOUNT) $(conf TYPE) films $n/$m $state | $(cat "$RD/workers/$w.stat" 2>/dev/null)"
    tot=$((tot+n)); case "$state" in ok) cap=$((cap+m));; esac
  done
  echo "films on workers: $tot; room on healthy workers: $cap";;
*) sed -n 2,14p "$0";;
esac
