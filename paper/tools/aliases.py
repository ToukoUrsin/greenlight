# rewrite citation keys that bib.ts merged into another key; report cited keys missing from refs.bib
import json, re, glob, os
os.chdir(os.path.join(os.path.dirname(__file__), '..'))
alias = json.load(open('lit/aliases.json'))
bibkeys = set(re.findall(r'@\w+\{([^,]+),', open('refs.bib').read()))
missing = set()
for f in glob.glob('sections/*.tex'):
    s = open(f).read(); o = s
    def fix(m):
        keys = [k.strip() for k in m.group(2).split(',')]
        keys = [alias.get(k, k) for k in keys]
        for k in keys:
            if k not in bibkeys: missing.add(k)
        return m.group(1) + '{' + ','.join(dict.fromkeys(keys)) + '}'
    s = re.sub(r'(\\cite[tp]?\*?(?:\[[^\]]*\])?)\{([^}]*)\}', fix, s)
    if s != o: open(f, 'w').write(s)
print('missing keys:', sorted(missing))
