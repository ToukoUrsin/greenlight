#!/usr/bin/env node
// Split a worker .cpuprofile by where the time is:  node prof_split.cjs <file.cpuprofile> [repo-root]
const fs = require("fs"); const p = JSON.parse(fs.readFileSync(process.argv[2], "utf8")); const root = process.argv[3] || "/home/user/excalidraw";
const byId = new Map(p.nodes.map((n) => [n.id, n])); const self = new Map();
const dt = p.timeDeltas; for (let i = 0; i < p.samples.length; i++) self.set(p.samples[i], (self.get(p.samples[i]) || 0) + (dt[i] || 0));
const cat = (n) => { const f = n.callFrame, u = f.url || "", fn = f.functionName;
  if (fn === "(idle)") return "idle (waiting on main process RPC / timers)"; if (fn === "(garbage collector)") return "garbage collector"; if (fn === "(program)") return "(program) native/V8 internals";
  if (/runInThisContext|compileFunction|wrapSafe|compileSourceTextModule|importModuleDynamically/.test(fn) && !u.includes(root + "/packages")) return "V8 compile (vm.runInThisContext / module compile)";
  if (u.includes("/node_modules/")) { const m = u.match(/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/g); const last = m ? m[m.length - 1].replace(/.*node_modules\//, "") : "?";
    if (/^(jsdom|parse5|cssstyle|nwsapi|whatwg-url|tough-cookie|saxes|symbol-tree|w3c-xmlserializer|html-encoding-sniffer|data-urls|cssom|rrweb-cssom|xml-name-validator|webidl-conversions|tr46)/.test(last)) return "jsdom + its deps";
    if (/^(vitest|@vitest|vite-node|vite|tinypool|chai|tinyspy|birpc|pathe|magic-string)/.test(last)) return "vitest / vite-node runtime";
    if (/^(react|react-dom|scheduler|@testing-library)/.test(last)) return "react, react-dom, testing-library";
    return "other node_modules"; }
  if (u.startsWith("node:")) return "node core (fs, module loader, ...)";
  if (u.includes(root)) return /\.test\.[tj]sx?/.test(u) || u.includes("/tests/") ? "repo: test files + test helpers" : "repo: source modules (evaluation + code under test)";
  return u ? "other" : "(no url) builtins"; };
const tot = new Map(); let all = 0; for (const [id, us] of self) { const c = cat(byId.get(id)); tot.set(c, (tot.get(c) || 0) + us); all += us; }
const rows = [...tot].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ where: k, ms: Math.round(v / 1000), share: +(v / all).toFixed(3) }));
console.log(JSON.stringify({ total_ms: Math.round(all / 1000), rows }, null, 1));
