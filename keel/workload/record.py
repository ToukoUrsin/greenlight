#!/usr/bin/env python3
"""Record real Claude Code sessions fixing workload mutants, and convert them to keel traces.

  python3 workload/record.py run  --mutants m001,m002 | --all  [--jobs 4] [--model haiku] [--follow] [--target 100]
  (claims raw/<session>/claimed atomically: several runners, also on other machines sharing this dir, never duplicate;
   delete a stale 'claimed' file without 'done' to retry a session)
  python3 workload/record.py convert <session>         # (re)build traces/<session>.jsonl from raw/
Resumable: a mutant that already has raw/<session>/done is skipped. Session id = s + mutant number (m017 -> s017).

Each session: workspace = base checkout (no .git, node_modules hard-linked) + the mutant content,
claude -p headless on the Claude gateway (hsec CLAUDE_GATEWAY_KEY via claude-gateway),
fresh CLAUDE_CONFIG_DIR (no user hooks/memories), CI=true (vitest runs once instead of watching).
Tool calls run for real in the workspace on this box. Raw: workload/raw/<session>/{stream.jsonl,transcript.jsonl,result.json,verify.json}
"""
import argparse, glob, hashlib, json, os, re, shutil, subprocess, sys, time, threading
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from normalize import normalize, tool_for_cmd  # noqa: E402

BASE = os.environ.get("WL_BASE", "/bulk2/runs/arctichack/wl/base")
WSROOT = os.environ.get("WL_WS", "/bulk2/runs/arctichack/wl/ws")
CCROOT = os.environ.get("WL_CC", "/bulk2/runs/arctichack/wl/claude-config")
# wave 2: WL_ISOLATE=1 runs the agent as unix user "agent" in /work/ws/<random>/excalidraw; it cannot read
# /home/user (pristine base, mutants, raw data of other sessions) and cannot list /work/ws (see prep-isolate.sh)
ISOLATE = os.environ.get("WL_ISOLATE") == "1"
PREFIX = os.environ.get("WL_PREFIX", "s")  # session id = PREFIX + mutant number (wave 2: "w")
if ISOLATE:
    WSROOT, CCROOT = "/work/ws", "/work/cc"
WS_RE = r"(/bulk2/runs/arctichack/wl/ws|/home/user/ws)/s\d+(-[0-9a-f]{8}/excalidraw)?|/work/ws/[0-9a-f]{12}/excalidraw"
BASE_SHA = "548eff0c3dedbee7a1839f66940098e65d9446a2"
PROMPT = "The test suite is failing. Find the bug and fix it. Run the type check, lint and the relevant tests before you finish."
NM_DIRS = None


def sha(b):
    return hashlib.sha256(b).hexdigest()


def put_blob(b):
    if isinstance(b, str):
        b = b.encode()
    h = sha(b)
    p = f"{HERE}/blobs/{h}"
    if not os.path.exists(p):
        os.makedirs(f"{HERE}/blobs", exist_ok=True)
        open(p + ".tmp", "wb").write(b)
        os.replace(p + ".tmp", p)
    return h


def node_modules_dirs():
    out = []
    for d in ["node_modules"] + glob.glob("*/node_modules", root_dir=BASE) + glob.glob("*/*/node_modules", root_dir=BASE):
        if os.path.isdir(f"{BASE}/{d}") and not d.startswith("node_modules/"):
            out.append(d)
    return out


