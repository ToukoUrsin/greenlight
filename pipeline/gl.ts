#!/usr/bin/env bun
// Greenlight conveyor belt.  bun pipeline/gl.ts help
import { join } from 'path';
import { RUNS, BIZ, ls, readJSON, readText, writeJSON, round, nonEmpty, exists, mkdirp, nowIso } from './lib/common.ts';
import { make, ingest, guardReason, gateOf, gateScore, protectedSlugs, type Mode, type MakeOpts } from './lib/make.ts';
import { findSlugForUrl, slugFromUrl, hostOf, REPO } from './lib/common.ts';
import { readLedger, LEDGER } from './lib/ledger.ts';
import { getFleet, setFleetSlots } from './lib/fleet.ts';
import { webInfo, statusPostFailures, type StatusJson } from './lib/status.ts';

const HELP = `gl: dossier -> storyboard -> music -> shots -> pick -> edit -> critique -> publish

  bun pipeline/gl.ts make URL_OR_SLUG [--fast] [--force[=stage,...]] [--standin[=stage,...]] [--real-only] [--shots N] [--slots N] [--no-critique] [--minutes N] [--rounds N]
      default = studio: the studio film agent (Fable 5.2) writes the ad; director critique; studio revise on the critic's notes until it passes
      (max --rounds, default 3); published only when critique PASS and score >= 7.5 with no legal flag, else stage failed (quality gate).
      --gate N (or env GL_GATE=N) sets the pass score, default 7.5. Under 7.0 the critic's own PASS (mean 7.0, sub-score floors) is not asked for:
      the score and the hard blocks decide. Hard blocks at any score: legal flag, stand-in footage, another brand's product shown as theirs,
      the business's own name or wordmark garbled. Env GL_SHOT_ENGINE=ltx25 sends every generated shot to LTX 2.5; GL_NO_STANDIN_SHOTS=1
      leaves a slot with no real take empty in studio mode instead of filling it with a moving still.
      --fast = live agent order: template edit, 4 shots, i2v from real photos, published first as a draft, critique after.
      Never touches greenlight-films / studio slugs (pipeline/lib/make.ts PROTECTED, RUNS/pipeline/protected.txt) or a bundle with
      studio.bundle.json (unless --studio).
  bun pipeline/gl.ts worker [--concurrency 2]  agent orders: poll web GET /api/agent/orders every 5 s, make --fast, POST making/done/failed with the slug
                                             (pipeline/worker.sh start|stop|status|log runs it detached)
  bun pipeline/gl.ts batch FILE|--all-dossiers [--watch] [--redo] [--include-tech] [--studio-tech] [--concurrency N] [--slots N] [--fast|--studio] [same flags]
                                             --all-dossiers: every real RUNS/biz dossier not yet published; --watch keeps adding new ones
  bun pipeline/gl.ts stats [--json]          minutes per ad, cost per ad (from RUNS/ledger.jsonl) -> RUNS/pipeline/stats.json
  bun pipeline/gl.ts status [SLUG]           table of RUNS/biz/*/status.json
  bun pipeline/gl.ts publish SLUG            POST the bundle to web /api/ingest/:slug
  bun pipeline/gl.ts review SLUG             6-frame contact sheet of final.mp4 -> RUNS/review/pipeline/<slug>.jpg

Stages skip what exists (resumable). --force=shots also redoes everything after shots.
A stage whose lane CLI is missing or fails runs a pipeline stand-in (marked in status.json 'standins' and the ledger),
unless --real-only. --standin=all forces stand-ins (pipeline self-test).`;

function parse(argv: string[]) {
  const pos: string[] = []; const f: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const [k, v] = a.slice(2).split('='); if (v !== undefined) f[k] = v; else if (['concurrency', 'shots', 'slots', 'minutes', 'rounds', 'gate'].includes(k) && argv[i + 1] && !argv[i + 1].startsWith('--')) f[k] = argv[++i]; else f[k] = true; }
    else pos.push(a);
  }
  return { pos, f };
}
const setOf = (v: string | true | undefined): Set<string> | 'all' | undefined => v === undefined ? undefined : v === true || v === 'all' ? 'all' : new Set(v.split(','));

