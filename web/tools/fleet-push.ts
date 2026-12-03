#!/usr/bin/env bun
// Reads RUNS/gpu/machines.json, asks each Verda machine for its live GPU use (nvidia-smi over ssh, read-only), posts it to the site every 5 s.
//   bun web/tools/fleet-push.ts [--url URL] [--every 5]
import { readFileSync, existsSync, readdirSync } from 'node:fs';
const RUNS = '/bulk3/runs/arctichack';
const arg = (n: string) => { const i = process.argv.indexOf('--' + n); return i < 0 ? '' : process.argv[i + 1] || ''; };
const read = (p: string) => { try { return readFileSync(p, 'utf8').trim(); } catch { return ''; } };
const urls = (arg('url') || read(RUNS + '/env/web_url') || 'http://localhost:8841').split(',').map(u => u.replace(/\/$/, ''));
const KEY = read(RUNS + '/env/web_key'); const every = Number(arg('every') || 5) * 1000;
const sshKey = process.env.HOME + '/.ssh/verda_render_20260922';
async function smi(ip: string) {
  const p = Bun.spawn(['ssh', '-i', sshKey, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=4', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ControlMaster=auto', '-o', 'ControlPath=/tmp/gl-fleet-%h', '-o', 'ControlPersist=300', '-o', 'LogLevel=ERROR', 'root@' + ip, 'nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,power.draw,temperature.gpu --format=csv,noheader,nounits'], { stdout: 'pipe', stderr: 'ignore' });
  const t = setTimeout(() => p.kill(), 7000); const out = (await new Response(p.stdout).text()).trim(); clearTimeout(t);
  if ((await p.exited) !== 0 || !out) return null;
  const rows = out.split('\n').map(l => l.split(',').map(x => Number(x.trim())));
  return { util: Math.max(...rows.map(r => r[0])), mem_used: rows.reduce((a, r) => a + r[1], 0), mem_total: rows.reduce((a, r) => a + r[2], 0), power_w: rows.reduce((a, r) => a + (r[3] || 0), 0), temp: Math.max(...rows.map(r => r[4])), gpus: rows.length };
}
for (;;) {
  try {
    const ms = JSON.parse(readFileSync(RUNS + '/gpu/machines.json', 'utf8'));
    const eps: Record<string, any> = {}; const ed = RUNS + '/gpu/endpoints.d';
    if (existsSync(ed)) for (const f of readdirSync(ed)) { try { const e = JSON.parse(readFileSync(ed + '/' + f, 'utf8')); eps[e.name] = e; } catch {} }
    const machines = await Promise.all(ms.map(async (m: any) => { const g = m.ip ? await smi(m.ip) : null; return { name: m.name, role: m.role, lane: m.lane, gpu: m.gpu, usd_per_h: m.usd_per_h, up: !!g, serving: !!eps[m.name], engine: eps[m.name]?.engine, ...(g || {}) }; }));
    for (const u of urls) await fetch(u + '/api/fleet', { method: 'POST', headers: { 'x-gl-key': KEY, 'content-type': 'application/json' }, body: JSON.stringify({ machines, source: 'nvidia-smi over ssh from the box' }) }).catch(() => {});
    if (process.argv.includes('--once')) { console.log(JSON.stringify(machines)); break; }
  } catch (e: any) { console.error('fleet', e.message); }
  await Bun.sleep(every);
}
