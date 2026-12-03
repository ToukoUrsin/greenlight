#!/bin/bash
# mk-guest-image.sh: build the keel guest rootfs (ext4) for celld templates. Run ON a Boat sandbox (keel-base layout).
# Boot args are not part of the image: celld boots every template guest with "no5lvl nopcid" (CELLD_BOOT_ARGS in celld.py), so a
# template made on one EPYC model restores on another (mesh: fam 26 model 2 -> model 68 failed without it).
#   contains: Ubuntu 24.04 base (from $BASE), node (the sandbox's own version) + pnpm + git, the repo with node_modules at
#   the SAME path as on the sandbox (/home/user/excalidraw; /repo is a symlink to it), HOME=/home/user with the pnpm store,
#   the guest agent /keel/agent (PID 1 via /keel/init, no systemd), read-only root + tmpfs overlay.
# usage: REPO=/home/user/excalidraw OUT=/home/user/fc/keel-guest.ext4 bash mk-guest-image.sh
# env:   BASE (default ~/fc/root.ext4), REPO (default ~/excalidraw, "" = no repo), OUT, EXTRA_DIRS="src:dst ...",
#        SLACK_MB (free space left in the image, default 256; writes at run time go to the tmpfs overlay anyway)
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
BASE=${BASE:-$HOME/fc/root.ext4}
REPO=${REPO-$HOME/excalidraw}
OUT=${OUT:-$HOME/fc/keel-guest.ext4}
SLACK_MB=${SLACK_MB:-256}
STAGE=${STAGE:-$HOME/fc/stage.$$}
t0=$(date +%s.%N)
sudo rm -rf "$STAGE"; sudo mkdir -p "$STAGE" /tmp/keel-base-mnt.$$
sudo mount -o loop,ro,noload "$BASE" /tmp/keel-base-mnt.$$
sudo cp -a /tmp/keel-base-mnt.$$/. "$STAGE"/
sudo umount /tmp/keel-base-mnt.$$; sudo rmdir /tmp/keel-base-mnt.$$
# node (same binary as the sandbox) + pnpm
NODE_BIN=$(readlink -f "$(bash -lc 'which node')")
NODE_DIR=$(dirname "$(dirname "$NODE_BIN")")
sudo mkdir -p "$STAGE/opt" "$STAGE/usr/local/bin" "$STAGE/usr/local/lib/node_modules" "$STAGE/keel/rw" "$STAGE/root"
sudo cp -a --no-preserve=ownership "$NODE_DIR" "$STAGE/opt/node"
for b in node npm npx corepack; do sudo ln -sf /opt/node/bin/$b "$STAGE/usr/local/bin/$b"; done
PNPM=$(readlink -f "$(bash -lc 'which pnpm')" || true)
if [ -n "$PNPM" ]; then
  PDIR=$(dirname "$(dirname "$PNPM")")
  sudo cp -a --no-preserve=ownership "$PDIR" "$STAGE/usr/local/lib/node_modules/pnpm"
  sudo ln -sf ../lib/node_modules/pnpm/bin/pnpm.cjs "$STAGE/usr/local/bin/pnpm"
fi
# The guest mirrors the sandbox paths so a command prints the same output as on the sandbox: jobs run with HOME=$HOME,
# the repo sits at its sandbox path (and /repo is a symlink to it), pnpm finds its store and pinned version where
# node_modules/.modules.yaml says they are (otherwise pnpm tries to reinstall before every script).
sudo mkdir -p "$STAGE$HOME"
for d in .local/share/pnpm .cache/node/corepack .cache/pnpm .config/pnpm .npmrc .gitconfig; do
  [ -e "$HOME/$d" ] && { sudo mkdir -p "$STAGE$HOME/$(dirname $d)"; sudo cp -a --no-preserve=ownership "$HOME/$d" "$STAGE$HOME/$d"; }
done
echo "$HOME" | sudo tee "$STAGE/keel/home" >/dev/null
# repo
if [ -n "$REPO" ]; then
  REPO=$(readlink -f "$REPO"); sudo mkdir -p "$STAGE$(dirname "$REPO")"
  sudo cp -a --no-preserve=ownership "$REPO" "$STAGE$REPO"; sudo ln -sfn "$REPO" "$STAGE/repo"
fi
for pair in ${EXTRA_DIRS:-}; do sudo mkdir -p "$STAGE/$(dirname "${pair#*:}")"; sudo cp -a --no-preserve=ownership "${pair%%:*}" "$STAGE/${pair#*:}"; done
# host tools the base image lacks (same Ubuntu release, so binaries and libs are compatible): binary + missing shared libs
for b in ${HOST_BINS-git}; do
  src=$(command -v $b) || continue; [ -e "$STAGE$src" ] && continue
  sudo cp -a "$(readlink -f $src)" "$STAGE$src"
  for lib in $(ldd "$src" | awk '/=> \//{print $3}'); do [ -e "$STAGE$lib" ] || sudo cp -L "$lib" "$STAGE$lib"; done
  [ $b = git ] && { sudo cp -a /usr/lib/git-core "$STAGE/usr/lib/"; sudo cp -a /usr/share/git-core "$STAGE/usr/share/" 2>/dev/null || true
    for lib in $(ldd /usr/lib/git-core/git-remote-http 2>/dev/null | awk '/=> \//{print $3}'); do [ -e "$STAGE$lib" ] || sudo cp -L "$lib" "$STAGE$lib"; done
    printf '[safe]\n\tdirectory = *\n' | sudo tee -a "$STAGE$HOME/.gitconfig" >/dev/null; }
done
# agent + init
gcc -O2 -static -o /tmp/keel-agent.$$ "$HERE/agent.c"
sudo install -m 755 /tmp/keel-agent.$$ "$STAGE/keel/agent"; rm -f /tmp/keel-agent.$$
sudo install -m 755 "$HERE/guest-init.sh" "$STAGE/keel/init"
node --version | sudo tee "$STAGE/keel/node-version" >/dev/null
# size and build
USED_MB=$(sudo du -sm "$STAGE" | cut -f1)
INODES=$(( $(sudo find "$STAGE" | wc -l) + 20000 ))
SIZE_MB=$(( USED_MB * 115 / 100 + SLACK_MB ))
rm -f "$OUT.tmp"; truncate -s ${SIZE_MB}M "$OUT.tmp"
sudo mkfs.ext4 -q -F -N $INODES -m 0 -O ^has_journal -d "$STAGE" "$OUT.tmp"
sudo chown $(id -u):$(id -g) "$OUT.tmp"; mv "$OUT.tmp" "$OUT"
sudo rm -rf "$STAGE"
t1=$(date +%s.%N)
echo "{\"image\":\"$OUT\",\"size_mb\":$SIZE_MB,\"used_mb\":$USED_MB,\"files\":$INODES,\"node\":\"$(node --version)\",\"build_s\":$(echo "$t1 - $t0" | bc)}"