function makeOpts(f: Record<string, string | true>): MakeOpts {
  // SPEC 13:10: studio is the default; the template edit stays only behind --fast (live agent orders). --template is a hidden test mode.
  const mode: Mode = f.fast ? 'fast' : f.template ? 'normal' : 'studio';
  if (f.slots) setFleetSlots(Number(f.slots));  return { mode, explicitStudio: !!f.studio, noGate: !!f['no-gate'], studioMinutes: f.minutes ? Number(f.minutes) : undefined, studioRounds: f.rounds ? Number(f.rounds) : undefined,
    force: setOf(f.force), standin: setOf(f.standin), realOnly: !!f['real-only'], shots: f.shots ? Number(f.shots) : mode === 'fast' ? 4 : undefined, noCritique: !!f['no-critique'] };
}

const fmtS = (s: number) => s >= 60 ? `${Math.floor(s / 60)}m${String(Math.round(s % 60)).padStart(2, '0')}s` : `${s.toFixed(0)}s`;

async function cmdMake(input: string, f: Record<string, string | true>) {
  const opts = makeOpts(f); const t0 = Date.now();
  let last = '';
  opts.tracker = t => t.listeners.push(s => {
    const line = `${fmtS((Date.now() - t0) / 1000).padStart(6)}  ${s.slug}  ${s.substage || s.stage}${s.shots_total ? ` shots ${s.shots_done}/${s.shots_total}` : ''}  ${Object.entries(s.stages || {}).filter(([, v]) => v.state !== 'pending').map(([k, v]) => k + ':' + v.state).join(' ')}`;
    if (line !== last) { console.log(line); last = line; }
  });
  const r = await make(input, opts);
  console.log(JSON.stringify(r));
  if ((r as any).refused) process.exit(3);
  if (!r.ok) process.exit(1);
}

