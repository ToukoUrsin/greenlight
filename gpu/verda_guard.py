#!/usr/bin/env python3
"""Verda idle guard: deletes GPU machines that have done nothing for a while, and warns when the hourly burn is too high.

One run = one look at every account; run it every 5 minutes (systemd timer, cron or a loop). It keeps its memory of
when each machine went idle in a state file, so a machine is only deleted after it has been idle for the whole window.

    python3 -I gpu/verda_guard.py --env kalju=~/.config/verda/kalju.env                      # dry run: report only
    python3 -I gpu/verda_guard.py --env kalju=~/.config/verda/kalju.env --apply              # really delete idle machines
    # on the box, the four team accounts through hsec (keys never on the command line):
    hsec exec --only VERDA_CLIENT_ID,VERDA_CLIENT_SECRET,VERDA2_CLIENT_ID,VERDA2_CLIENT_SECRET,VERDA3_CLIENT_ID,VERDA3_CLIENT_SECRET,VERDA4_CLIENT_ID,VERDA4_CLIENT_SECRET -- \
      python3 -I gpu/verda_guard.py --hsec verda1=VERDA --hsec verda2=VERDA2 --hsec verda3=VERDA3 --hsec marc=VERDA4 \
        --ssh-key ~/.ssh/verda_render_20260922 --apply

What counts as busy (any one is enough to keep a machine):
  - an LTX/Wan server on ports 8000-8003 (GET /v1/health) says busy or has a queue;
  - with --ssh-key: any GPU above --gpu-busy percent utilisation in nvidia-smi (catches training, Blender, ComfyUI, Chrome).
What counts as idle: every signal that answered says idle. A machine with no signal at all (no health server answering and no
ssh) is "unknown": never deleted, but reported, and warned about once it has run longer than --unknown-warn-h hours.
Never touched: machines younger than --min-age-min (still installing), machines whose hostname matches --keep, and
anything not in status "running". Delete = Verda's delete action (the machine and its OS disk are gone for good).
"""
import argparse, json, os, re, subprocess, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

API = 'https://api.verda.com/v1'
PORTS = (8000, 8001, 8002, 8003)


def now():
    return time.time()


