// keel-vitest: content-addressed transform cache for Vitest (vite-node), loaded with  node --import <this file>.
// Stock Vitest re-transforms every module (esbuild TS/TSX + vite plugins + ssrTransform) in every process: for one
// excalidraw test file that is ~half of the wall time. Here the finished vite-node transform result of a module is stored
// under  sha256(module bytes, id, transform mode, config hash)  and served to any later process on any machine that shares
// the cache directory (KEEL_VT_CACHE). Nothing else changes: same Vitest, same workers, same isolation, same reporters.
//
// Soundness: a module's transform is a function of (its bytes, vite/vitest config, tsconfig/package.json/.env files, the set
// of existing paths (import resolution), tool versions). All of that is in the key ("config hash" = hash over the tree
// listing + contents of every config-like file + resolved vite config + node version + VITE_* env). Not cached at all:
// CSS-like files, virtual modules, runs with coverage or sourcemap=true, results that carry HMR timestamps.
// Known limit: edits under node_modules are only seen through pnpm-lock.yaml / node_modules/.modules.yaml.
// In watch mode the cache is off unless KEEL_VT_WATCH=1 (cache hits do not rebuild Vite's import graph, which Vitest's own
// "re-run what a changed file affects" uses; a driver that selects test files itself can opt in).
// Off switch: KEEL_VT=0. Stats: KEEL_VT_STATS=<file> (one JSON line per process). One-shot runs (vitest run / CI / no TTY, or
// KEEL_VT_RUNMODE=1 for a node-API driver) hash the config once. With KEEL_VT_WATCH=1 a long-lived server re-computes the
// config hash after KEEL_VT_CFG_TTL_MS (default 1000) or when globalThis.__keelVitest.invalidate() is called.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { isMainThread } from "node:worker_threads";

const VER = "keel-vt-4";
const sha = (...parts) => { const h = crypto.createHash("sha256"); for (const p of parts) { h.update(p); h.update("\0"); } return h.digest("hex"); };
const CFG_FILE = /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|[tj]sconfig.*\.json|vite(st)?\.(config|workspace)\..*|\.env.*|\.babelrc.*|babel\.config\..*|\.browserslistrc|postcss\.config\..*|\.npmrc)$/;
const SKIP_EXT = /\.(css|scss|sass|less|styl|stylus|pcss|postcss|sss)$/;

const IS_WORKER = !isMainThread || /tinypool/.test(process.argv[1] || "") || !!process.env.VITEST_POOL_ID || !!process.env.VITEST_WORKER_ID;
if (process.env.KEEL_VT !== "0") {
  try { if (IS_WORKER) await installWorker(); else await install(); }
  catch (e) { if (process.env.KEEL_VT_DEBUG) console.error("[keel-vitest] not installed:", e); }
}

