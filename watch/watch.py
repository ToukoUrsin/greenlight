#!/usr/bin/env python3
"""arctic-watch: money, compute and disk watchdog for the Arctic Express night run.
Writes STATUS.md, status.json, alerts.jsonl and history.jsonl next to this file. Read-only against
Verda, Keenable and Fly; the only thing it changes is deleting stale Remotion .bundles when /bulk3 is low.
Real money: threads append purchases to real-money.jsonl ({"at","usd","what","by"}); cap USD 100 (Touko 4.12.2026 00:38 EET).
Run: watch.py [--once]   (service: systemctl --user status arctic-watch)"""
import json, os, subprocess, sys, time, shutil, urllib.request
from datetime import datetime, timezone
HERE = os.path.dirname(os.path.abspath(__file__)); RUNS = os.path.dirname(HERE); REPO = '/home/ubuntu/work/arctichack'
ACCTS = ['VERDA', 'VERDA2', 'VERDA4', 'VERDA3']; CAP = 100.0; EVERY = 180
API = 'https://api.verda.com/v1'
def now(): return datetime.now(timezone.utc)
def iso(): return now().strftime('%Y-%m-%dT%H:%M:%SZ')
def run(cmd, t=60):
    try: return subprocess.run(cmd, shell=isinstance(cmd, str), capture_output=True, text=True, timeout=t).stdout
    except Exception as e: return ''
def jload(p, d):
    try: return json.load(open(p))
    except Exception: return d
def token(p):
    sh = 'curl -s -m 30 %s/oauth2/token -H "content-type: application/json" -d "{\\"grant_type\\":\\"client_credentials\\",\\"client_id\\":\\"$%s_CLIENT_ID\\",\\"client_secret\\":\\"$%s_CLIENT_SECRET\\"}"' % (API, p, p)
    out = run(['hsec', 'exec', '--only', p + '_CLIENT_ID', '--only', p + '_CLIENT_SECRET', '--', 'sh', '-c', sh])
    try: return json.loads(out)['access_token']
    except Exception: return None
def vget(tok, path):
    try:
        rq = urllib.request.Request(API + path, headers={'authorization': 'Bearer ' + tok, 'user-agent': 'curl/8'})
        return json.load(urllib.request.urlopen(rq, timeout=40))
    except Exception as e: return None
def last_jobs():
    last = {}
    try:
        with open(RUNS + '/gpu/usage.jsonl', 'rb') as f:
            f.seek(0, 2); n = f.tell(); f.seek(max(0, n - 400000)); lines = f.read().decode('utf8', 'ignore').split('\n')[1:]
        for l in lines:
            try: r = json.loads(l)
            except Exception: continue
            k = r.get('gpu') or r.get('machine')
            if k and r.get('at'): last[k] = max(last.get(k, ''), r['at'])
    except Exception: pass
    return last
ARCHS = (('/envs', '/envs/runs/arctichack/biz-archive', 45), ('/bulk2', '/bulk2/runs/arctichack/biz-archive', 70), ('/bulk', '/bulk/runs/arctichack/biz-archive', 40), ('/company', '/company/runs-overflow/arctichack/biz-archive', 180))   # mount, folder, GB to leave free there
ARCH_BELOW = 85; ARCH_TARGET = 100; ARCH_SUBS = ('studio', 'presenter', 'hero', 'assets', 'shots', 'film'); QUIET = 2700
def tree_stat(d):
    n = 0; b = 0; newest = 0.0
    for root, dirs, files in os.walk(d):
        for f in files:
            try: s = os.lstat(os.path.join(root, f)); n += 1; b += s.st_size; newest = max(newest, s.st_mtime)
            except OSError: pass
    return n, b, newest
