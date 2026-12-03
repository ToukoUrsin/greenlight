// Local-only relay to the Claude gateway for sessions running inside Boat sandboxes:
// the key stays on this box (taken from env, injected per request); sandboxes reach this port only via
// `boat forward --reverse --local 18399` (bound to 127.0.0.1 inside the sandbox).
// Run: hsec exec --only CLAUDE_GATEWAY_KEY -- node workload/poolfwd.js
const http = require("http");
const KEY = process.env.CLAUDE_GATEWAY_KEY;
if (!KEY) { console.error("CLAUDE_GATEWAY_KEY missing"); process.exit(1); }
http.createServer((req, res) => {
  const headers = { ...req.headers };
  delete headers.host;
  headers["x-api-key"] = KEY;
  if (headers.authorization) headers.authorization = "Bearer " + KEY;
  const p = http.request({ host: "127.0.0.1", port: 8317, path: req.url, method: req.method, headers }, (r) => {
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
  });
  p.on("error", (e) => { res.writeHead(502); res.end(String(e)); });
  req.pipe(p);
}).listen(18399, "127.0.0.1", () => console.log("poolfwd on 127.0.0.1:18399"));
