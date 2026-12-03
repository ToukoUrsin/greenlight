import json, sys, os, urllib.request, random, re, collections
cmds = json.load(open('/home/user/front/trace-cmds.json')); URL='http://127.0.0.1:8791'
T = open('/home/user/front/token').read().strip()
def call(body):
    rq = urllib.request.Request(URL + '/front/try', data=json.dumps(body).encode(), headers={'Authorization': 'Bearer ' + T, 'Content-Type': 'application/json'})
    return json.loads(urllib.request.urlopen(rq).read())
HEAVY = ('vitest', 'test:', 'tsc', 'eslint', 'prettier', 'pnpm', 'npx', 'npm ', 'node ')
dec = [c['cmd'] for c in cmds if not any(h in c['cmd'] for h in HEAVY) and call(dict(cmd=c['cmd']))['how'] == 'declined']
feat = collections.Counter()
for c in dec:
    for name, rx in [('grep', r'\bgrep\b'), ('ls -l', r'\bls -[a-zA-Z]*l'), ('find', r'\bfind\b'), ('git', r'\bgit\b'), ('awk', r'\bawk\b'), ('>redirect', r'[^2]>|>>'), ('$var', r'\$'), ('heredoc', '<<'), ('sed non -n', r'\bsed (?!-n)'), ('sed -n multi', r"sed -n '[^']*;"), ('||', r'\|\|'), ('2>/dev/null', '2>/dev/null'), ('glob', r'[*?]'), ('sort/uniq', r'\b(sort|uniq)\b'), ('diff', r'\bdiff\b'), ('newline', '\n'), ('python', 'python'), ('wc', r'\bwc\b'), ('paren', r'[()]')]:
        if re.search(rx, c): feat[name] += 1
print(len(dec), feat.most_common())
only_grep = [c for c in dec if re.search(r'\bgrep\b', c) and not re.search(r'\bls -[a-zA-Z]*l|\bfind\b|\bgit\b|\bawk\b|[^2]>|>>|\$|<<|\bsed (?!-n)|\|\||[*?]|\b(sort|uniq)\b|\bdiff\b|\n|python|[()]', re.sub(r"'[^']*'|\"[^\"]*\"", 'Q', c))]
print('blocked only by grep (outside quotes):', len(only_grep))
flags = collections.Counter()
for c in only_grep:
    for m in re.finditer(r'grep((?: +-[A-Za-z0-9]+| +--[a-z-]+(?:=\S+)?)*)', c): flags[' '.join(sorted(m.group(1).split()))] += 1
print(flags.most_common(40))
random.seed(3)
for c in random.sample(only_grep, 14): print('   ', c[:230].replace('\n', ' \\n '))
print('--- other declined')
rest = [c for c in dec if c not in only_grep]
for c in random.sample(rest, 14): print('   ', c[:200].replace('\n', ' \\n '))
