import sys, json
rc = 0
for line in sys.stdin:
    line = line.strip()
    if not line.startswith('{'):
        continue
    j = json.loads(line)
    t = j.get('type')
    if t == 'stdout': sys.stdout.write(j.get('data', ''))
    elif t == 'stderr': sys.stderr.write(j.get('data', ''))
    elif t == 'exit': rc = j.get('exitCode') or 0
    elif 'stdout' in j:                      # short commands answer with one JSON object instead of a stream
        sys.stdout.write(j.get('stdout', '')); sys.stderr.write(j.get('stderr', '')); rc = j.get('exitCode') or 0
sys.exit(rc)
