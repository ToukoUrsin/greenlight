#!/usr/bin/env python3
"""Claude Code hook: capture what each Bash call changed in the session workspace (sed -i, rm, vitest -u, ...),
which the transcript alone cannot show. Installed as SessionStart + PostToolUse hooks (managed settings on the
recorder sandboxes, CLAUDE_CONFIG_DIR/settings.json locally).
  SessionStart            -> manifest of the workspace (path -> size, mtime_ns), node_modules/.git excluded
  PostToolUse Edit/Write  -> refresh manifest (those changes are already in the trace as writes)
  PostToolUse Bash        -> diff against manifest, store changed contents as blobs, append
                             {"tool_use_id","command","seq","delta":{path: sha256|null}} to <root>/fscap/<sid>.jsonl
<root> is the directory that holds ws/. Never fails the tool call (exit 0 always)."""
import hashlib, json, os, re, sys


def walk(ws):
    out = {}
    for dp, dns, fns in os.walk(ws):
        dns[:] = [d for d in dns if d not in ("node_modules", ".git")]
        for f in fns:
            p = os.path.join(dp, f)
            try:
                st = os.lstat(p)
            except OSError:
                continue
            out[os.path.relpath(p, ws)] = [st.st_size, st.st_mtime_ns]
    return out


def main():
    ev = json.load(sys.stdin)
    cwd = ev.get("cwd") or os.getcwd()
    if os.environ.get("WL_SID"):  # wave 2: the runner tells the hook where things are
        sid, ws, cap = os.environ["WL_SID"], os.environ["WL_WSDIR"], os.environ["WL_FSCAP"]
    else:
        m = re.match(r"^(.*)/ws/(s\d+)(-[0-9a-f]{8}/excalidraw)?", cwd)
        if not m:
            return
        root, sid = m.group(1), m.group(2)
        ws = m.group(0)
        cap = f"{root}/fscap"
    os.makedirs(f"{cap}/blobs", exist_ok=True)
    man_p = f"{cap}/{sid}.manifest.json"
    name = ev.get("hook_event_name")
    if name == "SessionStart" or not os.path.exists(man_p):
        json.dump(walk(ws), open(man_p, "w"))
        if name == "SessionStart":
            return
    tool = ev.get("tool_name")
    old = json.load(open(man_p))
    new = walk(ws)
    if tool == "Bash":
        delta = {}
        for p, v in new.items():
            if old.get(p) != v:
                try:
                    b = open(os.path.join(ws, p), "rb").read()
                except OSError:
                    continue
                h = hashlib.sha256(b).hexdigest()
                if not os.path.exists(f"{cap}/blobs/{h}"):
                    open(f"{cap}/blobs/{h}", "wb").write(b)
                delta[p] = h
        for p in old:
            if p not in new:
                delta[p] = None
        seq_p = f"{cap}/{sid}.jsonl"
        seq = sum(1 for _ in open(seq_p)) if os.path.exists(seq_p) else 0
        with open(seq_p, "a") as f:
            f.write(json.dumps({"tool_use_id": ev.get("tool_use_id"), "command": (ev.get("tool_input") or {}).get("command", ""), "seq": seq, "delta": delta}) + "\n")
    json.dump(new, open(man_p, "w"))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # never break the agent's tool call
        sys.stderr.write(f"fscap: {e}\n")
    sys.exit(0)