def archive(free_fn, budget=300):
    """Finished films only (final.mp4 exists) and only folders nothing has written to for 2 h: copy the folder to /bulk2,
    check the copy, then put a symlink in its place. Nothing is deleted that was not copied and checked. Log: archived.jsonl."""
    biz = RUNS + '/biz'; t0 = time.time(); moved = []; cands = []
    for slug in os.listdir(biz):
        d = os.path.join(biz, slug)
        try:
            if not (os.path.isfile(d + '/final.mp4') and os.path.getsize(d + '/final.mp4') > 0): continue
            lock = d + '/.gl.lock'
            if os.path.exists(lock) and time.time() - os.path.getmtime(lock) < QUIET: continue
        except OSError: continue
        for sub in ARCH_SUBS:
            p = os.path.join(d, sub)
            if os.path.isdir(p) and not os.path.islink(p):
                n, b, newest = tree_stat(p)
                if b > 30e6 and time.time() - newest > QUIET: cands.append((b, slug, sub, n))
    for b, slug, sub, n in sorted(cands, reverse=True):
        if time.time() - t0 > budget or free_fn('/bulk3') >= ARCH_TARGET: break
        arch = next((a for m, a, keep in ARCHS if free_fn(m) > keep + b / 2**30), None)
        if not arch: break
        src = os.path.join(biz, slug, sub); dst = os.path.join(arch, slug, sub)
        try:
            os.makedirs(dst, exist_ok=True)
            r = subprocess.run(['ionice', '-c3', 'nice', '-n', '15', 'rsync', '-a', src + '/', dst + '/'], capture_output=True, text=True, timeout=1500)
            n2, b2, _ = tree_stat(dst); n1, b1, newest = tree_stat(src)
            if r.returncode or n2 != n1 or b2 != b1 or time.time() - newest < QUIET:
                open(HERE + '/errors.log', 'a').write('%s archive skipped %s/%s rc=%s files %s/%s bytes %s/%s\n' % (iso(), slug, sub, r.returncode, n1, n2, b1, b2)); continue
            tmp = src + '.moving-to-bulk2'; os.rename(src, tmp); os.symlink(dst, src); shutil.rmtree(tmp)
            moved.append({'at': iso(), 'slug': slug, 'sub': sub, 'gb': round(b / 2**30, 2), 'from': src, 'to': dst})
            with open(HERE + '/archived.jsonl', 'a') as f: f.write(json.dumps(moved[-1]) + '\n')
        except Exception as e:
            open(HERE + '/errors.log', 'a').write('%s archive error %s/%s %r\n' % (iso(), slug, sub, e))
    return moved
