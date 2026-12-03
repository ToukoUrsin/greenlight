#!/bin/bash
# stop a running shard oracle / bench on this machine
pkill -f 'oracle\.py' ; sleep 0.5; pkill -f 'shard\.mjs'; pkill -f 'bench\.sh'; sleep 1; pgrep -fc 'shard\.mjs' || true
