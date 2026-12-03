#!/usr/bin/env bun
// Greenlight scout: who to make an ad for, and why now. Keenable Time Machine, dated results, monitors, fetch+schema.
//   bun scout/cli.ts backtest            leak-free backtest of the targeting -> RUNS/scout/backtest.json
//   bun scout/cli.ts next [--n 15]       ranked who-to-film-next with a dated reason to buy now -> RUNS/scout/next.json
//   bun scout/cli.ts why SLUG|NAME       what the time machine says about one business -> RUNS/scout/why/<slug>.json
//   bun scout/cli.ts calls               Keenable calls and cost by feature (RUNS/scout/keenable_log.jsonl)
const argv = process.argv.slice(2);
if (!process.env.GL_NO_REEXEC && !(process.env.ANTHROPIC_BASE_URL && process.env.ANTHROPIC_API_KEY) && argv[0] !== 'calls') {
  const p = Bun.spawn(['hsec', 'exec', '--only', 'CLAUDE_GATEWAY_KEY', '--', 'claude-gateway', process.execPath, import.meta.path, ...argv], { stdio: ['inherit', 'inherit', 'inherit'], env: { ...process.env, GL_NO_REEXEC: '1' } });
  process.exit(await p.exited);
}
const flag = (k: string, d?: string) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const cmd = argv[0];
if (cmd === 'backtest') {
  const { runBacktest } = await import('./backtest.ts');
  const o = await runBacktest();
  console.log(JSON.stringify({ path: (await import('./lib.ts')).OUT + '/backtest.json', counts: o.counts, main_label: o.main_label, results: o.results, keenable: o.keenable }, null, 1));
} else if (cmd === 'next') {
  const { runNext } = await import('./next.ts');
  const o = await runNext({ n: Number(flag('n', '15')), city: flag('city') });
  console.log(JSON.stringify({ path: (await import('./lib.ts')).OUT + '/next.json', picks: o.picks.map((p: any) => ({ rank: p.rank, name: p.name, city: p.city, segment: p.segment, score: p.score, kind: p.trigger_kind, why_now: p.why_now, evidence: p.evidence?.url, published_at: p.evidence?.published_at, phone: p.contact_public?.phone })), keenable: o.keenable }, null, 1));
} else if (cmd === 'why') {
  const { runWhy } = await import('./why.ts');
  console.log(JSON.stringify(await runWhy(argv.slice(1).filter(a => !a.startsWith('--')).join(' '), { url: flag('url'), city: flag('city') }), null, 1));
} else if (cmd === 'calls') {
  const { readFileSync, existsSync } = await import('fs'); const { OUT } = await import('./lib.ts');
  const rows = existsSync(OUT + '/keenable_log.jsonl') ? readFileSync(OUT + '/keenable_log.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [];
  const by: Record<string, { calls: number; cost_usd: number; failed: number }> = {};
  for (const r of rows) { const b = (by[r.feature] ||= { calls: 0, cost_usd: 0, failed: 0 }); b.calls++; b.cost_usd = Math.round((b.cost_usd + (r.cost_usd || 0)) * 10000) / 10000; if (!r.ok) b.failed++; }
  console.log(JSON.stringify({ calls: rows.length, cost_usd: Math.round(rows.reduce((a, r) => a + (r.cost_usd || 0), 0) * 10000) / 10000, by_feature: by }, null, 1));
} else {
  console.log('usage: bun scout/cli.ts backtest | next [--n 15] [--city C] | why SLUG|NAME [--url U] [--city C] | calls');
}
