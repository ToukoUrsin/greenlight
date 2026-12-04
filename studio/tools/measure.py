# measure.py FILE NAME: prints one JSON line of numbers for a film, the ones studio/WHAT_WORKED.md compares.
#   flat_frac  share of 8x8 blocks with no detail (flat colour); the two best films 0.13 to 0.23, pipeline films 0.52 to 0.59; over 0.35 fails a cut (studio/SWARM.md section 4)
#   motion     median picture change from frame to frame at 8 fps (0 to 255); still_share = share of frame pairs that do not change
#   onsets_per_s, arc_db_p90_p10, biggest_step_db, lufs: how much happens in the sound
# Run it off the box: REPO/studio/tools/offbox.sh -- python3 REPO/studio/tools/measure.py FILE NAME

import sys, subprocess, json, numpy as np
from scipy.signal import stft, find_peaks
p, name = sys.argv[1], sys.argv[2]
def probe(p):
    o = subprocess.run(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height:format=duration','-of','json',p],capture_output=True,text=True).stdout
    j = json.loads(o); return j['streams'][0]['width'], j['streams'][0]['height'], float(j['format']['duration'])
w,h,d = probe(p)
sw = 192; sh = int(round(h*sw/w/2)*2)
raw = subprocess.run(['ffmpeg','-v','error','-i',p,'-vf',f'fps=8,scale={sw}:{sh}','-pix_fmt','rgb24','-f','rawvideo','-'],capture_output=True).stdout
fr = np.frombuffer(raw,np.uint8).reshape(-1,sh,sw,3).astype(np.float32)
luma = [email redacted]([0.299,0.587,0.114],np.float32)
mx = fr.max(-1); mn = fr.min(-1); sat = np.where(mx>0,(mx-mn)/np.maximum(mx,1),0)
bh, bw = sh//8, sw//8
blk = luma[:, :bh*8, :bw*8].reshape(len(luma),bh,8,bw,8).std(axis=(2,4))
flat = (blk<2.0).mean(axis=(1,2))
diff = np.abs(np.diff(luma,axis=0)).mean(axis=(1,2))
cuts = int((diff>25).sum())
still = float((diff<0.35).mean())
# colour count: how many distinct coarse hues carry the frame
res = dict(name=name, w=w,h=h,dur=round(d,1), flat_frac=round(float(flat.mean()),2), flat_p90=round(float(np.percentile(flat,90)),2),
  motion=round(float(np.median(diff)),2), still_share=round(still,2), cuts=cuts, cuts_per_10s=round(cuts/d*10,1),
  contrast=round(float(luma.std(axis=(1,2)).mean()),1), sat=round(float(sat.mean()),2))
# audio
a = subprocess.run(['ffmpeg','-v','error','-i',p,'-ac','1','-ar','22050','-f','f32le','-'],capture_output=True).stdout
x = np.frombuffer(a,np.float32)
if len(x)>22050:
    f,t,Z = stft(x,22050,nperseg=1024,noverlap=768); P = np.abs(Z)**2
    tot = P.sum()+1e-12
    res['low_share_lt120'] = round(float(P[f<120].sum()/tot),2)
    res['sub_share_lt60'] = round(float(P[f<60].sum()/tot),3)
    res['high_share_gt5k'] = round(float(P[f>5000].sum()/tot),3)
    hop = 256/22050
    e = 10*np.log10(P.sum(0)+1e-10)
    k = int(0.4/hop); st = np.array([e[i:i+k].mean() for i in range(0,len(e)-k,k//2)])
    res['arc_db_p90_p10'] = round(float(np.percentile(st,90)-np.percentile(st,10)),1)
    k2 = int(2/hop); steps=[np.median(e[i:i+k2])-np.median(e[i-k2:i]) for i in range(k2,len(e)-k2,int(0.25/hop))]
    res['biggest_step_db'] = round(float(max(steps)),1) if steps else None
    flux = np.maximum(np.diff(np.log1p(1000*np.abs(Z)),axis=1),0).sum(0)
    pk,_ = find_peaks(flux,height=flux.mean()+1.0*flux.std(),distance=int(0.08/hop))
    res['onsets_per_s'] = round(len(pk)/d,1)
    res['crest_db'] = round(float(20*np.log10(np.abs(x).max()/(np.sqrt((x**2).mean())+1e-9))),1)
    lo = subprocess.run(['ffmpeg','-nostats','-i',p,'-af','ebur128','-f','null','-'],capture_output=True,text=True).stderr
    import re
    m = re.findall(r'I:\s+(-?[\d.]+) LUFS',lo); l = re.findall(r'LRA:\s+(-?[\d.]+) LU',lo)
    res['lufs'] = float(m[-1]) if m else None; res['lra'] = float(l[-1]) if l else None
else: res['audio']='none'
print(json.dumps(res))
