#!/bin/bash
# gen_check.sh: measured on a sandbox with keel-trace loaded. (a) is a "weak stat dependency" (existence + type + mode + size,
# not content) sound? Two tools that only stat a file and still depend on its content, via mtime. (b) which git commands rewrite
# .git/index after a file's mtime changed, and does GIT_OPTIONAL_LOCKS=0 stop it. Output: results/weak-stat.txt
KT=$HOME/trace/keel-trace; W=$HOME/weakchk; sudo find $W -delete 2>/dev/null; mkdir -p $W/py $W/repo
sc() { grep -F "\"path\":\"$2\"" $1 | python3 -c 'import sys, json, collections; c = collections.Counter((json.loads(l)["op"], json.loads(l).get("sc"), json.loads(l).get("kind")) for l in sys.stdin); print("   events on the file:", dict(c) or "none")'; }
echo "== 1. python import with a valid .pyc: the source is only stat()ed"
cd $W/py; printf 'X = 1\n' > m.py; python3 -c 'import m' ; sleep 1.1
echo "   before edit: $($KT --out $W/py1.jsonl -- python3 -c 'import m; print(m.X)')   size=$(stat -c %s m.py) mode=$(stat -c %a m.py)"
sc $W/py1.jsonl $W/py/m.py
printf 'X = 2\n' > m.py
echo "   after same-size edit: $(python3 -c 'import m; print(m.X)')   size=$(stat -c %s m.py) mode=$(stat -c %a m.py)   => a (type, mode, size) key would replay the old output"
echo "== 2. git: tracked files are only lstat()ed"
cd $W/repo; git init -q .; git config user.email a@b; git config user.name a; printf 'aaaa\n' > f.txt; sleep 1.1; git add f.txt; git commit -qm c; sleep 1.1; git status > /dev/null   # index not racy
echo "   before edit: status='$($KT --out $W/g1.jsonl -- git status --porcelain)' describe=$(git describe --always --dirty)"
sc $W/g1.jsonl $W/repo/f.txt
printf 'bbbb\n' > f.txt
echo "   after same-size edit: status='$(git status --porcelain)' describe=$(git describe --always --dirty)   => same: the lstat result (mtime) decided to read the content"
git checkout -q f.txt
echo "== 3. which git commands rewrite .git/index after 'touch f.txt' (content unchanged)"
for env in "" "GIT_OPTIONAL_LOCKS=0"; do for c in "git status --porcelain" "git describe --always --dirty" "git diff --stat"; do
  sleep 1.1; touch f.txt
  $KT --out $W/g2.jsonl -- env $env $c > /dev/null
  n=$(grep -c '"op":"w".*\.git/index' $W/g2.jsonl)
  echo "   [$env] $c: writes to .git/index*: $n"
done; done
