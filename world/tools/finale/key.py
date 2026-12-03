#!/usr/bin/env python3
# Key of a music file: Krumhansl-Schmuckler profiles over a chroma vector from a plain STFT (numpy only).
#   python3 -I key.py FILE.wav  -> JSON {key, mode, tonic, corr, second}
import sys, json, subprocess, numpy as np
f = sys.argv[1]
raw = subprocess.run(['ffmpeg', '-v', 'error', '-threads', '2', '-i', f, '-ac', '1', '-ar', '22050', '-f', 'f32le', '-'], capture_output=True).stdout
x = np.frombuffer(raw, dtype=np.float32)
n, hop = 8192, 2048
win = np.hanning(n)
freqs = np.fft.rfftfreq(n, 1 / 22050)
valid = (freqs > 55) & (freqs < 2000)
pc = (np.round(12 * np.log2(freqs[valid] / 440.0)) + 9) % 12
chroma = np.zeros(12)
for i in range(0, len(x) - n, hop):
    mag = np.abs(np.fft.rfft(x[i:i + n] * win))[valid]
    chroma += np.bincount(pc.astype(int), weights=mag ** 2, minlength=12)[:12]
chroma /= chroma.sum() + 1e-12
maj = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
mnr = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
res = []
for t in range(12):
    for mode, prof in (('major', maj), ('minor', mnr)):
        res.append((float(np.corrcoef(np.roll(prof, t), chroma)[0, 1]), names[t], mode))
res.sort(reverse=True)
print(json.dumps({'key': res[0][1] + ' ' + res[0][2], 'tonic': res[0][1], 'mode': res[0][2], 'corr': round(res[0][0], 3), 'second': res[1][1] + ' ' + res[1][2], 'second_corr': round(res[1][0], 3), 'chroma': [round(float(c), 4) for c in chroma]}))
