#!/usr/bin/env python3
"""Claude Code PreToolUse hook = keel-shell. Bash: the command is replaced (updatedInput) by live/keel-run, which runs it on
KEEL_URL and mirrors file changes both ways. Read of a path outside the checkout (/tmp/out.log written by a remote command):
the file is pulled into a per-session mirror and the Read is pointed there. Everything else is untouched and local.
Needs env LIVE_SESSION, LIVE_WS, LIVE_STATE, KEEL_URL (set by live/race.py). Never blocks a call."""
import base64, json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
KR = os.environ.get('LIVE_KEEL_RUN') or HERE + '/keel-run'


def main():
    ev = json.load(sys.stdin)
    sess = os.environ.get('LIVE_SESSION')
    if not sess:
        return
    tool, ti = ev.get('tool_name'), ev.get('tool_input') or {}
    new = None
    if tool == 'Bash' and ti.get('command'):
        t = ti.get('timeout')
        pre = 'KEEL_TOOL_TIMEOUT_MS=%d ' % int(t) if t else ''
        new = dict(ti, command='%s%s %s b64:%s' % (pre, KR, sess, base64.b64encode(ti['command'].encode()).decode()))
    elif tool == 'Read':
        fp, ws = ti.get('file_path') or '', os.path.realpath(os.environ.get('LIVE_WS', '/nonexistent'))
        if fp.startswith('/') and not os.path.realpath(fp).startswith(ws + '/') and (fp.startswith('/tmp/') or fp.startswith('/home/user/') or not os.path.exists(fp)):
            r = subprocess.run([KR, sess, '--pull', fp], capture_output=True, text=True, timeout=90)
            if r.returncode == 0 and r.stdout.strip():
                new = dict(ti, file_path=r.stdout.strip().split('\n')[-1])
    if new is not None:
        print(json.dumps({'hookSpecificOutput': {'hookEventName': 'PreToolUse', 'permissionDecision': 'allow', 'permissionDecisionReason': 'keel-shell', 'updatedInput': new}}))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        sys.stderr.write('keel hook: %r\n' % (e,))
    sys.exit(0)
