#!/bin/bash
# runs ON the GPU machine: one 2 s 480p shot on the full base model (10 steps, to be quick; production default is 40) of a generated test image through the local API. Prints "done <id> <seconds>" or exits 1.
set -uo pipefail
T=$(cat /workspace/serve/gpu_token)
ffmpeg -y -loglevel error -f lavfi -i color=c=0xe8e4dc:s=768x1024 -vf drawbox=x=284:y=380:w=200:h=260:color=0x2a5d8f:t=fill -frames:v 1 /tmp/gl_test.jpg
P='{"prompt":"A blue box on a plain grey table. Static locked-off camera. Steady light.","seconds":2,"quality":"480p","seed":1,"steps":10}'
ID=$(curl -sf -m 60 -H "Authorization: Bearer $T" -F image=@/tmp/gl_test.jpg --form-string "params=$P" http://127.0.0.1:8000/v1/shots | python3 -c 'import json,sys;print(json.load(sys.stdin)["id"])') || { echo "ERR submit"; exit 1; }
for i in $(seq 1 200); do
  J=$(curl -sf -m 10 -H "Authorization: Bearer $T" http://127.0.0.1:8000/v1/shots/$ID)
  S=$(echo "$J" | python3 -c 'import json,sys;j=json.load(sys.stdin);print(j["status"], j.get("seconds",""))')
  case "$S" in done*) echo "$ID $S"; exit 0;; failed*) echo "ERR $ID $J"; exit 1;; esac
  sleep 3
done
echo "ERR $ID timeout"; exit 1
