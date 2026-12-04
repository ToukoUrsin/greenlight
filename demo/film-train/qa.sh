#!/bin/bash
# bash demo/film-train/qa.sh [film.mp4] : a frame every 2 s on two sheets, a loudness plot, black and silence checks.
set -e
cd "$(dirname "$0")"
F=${1:-/bulk2/runs/train-scratch/video/tomorrows-train.mp4}
Q="$(dirname "$F")/qa"; mkdir -p "$Q"
FF="nice -n 10 ffmpeg -y -hide_banner -threads 8"
HEAVY_OK=1 $FF -loglevel error -i "$F" -vf "select='not(mod(n\,60))',setpts=N/FRAME_RATE/TB,scale=480:-1,drawtext=fontfile=assets/fonts/ibm-plex-mono-latin-500-normal.ttf:text='%{eif\:2*n\:d} s':x=6:y=6:fontsize=20:fontcolor=white:box=1:boxcolor=black@0.6,tile=6x5" "$Q/sheet-%d.jpg"
HEAVY_OK=1 $FF -nostats -i "$F" -vf "blackdetect=d=0.03:pic_th=0.999:pix_th=0.06" -af "ebur128=peak=true,silencedetect=n=-50dB:d=0.4" -f null - > "$Q/detect.log" 2>&1
python3 - "$Q" <<'EOF'
import re,sys
q=sys.argv[1]; t=[];m=[];s=[]
for l in open(q+'/detect.log',errors='ignore'):
    k=re.search(r't:\s*([\d.]+)\s+TARGET.*?M:\s*(-?[\d.]+)\s+S:\s*(-?[\d.]+)',l)
    if k: t.append(float(k[1]));m.append(float(k[2]));s.append(float(k[3]))
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
fig,ax=plt.subplots(figsize=(16,4.5))
ax.plot(t,m,lw=.6,color='#9aa',label='momentary (0.4 s)'); ax.plot(t,s,lw=1.6,color='#0a7',label='short-term (3 s)')
for x,lab in ((39.5,'sound join'),(40.9,'picture join'),(95.4,'cut 66>86'),(114.8,'end card, sound 10 s on')):
    ax.axvline(x,color='#c33',lw=1,ls='--'); ax.text(x+.3,-7,lab,color='#c33',fontsize=9,rotation=90,va='top')
ax.set_ylim(-45,-5); ax.set_xlim(0,max(t) if t else 120); ax.set_xlabel('seconds'); ax.set_ylabel('LUFS'); ax.grid(alpha=.3); ax.legend(loc='lower right')
ax.set_title('tomorrows-train.mp4 loudness')
fig.tight_layout(); fig.savefig(q+'/loudness.png',dpi=110)
import statistics as st
def win(a,b):
    v=[y for x,y in zip(t,s) if a<=x<b and y>-60]; return round(st.mean(v),1) if v else None
print('short-term mean LUFS: opening 5-38 s', win(5,38), '| Thursday 42-75 s', win(42,75), '| 3 s before sound join', win(37,40), '| 3 s after', win(41,44))
EOF
grep -E "black_start|silence_start|silence_end" "$Q/detect.log" | sed 's/^\[[^]]*\] //' || true
grep -A12 "Summary:" "$Q/detect.log" | grep -E "I:|LRA:|Peak:" || true
echo "qa.sh: sheets and loudness.png in $Q"
