#!/bin/bash
# restart the head (bvt) with the wave-3 fleet; render worker vt1:7711 stays up
cd ~/burst && pkill -f "python3 bvt[.]py"; sleep 1; RENDER=7711 RENDER_REPO=/home/user/vt1 SLOW=1,1,1 FLEET='http://[2001:41d0:731:b700:100::22]:7800,http://[2001:41d0:620:9500:100::23]:7800,http://[2001:41d0:731:ae00:100::2c]:7800' nohup python3 bvt.py > bvt.log 2>&1 < /dev/null & sleep 4; tail -2 bvt.log