def make_ws(mid, sid):
    # each session alone in its own parent dir, repo dir named like a normal checkout (less to stumble on)
    ws = f"{WSROOT}/{sid}-{hashlib.sha1((sid + str(time.time())).encode()).hexdigest()[:8]}/excalidraw" if os.environ.get("WL_NESTED", "1") == "1" else f"{WSROOT}/{sid}"
    if ISOLATE:  # no session id in the path
        ws = f"{WSROOT}/{os.urandom(6).hex()}/excalidraw"
    if os.path.exists(ws):
        shutil.rmtree(ws)
    os.makedirs(ws)
    open(f"{HERE}/raw/{sid}/ws.txt", "w").write(ws + "\n") if os.path.isdir(f"{HERE}/raw/{sid}") else None
    subprocess.run(["rsync", "-a", "--exclude", "node_modules", "--exclude", ".git", f"{BASE}/", f"{ws}/"], check=True)
    for d in NM_DIRS:
        subprocess.run(["cp", "-al", f"{BASE}/{d}", f"{ws}/{d}"], check=True)
    subprocess.run(f"rm -rf {ws}/node_modules/.vite {ws}/node_modules/.vitest {ws}/node_modules/.cache", shell=True)
    # pnpm .bin shims embed the absolute path of the checkout they were installed in; point them at this
    # workspace (fresh inode, the hard-linked original stays untouched), else eslint loads plugins twice
    for d in NM_DIRS:
        for f in glob.glob(f"{ws}/{d}/.bin/*") + [f"{ws}/{d}/.modules.yaml", f"{ws}/{d}/.pnpm-workspace-state-v1.json"]:
            if os.path.isfile(f) and not os.path.islink(f):
                b = open(f, "rb").read()
                if BASE.encode() in b:
                    mode = os.stat(f).st_mode
                    os.remove(f)
                    open(f, "wb").write(b.replace(BASE.encode(), ws.encode()))
                    os.chmod(f, mode)
    delta = json.load(open(f"{HERE}/mutants/{mid}/delta.json"))
    for path, h in delta.items():
        p = f"{ws}/{path}"
        if h is None:
            os.remove(p)
        else:
            os.remove(p)  # break any link, write a fresh inode
            open(p, "wb").write(open(f"{HERE}/blobs/{h}", "rb").read())
    if ISOLATE:  # agent user may write everything except the hard-linked node_modules contents (shared with base)
        subprocess.run(f"chmod 777 {os.path.dirname(ws)} && find {ws} -path '*/node_modules/*' -prune -o -print0 | xargs -0 chmod a+rwX", shell=True, check=True)
    return ws


def run_session(mid, model, timeout_s):
    sid = PREFIX + mid[1:]
    raw = f"{HERE}/raw/{sid}"
    if os.path.exists(f"{raw}/done"):
        return sid, "skip"
    os.makedirs(raw, exist_ok=True)
    ws = make_ws(mid, sid)
    cc = f"{CCROOT}/{os.urandom(6).hex()}" if ISOLATE else f"{CCROOT}/{sid}"
    shutil.rmtree(cc, ignore_errors=True)
    os.makedirs(cc)
    env = dict(os.environ, CLAUDE_CONFIG_DIR=cc, CI="true", DISABLE_AUTOUPDATER="1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1")
    if os.environ.get("WL_POOL_URL"):  # inside a Boat sandbox: pool reached via boat forward --reverse to workload/poolfwd.js
        env.update(ANTHROPIC_BASE_URL=os.environ["WL_POOL_URL"], ANTHROPIC_API_KEY="relay-injects-key")
        pre = ["timeout", str(timeout_s)]
    else:
        pre = ["timeout", str(timeout_s), "hsec", "exec", "--only", "CLAUDE_GATEWAY_KEY", "--", "claude-gateway"]
    cmd = pre + [os.environ.get("WL_CLAUDE", "claude"), "-p", PROMPT, "--model", model, "--output-format", "stream-json", "--verbose",
           "--dangerously-skip-permissions", "--disallowedTools", "Task,Agent,WebFetch,WebSearch"]
    if ISOLATE:
        os.makedirs(f"{cc}/home")
        subprocess.run(["chmod", "-R", "777", cc], check=True)
        agent_env = [f"HOME={cc}/home", f"CLAUDE_CONFIG_DIR={cc}", "CI=true", "DISABLE_AUTOUPDATER=1", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1",
                     f"ANTHROPIC_BASE_URL={os.environ['WL_POOL_URL']}", "ANTHROPIC_API_KEY=relay-injects-key",
                     f"WL_SID={sid}", f"WL_WSDIR={ws}", "WL_FSCAP=/work/fscap", "PATH=/opt/node/bin:/usr/local/bin:/usr/bin:/bin", "LANG=C.UTF-8",
                     "XDG_DATA_HOME=/home/user/.local/share"]  # same pnpm store path as the install (else pnpm relinks node_modules)
        cmd = ["sudo", "-n", "-u", "agent", "env", "-i"] + agent_env + ["bash", "-c", 'umask 0; cd "$1" && shift && exec "$@"', "_", ws,
               "timeout", str(timeout_s), "claude-agent"] + cmd[cmd.index(os.environ.get("WL_CLAUDE", "claude")) + 1:]
    open(f"{raw}/host.txt", "w").write(os.uname().nodename + ("/isolated" if ISOLATE else "") + "\n")
    open(f"{raw}/ws.txt", "w").write(ws + "\n")
    t0 = time.time()
    with open(f"{raw}/stream.jsonl", "w") as so, open(f"{raw}/stderr.txt", "w") as se:
        p = subprocess.run(cmd, cwd=ws, env=env, stdout=so, stderr=se)
    wall = time.time() - t0
    open(f"{raw}/cc.txt", "w").write(cc + "\n")
    return finish(sid, mid, ws, cc, wall, p.returncode)