// ---- worker side: load unchanged modules straight from the cache, without a round trip to the main process -------------
// Stock: every module a test file imports is one RPC to the main process, which answers by writing the code to a temp file
// that the worker then reads: ~750 strictly sequential round trips per excalidraw test file, all through one main thread.
// Here the worker answers itself when it can prove the main process would give the same answer: the main process publishes
// its config hash (run mode only), and for each (mode, id) it has ever answered under that config hash an index entry says
// "externalized as X" or "file F". For a file the worker hashes F's bytes, builds the same cache key, and reads the same
// cache entry the main process would return. Anything missing -> the normal RPC. Only during collection (see lookup).
// KEEL_VT_LOCAL=0 turns this off (then only the transform cache in the main process is used).
async function installWorker() {
  if (process.env.KEEL_VT_LOCAL === "0") return;
  const cwd = process.cwd();
  const req = createRequire(fs.realpathSync(path.join(cwd, "node_modules/vitest/package.json")));
  const dist = path.dirname(fs.realpathSync(req.resolve("vite-node/client")));
  const { ViteNodeRunner } = await import(pathToFileURL(path.join(dist, "client.mjs")).href);
  const { normalizeModuleId } = await import(pathToFileURL(path.join(dist, "utils.mjs")).href);
  const sigFile = path.join(os.tmpdir(), "keel-vt-" + process.ppid + ".json");
  let sig = null, sigTries = 0;
  const local = { hit: 0, ext: 0, rpc: 0, late: 0 };
  function lookup(rawId) {
    if (!sig) { if (sigTries++ > 4000) return null; try { sig = JSON.parse(fs.readFileSync(sigFile, "utf8")); } catch { return null; } }
    const w = globalThis.__vitest_worker__;
    // Only while the worker loads its environment, setup files and the test file's static import graph (collection). Once
    // collection is over every fetch takes the stock path: an import() inside a test is then an RPC round trip as in stock.
    // Found by the oracle: with local answers at test time MermaidToExcalidraw.test.tsx failed a snapshot in 1 of 3 runs
    // (the test races a lazy import against waitFor; an instant answer changes who wins).
    const cur = w && w.current;
    if (cur && !(cur.filepath && cur.type === "suite" && cur.collectDuration === undefined && !cur.result)) { local.late++; return null; }
    const mode = (w && w.environment && w.environment.transformMode) || "ssr";
    const id = normalizeModuleId(rawId);
    let ent; try { ent = JSON.parse(fs.readFileSync(path.join(sig.cacheDir, "idx", sig.cfg.slice(0, 24), sha(mode, id)), "utf8")); } catch { return null; }
    if (ent.x) { local.ext++; return { externalize: ent.x }; }
    if (!ent.f) return null;
    let buf; try { buf = fs.readFileSync(String(ent.f).split("?")[0]); } catch { return null; }
    const key = sha(VER, sig.cfg, mode, id, ent.f, sha(buf));
    let code; try { code = fs.readFileSync(path.join(sig.cacheDir, key.slice(0, 2), key), "utf8"); } catch { return null; }
    local.hit++; return { code };
  }
  const origDR = ViteNodeRunner.prototype.directRequest;
  ViteNodeRunner.prototype.directRequest = function (id, fsPath, callstack) {
    if (!this.__keelWrapped && this.options && typeof this.options.fetchModule === "function") {
      this.__keelWrapped = true;
      const orig = this.options.fetchModule;
      this.options.fetchModule = (mid) => {
        let r = null; try { r = lookup(mid); } catch { r = null; }
        if (r) return Promise.resolve(r);
        local.rpc++; return orig(mid);
      };
    }
    return origDR.call(this, id, fsPath, callstack);
  };
  globalThis.__keelVitestWorker = local;
  if (process.env.KEEL_VT_STATS) process.on("exit", () => { try { if (local.hit + local.ext + local.rpc) fs.appendFileSync(process.env.KEEL_VT_STATS, JSON.stringify({ pid: process.pid, worker: true, local_code: local.hit, local_externalize: local.ext, rpc: local.rpc }) + "\n"); } catch {} });
}

