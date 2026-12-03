# presenter lane: tiny ComfyUI client (stdlib only). Runs ON arctic-3d against the local server.
import json, os, time, urllib.request, urllib.error, uuid
URL = "http://127.0.0.1:8188"

def _req(path, data=None, timeout=30):
    r = urllib.request.Request(URL + path, data=json.dumps(data).encode() if data is not None else None, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(r, timeout=timeout) as f:
        return json.loads(f.read() or b"{}")

def wait_up(seconds=180):
    t = time.time()
    while time.time() - t < seconds:
        try:
            _req("/system_stats", timeout=3); return True
        except Exception:
            time.sleep(2)
    raise SystemExit("ComfyUI is not answering on 127.0.0.1:8188 (start it: bash /workspace/talk/start.sh)")

def run(workflow, timeout=900):
    """Queue a workflow, wait, return {node_id: outputs}. Raises with the node error text on failure."""
    try:
        body = {"prompt": workflow, "client_id": uuid.uuid4().hex}
        if os.environ.get("GL_TALK_FRONT") == "1": body["front"] = True   # presenter lane's own check clips only
        pid = _req("/prompt", body)["prompt_id"]
    except urllib.error.HTTPError as e:
        raise SystemExit("ComfyUI refused the workflow: " + e.read().decode()[:3000])
    t = time.time()
    while time.time() - t < timeout:
        h = _req("/history/" + pid).get(pid)
        if h:
            st = h.get("status", {})
            if st.get("status_str") == "error":
                msgs = [m[1] for m in st.get("messages", []) if m[0] == "execution_error"]
                raise SystemExit("ComfyUI error: " + json.dumps(msgs)[:3000])
            if st.get("completed") or h.get("outputs"):
                return h["outputs"]
        time.sleep(1)
    raise SystemExit("timeout after %ds" % timeout)