def finish(sid, mid, ws, cc, wall, exitcode, reuse=False):
    raw = f"{HERE}/raw/{sid}"
    if reuse and os.path.exists(f"{raw}/verify.json") and os.path.exists(f"{raw}/transcript.jsonl"):  # recovery after a crash past verify
        convert(sid, mid, "haiku", ws)
        open(f"{raw}/done", "w").write("1")
        shutil.rmtree(os.path.dirname(ws), ignore_errors=True)
        shutil.rmtree(cc, ignore_errors=True)
        return sid, json.load(open(f"{raw}/verify.json"))
    if ISOLATE:  # the agent user's files (transcript 0600, hook output, new files) become ours before we read them
        subprocess.run(f"sudo -n chown -R {os.getuid()}:{os.getgid()} {cc} {os.path.dirname(ws)} /work/fscap/{sid}.jsonl /work/fscap/{sid}.manifest.json /work/fscap/blobs", shell=True)
    if ISOLATE:  # hook output -> raw/<sid>/fscap.jsonl + blobs
        cap = f"/work/fscap/{sid}.jsonl"
        if os.path.exists(cap):
            shutil.copy(cap, f"{raw}/fscap.jsonl")
            for l in open(cap):
                for h in json.loads(l)["delta"].values():
                    if h and os.path.exists(f"/work/fscap/blobs/{h}"):
                        put_blob(open(f"/work/fscap/blobs/{h}", "rb").read())
    tr = glob.glob(f"{cc}/projects/*/*.jsonl")
    if tr:
        shutil.copy(max(tr, key=os.path.getsize), f"{raw}/transcript.jsonl")
    # verification: did the fix make the mutant's failing tests pass and keep tsc green?
    meta = json.load(open(f"{HERE}/mutants/{mid}/meta.json"))
    tfiles = sorted({t.split(" > ")[0] for t in meta["failing_tests"]})
    v = {}
    # undo snapshot rewrites (`vitest -u`) before judging: a fix must pass against the base commit's snapshots
    snap = subprocess.run(["rsync", "-ai", "--checksum", "--include=*/", "--include=*.snap", "--exclude=*", "--exclude=node_modules", f"{BASE}/packages/", f"{ws}/packages/"], capture_output=True, text=True).stdout
    v["snapshots_reverted"] = [l.split()[-1] for l in snap.splitlines() if l.startswith(">f")]
    for name, c in [("tests", "pnpm vitest run " + " ".join(tfiles)), ("typecheck", "pnpm test:typecheck")]:
        s = time.time()
        q = subprocess.run(c, shell=True, cwd=ws, capture_output=True, text=True, env=dict(os.environ, CI="true"), timeout=900)
        v[name] = {"exit": q.returncode, "s": round(time.time() - s, 1)}
    # final diff vs base for the record
    d = subprocess.run(["diff", "-ru", "-x", "node_modules", "-x", ".git", "-x", "*.tsbuildinfo", BASE, ws], capture_output=True, text=True)
    open(f"{raw}/final.diff", "w").write(d.stdout)
    restored = open(f"{ws}/{meta['file']}").read() == open(f"{BASE}/{meta['file']}").read()
    v.update(solved=v["tests"]["exit"] == 0 and v["typecheck"]["exit"] == 0, restored_original=restored, exit=exitcode, wall_s=round(wall, 1) if wall else None)
    json.dump(v, open(f"{raw}/verify.json", "w"), indent=1)
    convert(sid, mid, "haiku", ws)  # model is read from the transcript
    open(f"{raw}/done", "w").write("1")
    shutil.rmtree(ws if not ws.endswith("/excalidraw") else os.path.dirname(ws), ignore_errors=True)
    if ISOLATE:
        shutil.rmtree(cc, ignore_errors=True)
    return sid, v


def ts(e):
    from datetime import datetime
    return datetime.fromisoformat(e["timestamp"].replace("Z", "+00:00")).timestamp()


def rel(path, ws):
    if ws and path.startswith(ws):
        path = os.path.relpath(path, ws)
    path = re.sub(r"^(" + WS_RE + r")/?", "", path)
    return path or "."


