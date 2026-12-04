#!/usr/bin/env bun
// E-commerce hunt CLI (see hunter/lib/ecom.ts). Nothing here contacts anyone.
//   bun hunter/ecom-cli.ts harvest --cc US --terms "dog harness|soy candle" [--segment ecom-cards] [--media image|all]
//   bun hunter/ecom-cli.ts add URL --segment ecom-deadline --source "kickstarter live list" [--why T] [--deadline T] [--owner N] [--email E --email-source URL] [--cc US] [--boost N]
//   bun hunter/ecom-cli.ts qualify [--max N] [--conc 6]        bun hunter/ecom-cli.ts build [--max N] [--conc 5] [--min 55]
//   bun hunter/ecom-cli.ts run [--conc 5] [--min 55] [--until HH:MM]   (loop: qualify new, build the best qualified, append ready slugs to RUNS/pipeline/night/ecom.txt)
//   bun hunter/ecom-cli.ts status | show DOMAIN | top [N]
const argv = process.argv.slice(2);
if (!process.env.GL_NO_REEXEC && !(process.env.ANTHROPIC_BASE_URL && process.env.ANTHROPIC_API_KEY) && ['build', 'run', 'classify-loop', 'build-loop', 'classify1', 'build1', 'fixup', 'build-set', 'classify-set', 'remote-classify-loop'].includes(argv[0])) {
  const p = Bun.spawn(['hsec', 'exec', '--only', 'CLAUDE_GATEWAY_KEY', '--', 'claude-gateway', process.execPath, import.meta.path, ...argv], { stdio: ['inherit', 'inherit', 'inherit'], env: { ...process.env, GL_NO_REEXEC: '1' } });
  process.exit(await p.exited);
}
const flag = (k: string, d?: string) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const E = await import('./lib/ecom.ts'); const cmd = argv[0];
const untilFn = () => { const until = flag('until'); if (!until) return () => false; const [h, m] = until.split(':').map(Number); const n = new Date(); const t = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate(), h, m)); if (t.getTime() < n.getTime() - 3600000) t.setUTCDate(t.getUTCDate() + 1); return () => Date.now() >= t.getTime(); };
if (cmd === 'harvest') console.log(JSON.stringify(await E.harvest(flag('cc', 'US')!, (flag('terms') || '').split('|').map(s => s.trim()).filter(Boolean), { segment: flag('segment'), media: flag('media'), category: flag('category'), conc: Number(flag('conc', '5')) }), null, 1));
else if (cmd === 'add') console.log(JSON.stringify(E.addCand({ url: argv[1], segment: flag('segment'), source: flag('source', 'manual')!, cc: flag('cc'), why: flag('why'), deadline: flag('deadline'), owner: flag('owner'), email: flag('email'), email_source: flag('email-source'), boost: flag('boost') ? Number(flag('boost')) : undefined, note: flag('note'), category: flag('category') })));
else if (cmd === 'addfile') { // TSV lines: url <tab> segment <tab> source <tab> why <tab> deadline <tab> owner <tab> email <tab> email_source <tab> cc   (only url is required; # comments ok)
  const { readFileSync } = await import('fs'); let ok = 0, fresh = 0, bad = 0; for (const l of readFileSync(argv[1], 'utf8').split('\n')) { if (!l.trim() || l.startsWith('#')) continue; const [url, segment, source, why, deadline, owner, email, email_source, cc] = l.split('\t').map(s => (s || '').trim());
    const r: any = E.addCand({ url, segment: segment || flag('segment'), source: source || flag('source', 'file:' + argv[1].split('/').pop())!, why: why || undefined, deadline: deadline || undefined, owner: owner || undefined, email: email || undefined, email_source: email_source || undefined, cc: cc || flag('cc') }); if (r.ok) { ok++; if (r.fresh) fresh++; } else bad++; }
  console.log(JSON.stringify({ file: argv[1], accepted: ok, new: fresh, refused: bad })); }
