#!/usr/bin/env python3
# Per-bar chroma and loudness of a music file on a known bar grid (numpy only), to find a bar-aligned edit that keeps the harmony.
#   python3 -I bars.py FILE.wav BAR_SECONDS  -> JSON {bars:[{i,t,db,chroma}], sim:[[...]]}
import sys, json, subprocess, numpy as np
f, bar = sys.argv[1], float(sys.argv[2])
sr = 22050
x = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-threads', '2', '-i', f, '-ac', '1', '-ar', str(sr), '-f', 'f32le', '-'], capture_output=True).stdout, dtype=np.float32)
n, hop = 4096, 1024
win = np.hanning(n); freqs = np.fft.rfftfreq(n, 1 / sr); valid = (freqs > 55) & (freqs < 2000)
pc = ((np.round(12 * np.log2(freqs[valid] / 440.0)) + 9) % 12).astype(int)
bars = []
nb = int(len(x) / sr / bar)
for b in range(nb):
    s, e = int(b * bar * sr), int((b + 1) * bar * sr)
    seg = x[s:e]; ch = np.zeros(12)
    for i in range(0, len(seg) - n, hop):
        mag = np.abs(np.fft.rfft(seg[i:i + n] * win))[valid]
        ch += np.bincount(pc, weights=mag ** 2, minlength=12)[:12]
    ch = ch / (np.linalg.norm(ch) + 1e-12)
    bars.append({'i': b, 't': round(b * bar, 3), 'db': round(float(10 * np.log10(np.mean(seg ** 2) + 1e-12)), 1), 'chroma': [round(float(c), 3) for c in ch]})
C = np.array([b['chroma'] for b in bars])
sim = (C @ C.T).round(3).tolist()
print(json.dumps({'bars': [{k: v for k, v in b.items() if k != 'chroma'} for b in bars], 'sim': sim}))
