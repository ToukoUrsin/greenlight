#!/bin/bash
# prep-target.sh <sandbox id> [...]: from the box, make keel-base sandboxes ready to receive remote forks (binaries only:
# no template memory, no guest image is copied). ~15 s each, in parallel.
K=$(cd "$(dirname "$0")/.." && pwd); BOAT=/home/ubuntu/.ascii/bin/boat; cd /tmp
for id in "$@"; do (
  $BOAT --no-update push $id $K/substrate --to /home/user/keel-src/substrate >/dev/null
  $BOAT --no-update push $id $K/mesh --to /home/user/keel-src/mesh >/dev/null
  $BOAT --no-update scp $K/.keel-token $id:/home/user/.keel-token >/dev/null 2>&1
  $BOAT --no-update exec $id --timeout 120 -- bash -lc 'sudo sysctl -qw vm.unprivileged_userfaultfd=1; sudo chmod 666 /dev/kvm /dev/userfaultfd; bash ~/keel-src/mesh/build.sh >/dev/null 2>&1; ls ~/keel-src/mesh/mesh >/dev/null && echo "'$id' ready: $(lscpu | grep -E "^CPU family|^Model:" | tr -s " " | tr "\n" " ")"' | python3 -c 'import json,sys; print(json.load(sys.stdin)["stdout"].strip())'
) & done; wait