def convert(sid, mid, model, ws=None):
    raw = f"{HERE}/raw/{sid}"
    ents = [json.loads(l) for l in open(f"{raw}/transcript.jsonl") if l.strip()]
    ents = [e for e in ents if e.get("type") in ("user", "assistant") and "timestamp" in e and not e.get("isSidechain")]
    if ws is None and os.path.exists(f"{raw}/ws.txt"):
        ws = open(f"{raw}/ws.txt").read().strip()
    if ws is None:
        ws = next((e.get("cwd") for e in ents if e.get("cwd")), None)
    # virtual FS for writes: start from base + mutant
    files = {}
    def cur(path):
        if path not in files:
            p = f"{BASE}/{path}"
            delta = json.load(open(f"{HERE}/mutants/{mid}/delta.json"))
            if path in delta:
                files[path] = open(f"{HERE}/blobs/{delta[path]}").read()
            else:
                files[path] = open(p).read() if os.path.exists(p) else ""
        return files[path]
    # shell-side file changes captured by the fscap.py hook (sed -i, rm, vitest -u, ...), keyed by tool_use_id
    fs = {}
    for cand in (f"{raw}/fscap.jsonl", f"{os.path.dirname(WSROOT)}/fscap/{sid}.jsonl"):
        if os.path.exists(cand):
            capdir = os.path.dirname(cand)
            for l in open(cand):
                c = json.loads(l)
                for pth, h in c["delta"].items():
                    if h and not os.path.exists(f"{HERE}/blobs/{h}") and os.path.exists(f"{capdir}/blobs/{h}"):
                        put_blob(open(f"{capdir}/blobs/{h}", "rb").read())
                fs[c.get("tool_use_id")] = c["delta"]
            break
    uses = {}
    model = next((e["message"].get("model") for e in ents if e["type"] == "assistant" and e.get("message", {}).get("model") not in (None, "<synthetic>")), model)
    out = [{"kind": "meta", "session": sid, "mutant": mid, "base": BASE_SHA, "model": model, "prompt": PROMPT, "env": {"CI": "true"}, "fs_capture": bool(fs)}]
    last_t = t_start = ts(ents[0]) if ents else 0
    for e in ents:
        msg = e.get("message", {})
        content = msg.get("content")
        if e["type"] == "assistant" and isinstance(content, list):
            for b in content:
                if b.get("type") == "tool_use":
                    gap = ts(e) - last_t
                    if gap > 0.001:
                        out.append({"kind": "think", "ms": int(gap * 1000)})
                    last_t = ts(e)
                    uses[b["id"]] = (b, ts(e))
                elif b.get("type") == "text":
                    pass
        elif e["type"] == "user" and isinstance(content, list):
            for b in content:
                if b.get("type") != "tool_result" or b.get("tool_use_id") not in uses:
                    continue
                u, t_use = uses.pop(b["tool_use_id"])
                ms = int((ts(e) - t_use) * 1000)
                at = int((t_use - t_start) * 1000)  # start offset in the session; calls issued together overlap
                last_t = ts(e)
                tur = e.get("toolUseResult") if isinstance(e.get("toolUseResult"), dict) else {}
                name, inp = u["name"], u.get("input", {})
                text = b.get("content")
                if isinstance(text, list):
                    text = "\n".join(x.get("text", "") for x in text if isinstance(x, dict))
                text = text or ""
                if name == "Bash":
                    exit_ = 0
                    m = re.match(r"Exit code (\d+)", text)
                    if b.get("is_error") and m:
                        exit_ = int(m.group(1))
                    elif b.get("is_error"):
                        exit_ = -1
                    body = (tur.get("stdout", "") + (("\n" + tur["stderr"]) if tur.get("stderr") else "")) if tur else text
                    if not tur and m:
                        body = text[m.end():].lstrip("\n")
                    cmd_raw = inp.get("command", "")
                    # workspace path -> "." so the command replays in any checkout (cwd of the trace is the repo root)
                    cmd = re.sub(WS_RE, ".", cmd_raw.replace(ws, ".") if ws else cmd_raw)
                    tool = tool_for_cmd(cmd)
                    rec = {"kind": "exec", "cmd": cmd, "cwd": ".", "ms": ms, "at": at, "exit": exit_, "tool": tool,
                           "out_sha": put_blob(normalize(tool, body)), "raw_sha": put_blob(body)}
                    if cmd != cmd_raw:
                        rec["cmd_raw"] = cmd_raw
                    if fs:
                        rec["fs"] = fs.get(u["id"], {})  # files this command created/changed (sha) or deleted (null)
                    if inp.get("run_in_background"):
                        rec["background"] = True
                    if tur.get("interrupted"):
                        rec["interrupted"] = True
                    out.append(rec)
                elif name in ("Edit", "MultiEdit", "Write"):
                    path = rel(inp.get("file_path", ""), ws)
                    if b.get("is_error"):
                        out.append({"kind": "write", "path": path, "ms": ms, "at": at, "failed": True, "tool": name})
                        continue
                    if name == "Write":
                        new = inp.get("content", "")
                    else:
                        new = cur(path)
                        edits = inp.get("edits") or [inp]
                        for ed in edits:
                            if ed.get("replace_all"):
                                new = new.replace(ed["old_string"], ed["new_string"])
                            else:
                                new = new.replace(ed["old_string"], ed["new_string"], 1)
                    files[path] = new
                    out.append({"kind": "write", "path": path, "sha": put_blob(new), "ms": ms, "at": at, "tool": name})
                elif name == "Read":
                    out.append({"kind": "read", "path": rel(inp.get("file_path", ""), ws), "ms": ms, "at": at})
                elif name in ("Grep", "Glob", "LS"):
                    out.append({"kind": "read", "tool": name, "pattern": inp.get("pattern", ""), "path": rel(inp.get("path", "") or ".", ws), "ms": ms, "at": at})
                else:
                    out.append({"kind": "other", "tool": name, "ms": ms, "at": at})
    if ents:
        out.append({"kind": "end", "at": int((ts(ents[-1]) - t_start) * 1000)})
    os.makedirs(f"{HERE}/traces", exist_ok=True)
    with open(f"{HERE}/traces/{sid}.jsonl", "w") as f:
        for r in out:
            f.write(json.dumps(r) + "\n")
    return out