else if (cmd === 'qualify') console.log(JSON.stringify(await E.qualifyNew(Number(flag('max', '200')), Number(flag('conc', '6')))));
else if (cmd === 'build') console.log(JSON.stringify(await E.buildNext(Number(flag('max', '20')), Number(flag('conc', '5')), Number(flag('min', '55')))));
else if (cmd === 'run') { const until = flag('until'); const stop = () => { if (!until) return false; const n = new Date(); const [h, m] = until.split(':').map(Number); const t = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate(), h, m)); if (h < 12 && n.getUTCHours() >= 12) t.setUTCDate(t.getUTCDate() + 1); return n >= t; };
  while (!stop()) { const q = await E.qualifyNew(Number(flag('qmax', '40')), Number(flag('qconc', '6'))); const b = await E.buildNext(Number(flag('max', '10')), Number(flag('conc', '5')), Number(flag('min', '55'))); if (!q.n && !b.built && !b.failed) await Bun.sleep(20000); } }
else if (cmd === 'crawl-loop') await E.crawlLoop({ shard: Number(flag('shard', '120')), par: Number(flag('par', '8')), until: untilFn() });
else if (cmd === 'build-set') { console.log(await E.buildSet(argv[1].split(',').filter(Boolean), Number(flag('conc', '16')), flag('out')!)); process.exit(0); }
else if (cmd === 'classify-set') { console.log(await E.classifySet(argv[1], Number(flag('conc', '32')), flag('out')!)); process.exit(0); }
else if (cmd === 'remote-classify-loop') await E.remoteClassifyLoop({ workers: (flag('workers', 'e1,e2') || '').split(','), batch: Number(flag('batch', '200')), conc: Number(flag('conc', '32')), until: untilFn() });
else if (cmd === 'remote-loop') await E.remoteLoop({ workers: (flag('workers', 'e1,e2,e3') || '').split(','), batch: Number(flag('batch', '16')), streams: Number(flag('streams', '2')), min: Number(flag('min', '50')), until: untilFn() });
else if (cmd === 'capture-loop') await E.captureLoop({ batch: Number(flag('batch', '30')), par: Number(flag('par', '16')), conc: Number(flag('conc', '6')), min: Number(flag('min', '50')), ahead: Number(flag('ahead', '900')), until: untilFn() });
else if (cmd === 'classify-loop') await E.classifyLoop({ conc: Number(flag('conc', '24')), until: untilFn() });
else if (cmd === 'build-loop') await E.buildLoop({ conc: Number(flag('conc', '10')), min: Number(flag('min', '50')), until: untilFn() });
else if (cmd === 'classify1') { const c = E.readCand(argv[1]); c.status = 'crawled'; console.log(JSON.stringify(await E.classify(c), null, 1).slice(0, 5000)); }
else if (cmd === 'build1') { const c = E.readCand(argv[1]); const d: any = await E.buildOne2(c); console.log(JSON.stringify({ slug: d.slug, show: d.show, why: d.why_likely_buyer, contact: d.contact, hero: d.hero, products: d.products.slice(0, 4), images: d.images.length, tz: d.timezone, city: d.city, ads: d.ads_active, secs: d.ecom.build_seconds }, null, 1)); }
else if (cmd === 'fixup') console.log(JSON.stringify(await E.fixup()));
else if (cmd === 'md') console.log(JSON.stringify(E.writeMd(argv.slice(1).filter(a => !a.startsWith('--')))));
else if (cmd === 'status') console.log(JSON.stringify(E.stats(), null, 1));
else if (cmd === 'show') console.log(JSON.stringify(E.readCand(E.reg(argv[1].replace(/^https?:\/\//, '').replace(/\/.*$/, ''))), null, 1));
else if (cmd === 'top') { const n = Number(argv[1] || 30); console.table(E.allCands().filter(c => c.status === 'qualified' || c.status === 'listed').sort((a, b) => b.score - a.score).slice(0, n).map(c => ({ domain: c.domain, status: c.status, seg: c.segment, score: c.score, cc: c.country, ads: c.ads?.active, video: c.ads?.video, products: c.products_count, email: c.emails?.[0]?.email, owner: c.owner?.name }))); }
else console.log('usage: harvest | add | qualify | build | run | status | show DOMAIN | top [N]');
