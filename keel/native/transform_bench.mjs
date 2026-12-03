// native/transform_bench.mjs <repo> : the per-module TS->JS transform step of the test runner, esbuild (what vite uses
// today) vs oxc-transform (what rolldown-vite uses), on every .ts/.tsx under packages/ + excalidraw-app/, same file set,
// single thread, 3 rounds each. Reports ms total and per file, and how many files each fails on.
import { createRequire } from "module";
import fs from "fs"; import path from "path"; import { execSync } from "child_process";
const repo = process.argv[2] || "/home/user/excalidraw";
const req = createRequire(repo + "/package.json");
const esbuild = req("esbuild");
const oxc = createRequire("/home/user/oxl/package.json")("oxc-transform");
const files = execSync("git ls-files packages excalidraw-app", { cwd: repo }).toString().split("\n").filter(f => /\.tsx?$/.test(f) && !f.endsWith(".d.ts"));
const src = files.map(f => [f, fs.readFileSync(path.join(repo, f), "utf8")]);
const bytes = src.reduce((a, [, s]) => a + s.length, 0);
function runEsbuild() { let fail = 0, out = 0; for (const [f, s] of src) { try { out += esbuild.transformSync(s, { loader: f.endsWith("x") ? "tsx" : "ts", jsx: "automatic", target: "esnext", sourcemap: true, sourcefile: f }).code.length; } catch (e) { fail++; } } return { fail, out }; }
function runOxc() { let fail = 0, out = 0; for (const [f, s] of src) { const r = oxc.transformSync(f, s, { sourcemap: true, jsx: { runtime: "automatic" }, target: "esnext" }); if (r.errors && r.errors.length) fail++; out += r.code.length; } return { fail, out }; }
async function runEsbuildAsync() { let fail = 0, out = 0; await Promise.all(src.map(([f, s]) => esbuild.transform(s, { loader: f.endsWith("x") ? "tsx" : "ts", jsx: "automatic", target: "esnext", sourcemap: true, sourcefile: f }).then(r => { out += r.code.length; }, () => { fail++; }))); return { fail, out }; }
const res = {};
{ const t = []; let last; for (let i = 0; i < 3; i++) { const t0 = performance.now(); last = await runEsbuildAsync(); t.push(performance.now() - t0); } t.sort((a, b) => a - b);
  res["esbuild_async_all_in_flight"] = { ms_median: Math.round(t[1]), ms_all: t.map(Math.round), failed_files: last.fail, out_bytes: last.out }; }
for (const [name, fn] of [["esbuild", runEsbuild], ["oxc", runOxc]]) {
  const t = [];
  let last;
  for (let i = 0; i < 3; i++) { const t0 = performance.now(); last = fn(); t.push(performance.now() - t0); }
  t.sort((a, b) => a - b);
  res[name] = { ms_median: Math.round(t[1]), ms_all: t.map(Math.round), per_file_us: Math.round(t[1] * 1000 / src.length), failed_files: last.fail, out_bytes: last.out };
}
console.log(JSON.stringify({ files: src.length, src_bytes: bytes, esbuild_version: esbuild.version, ...res }, null, 1));