async function install() {
  const cwd = process.cwd();
  const req = createRequire(fs.realpathSync(path.join(cwd, "node_modules/vitest/package.json")));
  const dist = path.dirname(fs.realpathSync(req.resolve("vite-node/server")));
  const { ViteNodeServer } = await import(pathToFileURL(path.join(dist, "server.mjs")).href);  // the instance Vitest itself imports
  const cacheDir = process.env.KEEL_VT_CACHE || path.join(os.homedir(), ".cache/keel-vitest");
  const ttl = Number(process.env.KEEL_VT_CFG_TTL_MS || 1000);
  const longLived = () => ttl >= 0;
  const stats = { hit: 0, miss: 0, bypass: 0, stored: 0, cfg_ms: 0, cfg_computed: 0, read_ms: 0, miss_ms: 0 };
  // Vitest's resolved options are not reachable from vite-node's server, so run mode and coverage are read from the command
  // line the way Vitest reads them. A node-API driver says so itself: KEEL_VT_RUNMODE=1 (one-shot runs) or KEEL_VT_WATCH=1.
  const argv = process.argv.slice(2);
  const isCli = /vitest(\.m?js)?$/.test(process.argv[1] || "");
  const watchAsked = argv.some((a, i) => a === "watch" || a === "dev" || a === "-w" || a === "--watch=true" || (a === "--watch" && argv[i + 1] !== "false")) || argv.includes("--ui");
  const runAsked = argv.includes("run") || argv.includes("--run") || argv.includes("--watch=false") || argv.some((a, i) => a === "--watch" && argv[i + 1] === "false");
  const RUN_MODE = process.env.KEEL_VT_RUNMODE === "1" || (isCli && !watchAsked && (runAsked || !!process.env.CI || !process.stdin.isTTY));
  const COVERAGE = argv.some((a) => /^--coverage(\.enabled)?(=true)?$/.test(a)) || /--coverage/.test(process.env.npm_lifecycle_script || "") && !argv.includes("--coverage=false");
  const cfgMemo = new Map();   // root -> {hash, at}
  const sigFile = path.join(os.tmpdir(), "keel-vt-" + process.pid + ".json"); let sigCfg = null;
  try { fs.unlinkSync(sigFile); } catch {}   // a leftover of a dead process that had this pid must never reach our workers
  process.on("exit", () => { try { fs.unlinkSync(sigFile); } catch {} });
  const answered = new Map();  // mode\0id -> filepath of a cacheable transform answered in this process
  const answeredFiles = new Set();
  const marker = (cfg, file) => path.join(cacheDir, "idx", cfg.slice(0, 24), "f-" + sha(file));
  function lazyGraph(server) {
    // Vitest prints the code frame under a failing assertion for the first stack frame whose file is in Vite's module graph
    // (found by the oracle: verdicts were equal, the frame was missing or sat under another stack line). Modules served from
    // the cache never pass through Vite, so the graph is asked lazily: a file is entered when this process answered it from
    // the cache, or when the index says that under this config Vite transforms it, or (web mode) that a transformed module
    // imports it as an external (second oracle finding: the frame moved to another stack line). In a stock run those are
    // the files in the graph once loaded, and a file named by a stack frame has been loaded.
    const mg = server.moduleGraph; if (mg.__keel) return; mg.__keel = true;
    const og = mg.getModuleById.bind(mg);
    mg.getModuleById = (id) => {
      const m = og(id); if (m || typeof id !== "string" || !path.isAbsolute(id) || id.includes("?")) return m;
      try {
        if ((answeredFiles.has(id) || (sigCfg && fs.existsSync(marker(sigCfg, id)))) && fs.existsSync(id)) {
          const mod = mg.createFileOnlyEntry(id); mod.id = id; mg.idToModuleMap.set(id, mod); return mod;
        }
      } catch {}
      return m;
    };
  }
  function writeIdx(cfg, mode, id, ent) {
    try {
      const d = path.join(cacheDir, "idx", cfg.slice(0, 24)), f = path.join(d, sha(mode, id));
      if (fs.existsSync(f)) return;
      fs.mkdirSync(d, { recursive: true }); const tmp = f + ".tmp" + process.pid + "." + Math.random().toString(36).slice(2);
      fs.writeFileSync(tmp, JSON.stringify(ent)); fs.renameSync(tmp, f);
    } catch {}
  }
  const origFM = ViteNodeServer.prototype._fetchModule;
  ViteNodeServer.prototype._fetchModule = async function (id, mode) {
    const r = await origFM.call(this, id, mode);
    try {
      lazyGraph(this.server);
      if (sigCfg && r) {
        if (r.externalize) {
          writeIdx(sigCfg, mode, id, { x: r.externalize });
          // web mode: Vite's import analysis also enters the externalized files a transformed module imports into its graph
          const xf = String(r.externalize).replace(/^file:\/\//, "");
          if (mode === "web" && path.isAbsolute(xf)) { answeredFiles.add(xf); const mk = marker(sigCfg, xf); if (!fs.existsSync(mk)) fs.writeFileSync(mk, ""); }
        }
        else {
          const fp = answered.get(mode + "\0" + id);
          if (fp) { writeIdx(sigCfg, mode, id, { f: fp }); const mk = marker(sigCfg, String(fp).split("?")[0]); if (!fs.existsSync(mk)) fs.writeFileSync(mk, ""); }
        }
      }
    } catch {}
    return r;
  };

  function walk(dir, rel, out, cfgFiles) {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      const r = rel ? rel + "/" + e.name : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r, out, cfgFiles);
      else { out.push(r); if (CFG_FILE.test(e.name)) cfgFiles.push(r); }
    }
  }
  function configHash(srv) {
    const conf = srv.server.config, root = conf.root;
    const m = cfgMemo.get(root), now = Date.now();
    if (m && (RUN_MODE || now - m.at < ttl)) return m.hash;
    const t0 = performance.now();
    const files = [], cfgFiles = [];
    walk(root, "", files, cfgFiles); files.sort(); cfgFiles.sort();
    const h = crypto.createHash("sha256");
    h.update(VER + "\0" + process.version + "\0" + root + "\0" + files.join("\n") + "\0");
    for (const f of cfgFiles) { h.update(f + "\0"); try { h.update(fs.readFileSync(path.join(root, f))); } catch {} h.update("\0"); }
    try { h.update(fs.readFileSync(path.join(root, "node_modules/.modules.yaml"))); } catch {}
    const seen = new WeakSet();
    const view = { mode: conf.mode, define: conf.define, resolve: conf.resolve, esbuild: conf.esbuild, ssr: conf.ssr, envPrefix: conf.envPrefix, base: conf.base,
                   plugins: (conf.plugins || []).map((p) => p && p.name), css: conf.test && conf.test.css, deps: conf.test && conf.test.server, env: conf.env,
                   transformMode: srv.options && srv.options.transformMode, sourcemap: srv.options && srv.options.sourcemap };
    h.update(JSON.stringify(view, (k, v) => { if (typeof v === "function" || v instanceof RegExp) return String(v); if (v && typeof v === "object") { if (seen.has(v)) return "[circular]"; seen.add(v); } return v; }));
    h.update(JSON.stringify(Object.entries(process.env).filter(([k]) => /^(VITE_|NODE_ENV$|MODE$|VITEST_MODE$)/.test(k)).sort()));
    const hash = h.digest("hex");
    // a one-shot "vitest run" hashes the tree once; a watching / API-driven server re-checks after the TTL
    cfgMemo.set(root, { hash, at: now });
    // one-shot run: tell this process's workers the config hash so they can read the cache themselves (installWorker)
    if (RUN_MODE && process.env.KEEL_VT_LOCAL !== "0" && !(srv.options && srv.options.sourcemap === true)) {
      try { fs.writeFileSync(sigFile + ".tmp", JSON.stringify({ cfg: hash, cacheDir, root })); fs.renameSync(sigFile + ".tmp", sigFile); sigCfg = hash; } catch {}
    }
    stats.cfg_ms += performance.now() - t0; stats.cfg_computed++;
    return hash;
  }
  function keyFor(srv, id, filepath, mode) {
    const conf = srv.server.config;
    if (COVERAGE || (srv.options && srv.options.sourcemap === true) || (conf.test && conf.test.coverage && conf.test.coverage.enabled)) return null;
    // watch mode re-runs tests from Vite's import graph, which cache hits do not rebuild: stay out unless the driver opts in
    if (!RUN_MODE && process.env.KEEL_VT_WATCH !== "1") return null;
    if (id.includes("\0")) return null;
    const file = String(filepath).split("?")[0];
    if (!path.isAbsolute(file) || SKIP_EXT.test(file)) return null;
    let buf; try { buf = fs.readFileSync(file); } catch { return null; }
    const content = sha(buf);
    return { key: sha(VER, configHash(srv), mode, id, filepath, content), file, content };
  }
  const orig = ViteNodeServer.prototype._transformRequest;
  ViteNodeServer.prototype._transformRequest = async function (id, filepath, mode) {
    let k = null;
    try { k = keyFor(this, id, filepath, mode); } catch (e) { k = null; }
    if (!k) { stats.bypass++; return orig.call(this, id, filepath, mode); }
    const f = path.join(cacheDir, k.key.slice(0, 2), k.key);
    const t0 = performance.now();
    let code; try { code = fs.readFileSync(f, "utf8"); } catch {}
    try { lazyGraph(this.server); } catch {}
    if (code !== undefined) { answered.set(mode + "\0" + id, filepath); answeredFiles.add(k.file); stats.hit++; stats.read_ms += performance.now() - t0; return { code, map: null }; }
    stats.miss++;
    const r = await orig.call(this, id, filepath, mode);
    stats.miss_ms += performance.now() - t0;
    try {
      // store only if the file still has the bytes the key was made from, and the result has no HMR timestamps
      if (r && typeof r.code === "string" && !/[?&]t=\d{10,}/.test(r.code) && sha(fs.readFileSync(k.file)) === k.content) {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        const tmp = f + ".tmp" + process.pid + "." + Math.random().toString(36).slice(2);
        fs.writeFileSync(tmp, r.code); fs.renameSync(tmp, f); stats.stored++; answered.set(mode + "\0" + id, filepath); answeredFiles.add(k.file);
      }
    } catch {}
    return r;
  };
  globalThis.__keelVitest = { stats, invalidate: () => cfgMemo.clear(), cacheDir, runMode: RUN_MODE, coverage: COVERAGE };
  if (process.env.KEEL_VT_STATS) process.on("exit", () => { try { fs.appendFileSync(process.env.KEEL_VT_STATS, JSON.stringify({ pid: process.pid, argv: process.argv.slice(2), ...stats, cfg_ms: Math.round(stats.cfg_ms), read_ms: Math.round(stats.read_ms), miss_ms: Math.round(stats.miss_ms) }) + "\n"); } catch {} });
}
