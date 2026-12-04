#!/usr/bin/env bun
// Greenlight hunter CLI. Usage:
//   bun hunter/cli.ts dossier URL [--segment S] [--kind smb|tech] [--city C] [--name N] [--slug S] [--fast]
//   bun hunter/cli.ts refresh SLUG[,SLUG] | --all     (re-check an existing dossier in place; evidence ids stay stable)
//   bun hunter/cli.ts ads --segment S[,S2]             (segment pool of long-running competitor ads)
//   bun hunter/cli.ts quotes|photos|fonts|show SLUG     (append more quotes / photos, download font files, makes-own check)
//   bun hunter/cli.ts batch FILE [--concurrency 4]        (FILE: lines "URL segment kind city")
//   bun hunter/cli.ts hunt --segment S --city C [--n 10] [--dossiers K] [--country US|AU]   (US: New York, Boston, San Francisco, Los Angeles; AU: Sydney, Melbourne)
//   bun hunter/cli.ts discover --country CC --city C --segment S   (lean: web search + plain fetch + Claude gateway; qualified sites with an e-mail go to RUNS/pipeline/night/queue-lean.tsv)
//   bun hunter/cli.ts dossier URL --lean --country CC --city C --segment S   (lean dossier: Keenable only for one Ad Library read and one review search)
//   bun hunter/cli.ts owner SLUG[,SLUG]                 (AU / US west: owner or founder name + public e-mail, appended)
//   bun hunter/cli.ts monitor create|pages|poll|backfill|serve|list
const argv = process.argv.slice(2);
if (!process.env.GL_NO_REEXEC && !(process.env.ANTHROPIC_BASE_URL && process.env.ANTHROPIC_API_KEY)) {
  const p = Bun.spawn(['hsec', 'exec', '--only', 'CLAUDE_GATEWAY_KEY', '--', 'claude-gateway', process.execPath, import.meta.path, ...argv], { stdio: ['inherit', 'inherit', 'inherit'], env: { ...process.env, GL_NO_REEXEC: '1' } });
  process.exit(await p.exited);
}
const flag = (k: string, d?: string) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const cmd = argv[0];
if (cmd === 'dossier') {
  const { buildDossier } = await import('./lib/dossier.ts');
  const { RUNS } = await import('./lib/util.ts');
  const d = await buildDossier(argv[1], { segment: flag('segment'), kind: flag('kind') as any, city: flag('city'), name: flag('name'), slug: flag('slug'), country: flag('country'), fast: argv.includes('--fast'), force: argv.includes('--force'), lean: argv.includes('--lean') } as any);
  console.log(JSON.stringify({ slug: d.slug, name: d.name, path: RUNS + '/biz/' + d.slug + '/dossier.json', reviews: d.reviews.length, images: d.images.length, history: d.history.length, own_ads: d.own_ads, competitor_ads: d.competitor_ads.length, score: d.signals.score, keenable: d.keenable }, null, 1));
} else if (cmd === 'batch') {
  const { runBatch } = await import('./lib/batch.ts');
  await runBatch(argv[1], Number(flag('concurrency', '4')), flag('country'));
} else if (cmd === 'hunt') {
  const { hunt } = await import('./lib/hunt.ts');
  const r = await hunt({ segment: flag('segment'), city: flag('city', 'Helsinki')!, n: Number(flag('n', '10')), dossiers: Number(flag('dossiers', '0')), country: flag('country') });
  console.log(JSON.stringify(r, null, 1));
} else if (cmd === 'list') {
  const { readdirSync, existsSync, readFileSync } = await import('fs');
  const { RUNS } = await import('./lib/util.ts');
  const B = RUNS + '/biz'; const rows: any[] = [];
  for (const s of readdirSync(B)) { const f = B + '/' + s + '/dossier.json'; if (s.startsWith('_') || !existsSync(f)) continue; try { const d = JSON.parse(readFileSync(f, 'utf8')); if (!d.keenable?.calls || d.slug !== s || d.standin) continue;
    rows.push({ slug: s, kind: d.kind, segment: d.segment, city: d.city, score: d.signals?.score, reviews: d.reviews?.length, photos: d.images?.filter((i: any) => ['product', 'place', 'people'].includes(i.kind)).length, history: d.history?.length, own_ads: d.own_ads?.running, comp_ads: d.competitor_ads?.length, longest_comp_days: Math.max(0, ...(d.competitor_ads || []).map((a: any) => a.days_running || 0)), ad_safe_quotes: (d.reviews || []).filter((r: any) => r.ad_safe).length, trigger: d.signals?.trigger ? 1 : 0, latlon: d.lat ? 1 : 0, geo: d.facts?.geo_precision, wall_ok: (d.images || []).filter((i: any) => ['product', 'place', 'people'].includes(i.kind)).length >= 4 && (d.brand?.colors || []).length > 0, calls: d.keenable.calls, cost: d.keenable.cost_usd, s: d.keenable.seconds }); } catch {} }
  rows.sort((a, b) => (b.score || 0) - (a.score || 0));
  const tot = { dossiers: rows.length, keenable_calls: rows.reduce((a, r) => a + r.calls, 0), keenable_usd: Math.round(rows.reduce((a, r) => a + (r.cost || 0), 0) * 1000) / 1000, segments: [...new Set(rows.map(r => r.segment))].length };
  if (argv.includes('--json')) console.log(JSON.stringify({ tot, rows }, null, 1)); else { console.log(JSON.stringify(tot)); console.table(rows); }
} else if (cmd === 'refresh') {
  const { refreshMany, hunterSlugs } = await import('./lib/refresh.ts');
  const slugs = argv.includes('--all') ? hunterSlugs() : (argv[1] || '').split(',').filter(Boolean);
  const r = await refreshMany(slugs, { geo: !argv.includes('--no-geo'), ads: !argv.includes('--no-ads'), llm: !argv.includes('--no-llm'), force: argv.includes('--force'), concurrency: flag('concurrency', '6'), country: flag('country') });
  console.log(JSON.stringify(r, null, 1));
} else if (cmd === 'quotes') {
  const { moreQuotesMany } = await import('./lib/quotes.ts'); const { refreshMany } = await import('./lib/refresh.ts');
  const slugs = (argv[1] || '').split(',').filter(Boolean); const r = await moreQuotesMany(slugs);
  await refreshMany(slugs, { geo: false, ads: false, force: true }); // tags the new quotes (about / ad_safe); ids stay
  console.log(JSON.stringify(r, null, 1));
} else if (cmd === 'products') {
  const { addProductsMany } = await import('./lib/products.ts'); const { hunterSlugs } = await import('./lib/refresh.ts'); const { readFileSync } = await import('fs'); const { RUNS } = await import('./lib/util.ts');
  const slugs = argv.includes('--thin') ? hunterSlugs().filter(s => { const d = JSON.parse(readFileSync(RUNS + '/biz/' + s + '/dossier.json', 'utf8')); return d.kind === 'smb' && (d.products || []).length < 3; }) : (argv[1] || '').split(',').filter(Boolean);
  console.log(JSON.stringify(await addProductsMany(slugs), null, 1));
} else if (cmd === 'photos') {
  const { morePhotos } = await import('./lib/morephotos.ts');
  console.log(JSON.stringify(await morePhotos(argv[1], flag('pages')?.split(',')), null, 1));
} else if (cmd === 'show') {
  const { classifyMany } = await import('./lib/show.ts'); const { hunterSlugs } = await import('./lib/refresh.ts');
  const r: any[] = await classifyMany(argv.includes('--all') ? hunterSlugs() : (argv[1] || '').split(',').filter(Boolean));
  console.log(JSON.stringify({ ok: r.filter(x => x?.ok).map(x => x.slug), not_ok: r.filter(x => x && !x.ok).map(x => x.slug + ': ' + (x.reasons || [x.error]).join(', ')) }, null, 1));
} else if (cmd === 'fonts') {
  const { addFontsMany } = await import('./lib/fonts.ts'); const { hunterSlugs } = await import('./lib/refresh.ts');
  console.log(JSON.stringify(await addFontsMany(argv.includes('--all') ? hunterSlugs() : (argv[1] || '').split(',').filter(Boolean)), null, 1));
} else if (cmd === 'ads') {
  const { buildAdPool } = await import('./lib/ads.ts');
  const segs = (flag('segment') || 'coffee-roastery').split(',');
  const { ccOf } = await import('./lib/util.ts'); const cc = flag('country') ? ccOf(flag('country')) : 'FI';
  const rs = await Promise.all(segs.map(s => buildAdPool(s, { cc })));
  console.log(JSON.stringify(rs.map(r => ({ segment: r.segment, seconds: r.seconds, keenable: r.keenable, kept: r.ads.length, checked: r.advertisers_checked, top: r.ads.slice(0, 6).map((a: any) => a.advertiser + ' (' + a.advertiser_domain + ') ' + a.days_running + ' d ' + a.format + (a.text ? ' "' + a.text.slice(0, 60) + '"' : '')) })), null, 1));
} else if (cmd === 'discover') {
  const { discover } = await import('./lib/lean.ts');
  console.log(JSON.stringify(await discover({ country: flag('country', 'US')!, city: flag('city')!, segment: flag('segment')!, queue: flag('queue') })));
} else if (cmd === 'owner') {
  const { addOwnerMany } = await import('./lib/owner.ts');
  console.log(JSON.stringify(await addOwnerMany((argv[1] || '').split(',').filter(Boolean)), null, 1));
} else if (cmd === 'uspins') {
  const { usPins } = await import('./lib/uspins.ts'); console.log(JSON.stringify(usPins(), null, 1));
} else if (cmd === 'table') {
  const { sourcedTable } = await import('./lib/table.ts');
  console.log(JSON.stringify(await sourcedTable(flag('segment', 'ceramics')!, flag('city', 'Helsinki')!), null, 1));
} else if (cmd === 'monitor') {
  const m = await import('./lib/monitor.ts');
  await m.main(argv.slice(1));
} else {
  console.log('usage: bun hunter/cli.ts dossier URL [--segment S --kind smb|tech --city C --fast --force] | refresh SLUG|--all | ads --segment S | quotes SLUG | photos SLUG | fonts SLUG|--all | show SLUG|--all | batch FILE | hunt [--segment S] --city C --n N | table | list [--json] | monitor create|pages|poll|backfill|serve|list');
}
