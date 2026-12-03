#!/usr/bin/env python3
"""docs/mkdocs.py: render docs/<name>.tmpl.md -> docs/<name>.md, filling {{claim-id:field}} from claims/claims.json.
fields: b = baseline, k = keel, r = ratio, eq = outputs equal, v = verdict, u = unit, bs / ks = baseline / keel ms shown in s,
inv = 1/ratio (how many times slower keel is), pct = (1 - keel/baseline) in % (saving).
A claim that is pending renders as [id: pending], so a stale or missing number is visible, never invented.
Run after python3 claims/build.py:  python3 docs/mkdocs.py"""
import glob, json, os, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = json.load(open(os.path.join(ROOT, "claims/claims.json")))
C = {c["id"]: c for c in D["claims"]}
for _a, _o in D.get("aliases", {}).items():   # my old ids that an owner now publishes under its own id
    if _o in C:
        C.setdefault(_a, C[_o])


def f(x):
    if x is None:
        return "-"
    if abs(x) >= 100:
        return f"{x:,.0f}"
    if abs(x) >= 10:
        return f"{x:.2f}".rstrip("0").rstrip(".")
    if abs(x) >= 1:
        return f"{x:.2f}".rstrip("0").rstrip(".")
    return f"{x:.3g}"


def val(m):
    cid, field = m.group(1), m.group(2)
    c = C.get(cid)
    if not c or c.get("status") != "measured":
        return f"[{cid}: pending]"
    b, k, r = c.get("baseline"), c.get("ours"), c.get("ratio")
    if field in c and field not in ("b", "k", "r"):
        return str(c[field])
    try:
        return {"b": lambda: f(b), "k": lambda: f(k), "r": lambda: f(r), "eq": lambda: str(c.get("equal_outputs")),
                "v": lambda: c.get("verdict"), "u": lambda: c.get("unit"), "bs": lambda: f(b / 1000), "ks": lambda: f(k / 1000),
                "inv": lambda: f(1 / r), "eqs": lambda: re.search(r"\d+/\d+", str(c.get("equal_outputs"))).group(0), "pct": lambda: f(100 * (1 - k / b))}[field]()
    except Exception:
        return f"[{cid}:{field}: n/a]"


for t in sorted(glob.glob(os.path.join(ROOT, "docs/*.tmpl.md"))):
    src = open(t).read()
    built = json.load(open(os.path.join(ROOT, "claims/claims.json")))["built"]
    out = re.sub(r"\{\{([a-z0-9_.]+):([a-z_]+)\}\}", val, src)
    out = out.replace("{{built}}", built)
    dst = t.replace(".tmpl.md", ".md")
    open(dst, "w").write(out)
    left = re.findall(r"\[[a-z0-9_.]+(?::[a-z]+)?: (?:pending|n/a)\]", out)
    print(os.path.basename(dst), "written", ("pending: " + ", ".join(sorted(set(left)))) if left else "")