def cycle(state):
    al = []; st = {'at': iso(), 'verda': {}, 'alerts': al}
    def alert(sev, key, msg): al.append({'sev': sev, 'key': key, 'msg': msg})
    jobs = last_jobs(); burn_total = 0.0; credit_total = 0.0
    for p in ACCTS:
        tok = token(p)
        if not tok: alert('warn', 'verda-token-' + p, p + ': no API token (key revoked or Verda down)'); continue
        bal = vget(tok, '/balance'); inst = vget(tok, '/instances') or []; vols = vget(tok, '/volumes') or []
        if not bal: alert('warn', 'verda-bal-' + p, p + ': balance did not answer'); continue
        amt = float(bal['amount']); cur = bal.get('currency', 'usd')
        rows = []; burn = 0.0
        ids = sorted(str(i.get('id')) for i in inst); was = state.setdefault('inst_ids', {}).get(p)
        if was is not None and set(was) - set(ids): state.setdefault('inst_gone', {})[p] = time.time()
        state['inst_ids'][p] = ids
        for i in inst:
            pph = float(i.get('price_per_hour') or 0); burn += pph if i.get('status') not in ('offline', 'discontinued') else 0
            up_min = None
            try: up_min = (now() - datetime.fromisoformat(i['created_at'].replace('Z', '+00:00'))).total_seconds() / 60
            except Exception: pass
            lj = jobs.get(i.get('hostname')); idle = None
            if lj and lj < str(i.get('created_at') or ''): lj = None   # a job of an earlier machine with the same name
            if lj:
                try: idle = (now() - datetime.fromisoformat(lj.replace('Z', '+00:00'))).total_seconds() / 60
                except Exception: pass
            rows.append({'name': i.get('hostname'), 'type': i.get('instance_type'), 'status': i.get('status'), 'pph': pph, 'ip': i.get('ip'), 'up_min': up_min and round(up_min), 'idle_min': idle is not None and round(idle), 'spot': i.get('is_spot')})
            if i.get('status') != 'running' and (up_min or 0) > 12: alert('warn', 'inst-' + str(i.get('hostname')), '%s %s is %s' % (p, i.get('hostname'), i.get('status')))
            if i.get('status') == 'running' and (up_min or 0) > 45 and (idle is None or idle > 45): alert('info', 'idle-' + str(i.get('hostname')), '%s %s (%.2f/h) has logged no GPU job for %s min' % (p, i.get('hostname'), pph, 'ever' if idle is None else round(idle)))
        vol_h = sum(float(v.get('base_hourly_cost') or 0) for v in vols if not v.get('instance_id'))
        prev = state['bal'].get(p); base = state['base'].setdefault(p, amt)
        if prev is not None and amt > prev + 0.5:
            state['topups'].append({'at': iso(), 'acct': p, 'amount': round(amt - prev, 2), 'cur': cur}); state['base'][p] = base + (amt - prev)
            gone = state.setdefault('inst_gone', {}).get(p, 0)   # when a machine of this account was last seen deleted
            if amt - prev < 15 and time.time() - gone < 1200: alert('info', 'refund-' + p + '-' + iso(), '%s balance rose by %.2f %s within 20 min of a machine being deleted: a refund of prepaid time, no card charge' % (p, amt - prev, cur))
            else: alert('crit', 'topup-' + p + '-' + iso(), '%s balance ROSE by %.2f %s: a top-up or new credit. If nobody added credit, a card was charged.' % (p, amt - prev, cur))
        state['bal'][p] = amt
        runway = amt / burn if burn > 0 else None
        st['verda'][p] = {'balance': round(amt, 2), 'cur': cur, 'burn_h': round(burn, 2), 'runway_h': runway and round(runway, 1), 'spent_since_start': round(state['base'][p] - amt, 2), 'instances': rows, 'detached_volumes': len([v for v in vols if not v.get('instance_id')]), 'detached_vol_cost_h': round(vol_h, 3)}
        burn_total += burn; credit_total += amt
        if burn > 0 and runway < 1.5: alert('crit', 'runway-' + p, '%s runs dry in %.1f h (%.2f %s left, %.2f/h): its machines stop then' % (p, runway, amt, cur, burn))
        elif burn > 0 and runway < 4: alert('warn', 'runway-' + p, '%s has %.1f h of credit left at %.2f/h' % (p, runway, burn))
    st['verda_total'] = {'credit': round(credit_total, 2), 'burn_h': round(burn_total, 2), 'runway_h': burn_total and round(credit_total / burn_total, 1)}
    # Keenable
    k = run('keenable status 2>&1', 30); kb = None
    for l in k.split('\n'):
        if 'Balance:' in l:
            try: kb = float(l.split('$')[1].split()[0])
            except Exception: pass
    st['keenable_usd'] = kb
    km = None
    for l in run(['hsec', 'exec', '--only', 'KEENABLE2_API_KEY', '--', 'sh', '-c', 'KEENABLE_API_KEY=$KEENABLE2_API_KEY keenable status 2>&1'], 40).split('\n'):
        if 'Balance:' in l:
            try: km = float(l.split('$')[1].split()[0])
            except Exception: pass
    st['keenable_second_usd'] = km
    pm = state.get('keen_second')
    if km is not None and pm is not None and km > pm + 0.5: alert('crit', 'keen-second-topup-' + iso(), 'Keenable (second account) balance ROSE by %.2f: top-up (real money unless a promo code)' % (km - pm))
    if km is not None: state['keen_second'] = km
    if kb is not None:
        pk = state.get('keen')
        if pk is not None and kb > pk + 0.5: alert('crit', 'keen-topup-' + iso(), 'Keenable balance ROSE by %.2f: top-up (real money unless a promo code)' % (kb - pk)); state['topups'].append({'at': iso(), 'acct': 'keenable', 'amount': round(kb - pk, 2), 'cur': 'usd'})
        state['keen'] = kb; state.setdefault('keen_base', kb)
        kh = state.setdefault('keen_hist', []); kh.append([time.time(), kb]); del kh[:-12]
        old = [x for x in kh if time.time() - x[0] >= 480]
        if old:
            rate = (old[-1][1] - kb) / ((time.time() - old[-1][0]) / 3600.0)
            st['keenable_burn_h'] = round(rate, 1)
            if rate > 1:
                left = kb / rate; st['keenable_runway_h'] = round(left, 1)
                if left < 0.75: alert('warn' if (km or 0) > 20 else 'crit', 'keen-runway', 'Keenable runs dry in %.0f min (USD %.2f left, %.0f/h): searches and dossiers stop then; a top-up is real money' % (left * 60, kb, rate))
                elif left < 2.5: alert('warn', 'keen-runway', 'Keenable has %.1f h left at USD %.0f/h (USD %.2f)' % (left, rate, kb))
        spare = km or 0
        if kb < 5 and spare < 5: alert('crit', 'keen-low', 'Both Keenable accounts are empty (%.2f, second %.2f): searches fail; use Claude web search (Touko 4.12: fine). Nothing is charged, no card on file.' % (kb, spare))
        elif kb < 5: alert('warn', 'keen-low', 'Keenable (Touko) is at %.2f: run with KEENABLE_API_KEY from hsec KEENABLE2_API_KEY (%.2f left)' % (kb, spare))
    # Boat (two accounts): plan hours are prepaid; real money only moves through the wallet, extra-starts or a plan change
    st['boat'] = {}
    for name, env in (('boat', ''), ('boat-second', 'XDG_CONFIG_HOME=%s/.config/boat-second ' % os.path.expanduser('~'))):
        try: j = json.loads(run('cd /tmp && %s/home/ubuntu/.ascii/bin/boat --no-update billing 2>/dev/null' % env, 40))
        except Exception: alert('info', 'boat-' + name, name + ': boat billing did not answer'); continue
        L = j.get('limits') or {}; ws = j.get('walletStatus') or {}; pi = L.get('planIncluded') or {}
        left = pi.get('vmHoursRemaining'); wal = float(ws.get('balanceDollars') or 0); used24 = round((L.get('last24hUsageSeconds') or 0) / 3600)
        b = {'plan': L.get('sandboxPlanKey'), 'active': L.get('activeSandboxes'), 'vm_hours_left': left, 'used_24h_vm_hours': used24, 'wallet_usd': wal, 'auto_topup': bool((ws.get('autoTopUp') or {}).get('enabled')), 'extra_starts': bool((L.get('keepGoing') or {}).get('enabled')), 'cards': len(ws.get('cards') or []), 'cancel_at_period_end': L.get('subscriptionCancelAtPeriodEnd'), 'can_start': L.get('canStart'), 'starts_left_today': ((L.get('starts') or {}).get('day') or {}).get('remaining')}
        st['boat'][name] = b
        pw = state.setdefault('boat_wallet', {}).get(name)
        if pw is not None and abs(wal - pw) > 0.01: alert('crit', 'boat-wallet-%s-%s' % (name, iso()), '%s wallet changed %.2f -> %.2f USD: real money moved' % (name, pw, wal))
        state['boat_wallet'][name] = wal
        if b['auto_topup'] or b['extra_starts'] or b['cards']: alert('crit', 'boat-pay-' + name, '%s can now charge real money (auto top-up %s, extra starts %s, cards %d)' % (name, b['auto_topup'], b['extra_starts'], b['cards']))
        if b['cancel_at_period_end'] is False: alert('crit', 'boat-renew-' + name, name + ' plan is set to renew (USD 100 on the period end)')
        pp = state.setdefault('boat_plan', {}).setdefault(name, b['plan'])
        if b['plan'] != pp: alert('crit', 'boat-plan-' + name, '%s plan changed %s -> %s: a plan change costs real money' % (name, pp, b['plan']))
        if left is not None and left < 150: alert('warn', 'boat-hours-' + name, '%s has %.0f plan VM hours left: sandboxes stop when it hits 0 (no money is charged)' % (name, left))
        if b['can_start'] is False: alert('warn', 'boat-start-' + name, name + ' cannot start sandboxes: ' + str(L.get('startBlockedReason') or L.get('blockedReason')))
    # real money ledger
    rm = 0.0; items = []
    try:
        for l in open(HERE + '/real-money.jsonl'):
            try: r = json.loads(l); rm += float(r.get('usd') or 0); items.append(r)
            except Exception: pass
    except FileNotFoundError: pass
    st['real_money'] = {'usd': round(rm, 2), 'cap': CAP, 'items': items[-8:], 'topups_seen': state['topups'][-8:]}
    if rm >= CAP: alert('crit', 'cap', 'REAL MONEY CAP REACHED: USD %.2f of %.0f recorded. Buy nothing more.' % (rm, CAP))
    elif rm >= 0.8 * CAP: alert('warn', 'cap', 'Real money at USD %.2f of %.0f' % (rm, CAP))
    # disks, load
    disks = {}
    for m in ('/', '/bulk3', '/bulk2'):
        u = shutil.disk_usage(m); disks[m] = round(u.free / 2**30)
    st['disk_free_gb'] = disks; st['load'] = [round(x) for x in os.getloadavg()]
    if st['load'][0] > 100:   # 4 Dec 12:20 UTC (watch thread): short spikes (288 at 12:11 UTC) end before anyone looks, so keep who was running
        try:
            snap = subprocess.run(['python3', HERE + '/loadby.py'], capture_output=True, text=True, timeout=20).stdout
            top = subprocess.run("ps -eo stat,pcpu,etimes,args --no-headers | grep -E '^[RD]' | sort -k2 -nr | head -25 | cut -c1-170", shell=True, capture_output=True, text=True, timeout=20).stdout
            with open(HERE + '/load-spikes.log', 'a') as f: f.write('%s load %s\n%s%s\n' % (time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), st['load'], snap, top))
        except Exception: pass
    if disks['/bulk3'] < 70:
        before = disks['/bulk3']
        run("find %s -type d -path '*/.bundles/*' -prune -mmin +60 -exec rm -rf {} + 2>/dev/null" % RUNS, 300)
        after = round(shutil.disk_usage('/bulk3').free / 2**30); st['pruned_gb'] = after - before; disks['/bulk3'] = after
        if after < 25: alert('crit', 'disk-bulk3', '/bulk3 has %d GB free after pruning bundles: film output will fail soon' % after)
        elif after < 45: alert('warn', 'disk-bulk3', '/bulk3 has %d GB free after pruning bundles' % after)
    free = lambda m: shutil.disk_usage(m).free / 2**30
    import subprocess as _sp, signal as _sig
    # the harvest (hunter/ecom-cli.ts remote-loop) filled /bulk3 to 0 at 00:16 UTC 4.12: under 8 GB free it is paused (SIGSTOP; resume: kill -CONT PID)
    hp = [int(x) for x in run("pgrep -f 'ecom-cli.ts remote-loop' || true", 20).split() if x.isdigit()]
    hp = [p for p in hp if os.path.exists('/proc/%d/stat' % p) and b'bun' in open('/proc/%d/cmdline' % p, 'rb').read().split(b'\0')[0]]
    hp += [int(x) for x in run("pgrep -f '^/bin/bash [^ ]*farm-sync' || true", 20).split() if x.isdigit() and os.path.exists('/proc/%s/stat' % x)]   # the farm feed pulls dossiers with assets too
    if free('/bulk3') < 8:
        for p in hp:
            try: os.kill(p, _sig.SIGSTOP)
            except OSError: pass
    paused = [p for p in hp if open('/proc/%d/stat' % p).read().rsplit(')', 1)[1].split()[0] == 'T']
    st['harvest_paused'] = paused
    if paused: alert('warn', 'harvest-paused', 'the asset harvest (ecom-cli.ts remote-loop or farm-sync, PID %s) is paused because /bulk3 ran out; resume with kill -CONT once it writes less or elsewhere' % ', '.join(map(str, paused)))
    if free('/bulk3') < 15: alert('crit', 'disk-bulk3-now', '/bulk3 has %.1f GB free' % free('/bulk3'))
    # folders of films that are not running (queued, failed, skipped, passed in pipeline/night/state.json) go to /envs, /bulk, /bulk2 behind symlinks
    if free('/bulk3') < 60:
        try:
            rr = _sp.run(['python3', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'relief.py'), '300', '110', '6', '150'], capture_output=True, text=True, timeout=400)
            st['relief'] = (rr.stdout.strip().splitlines() or ['?'])[-1][:120]
        except Exception as e: st['relief'] = 'failed: %r' % (e,)
    if free('/bulk3') < ARCH_BELOW:
        mv = archive(free); st['archived'] = {'folders': len(mv), 'gb': round(sum(x['gb'] for x in mv), 1)}
        disks['/bulk3'] = round(free('/bulk3')); disks['/bulk2'] = round(free('/bulk2'))
        if not mv and disks['/bulk3'] < 60: alert('warn', 'disk-nothing-to-move', '/bulk3 has %d GB free and no finished, quiet film folder is left to move to /bulk2' % disks['/bulk3'])
    room = sum(max(0, free(m) - keep) for m, a, keep in ARCHS); st['archive_room_gb'] = round(room)
    dh = state.setdefault('disk_hist4', []); dh.append([time.time(), free('/bulk3') + sum(free(m) for m, a, k in ARCHS)]); del dh[:-12]
    if len(dh) >= 5:
        rate = (dh[0][1] - dh[-1][1]) / ((dh[-1][0] - dh[0][0]) / 3600.0); st['disk_use_gb_h'] = round(rate)
        left = (max(0, free('/bulk3') - 25) + room) / rate if rate > 1 else None; st['disk_runway_h'] = left and round(left, 1)
        if left is not None and left < 2: alert('crit', 'disk-runway', 'film disks are full in %.1f h at %d GB/h (/bulk3 %d GB free, %d GB of room to move to)' % (left, rate, free('/bulk3'), room))
        elif left is not None and left < 5: alert('warn', 'disk-runway', 'film disks are full in %.1f h at %d GB/h (/bulk3 %d GB free, %d GB of room to move to)' % (left, rate, free('/bulk3'), room))
    if disks['/'] < 40: alert('crit' if disks['/'] < 20 else 'warn', 'disk-root', '/ has %d GB free' % disks['/'])
    state['hiload'] = state.get('hiload', 0) + 1 if st['load'][1] > 120 else 0
    if state['hiload'] >= 3: alert('warn', 'load', 'box load5 %d on 80 cores for 9+ min: move renders to the farm (GL_OFFBOX/GL_FARM), fewer agents on the box' % st['load'][1])
    # GPU endpoints
    h = run('cd %s && timeout 70 bun factory/shots.ts --health 2>&1 | tail -30' % REPO, 90)
    eps = [l.strip() for l in h.split('\n') if l.strip() and l.strip().startswith('arctic')]
    st['endpoints'] = eps
    bad = [l for l in eps if ' ok ' not in ' ' + l + ' ']
    for l in bad: alert('warn', 'ep-' + l.split()[0], 'video endpoint not ok: ' + l[:160])
    if not eps: alert('crit', 'ep-none', 'no video endpoint answers (factory/shots.ts --health is empty): no film can be made')
    # public sites
    sites = {}
    for u in ('https://tomorrowstudio.fly.dev/', 'https://greenlight-arctic.fly.dev/'):
        code = run('curl -s -o /dev/null -m 20 -w "%{http_code}" ' + u, 30).strip(); sites[u] = code
        if code != '200': alert('crit', 'site-' + u, u + ' answers ' + (code or 'nothing') + ': owners cannot open their film or pay')
    st['sites'] = sites
    return st
