// Runs on a farm machine: serves the biz dir like editor/lib/core.ts serveDir (range + CORS, /__abs/ under RUNS),
// points the props' base at it, then runs the editor's own Remotion CLI with the editor's exact arguments.
// usage: bun rrender.ts SERVE_DIR RUNS render BUNDLE COMP OUT --props=FILE ...
import { existsSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
const [dir, runs, ...args] = process.argv.slice(2);
const server = Bun.serve({ port: 0, hostname: '127.0.0.1', async fetch(req) {
  const u = new URL(req.url); const p = u.pathname.startsWith('/__abs/') ? resolve(decodeURIComponent(u.pathname.slice(7))) : resolve(dir, '.' + decodeURIComponent(u.pathname));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': 'content-length, content-range, accept-ranges', 'accept-ranges': 'bytes' };
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (!(p.startsWith(resolve(dir)) || p.startsWith(resolve(runs))) || !existsSync(p) || statSync(p).isDirectory()) return new Response('not found', { status: 404, headers: cors });
  const f = Bun.file(p); const size = f.size; const range = req.headers.get('range');
  if (range) { const m = /bytes=(\d*)-(\d*)/.exec(range); if (m) { const a = m[1] ? +m[1] : Math.max(0, size - +m[2]); const b = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1; return new Response(f.slice(a, b + 1), { status: 206, headers: { ...cors, 'content-type': f.type, 'content-range': 'bytes ' + a + '-' + b + '/' + size, 'content-length': String(b - a + 1) } }); } }
  return new Response(f, { headers: { ...cors, 'content-type': f.type, 'content-length': String(size) } });
} });
const i = args.findIndex((a) => a.startsWith('--props='));
if (i >= 0) { const pf = args[i].slice(8); const pr = JSON.parse(readFileSync(pf, 'utf8')); if (typeof pr.base === 'string' && pr.base) { pr.base = 'http://127.0.0.1:' + server.port; const np = pf + '.farm.json'; writeFileSync(np, JSON.stringify(pr)); args[i] = '--props=' + np; } }
const editor = process.cwd();
// the real CLI, not .bin/remotion: on the box that link is studio/tools/remotion-gate.sh, which is not on a farm machine (4.12. 12:45 UTC: every chunk failed in 0.04 s on b12 and cpu1..4)
const cli = join(editor, 'node_modules/@remotion/cli/remotion-cli.js');
const p = Bun.spawn(['node', existsSync(cli) ? cli : join(editor, 'node_modules/.bin/remotion'), ...args], { stdout: 'inherit', stderr: 'inherit', cwd: editor });
const code = await p.exited; server.stop(true); process.exit(code);
