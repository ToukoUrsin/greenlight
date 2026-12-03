#!/usr/bin/env python3
"""native/oxlint_cover.py <eslint-enabled.json> <oxlint --rules output> <out .oxlintrc.json>
Which of the repo's enabled ESLint rules (eslint --print-config, 4 representative files) exist in oxlint; writes an oxlint
config enabling exactly those (same severity, everything else off) for a speed run."""
import json, re, sys, collections
en = json.load(open(sys.argv[1])); txt = open(sys.argv[2]).read()
ox = set()
for l in txt.split("\n"):
    m = re.match(r"^\|\s*([\w@/-]+)\s*\|\s*([\w_-]+)\s*\|", l)
    if m and m.group(1) != "Rule": ox.add((m.group(2), m.group(1)))
names = {(s, n) for s, n in ox}
def to_ox(rule):
    if "/" not in rule: return ("eslint", rule)
    pre, name = rule.rsplit("/", 1)
    src = {"@typescript-eslint": "typescript", "react": "react", "react-hooks": "react", "jsx-a11y": "jsx_a11y", "import": "import",
           "unicorn": "unicorn", "jest": "jest", "vitest": "vitest", "testing-library": None, "flowtype": None, "prettier": None}.get(pre, None)
    return (src, name) if src else None
cov, miss = [], []
for r in en:
    o = to_ox(r)
    (cov if o and o in names else miss).append(r)
by = collections.Counter((r.rsplit("/", 1)[0] if "/" in r else "core") for r in miss)
print("enabled ESLint rules: %d, in oxlint: %d (%.0f%%), missing: %d" % (len(en), len(cov), 100.0 * len(cov) / len(en), len(miss)))
print("missing by plugin:", dict(by))
print("missing:", miss)
cfg = {"plugins": ["typescript", "react", "jsx-a11y", "import", "unicorn"], "categories": {k: "off" for k in ["correctness", "suspicious", "pedantic", "perf", "style", "restriction", "nursery"]},
       "rules": {}, "ignorePatterns": []}
# options: from the first config object in the print-config dump (argv[4]), so rules run as configured, not with defaults
opts = {}
if len(sys.argv) > 4:
    o, _ = json.JSONDecoder().raw_decode(open(sys.argv[4]).read().lstrip())
    opts = o["rules"]
for r in cov:
    s, n = to_ox(r); key = n if s == "eslint" else ({"jsx_a11y": "jsx-a11y"}.get(s, s) + "/" + n)
    v = opts.get(r)
    cfg["rules"][key] = (["error"] + list(v[1:])) if isinstance(v, list) and len(v) > 1 else "error"
json.dump(cfg, open(sys.argv[3], "w"), indent=1)
