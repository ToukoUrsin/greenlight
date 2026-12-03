#!/bin/bash
# redteam/pull.sh: fetch results from the three sandboxes (A handlers, B+C cold) into redteam/results/
B=/home/ubuntu/.ascii/bin/boat; H=$(cd "$(dirname "$0")" && pwd); cd /tmp
A_ID=${A_ID:-bx_3jdh5a9h}; B_ID=${B_ID:-bx_qvdcq7d5}; C_ID=${C_ID:-bx_yzr8p3uf}
for id in $A_ID $B_ID $C_ID; do
  ( $B --no-update exec $id --timeout 60 -- bash -lc 'cd /home/user/red && tar czf /home/user/red-res.tgz results 2>/dev/null; ls results/* | wc -l' >/dev/null 2>&1
    $B --no-update scp $id:/home/user/red-res.tgz /tmp/red-res-$id.tgz >/dev/null 2>&1 && tar xzf /tmp/red-res-$id.tgz -C $H ) &
done; wait
ls $H/results/cold 2>/dev/null | wc -l; ls $H/results/handler 2>/dev/null | wc -l