def iso(t=None):
    return datetime.fromtimestamp(t or now(), timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def http(method, url, body=None, token=None, timeout=30):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header('content-type', 'application/json')
    if token:
        req.add_header('authorization', 'Bearer ' + token)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read().decode()
            return r.status, (json.loads(raw) if raw.strip() else None)
    except urllib.error.HTTPError as e:
        raw = e.read().decode(errors='replace')
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, raw[:300]
    except Exception as e:
        return 0, str(e)[:300]


def read_env_file(path):
    env = {}
    for line in open(os.path.expanduser(path)):
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            k, v = line.split('=', 1)
            env[k.strip()] = v.strip().strip('"').strip("'")
    return env['VERDA_CLIENT_ID'], env['VERDA_CLIENT_SECRET']


class Account:
    def __init__(self, label, cid, secret):
        self.label, self.cid, self.secret, self.tok = label, cid, secret, None

    def token(self):
        if not self.tok:
            st, j = http('POST', API + '/oauth2/token', {'grant_type': 'client_credentials', 'client_id': self.cid, 'client_secret': self.secret})
            if st != 200 or not isinstance(j, dict) or 'access_token' not in j:
                raise RuntimeError(f'{self.label}: token failed (HTTP {st})')
            self.tok = j['access_token']
        return self.tok

    def get(self, path):
        st, j = http('GET', API + path, token=self.token())
        if st != 200:
            raise RuntimeError(f'{self.label}: GET {path} answered {st}: {j}')
        return j

    def delete(self, iid):
        return http('PUT', API + '/instances', {'action': 'delete', 'id': [iid]}, token=self.token(), timeout=60)


def health(ip):
    """Ask every port for /v1/health. Returns list of {port, name, busy, queue}."""
    out = []
    for p in PORTS:
        st, j = http('GET', f'http://{ip}:{p}/v1/health', timeout=4)
        if st == 200 and isinstance(j, dict):
            q = (j.get('queue') or 0) + (j.get('queue_high') or 0)
            out.append({'port': p, 'name': j.get('name'), 'busy': bool(j.get('busy')), 'queue': q})
    return out


def gpu_util(ip, key, samples=3):
    """Max GPU utilisation over a few nvidia-smi samples, or None when ssh does not work."""
    cmd = ['ssh', '-i', os.path.expanduser(key), '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=8',
           f'root@{ip}', f'for i in $(seq {samples}); do nvidia-smi --query-gpu=utilization.gpu --format=csv,noheader,nounits; sleep 1; done']
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=40)
        vals = [int(x) for x in re.findall(r'^\s*(\d+)\s*$', r.stdout, re.M)]
        return max(vals) if r.returncode == 0 and vals else None
    except Exception:
        return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--env', action='append', default=[], metavar='LABEL=FILE', help='account from an env file with VERDA_CLIENT_ID / VERDA_CLIENT_SECRET')
    ap.add_argument('--hsec', action='append', default=[], metavar='LABEL=PREFIX', help='account from env vars PREFIX_CLIENT_ID / PREFIX_CLIENT_SECRET')
    ap.add_argument('--apply', action='store_true', help='really delete (default: dry run)')
    ap.add_argument('--idle-min', type=float, default=20, help='minutes a machine must stay idle before it is deleted (default 20)')
    ap.add_argument('--min-age-min', type=float, default=30, help='never touch a machine younger than this (default 30: weights and setup)')
    ap.add_argument('--keep', default=os.environ.get('VERDA_GUARD_KEEP', r'^arctic-(cycles|3d)\b'), help='hostname regex never deleted')
    ap.add_argument('--ssh-key', default=None, help='ssh key for root@IP to read nvidia-smi (makes training/Blender/Chrome machines judgeable)')
    ap.add_argument('--gpu-busy', type=int, default=10, help='GPU utilisation percent that counts as busy (default 10)')
    ap.add_argument('--max-burn', type=float, default=60, help='warn when all accounts together cost more than this USD per hour (default 60)')
    ap.add_argument('--unknown-warn-h', type=float, default=2, help='warn about machines with no signal after this many hours (default 2)')
    ap.add_argument('--state', default='~/.local/state/verda-guard', help='folder for state.json, guard.jsonl and STATUS.txt')
    a = ap.parse_args()

    accounts = []
    for spec in a.env:
        label, path = spec.split('=', 1)
        accounts.append(Account(label, *read_env_file(path)))
    for spec in a.hsec:
        label, prefix = spec.split('=', 1)
        cid, sec = os.environ.get(prefix + '_CLIENT_ID'), os.environ.get(prefix + '_CLIENT_SECRET')
        if not cid or not sec:
            print(f'{label}: {prefix}_CLIENT_ID / _SECRET not in the environment, skipped', file=sys.stderr)
            continue
        accounts.append(Account(label, cid, sec))
    if not accounts:
        sys.exit('no accounts: give --env LABEL=FILE or --hsec LABEL=PREFIX')

    sd = os.path.expanduser(a.state)
    os.makedirs(sd, exist_ok=True)
    state_p = os.path.join(sd, 'state.json')
    try:
        state = json.load(open(state_p))
    except Exception:
        state = {}
    log_p = os.path.join(sd, 'guard.jsonl')
    keep = re.compile(a.keep) if a.keep else None
    t = now()
    lines, events, seen = [], [], set()
    total_burn = 0.0

    def event(**e):
        e = {'at': iso(t), **e}
        events.append(e)
        with open(log_p, 'a') as f:
            f.write(json.dumps(e) + '\n')

    for acc in accounts:
        try:
            bal = acc.get('/balance')
            insts = acc.get('/instances')
        except Exception as e:
            lines.append(f'[{acc.label}] ERROR {e}')
            event(kind='error', account=acc.label, error=str(e)[:300])
            continue
        running = [i for i in insts if i.get('status') == 'running']
        burn = sum(float(i.get('price_per_hour') or 0) for i in running)
        total_burn += burn
        amount = float((bal or {}).get('amount') or 0)
        runway = f'{amount / burn:.1f} h' if burn > 0 else 'no burn'
        lines.append(f'[{acc.label}] balance {amount:.2f} {(bal or {}).get("currency", "")}, {len(running)} running of {len(insts)}, burn {burn:.2f}/h, runway {runway}')

        def judge(i):
            ip = i.get('ip')
            hs = health(ip) if ip else []
            util = gpu_util(ip, a.ssh_key) if (ip and a.ssh_key) else None
            return i, hs, util

        with ThreadPoolExecutor(8) as ex:
            judged = list(ex.map(judge, running))
        for i, hs, util in judged:
            iid, host = i.get('id'), i.get('hostname') or '?'
            seen.add(iid)
            age_min = (t - datetime.fromisoformat(i['created_at'].replace('Z', '+00:00')).timestamp()) / 60 if i.get('created_at') else 1e9
            busy_h = any(h['busy'] or h['queue'] > 0 for h in hs)
            busy_g = util is not None and util >= a.gpu_busy
            signals = bool(hs) or util is not None
            desc = f'{host} {i.get("instance_type")} {"spot" if i.get("is_spot") else "on-demand"} {float(i.get("price_per_hour") or 0):.2f}/h age {age_min:.0f} min'
            sig = ', '.join([f'{h["name"]}:{"busy" if h["busy"] else "free"} q{h["queue"]}' for h in hs] + ([f'gpu {util}%'] if util is not None else []))
            st = state.setdefault(iid, {'host': host, 'account': acc.label})
            if busy_h or busy_g:
                st.pop('idle_since', None)
                lines.append(f'    BUSY     {desc} | {sig}')
                continue
            if not signals:
                st.pop('idle_since', None)
                lines.append(f'    UNKNOWN  {desc} | no health server answers' + ('' if a.ssh_key else ', no ssh key given'))
                if age_min / 60 >= a.unknown_warn_h and st.get('warned_unknown', 0) < t - 3600:
                    st['warned_unknown'] = t
                    event(kind='warn_unknown', account=acc.label, id=iid, host=host, usd_h=i.get('price_per_hour'), age_min=round(age_min))
                continue
            st.setdefault('idle_since', t)
            idle_min = (t - st['idle_since']) / 60
            if keep and keep.search(host):
                lines.append(f'    IDLE     {desc} | {sig} | idle {idle_min:.0f} min, kept (--keep)')
                continue
            if age_min < a.min_age_min:
                lines.append(f'    IDLE     {desc} | {sig} | idle {idle_min:.0f} min, too young to touch')
                continue
            if idle_min < a.idle_min:
                lines.append(f'    IDLE     {desc} | {sig} | idle {idle_min:.0f} of {a.idle_min:.0f} min')
                continue
            if not a.apply:
                lines.append(f'    WOULD DELETE {desc} | idle {idle_min:.0f} min (dry run)')
                event(kind='would_delete', account=acc.label, id=iid, host=host, usd_h=i.get('price_per_hour'), idle_min=round(idle_min))
                continue
            code, body = acc.delete(iid)
            ok = code in (200, 202, 204)
            lines.append(f'    {"DELETED" if ok else "DELETE FAILED"} {desc} | idle {idle_min:.0f} min | HTTP {code}')
            event(kind='deleted' if ok else 'delete_failed', account=acc.label, id=iid, host=host, usd_h=i.get('price_per_hour'), idle_min=round(idle_min), http=code, body=str(body)[:200])
            if ok:
                state.pop(iid, None)

    for iid in [k for k in state if k not in seen]:
        state.pop(iid, None)
    if total_burn > a.max_burn:
        event(kind='warn_burn', usd_h=round(total_burn, 2), cap=a.max_burn)
    head = f'verda-guard {local_time()} {"APPLY" if a.apply else "DRY RUN"}: total burn {total_burn:.2f}/h' + (f'  ** OVER {a.max_burn:.0f}/h **' if total_burn > a.max_burn else '')
    text = '\n'.join([head] + lines) + '\n'
    json.dump(state, open(state_p + '.tmp', 'w'))
    os.replace(state_p + '.tmp', state_p)
    open(os.path.join(sd, 'STATUS.txt'), 'w').write(text)
    print(text, end='')


def local_time():
    return datetime.now().astimezone().strftime('%Y-%m-%d %H:%M %Z')


if __name__ == '__main__':
    main()
