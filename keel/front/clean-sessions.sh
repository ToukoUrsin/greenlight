#!/usr/bin/env bash
# front/clean-sessions.sh : on a keeld sandbox, with keeld stopped: unmount and remove every session overlay (bench leftovers).
for r in /var/keel /var/keel2; do
  [ -d $r/sessions ] || continue
  grep -o "$r/sessions/[^ ]*/merged" /proc/mounts | sudo xargs -r -n 200 umount -l 2>/dev/null
  sudo rm -rf $r/sessions $r/runs; sudo mkdir -p $r/sessions
done
echo "mounts left: $(grep -c overlay /proc/mounts)"
