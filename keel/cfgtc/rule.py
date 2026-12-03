
"""native/rule.py: decide from tsgo's OWN output (no tsc run) whether tsc would print the same thing.
Learned on oracle batch 1 (365 cases), checked on held-out batch 2. Classes of tsgo/tsc difference seen:
  union-order  tsgo prints union members in a different order ('"failed" | "loading"' vs '"loading" | "failed"')
  elaboration  tsc: TS2345/TS2322 + 'Property x is missing...' chain; tsgo: one TS2741 line (different code, line count)
  truncation   long types cut at different places ('... 402 more ...' vs '... 401 more ...')
  overload     TS2769 'No overload matches': tsc lists every overload, tsgo only the last, and at another position
  suggestions  tsc gives at most 10 'Did you mean' suggestions per program, tsgo more (held-out case g030)
A tsgo output is SAFE when it cannot carry any of these: every diagnostic is one line, has a file position, its code is
not one that tsc elaborates differently, and its message prints no union / object / intersection / truncated type."""
import re
D = re.compile(r"^(\S[^(]*)\((\d+),(\d+)\): error (TS\d+): (.*)$")
# TS6053 (/// <reference> file not found): tsc prints the resolved absolute path, tsgo the path as written (red team n-216)
UNSAFE_CODES = {"TS6053", "TS2741", "TS2769", "TS2739", "TS2740", "TS2559", "TS2375", "TS2379"}
TYPE_MARKS = ("|", "{", "&", "... ", " more ...", "=>")
def diagnostics(out):
    res = []
    for l in out.split("\n"):
        if not l.strip(): continue
        m = D.match(l)
        if m: res.append({"file": m.group(1), "code": m.group(4), "msg": m.group(5), "cont": 0})
        elif l.startswith(" ") and res: res[-1]["cont"] += 1
        else: res.append({"file": None, "code": "RAW", "msg": l, "cont": 0})
    return res
def why_unsafe(exit_code, out):
    """None = safe to answer with tsgo's output; else the reason to ask tsc."""
    if exit_code == 0: return None if out.strip() == "" else "exit0-with-output"
    if exit_code != 1: return "tsgo-exit-%d" % exit_code
    ds = diagnostics(out)
    if not ds: return "no-diagnostics"
    for d in ds:
        if d["file"] is None: return "unlocated"
        if d["cont"]: return "elaboration-chain"
        if d["code"] in UNSAFE_CODES: return "code-" + d["code"]
        for t in TYPE_MARKS:
            if t in d["msg"]: return "type-print"
    # tsc stops offering spelling suggestions after 10 per program (checker.ts maximumSuggestionCount = 10): from the 11th on it
    # prints TS2304 'Cannot find name' where tsgo still prints TS2552 '... Did you mean'. Found by the held-out batch (g030).
    if sum("Did you mean" in d["msg"] for d in ds) >= 10: return "suggestion-cap"
    return None
def tsc_exit(tsgo_exit):
    """tsc exits 2 (errors, emit skipped by noEmit) where tsgo exits 1: 217/217 oracle cases."""
    return 2 if tsgo_exit == 1 else tsgo_exit