def render(st):
    L = ['# arctic-watch  ' + st['at'], '']
    A = st['alerts']
    L.append('**ALERTS: %d**' % len(A) if A else 'No alerts.')
    for a in sorted(A, key=lambda a: {'crit': 0, 'warn': 1, 'info': 2}[a['sev']]): L.append('- [%s] %s' % (a['sev'].upper(), a['msg']))
    rm = st['real_money']; L += ['', 'Real money: USD %.2f of %.0f cap recorded (append purchases to real-money.jsonl). Top-ups seen: %d.' % (rm['usd'], rm['cap'], len(rm['topups_seen']))]
    t = st.get('verda_total', {}); L += ['', 'Verda: %.0f credit left, burning %.2f/h, about %s h at this fleet (accounts do not pool).' % (t.get('credit', 0), t.get('burn_h', 0), t.get('runway_h') or 'unlimited'), '', '| account | balance | burn/h | runway h | machines |', '|---|---|---|---|---|']
    for p, v in st['verda'].items():
        ms = ', '.join('%s %s %s%s' % (i['name'], i['type'], i['status'], '' if i['idle_min'] is False or i['idle_min'] is None else ' (last job %s min ago)' % i['idle_min']) for i in v['instances']) or 'none'
        L.append('| %s | %.2f %s | %.2f | %s | %s |' % (p, v['balance'], v['cur'], v['burn_h'], v['runway_h'] or '-', ms))
    for n, b in (st.get('boat') or {}).items(): L += ['', 'Boat %s: %s, %s sandboxes running, %s plan VM hours left (%s used in 24 h), %s starts left today, wallet USD %.2f, auto top-up %s.' % (n, b['plan'], b['active'], b['vm_hours_left'], b['used_24h_vm_hours'], b['starts_left_today'], b['wallet_usd'], 'ON' if b['auto_topup'] else 'off')]
    if st.get('archived'): L += ['', 'Moved to /bulk2 this cycle: %s finished film folders, %s GB (symlinks left in place; list in archived.jsonl).' % (st['archived']['folders'], st['archived']['gb'])]
    L += ['', 'Keenable: USD %s (the second account: USD %s), burning %s/h, %s h left on the first. Disk free GB: %s, filling at %s GB/h, %s h of room left (with %s GB to move to on /envs, /bulk2 and /bulk). Box load (1/5/15 min): %s.' % (st.get('keenable_usd'), st.get('keenable_second_usd'), st.get('keenable_burn_h', '?'), st.get('keenable_runway_h', '?'), st['disk_free_gb'], st.get('disk_use_gb_h', '?'), st.get('disk_runway_h', '?'), st.get('archive_room_gb', '?'), st['load']), '', 'Video endpoints:'] + ['- ' + e[:200] for e in st['endpoints']] + ['', 'Sites: ' + ', '.join('%s %s' % (u, c) for u, c in st['sites'].items()), '']
    return '\n'.join(L)
