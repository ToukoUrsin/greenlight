#!/usr/bin/env python3
"""native/oxlint_fixcfg.py <oxlintrc.json> <oxlint> <repo>: drop rule OPTIONS oxlint rejects (keep the rule with defaults), loop until the config parses.
Prints the rules whose options had to be dropped (they may then report more than ESLint)."""
import json, re, subprocess, sys
cfgp, oxl, repo = sys.argv[1:4]
dropped = []
for _ in range(60):
    p = subprocess.run([oxl, "-c", cfgp, "packages/math"], cwd=repo, capture_output=True, text=True)
    m = re.search(r"Invalid configuration for rule \x60([^\x60]+)\x60", p.stdout + p.stderr)
    if not m: break
    c = json.load(open(cfgp)); c["rules"][m.group(1)] = "error"; json.dump(c, open(cfgp, "w"), indent=1); dropped.append(m.group(1))
print("options dropped for:", dropped)
