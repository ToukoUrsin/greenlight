#!/usr/bin/env python3
"""cfgtest/coldns.py <case.json> <out.json> <updir> <lower>: the REAL command, cold, in base+delta. Run as root inside 'unshare -m':
overlayfs (lower = the base checkout, delta written into the upper) mounted on /home/user/excalidraw, tmpfs /tmp, then the
command as 'user' through a login shell (same recipe as redteam/run.py ns_main). case = {cmd, cwd, env, delta:{rel: text|null},
shim: path|null (bound over node_modules/.bin/eslint, like keeld does)}. Used by cfgd (first call of a config hash) and by the
oracle (the reference), as two separate runs."""
import json, os, sys, subprocess, time, signal
CANON = '/home/user/excalidraw'
def main(casefile, outfile, U, lower):
    c = json.load(open(casefile)); sh = subprocess.check_call
    st = os.stat(lower + '/package.json'); uid, gid = st.st_uid, st.st_gid
    os.chown(U + '/up', uid, gid); os.chmod(U + '/up', os.stat(lower).st_mode & 0o7777)   # the merged root takes the upper's owner
    sh(['mount', '--make-rprivate', '/'])
    sh(['mount', '-t', 'overlay', 'overlay', '-o', 'lowerdir=%s,upperdir=%s/up,workdir=%s/wk' % (lower, U, U), CANON])
    sh(['mount', '-t', 'tmpfs', '-o', 'mode=1777', 'tmpfs', '/tmp'])
    for p, v in c['delta'].items():
        full = os.path.join(CANON, p)
        if v is None:
            if os.path.lexists(full): os.remove(full)
            continue
        d = os.path.dirname(full); mk = []
        while not os.path.isdir(d): mk.append(d); d = os.path.dirname(d)
        for x in reversed(mk): os.mkdir(x); os.chown(x, uid, gid)
        open(full, 'wb').write(v.encode('utf8', 'surrogateescape')); os.chown(full, uid, gid)
    if c.get('shim'): sh(['mount', '--bind', c['shim'], CANON + '/node_modules/.bin/eslint'])
    envs = ['-u', 'CI'] + ['%s=%s' % kv for kv in (c.get('env') or {'CI': 'true'}).items()]
    t = time.time()
    p = subprocess.Popen(['sudo', '-u', 'user', '-H', 'env'] + envs + ['bash', '-lc', c['cmd']], cwd=os.path.join(CANON, c.get('cwd') or '.'),
                         stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try: so, se = p.communicate(timeout=c.get('timeout_s', 900)); to = False
    except subprocess.TimeoutExpired:
        subprocess.run(['pkill', '-9', '-s', str(os.getsid(0))]); so, se = p.communicate(); to = True
    ms = round((time.time() - t) * 1000)
    json.dump(dict(exit=p.returncode, stdout=so.decode('utf8', 'replace'), stderr=se.decode('utf8', 'replace'), ms=ms, harness_timeout=to), open(outfile + '.tmp', 'w'))
    os.chown(outfile + '.tmp', uid, gid); os.rename(outfile + '.tmp', outfile)
if __name__ == '__main__': main(*sys.argv[1:5])
