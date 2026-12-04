#!/bin/bash
# E-commerce dossier build workers on Boat sandboxes (coordinator 4 Dec 23:38 UTC: no dossier build on the box). Same pattern as
# pipeline/night-remote-worker.sh (xlarge sandbox, ssh tunnel back to the Claude gateway), but with its own files so the film line never sends films here.
#   ecom-remote.sh new NAME      create sandbox ecw-NAME (Touko's Boat account, plan hours), install, open the tunnel
#   ecom-remote.sh setup NAME    install or refresh (safe to run again)      ecom-remote.sh sync NAME   send hunter/lib and ecom-cli.ts again
#   ecom-remote.sh tunnel NAME   make sure the ssh master with the Claude gateway tunnel is up; prints the pool's HTTP code as seen from the worker
#   ecom-remote.sh rm NAME       close the tunnel and delete the sandbox     ecom-remote.sh list
# Files: RUNS/hunter/ecom/remote/{ssh_config,ssh.d/,workers/NAME.conf|.ready}. Dispatcher: bun hunter/ecom-cli.ts remote-loop.
set -u
H=/home/ubuntu/work/arctichack/hunter; RUNS=/bulk3/runs/arctichack; RD=$RUNS/hunter/ecom/remote; CFG=$RD/ssh_config; BOAT=/home/ubuntu/.ascii/bin/boat
mkdir -p "$RD/workers" "$RD/ssh.d" /tmp/ecw-ssh; chmod 700 /tmp/ecw-ssh
if [ ! -f "$CFG" ]; then cat > "$CFG" <<EOF
Include $RD/ssh.d/*.conf
Host ecw-*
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
  ControlPath /tmp/ecw-ssh/%n
  ControlMaster no
  LogLevel ERROR
EOF
fi
cmd="${1:-list}"; NAME="${2:-}"
case "$cmd" in list) ;; *) case "$NAME" in ''|*[!a-z0-9-]*) echo "worker name: a-z 0-9 -" >&2; exit 2;; esac;; esac
C="$RD/workers/$NAME.conf"; HN="ecw-$NAME"; S=(ssh -F "$CFG"); RSH="ssh -F $CFG"
conf() { sed -n "s/^$1=//p" "$C" 2>/dev/null | head -1; }
boatc() { ( cd /tmp && "$BOAT" --no-update "$@" ); }
sync_code() { rsync -a -e "$RSH" "$H/lib" "$H/ecom-cli.ts" "$H/package.json" "$H/tsconfig.json" "$HN:/home/ubuntu/work/arctichack/hunter/"; }
case "$cmd" in
new)
  [ -f "$C" ] && { echo "worker $NAME exists" >&2; exit 1; }
  out="$(boatc new --type xlarge --no-auto-stop --no-snapshots --no-monitoring --no-env --name "ecw-$NAME" --json 2>&1)"
  ID="$(echo "$out" | grep -o '"id":"bx_[a-z0-9]*"' | head -1 | cut -d'"' -f4)"
  [ -n "$ID" ] || { echo "boat new failed: $(echo "$out" | tail -c 400)" >&2; exit 1; }
  ep=""; for try in 1 2 3 4 5 6 7 8; do ep="$(boatc info "$ID" --json 2>/dev/null | python3 -I -c 'import json,sys; print(json.load(sys.stdin)["sandbox"].get("sshEndpoint") or "")' 2>/dev/null)"; [ -n "$ep" ] && break; sleep 5; done
  [ -n "$ep" ] || { echo "no ssh endpoint for $ID" >&2; exit 1; }
  printf 'KIND=boat\nACCOUNT=boat\nID=%s\nTYPE=xlarge\nHOST=%s\nPORT=%s\n' "$ID" "${ep%:*}" "${ep##*:}" > "$C"
  printf 'Host %s\n  HostName %s\n  Port %s\n  HostKeyAlias %s-%s\n' "$HN" "${ep%:*}" "${ep##*:}" "$HN" "$ID" > "$RD/ssh.d/$NAME.conf"
  echo "worker $NAME = $ID (xlarge) at $ep"
  "$0" setup "$NAME" && "$0" tunnel "$NAME";;
setup)
  [ -f "$C" ] || { echo "no worker $NAME" >&2; exit 1; }
  for try in 1 2 3 4 5 6 7 8; do "${S[@]}" "$HN" true 2>/dev/null && break; boatc ssh "$(conf ID)" true >/dev/null 2>&1; sleep 5; done
  "${S[@]}" "$HN" 'bash -s' <<'EOS' || { echo "setup: base step failed on the worker" >&2; exit 1; }
set -e
sudo mkdir -p /home/ubuntu/work/arctichack/hunter /bulk3/runs/arctichack /opt/gl/bin /company/cache
sudo chown -R user:user /home/ubuntu /bulk3 /opt/gl /company; sudo chmod 755 /home/ubuntu
mkdir -p /bulk3/runs/arctichack/biz /bulk3/runs/arctichack/hunter/ecom/cand /bulk3/runs/arctichack/hunter/ecom/crawlrec /bulk3/runs/arctichack/hunter/ecom/cap/done /bulk3/runs/arctichack/hunter/ecom/out ~/.config/gl/secrets
chmod 700 ~/.config/gl ~/.config/gl/secrets
printf 'MaxSessions 300\nMaxStartups 300:30:600\nClientAliveInterval 15\nClientAliveCountMax 4\n' | sudo tee /etc/ssh/sshd_config.d/00-ecw.conf >/dev/null
sudo systemctl reload ssh 2>/dev/null || sudo systemctl reload sshd 2>/dev/null || true
cat > /opt/gl/bin/hsec <<'EOF'
#!/bin/bash
# Worker stand-in for the box's hsec: "hsec exec --only A,B -- CMD" puts the named values (files in ~/.config/gl/secrets) into CMD's environment.
[ "$1" = exec ] || { echo "hsec (worker): only 'exec --only NAME -- CMD' works here" >&2; exit 2; }; shift
names=()
while [ $# -gt 0 ]; do case "$1" in --only) IFS=, read -ra a <<<"$2"; names+=("${a[@]}"); shift 2;; --only=*) IFS=, read -ra a <<<"${1#--only=}"; names+=("${a[@]}"); shift;; --) shift; break;; *) break;; esac; done
for n in "${names[@]}"; do f="$HOME/.config/gl/secrets/$n"; [ -s "$f" ] || { echo "hsec (worker): $n is not on this machine" >&2; exit 1; }; export "$n=$(cat "$f")"; done
exec "$@"
EOF
cat > /opt/gl/bin/claude-gateway <<'EOF'
#!/bin/sh
export ANTHROPIC_API_KEY="${CLAUDE_GATEWAY_KEY:?CLAUDE_GATEWAY_KEY missing}" ANTHROPIC_BASE_URL=http://127.0.0.1:8317
unset CLAUDE_GATEWAY_KEY
exec "$@"
EOF
chmod +x /opt/gl/bin/hsec /opt/gl/bin/claude-gateway
sudo ln -sf /opt/gl/bin/hsec /usr/local/bin/hsec; sudo ln -sf /opt/gl/bin/claude-gateway /usr/local/bin/claude-gateway
command -v montage >/dev/null && command -v convert >/dev/null && command -v identify >/dev/null || { sudo apt-get update -qq >/dev/null 2>&1; sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq imagemagick rsync >/tmp/ecw-apt.log 2>&1 || echo "apt: imagemagick did not install (see /tmp/ecw-apt.log)"; }
command -v montage >/dev/null && echo "imagemagick ok" || echo "NO imagemagick"
echo base-ok
EOS
  sync_code || { echo "setup: code sync failed" >&2; exit 1; }
  ( cd "$H" && tar -cf - node_modules ) | "${S[@]}" "$HN" 'tar -C /home/ubuntu/work/arctichack/hunter -xf -' || { echo "setup: node_modules failed" >&2; exit 1; }
  rsync -a -L -e "$RSH" /usr/local/bin/bun "$HN:/opt/gl/bin/bun" && "${S[@]}" "$HN" 'sudo ln -sf /opt/gl/bin/bun /usr/local/bin/bun' || { echo "setup: bun failed" >&2; exit 1; }
  # the headless shell for the one Chrome use left in a build (an SVG logo drawn to PNG); the path the code expects points at it
  ( cd / && tar -cf - company/cache/ms-playwright/chromium_headless_shell-1248 2>/dev/null ) | "${S[@]}" "$HN" 'tar -C / -xf - && sudo ln -sf /company/cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell /usr/bin/google-chrome' || echo "setup: headless shell not sent (SVG logos will be skipped)"
  # secret: straight from the vault into a 0600 file on the worker, never on a command line or in a log
  hsec exec --only CLAUDE_GATEWAY_KEY -- bash -c 'printf %s "$CLAUDE_GATEWAY_KEY" | ssh -F "$0" "$1" "umask 077; cat > ~/.config/gl/secrets/CLAUDE_GATEWAY_KEY"' "$CFG" "$HN" || { echo "setup: secrets step failed" >&2; exit 1; }
  touch "$RD/workers/$NAME.ready"; echo "setup done: $NAME";;
sync) sync_code && echo "code sent: $NAME";;
tunnel)
  [ -f "$C" ] || exit 1
  if ! "${S[@]}" -O check "$HN" 2>/dev/null; then rm -f "/tmp/ecw-ssh/$HN"
    "${S[@]}" -o ControlMaster=yes -o ControlPersist=no -o ExitOnForwardFailure=yes -N -f -R 127.0.0.1:8317:127.0.0.1:8317 "$HN" 2>>"$RD/workers/$NAME.log" || { echo "000 master did not come up"; exit 1; }
  fi
  "${S[@]}" "$HN" 'c=$(curl -s -m 8 -o /dev/null -w "%{http_code}" http://127.0.0.1:8317/v1/models); echo "$c $(cut -d" " -f1-3 /proc/loadavg) $(nproc)"';;
rm)
  [ -f "$C" ] || { echo "no worker $NAME" >&2; exit 1; }
  "${S[@]}" -O exit "$HN" 2>/dev/null; boatc delete "$(conf ID)" --json 2>&1 | tail -2
  rm -f "$C" "$RD/ssh.d/$NAME.conf" "$RD/workers/$NAME".{ready,log}; echo "removed $NAME";;
list) for c in "$RD"/workers/*.conf; do [ -f "$c" ] || continue; w="$(basename "$c" .conf)"; C="$c"; echo "$w $(conf ID) $([ -f "$RD/workers/$w.ready" ] && echo ready || echo setup)"; done;;
*) sed -n 2,9p "$0";;
esac
