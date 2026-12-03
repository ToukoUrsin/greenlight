#!/bin/bash
# Recorder sandbox isolation (wave 2): the agent runs as unix user "agent" in /work/ws/<random>/excalidraw.
# It cannot read /home/user (pristine base, mutants, other sessions' raw data) nor list /work/ws, /work/cc, /work/fscap.
set -e
id agent >/dev/null 2>&1 || sudo useradd -m -s /bin/bash agent
# /home/user: traversable (pnpm store lives there) but not listable; everything in it closed to others except .local (store)
sudo chmod 751 /home/user
for d in /home/user/*/ /home/user/.[a-z]*/; do case $d in */.local/) ;; *) chmod o-rwx $d ;; esac; done
chmod o+x /home/user/.local /home/user/.local/share /home/user/.local/share/pnpm
sudo mkdir -p /work/ws /work/cc /work/fscap/blobs
sudo chown user:user /work /work/ws /work/cc /work/fscap /work/fscap/blobs
sudo chmod 711 /work /work/ws /work/cc
sudo chmod 733 /work/fscap /work/fscap/blobs
# node + pnpm outside /home/user
NODEDIR=$(dirname $(dirname $(readlink -f $(which node))))
[ -x /opt/node/bin/node ] || { sudo cp -a $NODEDIR /opt/node; sudo chmod -R a+rX /opt/node; }
[ -x /opt/node/bin/pnpm ] || sudo env PATH=/opt/node/bin:/usr/bin:/bin /opt/node/bin/npm i -g pnpm@11.28.12 >/dev/null 2>&1
sudo cp -L $HOME/.local/bin/claude /usr/local/bin/claude-agent && sudo chmod 755 /usr/local/bin/claude-agent
sudo cp $HOME/workload/fscap.py /work/fscap.py && sudo chmod 644 /work/fscap.py
sudo mkdir -p /etc/claude-code
cat <<'EOF' | sudo tee /etc/claude-code/managed-settings.json >/dev/null
{"hooks": {"SessionStart": [{"hooks": [{"type": "command", "command": "python3 /work/fscap.py"}]}],
 "PostToolUse": [{"matcher": "Bash|Edit|Write|MultiEdit", "hooks": [{"type": "command", "command": "python3 /work/fscap.py"}]}]}}
EOF
sudo -u agent env PATH=/opt/node/bin:/usr/local/bin:/usr/bin:/bin bash -c 'node -v; pnpm -v; ls /home/user 2>&1 | head -1; ls /work/ws 2>&1 | head -1; claude-agent --version'