def reverify(sid):
    """Replay check: base + mutant + the trace's own writes only (no command side effects such as
    snapshot rewrites) -> do the mutant's failing tests pass and does tsc pass? -> raw/<sid>/replay_verify.json"""
    recs = [json.loads(l) for l in open(f"{HERE}/traces/{sid}.jsonl")]
    mid = recs[0]["mutant"]
    ws = make_ws(mid, sid + "v")
    final = {}
    for r in recs:
        if r["kind"] == "write" and r.get("sha"):
            final[r["path"]] = r["sha"]
        if r["kind"] == "exec" and r.get("fs"):  # shell-side changes (fscap hook): sed -i, rm, ...
            final.update(r["fs"])
    for path, h in final.items():
        p = f"{ws}/{path}"
        if os.path.exists(p):
            os.remove(p)
        if h is None:
            continue
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, "wb").write(open(f"{HERE}/blobs/{h}", "rb").read())
    meta = json.load(open(f"{HERE}/mutants/{mid}/meta.json"))
    tfiles = sorted({t.split(" > ")[0] for t in meta["failing_tests"]})
    v = {"files_written": sorted(final)}
    for name, c in [("tests", "pnpm vitest run " + " ".join(tfiles)), ("typecheck", "pnpm test:typecheck")]:
        s = time.time()
        q = subprocess.run(c, shell=True, cwd=ws, capture_output=True, text=True, env=dict(os.environ, CI="true"), timeout=900)
        v[name] = {"exit": q.returncode, "s": round(time.time() - s, 1)}
    v["solved"] = v["tests"]["exit"] == 0 and v["typecheck"]["exit"] == 0
    v["mutated_file_restored"] = open(f"{ws}/{meta['file']}").read() == open(f"{BASE}/{meta['file']}").read()
    json.dump(v, open(f"{HERE}/raw/{sid}/replay_verify.json", "w"), indent=1)
    shutil.rmtree(ws, ignore_errors=True)
    return v


