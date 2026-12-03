# All-In-One (mir-aidj/all-in-one) analysis for the Greenlight audio lane. Usage: analyze.py OUT_DIR file1.wav [file2.wav ...]
import sys, json, time, os
import allin1, torch
out_dir = sys.argv[1]; paths = sys.argv[2:]
os.makedirs(out_dir, exist_ok=True)
t0 = time.time()
dev = "cuda" if torch.cuda.is_available() else "cpu"
res = allin1.analyze(paths, out_dir=None, device=dev, keep_byproducts=False, demix_dir=out_dir + "/demix", spec_dir=out_dir + "/spec", multiprocess=False)
if not isinstance(res, list): res = [res]
for p, r in zip(paths, res):
    j = {"analyzer": "allin1", "allin1_version": getattr(allin1, "__version__", "?"), "model": "harmonix-all", "device": dev, "bpm": r.bpm, "beats": r.beats, "downbeats": r.downbeats, "beat_positions": r.beat_positions,
         "segments": [{"start": s.start, "end": s.end, "label": s.label} for s in r.segments], "seconds": round(time.time() - t0, 2)}
    json.dump(j, open(os.path.join(out_dir, os.path.splitext(os.path.basename(p))[0] + ".allin1.json"), "w"))
    print("RESULT " + json.dumps(j))
print("ALLIN1_OK", len(paths), round(time.time() - t0, 2))
