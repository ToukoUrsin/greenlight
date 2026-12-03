"""noise_report.py <src-run> <noise-dir>: identity classes for
  A  cold vs cold   : <src-run> baseline (N=100, one sandbox per agent) vs idle baseline rerun of the same calls
  B  keel vs cold   : idle keel rerun vs idle baseline rerun (same calls, same time)
  C  the <src-run> verdict/unexplained calls: what they are on idle machines."""
import collections, glob, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import report
src, nd = sys.argv[1], sys.argv[2]
blobs = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "workload", "blobs")
def rows(p):
    return [r for r in map(json.loads, open(p)) if r.get("kind") == "call" and not r.get("error")] if os.path.exists(p) else []
strip = lambda s: re.sub(r"^nf[0-9TZ]+-b\d+-", "", s)
S = {}
for r in rows(src + "/calls-baseline.jsonl"):
    S[(r["session"], r["idx"])] = r
SK = {(r["session"], r["idx"]): r for r in rows(src + "/calls-keel.jsonl")}
NB, NK, dirs = {}, {}, [src + "/outs", blobs]
for b in sorted(glob.glob(nd + "/b*")):
    dirs.append(b + "/outs")
    for r in rows(b + "/calls-baseline.jsonl"):
        NB[(strip(r["session"]), r["idx"])] = r
    for r in rows(b + "/calls-keel.jsonl"):
        NK[(strip(r["session"]), r["idx"])] = r
def cls(x, y):
    if x["out_sha"] == y["out_sha"]:
        return "identical", ""
    c, why = report.classify(nd, x, y, dirs)
    return c, why
def table(title, pairs):
    cnt, ex = collections.Counter(), {}
    for k, x, y in pairs:
        c, why = cls(x, y)
        c = c.split(" (")[0] if not c.startswith("TEST") else "TEST VERDICT differs"
        cnt[c] += 1; ex.setdefault(c, "%s#%d %s" % (k[0], k[1], why[:120].replace("|", "/")))
    n = sum(cnt.values())
    print("### %s: %d calls\n\n| class | calls | %% | example |\n|---|---|---|---|" % (title, n))
    for c, v in cnt.most_common():
        print("| %s | %d | %.1f%% | %s |" % (c, v, 100.0 * v / max(n, 1), ex[c] if c != "identical" else ""))
    print()
    return cnt, n
# A: cold vs cold (src baseline incl. -rN copies of the trace vs idle rerun)
A = [((s, i), S[(s, i)], NB[(re.sub(r"-r\d+$", "", s), i)]) for (s, i) in S if (re.sub(r"-r\d+$", "", s), i) in NB]
B = [(k, NB[k], NK[k]) for k in NB if k in NK]
print("# noise floor and verdict check (%s vs %s)\n" % (os.path.basename(src), os.path.basename(nd)))
table("A cold vs cold: %s baseline vs idle baseline rerun" % os.path.basename(src), A)
table("B keel vs cold, both idle, same time", B)
# C: the src verdict / unexplained calls
rowsC = []
for k, kr in SK.items():
    b = S.get(k)
    if not b or b["out_sha"] == kr["out_sha"]:
        continue
    c, _ = report.classify(src, b, kr, dirs)
    if not (c.startswith("TEST") or c.startswith("unex")):
        continue
    base = (re.sub(r"-r\d+$", "", k[0]), k[1])
    nb, nk = NB.get(base), NK.get(base)
    rowsC.append((k, c.split(" (")[0][:20], kr.get("how"), cls(nb, nk)[0][:40] if nb and nk else "not rerun",
                  cls(b, nb)[0][:40] if nb else "-", cls(kr, nk)[0][:40] if nk else "-", (nk or {}).get("how", "-")))
print("### C %s verdict/unexplained calls rerun idle\n\n| call | in %s | how then | idle keel vs idle cold | cold N=100 vs cold idle | keel N=100 vs keel idle | how idle |\n|---|---|---|---|---|---|---|" % (os.path.basename(src), os.path.basename(src)))
for r in sorted(rowsC):
    print("| %s#%d | %s | %s | %s | %s | %s | %s |" % ((r[0][0], r[0][1]) + r[1:]))
c2 = collections.Counter(r[3] for r in rowsC)
print("\nidle keel vs idle cold on those %d calls: %s" % (len(rowsC), dict(c2)))