async function cmdBatch(f: Record<string, string | true>, file?: string) {
  let inputs: string[] = [];
  const watch = !!f.watch; const allD = !!f['all-dossiers'] || file === '--all-dossiers' || watch;
  if (allD) inputs = readyDossiers(!!f.redo, !!f['include-tech']);
  else if (file) inputs = readText(file).split('\n').map(l => l.replace(/#.*/, '').trim()).filter(Boolean);
  if (!inputs.length && !watch) { console.error('batch: no inputs'); process.exit(2); }
  const conc = Number(f.concurrency || 4);
  const rows = new Map<string, { input: string; s?: StatusJson; res?: any; t0?: number }>();
  for (const i of inputs) rows.set(i, { input: i });
  const tty = process.stdout.isTTY; const t0 = Date.now();
  const draw = (compact = !tty) => {
    const fl = getFleet().stats();
    const lines = [`gl batch  ${inputs.length} ads  concurrency ${conc}  fleet ${getFleet().name}:${getFleet().slots} running ${fl.running} queued ${fl.queued}  elapsed ${fmtS((Date.now() - t0) / 1000)}`,
      'slug                         stage        shots   time    cost$   note'];
    let queuedN = 0;
    for (const r of rows.values()) {
      if (compact && !r.t0) { queuedN++; continue; }
      const s = r.s; const st = r.res ? (r.res.ok ? 'published' : 'FAILED') : s ? (s.substage || s.stage) : 'queued';
      const time = r.t0 ? fmtS(((r.res ? r.t0 + r.res.seconds * 1000 : Date.now()) - r.t0) / 1000) : '';
      const note = r.res?.error?.slice(0, 50) || (s?.standins?.length ? 'standin:' + s.standins.join(',') : '');
      lines.push(`${(s?.slug || r.input).slice(0, 28).padEnd(29)}${st.padEnd(13)}${(s?.shots_total ? `${s.shots_done}/${s.shots_total}` : '').padEnd(8)}${time.padEnd(8)}${(s?.cost_total_usd ?? 0).toFixed(3).padStart(6)}   ${note}`);
    }
    if (queuedN) lines.push(`(${queuedN} queued)`);
    if (tty) process.stdout.write('\x1b[H\x1b[2J' + lines.join('\n') + '\n');
    return lines;
  };
  const postFleet = () => { const { url, key } = webInfo(); if (!url) return; const fl = getFleet().stats();
    fetch(url + '/api/fleet', { method: 'POST', headers: { 'content-type': 'application/json', 'x-gl-key': key }, body: JSON.stringify({ at: nowIso(), backend: getFleet().name, slots: getFleet().slots, ...fl, ads_total: inputs.length, ads_running: [...rows.values()].filter(r => r.t0 && !r.res).length, ads_done: [...rows.values()].filter(r => r.res?.ok).length, ads_failed: [...rows.values()].filter(r => r.res && !r.res.ok).length }), signal: AbortSignal.timeout(3000) }).catch(() => {}); };
  const timer = setInterval(() => { draw(); postFleet(); }, tty ? 1000 : 3000);
  let lastPrinted = '';
  const logTimer = tty ? null : setInterval(() => { const l = draw().join('\n'); if (l !== lastPrinted) { console.log(l + '\n'); lastPrinted = l; } }, 15000);
  const queue = [...inputs];
  if (watch) setInterval(() => { for (const s of readyDossiers(false, !!f['include-tech'])) if (!rows.has(s)) { rows.set(s, { input: s }); inputs.push(s); queue.push(s); } }, 20000);
  await Promise.all(Array.from({ length: watch ? conc : Math.min(conc, queue.length) }, async () => {
    while (queue.length || watch) {
      if (!queue.length) { await new Promise(r => setTimeout(r, 5000)); continue; }
      const input = queue.shift()!; const row = rows.get(input)!; row.t0 = Date.now();
      const opts = makeOpts(f); opts.tracker = t => t.listeners.push(s => { row.s = { ...s }; });
      if (f['studio-tech'] && readJSON<any>(join(BIZ, input, 'dossier.json'), {} as any).kind === 'tech') opts.mode = 'studio';   // sponsor / tech-launch ads go to the studio film agent
      try { row.res = await make(input, opts); } catch (e: any) { row.res = { ok: false, error: String(e?.message || e), seconds: (Date.now() - row.t0) / 1000 }; }
      if (watch && /another gl \(pid/.test(row.res?.error || '')) { rows.delete(input); }   // someone else is on it: the watcher picks it up again later
    }
  }));
  clearInterval(timer); if (logTimer) clearInterval(logTimer); postFleet();
  console.log(draw().join('\n'));
  const res = [...rows.values()].map(r => r.res);
  const out = { at: nowIso(), ads: inputs.length, ok: res.filter(r => r?.ok).length, wall_s: round((Date.now() - t0) / 1000, 1), concurrency: conc, slots: getFleet().slots, results: res };
  writeJSON(join(RUNS, 'pipeline', 'batches', out.at.replace(/[:.]/g, '-') + '.json'), out);
  console.log(JSON.stringify({ ads: out.ads, ok: out.ok, wall_s: out.wall_s }));
}

/** dossiers that are real (not a lane's stand-in) and not yet published; --redo includes published ones */
function readyDossiers(redo: boolean, tech = false): string[] {
  return ls(BIZ).filter(s => {
    if (s.startsWith('_') || s.startsWith('standin')) return false;
    if (guardReason(s)) return false;   // greenlight-films / studio slugs are never queued (SPEC 13:10)
    if ((d.show ?? d.signals?.show)?.ok === false) return false;   // SPEC 13:05 point 5: hunter says we may not show this business (retailer, people, third-party IP)
    const d = readJSON<any>(join(BIZ, s, 'dossier.json'), null as any); if (!d || d.standin) return false;
    if (d.kind === 'tech' && !tech) return false;   // sponsor / tech ads are the studio lane's unless --include-tech
    const st = readJSON<any>(join(BIZ, s, 'status.json'), null as any);
    return redo || st?.stage !== 'published';
  });
}

export function computeStats() {
  // other lanes append too (studio: minutes + list_price_usd): normalise to seconds + cost_usd
  const L = readLedger().map((l: any) => ({ ...l, seconds: Number(l.seconds ?? (l.minutes != null ? l.minutes * 60 : 0)) || 0, cost_usd: Number(l.cost_usd ?? l.list_price_usd ?? 0) || 0 }));
  const totals = L.filter(l => l.stage === 'total');
  const byStage: Record<string, { n: number; seconds: number; cost: number; standin: number }> = {};
  for (const l of L) { if (l.stage === 'total' || l.stage === 'first_preview' || l.skipped) continue; const b = (byStage[l.stage] ||= { n: 0, seconds: 0, cost: 0, standin: 0 }); b.n++; b.seconds += Number(l.seconds) || 0; b.cost += Number(l.cost_usd) || 0; if (l.standin) b.standin++; }
  for (const b of Object.values(byStage)) { b.seconds = round(b.seconds / b.n, 1); b.cost = round(b.cost / b.n, 4); }
  // per ad: latest successful total per slug, plus the summed stage costs of every run of that ad (resumes add up)
  const perAd: Record<string, any> = {};
  for (const l of L) { if (l.stage === 'total' || l.stage === 'first_preview' || l.skipped) continue; const a = (perAd[l.slug] ||= { slug: l.slug, work_s: 0, cost_usd: 0, gpu_s: 0, standin_stages: new Set() }); a.work_s += Number(l.seconds) || 0; a.cost_usd += Number(l.cost_usd) || 0; a.gpu_s += Number(l.gpu_seconds) || 0; if (l.standin) a.standin_stages.add(l.stage); }
  for (const t of totals) if (t.ok && perAd[t.slug]) { const a = perAd[t.slug]; a.last_run_s = t.seconds; a.mode = t.mode; a.published = true; a.standin_now = !!t.standin; a.standin_stages = new Set(); if (t.standin) for (const s of String(t.note || '').replace('stand-ins: ', '').split(',')) if (s && s !== 'publish') a.standin_stages.add(s); }
  for (const a of Object.values(perAd) as any[]) if (!a.published) a.standin_stages = new Set();
  const ads = Object.values(perAd).map((a: any) => ({ ...a, work_s: round(a.work_s, 1), cost_usd: round(a.cost_usd, 4), gpu_s: round(a.gpu_s, 1), standin_stages: [...a.standin_stages] }));
  const pub = ads.filter(a => a.published); const real = pub.filter(a => !a.standin_stages.length);
  const med = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const fast = totals.filter(t => t.ok && t.mode === 'fast' && (t as any).from_scratch).map(t => t.seconds);
  const firstPrev = L.filter(l => l.stage === 'first_preview' && l.ok).map(l => l.seconds);
  // demo-safe numbers (review 11:08 MAJOR 4): per mode, from-scratch only, and only ads that pass the gate count as made
  const okRuns = (m: string) => totals.filter(t => t.ok && t.mode === m && !String(t.slug).startsWith('_'));
  const fastRuns = okRuns('fast').filter(t => (t as any).from_scratch);
  const fastPrev = fastRuns.map(t => Number((t as any).first_preview_s) || L.find(l => l.stage === 'first_preview' && l.ok && l.run_id === t.run_id)?.seconds).filter((x): x is number => !!x);
  const films = L.filter(l => l.stage === 'film' && !(l as any).corrected && !String(l.slug).startsWith('_'));   // studio lane: one line per film run
  const studioRuns = okRuns('studio');
  const gatePassed = ls(BIZ).filter(s => !s.startsWith('_') && !s.startsWith('standin') && nonEmpty(join(BIZ, s, 'final.mp4')) && gateOf(join(BIZ, s)).pass);
  const r2 = (x: number | null) => x === null ? null : round(x, 2);
  const modes = {
    fast_live_from_url: { runs: fastRuns.length, preview_minutes_median: r2(fastPrev.length ? med(fastPrev)! / 60 : null), preview_minutes_best: r2(fastPrev.length ? Math.min(...fastPrev) / 60 : null),
      final_minutes_median: r2(fastRuns.length ? med(fastRuns.map(t => Number((t as any).published_s) || t.seconds))! / 60 : null), final_minutes_best: r2(fastRuns.length ? Math.min(...fastRuns.map(t => Number((t as any).published_s) || t.seconds)) / 60 : null),
      cost_usd_median: fastRuns.length ? round(med(fastRuns.map(t => Number(t.cost_usd) || 0))!, 3) : null, note: 'gl make URL --fast from a URL nobody prepared; published as a draft, critique after' },
    studio_film: { films: films.length, minutes_median: r2(films.length ? med(films.map(l => l.seconds))! / 60 : null), cost_usd_median_list: films.length ? round(med(films.map(l => l.cost_usd))!, 2) : null,
      pipeline_runs: studioRuns.length, pipeline_cost_usd_median_list: studioRuns.length ? round(med(studioRuns.map(t => Number(t.cost_usd) || 0))!, 2) : null, pipeline_minutes_median: r2(studioRuns.length ? med(studioRuns.map(t => t.seconds))! / 60 : null),
      note: 'studio film agent (Fable 5.2) per film; tokens at list price, the runs are on the Claude gateway' },
  };
  const st = {
    at: nowIso(), ads_passing_gate: gatePassed.length, ads_passing_gate_slugs: gatePassed, gate: `${gateScore() >= 7 ? 'critique PASS, ' : ''}score >= ${gateScore()}, no hard block (legal flag, stand-ins, another brand's product, own name garbled), verdict newer than final.mp4`, modes,
    studio_failed_gate: totals.filter(t => !t.ok && t.mode === 'studio' && /failed_gate/.test(String(t.note || ''))).length,
    ads_published: pub.length, ads_published_real: real.length, runs: totals.length, runs_failed: totals.filter(t => !t.ok).length,
    minutes_per_ad_median: med(pub.map(a => a.work_s / 60)) !== null ? round(med(pub.map(a => a.work_s / 60))!, 2) : null,
    minutes_per_ad_real_median: real.length ? round(med(real.map(a => a.work_s / 60))!, 2) : null,
    fast_run_minutes_median: fast.length ? round(med(fast)! / 60, 2) : null, fast_run_minutes_best: fast.length ? round(Math.min(...fast) / 60, 2) : null,
    first_preview_minutes_best: firstPrev.length ? round(Math.min(...firstPrev) / 60, 2) : null, first_preview_minutes_median: firstPrev.length ? round(med(firstPrev)! / 60, 2) : null,
    cost_per_ad_usd_mean: pub.length ? round(pub.reduce((a, b) => a + b.cost_usd, 0) / pub.length, 4) : null,
    cost_per_ad_real_usd_mean: real.length ? round(real.reduce((a, b) => a + b.cost_usd, 0) / real.length, 4) : null,
    gpu_seconds_total: round(L.reduce((a, l) => a + (!l.skipped && l.stage !== 'total' ? l.gpu_seconds || 0 : 0), 0), 1),
    by_stage: byStage, ads,
    note: 'Measured from RUNS/ledger.jsonl. work_s sums stage wall time over every run of an ad (resumes add up). Cost = GPU seconds x machine USD/h from RUNS/gpu/machines.json + Keenable per-call cost + tokens at list price (pipeline/prices.json). Ads with standin_stages used pipeline stand-ins for those stages.',
  };
  writeJSON(join(RUNS, 'pipeline', 'stats.json'), st);
  return st;
}

function cmdStats(f: Record<string, string | true>) {
  const st = computeStats();
  if (f.json) { console.log(JSON.stringify(st, null, 2)); return; }
  const m = st.modes;
  console.log(`ads passing the gate (${st.gate}): ${st.ads_passing_gate}  ${st.ads_passing_gate_slugs.join(' ')}`);
  console.log(`live (--fast, from a URL): ${m.fast_live_from_url.runs} runs, draft preview median ${m.fast_live_from_url.preview_minutes_median ?? '-'} min (best ${m.fast_live_from_url.preview_minutes_best ?? '-'}), final published median ${m.fast_live_from_url.final_minutes_median ?? '-'} min (best ${m.fast_live_from_url.final_minutes_best ?? '-'}; older runs count until critique end), cost median $${m.fast_live_from_url.cost_usd_median ?? '-'}`);
  console.log(`studio (default gl make: film + critique + revise rounds, published only past the gate): ${m.studio_film.pipeline_runs} published, median ${m.studio_film.pipeline_minutes_median ?? '-'} min and $${m.studio_film.pipeline_cost_usd_median_list ?? '-'} (list price, Claude gateway) per ad, ${st.studio_failed_gate} failed the gate`);
  console.log(`film-agent runs in the ledger (films and revisions, all lanes): ${m.studio_film.films}, median ${m.studio_film.minutes_median ?? '-'} min, $${m.studio_film.cost_usd_median_list ?? '-'} list price each (Claude gateway)`);
  console.log('--- all runs, mixed modes (not for the demo) ---');
  console.log(`ads published ${st.ads_published} (all-real ${st.ads_published_real}), runs ${st.runs}, failed ${st.runs_failed}`);
  console.log(`minutes per ad (median) ${st.minutes_per_ad_median ?? '-'}  all-real ${st.minutes_per_ad_real_median ?? '-'}  fast run median ${st.fast_run_minutes_median ?? '-'} best ${st.fast_run_minutes_best ?? '-'}`);
  console.log(`cost per ad USD (mean) ${st.cost_per_ad_usd_mean ?? '-'}  all-real ${st.cost_per_ad_real_usd_mean ?? '-'}  GPU seconds total ${st.gpu_seconds_total}`);
  console.log('stage          n   avg s   avg $    stand-in');
  for (const [k, b] of Object.entries(st.by_stage)) console.log(`${k.padEnd(13)}${String(b.n).padStart(3)}${String(b.seconds).padStart(8)}${b.cost.toFixed(4).padStart(9)}   ${b.standin}`);
  console.log('-> ' + join(RUNS, 'pipeline', 'stats.json'));
}


function liveLock(slug: string): boolean {
  const pid = Number(readText(join(BIZ, slug, '.gl.lock')).trim()); if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}
/** agent orders (SPEC 12:57): poll web GET /api/agent/orders, make each paid queued order with --fast, POST making/done/failed with the slug */
async function cmdWorker(f: Record<string, string | true>) {
  const { url: W, key } = webInfo(); if (!W) { console.error('no RUNS/env/web_url'); process.exit(2); }
  const conc = Number(f.concurrency || 2);
  const H = { 'content-type': 'application/json', 'x-gl-key': key };
  const mine = new Map<string, string>();                              // order id -> slug, being made here
  const waiting = new Map<string, string>();                           // order id -> studio slug whose film is not finished yet
  const post = (id: string, body: any) => fetch(`${W}/api/agent/orders/${id}`, { method: 'POST', headers: H, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) }).then(r => r.ok).catch(() => false);
  const wlog = (...a: any[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
  const existing = (slug: string) => {
    const dir = join(BIZ, slug); if (!nonEmpty(join(dir, 'final.mp4')) || !nonEmpty(join(dir, 'preview.mp4'))) return null;
    const st = readJSON<any>(join(dir, 'status.json'), null as any); const studio = exists(join(dir, 'studio.bundle.json'));
    return studio || st?.stage === 'published' ? { studio, gate: gateOf(dir) } : null;
  };
  wlog(`worker: polling ${W}/api/agent/orders every 5 s, ${conc} at a time`);
  let lastErr = '';
  for (;;) {
    let orders: any[] = [];
    try { const r = await fetch(`${W}/api/agent/orders`, { headers: H, signal: AbortSignal.timeout(8000) }); orders = ((await r.json()) as any).orders || []; lastErr = ''; }
    catch (e: any) { const m = String(e?.message || e); if (m !== lastErr) wlog('poll failed:', m); lastErr = m; }
    for (const [id, slug] of waiting) if (existing(slug) && await post(id, { status: 'done', slug, note: `studio film finished: /v/${slug}` })) { waiting.delete(id); wlog(id, 'done (studio film)', slug); }
    // an order left 'making' by a worker that was stopped (restart, crash) is taken again when no gl process holds its slug
    const orphan = (o: any) => o.status === 'making' && String(o.note || '').startsWith('gl make') && o.slug && !liveLock(o.slug);
    const queued = orders.filter(o => (o.status === 'queued' || orphan(o)) && o.payment?.state === 'paid' && !mine.has(o.id) && !waiting.has(o.id)).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    for (const o of queued) {
      if (mine.size >= conc) break;
      const slug = findSlugForUrl(o.url) || slugFromUrl(o.url);
      if ([...mine.values()].includes(slug)) continue;                 // same business ordered twice: the second gets the first one's ad
      if (/(^|\.)example\.(com|org|net)$/i.test(hostOf(o.url))) { await post(o.id, { status: 'failed', note: 'example domain: not a business' }); continue; }
      const ex = existing(slug);
      if (ex) { await post(o.id, { status: 'done', slug, note: `ad already made (${ex.studio ? 'studio film' : 'pipeline'}): /v/${slug}` }); wlog(o.id, 'done (existing ad)', slug); continue; }
      if (guardReason(slug)) { await post(o.id, { status: 'making', slug, note: 'in production by the studio film workflow; delivered when its film is finished' }); waiting.set(o.id, slug); wlog(o.id, 'waiting for studio film', slug); continue; }
      mine.set(o.id, slug);
      await post(o.id, { status: 'making', slug, note: 'gl make --fast (live mode: draft preview first, critique after)' });
      wlog(o.id, 'making', o.url, '->', slug);
      (async () => {
        const opts = makeOpts({ ...f, fast: true }); opts.order_id = o.id;
        // the order is done the moment the ad is on the web (publish), not after the critique that follows it
        let pubRunning = false, early = false; const t0o = Date.now();
        opts.tracker = t => t.listeners.push(s => {
          const st = s.stages?.publish?.state;
          if (st === 'running') pubRunning = true;
          if (pubRunning && st === 'done' && !early) { early = true; const m = ((Date.now() - t0o) / 60000).toFixed(1); post(o.id, { status: 'done', slug: s.slug, note: `made in ${m} min: /v/${s.slug}` }); wlog(o.id, 'done (published)', s.slug, m + ' min'); }
        });
        let r: any; try { r = await make(o.url, opts); } catch (e: any) { r = { ok: false, slug, error: String(e?.message || e) }; }
        const min = r.seconds ? (r.seconds / 60).toFixed(1) : '?';
        let refund = '';
        if (!r.ok && o.payment?.transaction_id) {   // a failed order gives the credit back (creem lane: credit-reverse)
          const p = Bun.spawnSync(['bun', 'creem/cli.ts', 'credit-reverse', o.payment.transaction_id], { cwd: REPO, stdout: 'pipe', stderr: 'pipe' });
          refund = p.exitCode === 0 ? ' (credit refunded)' : ' (credit refund failed: ' + p.stderr.toString().slice(-120) + ')';
        }
        const ok = early && r.ok ? true : await post(o.id, r.ok ? { status: 'done', slug: r.slug, note: `made in ${min} min: /v/${r.slug}` } : { status: 'failed', slug: r.slug, note: String(r.error || '').slice(0, 180) + refund });
        wlog(o.id, r.ok ? 'done' : 'FAILED', r.slug, min + ' min', r.error ? String(r.error).slice(0, 120) : '', ok ? '' : '(status POST failed)');
        mine.delete(o.id);
      })();
    }
    await Bun.sleep(5000);
  }
}

function cmdStatus(slug?: string) {
  const slugs = slug ? [slug] : ls(BIZ);
  for (const s of slugs) { const j = readJSON<any>(join(BIZ, s, 'status.json'), null); if (!j) continue;
    console.log(`${s.padEnd(28)} ${(j.substage && j.stage !== 'published' ? j.substage : j.stage).padEnd(11)} ${String(j.minutes ?? '').padStart(6)} min  $${(j.cost_total_usd ?? 0).toFixed(3)}  ${j.standins?.length ? 'standins:' + j.standins.join(',') : ''} ${j.error ? 'ERR ' + j.error.slice(0, 80) : ''}`); }
}

// Ctrl-C / kill: mark every ad in flight as failed (interrupted) so status.json and the web do not show it running forever
const live = new Set<any>();
(globalThis as any).__glLive = live;
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { for (const t of live) try { t.set({ stage: 'failed', error: 'interrupted (' + sig + ')' }); } catch {} setTimeout(() => process.exit(130), 300); });

const { pos, f } = parse(process.argv.slice(2));
const [cmd, arg] = pos;
// --gate N: the pass score for this run (same as env GL_GATE; default 7.5). gateOf in pipeline/lib/make.ts reads it at call time.
if (f.gate !== undefined) { const g = Number(f.gate); if (f.gate === true || !(g > 0 && g <= 10)) { console.error('--gate needs a score between 0 and 10'); process.exit(2); } process.env.GL_GATE = String(g); }
switch (cmd) {
  case 'make': if (!arg) { console.error(HELP); process.exit(2); } await cmdMake(arg, f); break;
  case 'batch': await cmdBatch(f, arg); break;
  case 'worker': await cmdWorker(f); break;
  case 'stats': cmdStats(f); break;
  case 'status': cmdStatus(arg); break;
  case 'review': { // 1 fps contact sheet of final.mp4 + black-frame check -> RUNS/review/pipeline/<slug>.jpg / <slug>.review.json
    const dir = join(BIZ, arg!); const src = ['final.mp4', 'preview.mp4'].map(x => join(dir, x)).find(nonEmpty);
    if (!src) { console.error('no final.mp4'); process.exit(1); }
    const { reviewFilm } = await import('./lib/review.ts');
    const r = await reviewFilm(arg!, src);
    console.log(JSON.stringify(r, null, 2)); if (r.black.length) process.exit(4); break;
  }
  case 'publish': { const why = guardReason(arg!, { explicitStudio: !!f.studio }); if (why) { console.error('refused: ' + why); process.exit(3); }
    const r = await ingest(arg!); console.log(JSON.stringify(r)); if (!r.ok) process.exit(1); break; }
  default: console.log(HELP);
}