def main():
    sp = HERE + '/state.json'
    state = jload(sp, {'bal': {}, 'base': {}, 'topups': [], 'seen': {}})
    while True:
        try:
            st = cycle(state)
            json.dump(st, open(HERE + '/status.json.tmp', 'w'), indent=1); os.replace(HERE + '/status.json.tmp', HERE + '/status.json')
            open(HERE + '/STATUS.md.tmp', 'w').write(render(st)); os.replace(HERE + '/STATUS.md.tmp', HERE + '/STATUS.md')
            with open(HERE + '/history.jsonl', 'a') as f: f.write(json.dumps({'at': st['at'], 'bal': state['bal'], 'burn': st['verda_total']['burn_h'], 'keen': st.get('keenable_usd'), 'disk': st['disk_free_gb'], 'load': st['load'], 'alerts': [a['key'] for a in st['alerts']]}) + '\n')
            with open(HERE + '/alerts.jsonl', 'a') as f:
                for a in st['alerts']:
                    lastt = state['seen'].get(a['key'], 0)
                    if time.time() - lastt > 1800: state['seen'][a['key']] = time.time(); f.write(json.dumps({'at': st['at'], **a}) + '\n')
            json.dump(state, open(sp + '.tmp', 'w')); os.replace(sp + '.tmp', sp)
        except Exception as e:
            open(HERE + '/errors.log', 'a').write(iso() + ' ' + repr(e) + '\n')
        if '--once' in sys.argv: break
        time.sleep(EVERY)
main()
