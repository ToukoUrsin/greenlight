#!/usr/bin/env python3
"""GOOD list for the race: wave-2 traces (wNNN, and vNNN = a second session on mutant mNNN from wl-r4; agent isolated from the pristine checkout) that are
solved (post-session recheck), have meta.fs_capture=true, and never reference a path outside their workspace.
Writes workload/traces/GOOD.txt (one session id per line) and workload/traces-good/<sid>.jsonl symlinks
(race: TRACES=/home/ubuntu/work/keel/workload/traces-good bash race/run.sh)."""
import glob, json, os, re
HERE = os.path.dirname(os.path.abspath(__file__))
OUTSIDE = re.compile(r"/home/user/(excalidraw|workload|cov|mut|ws)\b|/work/(ws|cc|fscap)\b|/bulk2/|arctichack")


BASE = os.environ.get("WL_BASE", "/bulk2/runs/arctichack/wl/base")


def final_equals_base(recs):
    """the session's final file state (mutant + writes + shell-side fs deltas) is byte-identical to the base commit"""
    import hashlib
    final = dict(json.load(open(f"{HERE}/mutants/{recs[0]['mutant']}/delta.json")))
    for r in recs:
        if r["kind"] == "write" and r.get("sha"):
            final[r["path"]] = r["sha"]
        if r["kind"] == "exec" and r.get("fs"):
            final.update(r["fs"])
    for p, h in final.items():
        if p.endswith(".tsbuildinfo"):
            continue
        b = f"{BASE}/{p}"
        hb = hashlib.sha256(open(b, "rb").read()).hexdigest() if os.path.exists(b) else None
        if hb != h:
            return False
    return True


def check(sid):
    t = f"{HERE}/traces/{sid}.jsonl"
    recs = [json.loads(l) for l in open(t)]
    v = json.load(open(f"{HERE}/raw/{sid}/verify.json")) if os.path.exists(f"{HERE}/raw/{sid}/verify.json") else {}
    ws = open(f"{HERE}/raw/{sid}/ws.txt").read().strip() if os.path.exists(f"{HERE}/raw/{sid}/ws.txt") else None
    leak = []
    for r in recs:
        c = r.get("cmd", "") if r["kind"] == "exec" else r.get("path", "") + " " + r.get("pattern", "")
        if ws:
            c = c.replace(ws, ".").replace(os.path.dirname(ws), "..")  # its own workspace (and the dir holding it) is fine
        if OUTSIDE.search(c):
            leak.append(c[:160])
    # solved: post-session recheck passed, or the final state equals base (base passes everything; the recheck ran under
    # 5 concurrent sessions per box and can fail on test timeouts)
    ident = final_equals_base(recs) if recs[0].get("fs_capture") else False
    return {"sid": sid, "solved": bool(v.get("solved")) or ident, "recheck_solved": bool(v.get("solved")), "final_equals_base": ident, "fs_capture": bool(recs[0].get("fs_capture")), "leak": leak,
            "exec": sum(1 for r in recs if r["kind"] == "exec")}


rows = [check(os.path.basename(p)[:-6]) for p in sorted(glob.glob(f"{HERE}/traces/[a-rt-z]*.jsonl"))]
good = [r["sid"] for r in rows if r["solved"] and r["fs_capture"] and not r["leak"] and r["exec"] > 0]
open(f"{HERE}/traces/GOOD.txt", "w").write("".join(s + "\n" for s in good))
gd = f"{HERE}/traces-good"
os.makedirs(gd, exist_ok=True)
for f in os.listdir(gd):
    if f[:-6] not in good:
        os.remove(f"{gd}/{f}")
for s in good:
    if not os.path.exists(f"{gd}/{s}.jsonl"):
        os.symlink(f"../traces/{s}.jsonl", f"{gd}/{s}.jsonl")
json.dump(rows, open(f"{HERE}/traces/good-check.json", "w"), indent=1)
# fallback for the race if wave 2 is short: + wave-1 traces (sNNN; base was readable but these did not look at it),
# solved by the post-session recheck AND by the replay check (base+mutant+trace writes) -> GOOD-plus.txt, traces-good-plus/
LEAK1 = re.compile(r"(arctichack/wl/base|arctichack/src/excalidraw|/home/user/excalidraw|\bbase|wl/ws/s\d+|/home/user/ws/s\d+)/(packages|excalidraw-app)/")
plus = list(good)
for p in sorted(glob.glob(f"{HERE}/traces/s*.jsonl")):
    sid = os.path.basename(p)[:-6]
    recs = [json.loads(l) for l in open(p)]
    v = json.load(open(f"{HERE}/raw/{sid}/verify.json")) if os.path.exists(f"{HERE}/raw/{sid}/verify.json") else {}
    rv = json.load(open(f"{HERE}/raw/{sid}/replay_verify.json")) if os.path.exists(f"{HERE}/raw/{sid}/replay_verify.json") else {}
    txt = " ".join(r.get("cmd_raw", r.get("cmd", "")) if r["kind"] == "exec" else r.get("path", "") for r in recs)
    own = re.compile(r"ws/s%s\b" % sid[1:])
    lk = any(not own.search(m.group(0)) for m in LEAK1.finditer(txt))
    if v.get("solved") and rv.get("solved") and not lk:
        plus.append(sid)
open(f"{HERE}/traces/GOOD-plus.txt", "w").write("".join(s + "\n" for s in plus))
gd2 = f"{HERE}/traces-good-plus"
os.makedirs(gd2, exist_ok=True)
for f in os.listdir(gd2):
    if f[:-6] not in plus:
        os.remove(f"{gd2}/{f}")
for s in plus:
    if not os.path.exists(f"{gd2}/{s}.jsonl"):
        os.symlink(f"../traces/{s}.jsonl", f"{gd2}/{s}.jsonl")
print(f"GOOD-plus {len(plus)} (wave-1 added {len(plus) - len(good)})")
print(f"wave2 traces {len(rows)}, good {len(good)}, unsolved {sum(1 for r in rows if not r['solved'])}, "
      f"no fs {sum(1 for r in rows if not r['fs_capture'])}, leak {sum(1 for r in rows if r['leak'])}")
