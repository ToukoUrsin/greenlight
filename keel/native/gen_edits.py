#!/usr/bin/env python3
"""Generate TYPE-BREAKING single-file edits of the excalidraw repo for the tsgo-vs-tsc oracle.
usage: gen_edits.py <repo> <outdir> [per_class=40] [seed=7]
Each case: <outdir>/<id>/meta.json {id, class, file, line, before, after} and <outdir>/<id>/new (full new file content).
Classes: syntax, bad-import-name, bad-import-path, renamed-export, iface-rename-prop, iface-add-required,
wrong-literal-type, annot-change, ts-expect-error-unused, drop-nonnull, call-arity."""
import json, os, random, re, subprocess, sys
repo, out = sys.argv[1], sys.argv[2]
per = int(sys.argv[3]) if len(sys.argv) > 3 else 40
rnd = random.Random(int(sys.argv[4]) if len(sys.argv) > 4 else 7)
files = subprocess.run(["git", "ls-files", "packages", "excalidraw-app"], cwd=repo, capture_output=True, text=True).stdout.split()
files = sorted(f for f in files if re.search(r"\.tsx?$", f) and not f.endswith(".d.ts") and "/node_modules/" not in f)
src = {}
def text(f):
    if f not in src: src[f] = open(os.path.join(repo, f), encoding="utf-8").read()
    return src[f]

def line_edits(pat, repl_fn, cls):
    """all (file, lineno, before, after) where pat matches a line and repl_fn gives a changed line"""
    cands = []
    for f in files:
        for i, l in enumerate(text(f).split("\n")):
            if pat.search(l):
                nl = repl_fn(l)
                if nl is not None and nl != l: cands.append((f, i, l, nl))
    return cands

R = {}
R["syntax"] = line_edits(re.compile(r"^\s+.*\)\s*;\s*$"), lambda l: l[:l.rstrip().rfind(")")] + l[l.rstrip().rfind(")") + 1:], "syntax")
R["bad-import-name"] = line_edits(re.compile(r"^import \{ ?\w+ ?\} from \"[.@]"), lambda l: re.sub(r"\{ ?(\w+) ?\}", lambda m: "{ " + m.group(1) + "Keel }", l, 1), "")
R["bad-import-path"] = line_edits(re.compile(r"^\s*(import|\} from) .*from \"\.\.?/[^\"]+\";$"), lambda l: re.sub(r"from \"(\.\.?/[^\"]+)\"", lambda m: 'from "' + m.group(1) + 'Keel"', l), "")
R["renamed-export"] = line_edits(re.compile(r"^export (const|function|class|type|interface) \w+"), lambda l: re.sub(r"^(export (?:const|function|class|type|interface) )(\w+)", lambda m: m.group(1) + m.group(2) + "Keel", l), "")
R["iface-rename-prop"] = line_edits(re.compile(r"^  (readonly )?\w+\??: [^=]+;$"), lambda l: re.sub(r"^(  (?:readonly )?)(\w+)", lambda m: m.group(1) + m.group(2) + "Keel", l), "")
R["iface-add-required"] = line_edits(re.compile(r"^export (interface \w+(<[^>]*>)? \{|type \w+(<[^>]*>)? = \{)$"), lambda l: l + "\n  keelRequired: number;", "")
R["wrong-literal-type"] = line_edits(re.compile(r"\w\((?:[^()\"']*, )?\d+(?:, [^()]*)?\)"), lambda l: re.sub(r"(\w\((?:[^()\"']*, )?)(\d+)", lambda m: m.group(1) + '"' + m.group(2) + '"', l, 1), "")
R["annot-change"] = line_edits(re.compile(r"\w: (number|string|boolean)\b[,)=;]"), lambda l: re.sub(r"(\w: )(number|string|boolean)\b", lambda m: m.group(1) + {"number": "string", "string": "number", "boolean": "number"}[m.group(2)], l, 1), "")
R["ts-expect-error-unused"] = line_edits(re.compile(r"^\s+const \w+ = \d+;$"), lambda l: re.match(r"^\s*", l).group(0) + "// @ts-expect-error\n" + l, "")
R["drop-nonnull"] = line_edits(re.compile(r"\w!\.|\w!\)|\w!;|\w!,"), lambda l: re.sub(r"(\w)!([.);,])", r"\1\2", l, 1), "")
R["call-arity"] = line_edits(re.compile(r"\b[a-z]\w+\(\w+(, \w+)+\);$"), lambda l: re.sub(r"(\b[a-z]\w+\(\w+)((, \w+)+)\);$", r"\1);", l, 1), "")
os.makedirs(out, exist_ok=True)
n = 0; counts = {}
for cls, cands in R.items():
    rnd.shuffle(cands)
    seen = set(); k = 0
    for f, i, before, after in cands:
        if k >= per: break
        if f in seen: continue   # spread over files
        seen.add(f)
        lines = text(f).split("\n"); lines[i] = after
        cid = "g%03d-%s" % (n, cls); n += 1; k += 1
        d = os.path.join(out, cid); os.makedirs(d, exist_ok=True)
        open(os.path.join(d, "new"), "w", encoding="utf-8").write("\n".join(lines))
        json.dump({"id": cid, "class": cls, "file": f, "line": i + 1, "before": before, "after": after}, open(os.path.join(d, "meta.json"), "w"))
    counts[cls] = k
print(json.dumps(counts))
