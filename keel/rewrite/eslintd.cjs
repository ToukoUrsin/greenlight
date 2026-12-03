#!/usr/bin/env node
// Warm ESLint for keel-lint: node eslintd.cjs <unix-socket>   (cwd = repo root; one request at a time)
// Request  (one JSON line): {"files":[relative paths],"nocycle_off":bool}
// Response (JSON, then close): {"ok":true,"json":"<what eslint -f json prints>","stderr":"...","code":0|1} | {"ok":false,"error":"..."}
// Same engine options as `eslint --ext .js,.ts,.tsx -f json [--rule 'import/no-cycle: off'] <files>` (lib/cli.js translateOptions).
// keel-lint only calls it when tree and config files equal the certified base, so config/resolver caches stay valid;
// eslint-plugin-import's ExportMap cache revalidates by mtime.
const net = require("net"), fs = require("fs"), path = require("path");
const sock = process.argv[2];
const root = process.cwd();
// Same module search path as the real binary: pnpm's .bin/eslint shim exports NODE_PATH before it starts node
// (without it ESLint finds @typescript-eslint twice and refuses the config).
const shim = fs.readFileSync(path.join(root, "node_modules/.bin/eslint"), "utf8").match(/export NODE_PATH='([^']+)'/);
if (shim) { process.env.NODE_PATH = shim[1]; require("module").Module._initPaths(); }
const { ESLint } = require(path.join(root, "node_modules/eslint"));
// Only the import/no-cycle-off question is served warm: eslint-plugin-import 2.31 caches the whole import graph's
// SCCs for the life of the process (lib/scc.js), so a warm no-cycle answer goes stale (the oracle caught exactly that).
const engine = new ESLint({ extensions: [".js", ".ts", ".tsx"], overrideConfig: { rules: { "import/no-cycle": "off" } } });
let chain = Promise.resolve();
async function handle(req) {
  const errs = [], outs = [];
  const ew = process.stderr.write, ow = process.stdout.write;
  process.stderr.write = (c, ...a) => { errs.push(Buffer.isBuffer(c) ? c.toString() : String(c)); const cb = a.find((x) => typeof x === "function"); if (cb) cb(); return true; };
  process.stdout.write = (c, ...a) => { outs.push(Buffer.isBuffer(c) ? c.toString() : String(c)); const cb = a.find((x) => typeof x === "function"); if (cb) cb(); return true; };
  try {
    if (!req.nocycle_off) return { ok: false, error: "import/no-cycle questions are not served warm" };
    const results = await engine.lintFiles(req.files);
    if (outs.length) return { ok: false, error: "unexpected stdout from a plugin" };
    const code = results.some((r) => r.errorCount > 0) ? 1 : 0;
    return { ok: true, json: JSON.stringify(results), stderr: errs.join(""), code };
  } catch (e) {
    return { ok: false, error: String((e && e.stack) || e) };
  } finally { process.stderr.write = ew; process.stdout.write = ow; }
}
try { fs.unlinkSync(sock); } catch (e) {}
net.createServer({ allowHalfOpen: true }, (c) => {
  let buf = "";
  c.on("data", (d) => { buf += d; });
  c.on("error", () => {});
  c.on("end", () => {
    chain = chain.then(async () => {
      let res;
      try { res = await handle(JSON.parse(buf)); } catch (e) { res = { ok: false, error: String(e) }; }
      c.end(JSON.stringify(res));
    });
  });
}).listen(sock, () => { fs.chmodSync(sock, 0o666); process.stdout.write("eslintd ready " + sock + "\n"); });