def main():
    global NM_DIRS
    ap = argparse.ArgumentParser()
    ap.add_argument("action", choices=["run", "convert", "reverify", "finish"])
    ap.add_argument("session", nargs="?")
    ap.add_argument("--mutants", default="")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--model", default="haiku")
    ap.add_argument("--timeout", type=int, default=1500)
    ap.add_argument("--target", type=int, default=100, help="stop when this many sessions are done")
    ap.add_argument("--follow", action="store_true", help="keep polling for newly published mutants")
    ap.add_argument("--order", default="spread")
    ap.add_argument("--shard", default="", help="k/n: only mutants whose number %% n == k (split work between machines)")
    a = ap.parse_args()
    if a.action == "reverify":
        NM_DIRS = node_modules_dirs()
        sids = [a.session] if a.session else sorted(os.path.basename(p)[:-6] for p in glob.glob(f"{HERE}/traces/s*.jsonl"))
        for sid in sids:
            if os.path.exists(f"{HERE}/raw/{sid}/replay_verify.json"):
                continue
            print(sid, json.dumps(reverify(sid)), flush=True)
        return
    if a.action == "finish":  # post-process sessions that ended but have no done marker (runner crashed after the agent ran)
        NM_DIRS = node_modules_dirs()
        sids = [a.session] if a.session else sorted(os.path.basename(os.path.dirname(p)) for p in glob.glob(f"{HERE}/raw/{PREFIX}*/stream.jsonl"))
        def one(sid):
            raw = f"{HERE}/raw/{sid}"
            if os.path.exists(f"{raw}/done") or not os.path.exists(f"{raw}/ws.txt") or os.path.exists(f"{raw}/cc.txt") or os.path.exists(f"{raw}/finishing"):
                return  # cc.txt: a current runner finishes it inline
            open(f"{raw}/finishing", "w").write("1")
            try:
                one_(sid)
            except Exception as e:
                print(sid, "ERROR", repr(e), flush=True)
            finally:
                os.remove(f"{raw}/finishing")

        def one_(sid):
            raw = f"{HERE}/raw/{sid}"
            lines = [l for l in open(f"{raw}/stream.jsonl") if l.strip()]
            try:
                last = json.loads(lines[-1]) if lines else {}
            except ValueError:
                last = {}
            if last.get("type") != "result":
                return  # still running (or killed mid-way: leave it)
            sess = json.loads(lines[0]).get("session_id")
            ws = open(f"{raw}/ws.txt").read().strip()
            cc = open(f"{raw}/cc.txt").read().strip() if os.path.exists(f"{raw}/cc.txt") else None
            if cc is None:
                hit = subprocess.run(f"sudo -n find /work/cc -mindepth 4 -maxdepth 4 -name {sess}.jsonl", shell=True, capture_output=True, text=True).stdout.split()
                if not hit:
                    print(sid, "no transcript"); return
                cc = hit[0].split("/projects/")[0]
            if not os.path.isdir(ws):
                print(sid, "workspace gone"); return
            print(sid, json.dumps(finish(sid, "m" + sid[1:], ws, cc, last.get("duration_ms", 0) / 1000, 0 if not last.get("is_error") else 1, reuse=True)[1]), flush=True)
        import concurrent.futures
        with concurrent.futures.ThreadPoolExecutor(4) as tp:
            list(tp.map(one, sids))
        return
    if a.action == "convert":
        sid = a.session
        convert(sid, "m" + sid[1:], a.model)  # model is read from the transcript
        return
    NM_DIRS = node_modules_dirs()
    lock = threading.Lock()

    def claim():
        # next unclaimed mutant; the claim file makes several runners safe (one session per mutant)
        with lock:
            mids = sorted(os.path.basename(p) for p in glob.glob(f"{HERE}/mutants/m*")) if a.all else [m for m in a.mutants.split(",") if m]
            if a.order == "spread" and a.all:  # alternate main miner / second miner ids so packages mix
                mids.sort(key=lambda m: (int(m[1:]) % 500, m))
            for m in mids:
                if a.shard:
                    k, n = map(int, a.shard.split("/"))
                    if int(m[1:]) % n != k:
                        continue
                d = f"{HERE}/raw/{PREFIX}{m[1:]}"
                os.makedirs(d, exist_ok=True)
                try:
                    os.close(os.open(f"{d}/claimed", os.O_CREAT | os.O_EXCL | os.O_WRONLY))
                    return m
                except FileExistsError:
                    continue
            return None

    def done_count():
        return len(glob.glob(f"{HERE}/raw/{PREFIX}*/done"))

    def worker(k):
        while done_count() < a.target:
            m = claim()
            if m is None:
                if not a.follow:
                    return
                time.sleep(30)
                continue
            try:
                sid, v = run_session(m, a.model, a.timeout)
                print(sid, json.dumps(v), flush=True)
            except Exception as e:
                print(m, "ERROR", repr(e), flush=True)

    print(f"recording with {a.jobs} at once, target {a.target} done sessions", flush=True)
    ts = [threading.Thread(target=worker, args=(k,)) for k in range(a.jobs)]
    [t.start() for t in ts]
    [t.join() for t in ts]


if __name__ == "__main__":
    main()
