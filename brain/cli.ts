#!/usr/bin/env bun
// brain: the one learning loop over the whole pipeline. For agents: a CLI, JSON and short markdown. No dashboard.
//
//   bun brain/cli.ts cycle [--no-llm] [--no-post]   one full learning cycle over everything on disk now
//                                                   -> RUNS/brain/state.json, changes.jsonl, hunt.json, creative.json, dataset.json, offers.json, money.json,
//                                                      brain/LESSONS.md, brain/LOOP.md, and POST <web>/api/learn {brain}
//   bun brain/cli.ts explain [--json]               the loop in plain words, with today's numbers
//   bun brain/cli.ts changes [--n 30]               what it changed its mind about, newest last
//   bun brain/cli.ts next [--n 10]                  who to film and who to hunt next
//   bun brain/cli.ts watch --every 15 --until 16:00 run cycle on a timer (UTC), then stop
import { BRAIN, REPO, RUNS, WALL_BAR, readJson, readJsonl, readText, writeJson, writeText, appendJsonl, arg, flag, hhmm, ls, existsSync, type Belief } from './lib.ts';
import { collectAds, collectEvents, collectLedger, collectLearn, collectScout, collectCandidates, collectFilmsDone, firstScore, type Ad } from './collect.ts';
import { hunt, creative, craft, models, price, money, type Stage } from './stages.ts';
import { collectPlans, planLessons } from './plans.ts';
import { clusterWithFable, markAdoption, measure, mustFixes, writeLessonsMd } from './lessons.ts';

const cmd = process.argv[2] ?? 'explain';

// The Fable call that writes the rules needs the Claude gateway: re-run this CLI under it (same pattern as hunter/cli.ts).
if (cmd === 'cycle' && !flag('no-llm') && !(process.env.ANTHROPIC_BASE_URL && process.env.ANTHROPIC_API_KEY) && !process.env.GL_NO_REEXEC) {
  const p = Bun.spawn(['hsec', 'exec', '--only', 'CLAUDE_GATEWAY_KEY', '--', 'claude-gateway', process.execPath, import.meta.path, ...process.argv.slice(2)], { stdio: ['inherit', 'inherit', 'inherit'], env: { ...process.env, GL_NO_REEXEC: '1' } });
  process.exit(await p.exited);
}

type State = { at: string; cycle: number; started: string; summary: string; inventory: Record<string, any>; stages: Record<string, Omit<Stage, 'beliefs' | 'detail'> & { last_change: { at: string; cycle: number; what: string } | null; beliefs: Belief[] }>; outputs: Record<string, string>; honest: string[]; senses?: { sponsor: string; sense: string; used_for: string; today: string; signal: string; source: string }[] };

// What is new since the last cycle, per kind of evidence. This is the "why" of every change.
const STAGE_INPUTS: Record<string, string[]> = { hunt: ['critiques', 'events_real', 'dossiers', 'scout_backtest_businesses', 'scout_prior', 'dossiers_running_ads', 'candidates'], creative: ['critiques', 'events_real', 'storyboards', 'plans_judged'], craft: ['critiques', 'revision_notes', 'lessons', 'adopted', 'films_with_lessons'], models: ['critiques', 'events_real', 'learn_results', 'ltx_clips'], price: ['events_real', 'events_test'], money: ['ledger_rows', 'gpu_rows', 'critiques'] };
const BELIEF_INPUTS: Record<string, string[]> = { 'creative.plan': ['plans_judged', 'plans'], 'creative.thumb': ['plans_judged'], 'hunt.prior': ['scout_backtest_businesses', 'scout_prior'], 'hunt.scout_model': ['scout_backtest_businesses'], 'hunt.runs_ads_rule': ['dossiers_running_ads', 'dossiers'], 'models.lora': ['learn_results'], 'models.serve': ['learn_results'], 'models.next_dataset_gate': ['learn_results'], 'models.wan': ['learn_results'], 'craft.top_must_fixes': ['critiques', 'revision_notes'], 'craft.lessons': ['lessons', 'revision_notes', 'critiques'], 'craft.adopted': ['adopted', 'films_with_lessons'], 'price.': ['events_real', 'events_test'] };
function delta(prev: Record<string, any> | undefined, cur: Record<string, any>, keys: string[]): string {
  const out: string[] = [];
  for (const k of keys) {
    const a = prev?.[k], b = cur[k];
    if (Array.isArray(b)) { const old = new Set<string>(Array.isArray(a) ? a : []), add = b.filter((x: string) => !old.has(x)); if (add.length) out.push('+' + add.length + ' ' + k.replace(/_/g, ' ') + ' (' + add.slice(0, 6).join(', ') + (add.length > 6 ? ', ...' : '') + ')'); }
    else if (typeof b === 'number') { const d = b - (typeof a === 'number' ? a : 0); if (d !== 0) out.push((d > 0 ? '+' : '') + d + ' ' + k.replace(/_/g, ' ') + ' (now ' + b + ')'); }
    else if (JSON.stringify(a) !== JSON.stringify(b)) out.push(k.replace(/_/g, ' ') + ': ' + JSON.stringify(a ?? null) + ' -> ' + JSON.stringify(b));
  }
  return out.join('; ');
}

// One cycle at a time: two at once would each call Fable, write their own rules and log the same change twice.
const LOCK = BRAIN + '/cycle.lock';
async function takeLock(): Promise<boolean> {
  for (let i = 0; i < 40; i++) {
    const l = readJson<{ pid: number; at: string }>(LOCK);
    if (!l || Date.now() - new Date(l.at).getTime() > 8 * 60000) { writeJson(LOCK, { pid: process.pid, at: new Date().toISOString() }); return true; }
    await new Promise((r) => setTimeout(r, 6000));
  }
  return false;
}
async function cycle() {
  if (!(await takeLock())) { console.error('another brain cycle has been running for 4 minutes: not starting a second one'); process.exit(3); }
  try { await cycleBody(); } finally { try { (await import('node:fs')).unlinkSync(LOCK); } catch { /* already gone */ } }
}
async function cycleBody() {
  const t0 = Date.now(), prev = readJson<State>(BRAIN + '/state.json'), n = (prev?.cycle ?? 0) + 1, now = new Date().toISOString();
  const ads = collectAds(), ev = await collectEvents(), ledger = collectLedger(), learn = collectLearn(), scout = collectScout(), cands = collectCandidates(), done = collectFilmsDone();

  // craft first: cluster the must-fixes (Fable, only when there are new ones), then see which lessons reached a brief
  let lessonNote = 'skipped (--no-llm)';
  if (!flag('no-llm')) { try { const r = await clusterWithFable(ads, n, flag('force-lessons')); lessonNote = r.note; } catch (e: any) { lessonNote = 'clustering failed: ' + String(e?.message ?? e).slice(0, 200); } }
  const book = markAdoption(ads);

  const plans = collectPlans(), planL = planLessons(plans, (slug) => ads.find((a) => a.slug === slug)?.segment);
  const stages: Stage[] = [hunt(ads, ev.events, scout, cands), creative(ads, ev.events, planL), craft(ads, book), models(ads, ev.events, learn), price(ads, ev.events, ev.stats), money(ads, ledger, learn)];
  writeLessonsMd(book, mustFixes(ads), measure(ads, book));

  const inventory = {
    dossiers: ads.length, storyboards: ads.filter((a) => a.board).length, finals: ads.filter((a) => a.has_final).length,
    critiques: ads.flatMap((a) => a.critiques.filter((c) => !Number.isNaN(c.score)).map((c) => a.slug + ' ' + (c.source === 'studio-critic' ? 'critic ' + c.critic + ' ' : '') + 'r' + c.round + ' ' + (Number.isNaN(c.score) ? '?' : c.score))).sort(),
    events_real: ev.events.filter((e) => !e.test).length, events_test: ev.events.filter((e) => e.test).length, events_live: ev.live,
    ledger_rows: ledger.rows.length, gpu_rows: ledger.gpu.length, candidates: cands.length, films_done: done.length,
    scout_prior: scout.prior ? Object.keys(scout.prior).length : 0, scout_files: scout.files.length, scout_backtest_businesses: scout.backtest?.businesses ?? 0, scout_monitors: scout.monitors.length,
    dossiers_running_ads: ads.filter((a) => (a.dossier.own_ads_running ?? 0) > 0).length, revision_notes: ads.flatMap((a) => a.critiques.filter((c) => c.critic === 'revise-note').map((c) => a.slug + ' r' + c.round + ' (' + c.fixes.length + ' notes)')).sort(),
    plans_judged: plans.filter((p) => p.complete).map((p) => p.slug),
    plans: ads.filter((a) => existsSync(RUNS + '/biz/' + a.slug + '/plan/PLAN.md')).map((a) => a.slug), plan_judge_files: ads.reduce((n0, a) => n0 + ls(RUNS + '/biz/' + a.slug + '/plan').filter((f) => /^judge-.*\.md$/.test(f)).length, 0),
    lessons: book.lessons.map((l) => l.id), adopted: book.lessons.filter((l) => l.adopted_at).map((l) => l.id), films_with_lessons: ads.filter((a) => a.lessons_in_prompt.length).map((a) => a.slug),
    learn_results: learn.rounds.filter((r: any) => r.results).map((r: any) => r.round), ltx_clips: (stages[3].detail.picks as any[]).length,
  };

  // changes: one line per belief whose value moved, with before, after and why
  const before = new Map<string, Belief>(); for (const s of Object.values(prev?.stages ?? {})) for (const b of s.beliefs ?? []) before.set(b.key, b);
  const changes: any[] = [];
  for (const s of stages) for (const b of s.beliefs) {
    const o = before.get(b.key); if (o && JSON.stringify(o.value) === JSON.stringify(b.value)) continue;
    if (!o && (b.value === null || (Array.isArray(b.value) && !b.value.length))) continue;      // nothing believed yet is not a change of mind
    const own = Object.entries(BELIEF_INPUTS).find(([p]) => b.key.startsWith(p))?.[1];      // the evidence this one belief rests on, before the stage's whole list
    const why = (own && delta(prev?.inventory, inventory, own)) || delta(prev?.inventory, inventory, STAGE_INPUTS[s.stage] ?? []);
    changes.push({ at: now, cycle: n, stage: s.stage, key: b.key, before: o ? o.value : null, after: b.value, before_text: o?.text ?? null, after_text: b.text, signal: b.signal, evidence_n: b.n, why: !prev ? 'first cycle: read everything on disk' : (!o ? 'brain started tracking this in this cycle. ' : '') + (why || 'no new evidence in this stage\'s inputs: the rule or its reader changed in brain/ code') });
  }
  for (const c of changes) appendJsonl(BRAIN + '/changes.jsonl', c);

  const outputs = { state: BRAIN + '/state.json', changes: BRAIN + '/changes.jsonl', hunt: BRAIN + '/hunt.json', creative: BRAIN + '/creative.json', lessons: REPO + '/brain/LESSONS.md', lessons_json: BRAIN + '/lessons.json', dataset: BRAIN + '/dataset.json', offers: BRAIN + '/offers.json', money: BRAIN + '/money.json', loop: REPO + '/brain/LOOP.md', api: readText(RUNS + '/env/web_url').trim().replace(/\/$/, '') + '/api/learn (key "brain")' };
  const head = (s: Stage) => ({ updated_at: now, cycle: n, stage: s.stage, policy: s.policy, signal: s.signal, signal_note: s.signal_note, evidence: s.evidence });
  const [H, C, , M, P, $] = stages;
  writeJson(outputs.hunt, { ...head(H), note: 'segments[].share has the same meaning as RUNS/learn/arms.json segments[].share (budget share of the next hunt). film_next = dossiers without a film; hunt_next = hunted candidates without a dossier. In segments[].real and .test, "sent" counts buyer pages that exist (the unit of the funnel, as in learn/bandit.ts): nothing has been sent to any business.', segments: H.detail.segments.map((r: any) => ({ arm: r.segment, share: r.share, ...r })), signals: H.detail.signals, hunter_score_vs_first_round_critic: H.detail.hunter_score_vs_first_round_critic, groups: H.detail.groups, film_next: H.detail.film_next, hunt_next: H.detail.hunt_next, scout_backtest: H.detail.scout?.backtest ? { ...H.detail.scout.backtest, note: 'segments[].prior is the factor brain applies to that segment (1 = pooled rate)' } : null, scout_next: H.detail.scout?.next ? { note: "the scout lane's own ranking of who to film next (RUNS/scout/next.json), passed through unchanged", generated_at: H.detail.scout.next.generated_at, model: H.detail.scout.next.model, picks: H.detail.scout.next.picks.slice(0, 10) } : null, rules: H.beliefs.filter((b) => ['hunt.prior', 'hunt.scout_model', 'hunt.runs_ads_rule', 'hunt.groups'].includes(b.key)).map((b) => ({ key: b.key, text: b.text, signal: b.signal })) });
  writeJson(outputs.creative, { ...head(C), note: 'hook_priors[].weight is the share of the next ads to open that way (critic hook sub-score, shrunk; no hook is ahead by more than the noise unless hook.best is set). In hook_priors[].real and .test, "sent" counts buyer pages that exist: nothing has been sent to any business.', hook_priors: C.detail.hook_priors, hook: C.detail.hook, first_shot: C.detail.first_shot, length: C.detail.length, route: C.detail.route, mode: C.detail.mode, plan: C.detail.plan, plan_lens_in_film: C.detail.plan_lens_in_film ?? null, lessons: book.lessons.map((l) => ({ id: l.id, rule: l.rule, adopted: !!l.adopted_at })) });
  writeJson(outputs.dataset, { ...head(M), score_source: M.detail.source, why: M.detail.source_why, rule: M.detail.rule, note: 'picks[] has the shape of learn/select.ts Pick ({id, clip, caption, weight, why, photo, segment}). Label = critic score in context, a stand-in for sales.', serve: M.detail.serve, next_dataset_gate: M.detail.next_dataset_gate, wan: M.detail.wan, picks: M.detail.picks, rejects: M.detail.rejects, rounds: M.detail.rounds });
  writeJson(outputs.offers, { ...head(P), ...P.detail });
  writeJson(outputs.money, { ...head($), ...$.detail });

  const lastChange = (s: Stage) => { const mine = changes.filter((c) => c.stage === s.stage); if (mine.length) return { at: now, cycle: n, what: mine.map((c) => c.after_text).slice(0, 3).join(' | ') }; return prev?.stages?.[s.stage]?.last_change ?? null; };
  const honest = [
    'Real sales: ' + inventory.events_real + ' real events, 0 real payments. Nothing has been sent to any business, so no owner has seen an ad.',
    'Test sales: ' + inventory.events_test + ' events from our own sandbox runs (test card). They prove the plumbing and never move a policy.',
    'Critic score is the stand-in for sales in hunt, creative, craft and the next LoRA dataset; the blind judge score is the stand-in in LoRA round 1.',
    'Judge score in the plan stage: ' + planL.judged + ' plans, each scored by three judge agents (owner, thumb, truth). The "owner" judge is an agent sitting in the owner seat, never the real owner; no owner has seen a plan or an ad.',
    scout.backtest ? 'Backtest: the hunt prior per segment comes from the scout lane (' + scout.backtest.businesses + ' businesses as of ' + String(scout.backtest.as_of).slice(0, 10) + ' on Keenable Time Machine, outcome read today). It is real history of other businesses, not our sales.' : 'The scout backtest is not on disk: every segment starts equal.',
    'Designed, no data: the price (one price, experiment designed, not running), the rule that businesses already running ads go first (one seller\'s self-reported figures), and the Keenable outcome check after an owner has seen an ad.',
    'Stand-in for the buyer in craft: revision notes and critic files are our own agents\' judgement, never an owner\'s.',
  ];
  const tcount = (type: string, test: boolean) => ev.events.filter((e) => e.type === type && !!e.test === test).length;
  const lr = (M.detail.rounds as any[]).find((r) => r.train), mon = scout.monitors as any[];
  const senses = [
    { sponsor: 'Keenable', sense: 'Time Machine (search as of a past date) + Meta Ad Library read through fetch', used_for: 'the hunt prior: which kind of business started paying for ads in the year after', signal: scout.backtest ? 'backtest' : 'designed (no data)', source: 'RUNS/scout/backtest.json',
      today: scout.backtest ? scout.backtest.businesses + ' businesses as of ' + String(scout.backtest.as_of).slice(0, 10) + '; ' + scout.backtest.started_ads + ' run Meta ads today that all started after that date (' + scout.backtest.video_ads + ' with video; scout\'s label, a creative rotation also counts), ' + scout.backtest.invests + ' with those ads or an expansion' : 'no backtest on disk' },
    { sponsor: 'Keenable', sense: 'Monitors, dated search and the Ad Library after an ad was shown', used_for: 'the outcome CREEM cannot see: did the business start video ads, did our film or its idea appear in their Ad Library or channels, did the site change', signal: 'designed (no data)', source: 'RUNS/scout/monitors.json, RUNS/scout/next.json',
      today: mon.length + ' monitors live (' + (mon.map((m) => m.name).join(', ') || 'none') + ', news feeds, not watching any business we made an ad for), ' + (scout.monitor_results ?? 0) + ' results so far, ' + (scout.outcomes?.length ?? 0) + ' outcome lines in RUNS/scout/outcomes.jsonl (the file brain reads when scout writes one). No owner has seen an ad, so there is no outcome to read yet' },
    { sponsor: 'CREEM', sense: 'webhooks into the event feed (web /api/events)', used_for: 'the reward: checkout started, paid, discount used, refund', signal: tcount('paid', false) > 0 ? 'real sales' : 'test sales (our own sandbox events)', source: String(ev.source),
      today: 'real: ' + tcount('checkout_start', false) + ' checkouts, ' + tcount('paid', false) + ' paid, ' + tcount('refund', false) + ' refunds. Sandbox (our own runs, test card): ' + tcount('checkout_start', true) + ' checkout starts (' + new Set(ev.events.filter((e: any) => e.test && e.type === 'checkout_start').map((e: any) => e.slug)).size + ' businesses), ' + tcount('paid', true) + ' paid, ' + tcount('refund', true) + ' refunds. Sandbox events never move a policy' },
    { sponsor: 'Verda', sense: 'GPUs for the retrain and the judge clips', used_for: 'the model stage: a LoRA round is trained and judged against the base model', signal: 'judge score (stand-in for sales)', source: 'RUNS/learn/round1/results.json',
      today: lr ? lr.round + ': ' + (lr.selection?.selected ?? '?') + ' clips, ' + lr.train.steps + ' steps, ' + lr.train.minutes + ' min on ' + lr.train.gpu + ' (USD ' + lr.train.cost_usd + '); blind judge ' + lr.v0 + ' base -> ' + lr.v1 + ' LoRA: ' + lr.verdict : 'no finished round on disk' },
  ];
  const state: State = { at: now, cycle: n, started: prev?.started ?? now,
    summary: 'cycle ' + n + ': ' + ads.length + ' businesses, ' + inventory.finals + ' films, ' + inventory.critiques.length + ' critic reviews, ' + mustFixes(ads).length + ' must-fixes, ' + book.lessons.length + ' rules, ' + inventory.events_real + ' real and ' + inventory.events_test + ' test events, ' + changes.length + ' changes of mind',
    inventory, stages: Object.fromEntries(stages.map((s) => { const { detail, ...rest } = s; void detail; return [s.stage, { ...rest, last_change: lastChange(s) }]; })), outputs, honest, senses };
  writeJson(outputs.state, state);
  appendJsonl(BRAIN + '/cycles.jsonl', { at: now, cycle: n, ms: Date.now() - t0, changes: changes.length, lessons: lessonNote, events_live: ev.live, summary: state.summary });
  writeText(outputs.loop, loopMd(state, stages, readJsonl(BRAIN + '/changes.jsonl'), readJsonl(BRAIN + '/cycles.jsonl')));
  writeText(REPO + '/status/brain.md', statusMd(state, stages, readJsonl(BRAIN + '/changes.jsonl'), readJsonl(BRAIN + '/cycles.jsonl')));

  let posted = 'skipped';
  if (!flag('no-post')) {
    const base = readText(RUNS + '/env/web_url').trim().replace(/\/$/, ''), key = readText(RUNS + '/env/web_key').trim();
    if (base && key) { const body = { brain: { ...state, recent_changes: readJsonl(BRAIN + '/changes.jsonl').slice(-25), hunt_next: H.detail.hunt_next.slice(0, 10), film_next: H.detail.film_next.slice(0, 10), hook_priors: C.detail.hook_priors, lessons: book.lessons } };
      const r = await fetch(base + '/api/learn', { method: 'POST', headers: { 'content-type': 'application/json', 'x-gl-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) }).catch((e) => ({ status: String(e).slice(0, 80) }) as any); posted = String(r.status); }
  }
  console.log(JSON.stringify({ cycle: n, at: now, ms: Date.now() - t0, changes: changes.length, lessons: lessonNote, posted, summary: state.summary }));
  for (const c of changes.slice(0, 40)) console.log('  [' + c.stage + '] ' + c.key + ': ' + JSON.stringify(c.before) + ' -> ' + JSON.stringify(c.after) + '   why: ' + c.why.slice(0, 200));
}

function explainText(s: State, changes: any[]): string {
  const L: string[] = [];
  L.push('GREENLIGHT: HOW THE WHOLE SYSTEM LEARNS (brain, cycle ' + s.cycle + ', ' + hhmm(s.at) + ')', '');
  L.push('Greenlight makes an ad for a business that never asked, then tries to sell it. Every outcome teaches one of six decisions.', 'Each decision below has: the current policy, the signal it rests on today (honestly labelled), how much evidence there is, and what last changed.', '');
  let i = 0;
  for (const st of Object.values(s.stages)) {
    L.push(++i + '. ' + st.question.toUpperCase());
    L.push('   policy now:   ' + st.policy);
    L.push('   signal today: ' + st.signal + '. ' + st.signal_note);
    L.push('   evidence:     ' + Object.entries(st.evidence).map(([k, v]) => k.replace(/_/g, ' ') + ' ' + (typeof v === 'object' ? JSON.stringify(v) : v)).join(', '));
    L.push('   last change:  ' + (st.last_change ? hhmm(st.last_change.at) + ' (cycle ' + st.last_change.cycle + '): ' + st.last_change.what : 'none yet'));
    L.push('   real signal:  ' + st.next_signal);
    L.push('   feeds:        ' + st.read_by.join('; ') + '  via ' + st.writes.join(', '), '');
  }
  L.push('THE LOOP', '  hunt (Keenable) -> dossier -> film agent + critics -> buyer page (CREEM) -> events', '  events and critic notes -> brain cycle -> hunt.json (who next), creative.json (hook priors), LESSONS.md (craft rules), dataset.json (LoRA clips), offers.json (price), money.json (cost) -> the same lanes read them on their next run', '');
  L.push('ITS SENSES (the sponsors\' products)', ...(s.senses ?? []).map((x) => '  - ' + x.sponsor + ', ' + x.sense + ' -> ' + x.used_for + '. Today: ' + x.today + '. [' + x.signal + ']'), '');
  L.push('WHAT IS REAL AND WHAT IS A STAND-IN', ...s.honest.map((h) => '  - ' + h), '');
  const recent = changes.slice(-8);
  L.push('LAST CHANGES OF MIND (' + changes.length + ' so far today; all in ' + s.outputs.changes + ')', ...(recent.length ? recent.map((c) => '  ' + hhmm(c.at) + ' [' + c.stage + '] ' + c.after_text + (c.before != null ? '  (was: ' + JSON.stringify(c.before) + ')' : '') + '  why: ' + String(c.why).slice(0, 160)) : ['  none yet']), '');
  L.push('FILES', ...Object.entries(s.outputs).map(([k, v]) => '  ' + k.padEnd(13) + v));
  return L.join('\n');
}

// status/brain.md: the lane's status file, regenerated every cycle so it is never older than the last cycle.
function statusMd(s: State, stages: Stage[], changes: any[], cycles: any[]): string {
  const st = (k: string) => stages.find((x) => x.stage === k)!, L: string[] = [];
  const k = st('craft').detail, m = st('models').detail, h = st('hunt').detail, c = st('creative').detail, $ = st('money').detail;
  const real = changes.filter((x) => x.cycle > 1);
  L.push('# brain status (written by `bun brain/cli.ts cycle` at ' + hhmm(s.at) + ', cycle ' + s.cycle + ')', '');
  L.push('Lane brain: one learning loop over the whole pipeline (who to hunt, what to make, how to make it, the models, the price, the money). Owns brain/, status/brain.md, RUNS/brain/. For agents: CLI, JSON, short markdown. No dashboard.', '');
  L.push('## Works now', '',
    '- `bun brain/cli.ts cycle`: one full cycle over everything on disk and the live event feed (6 to 100 s; the long ones are the Fable call that labels new must-fixes, on the Claude gateway). Writes RUNS/brain/state.json, changes.jsonl, cycles.jsonl, hunt.json, creative.json, dataset.json, offers.json, money.json, lessons.json, brain/LESSONS.md, brain/LESSONS.brief.md, brain/LOOP.md, this file, and POSTs the state to the site (GET /api/learn, key `brain`; the route needs the web key in x-gl-key, RUNS/env/web_key, and answers 404 without it). `--no-llm` skips Fable, `--no-post` skips the site. One cycle at a time (lock file).',
    '- `bun brain/cli.ts explain` (the loop in plain words, `--json` for the state), `bun brain/cli.ts changes --n 30` (every change of mind: before, after, why), `bun brain/cli.ts next` (who to film and hunt next).',
    '- `bun brain/cli.ts watch --every 15 --until 16:00`: the 15-minute loop. It runs only while some session keeps it running (it ran 11:24 to 12:34 UTC in the brain agent\'s session; nothing was running it at the 12:35 review): check with `pgrep -f "brain/cli.ts watch"` and start it again with that command (it needs nothing else).',
    '- ' + cycles.length + ' cycles since ' + hhmm(s.started) + ', ' + changes.length + ' lines in changes.jsonl (' + real.length + ' after the first cycle, which only records the starting beliefs).', '');
  L.push('## What it believes now (' + hhmm(s.at) + ')', '');
  for (const x of stages) L.push('- **' + x.question + '** ' + x.policy + ' Signal: ' + x.signal + '.');
  L.push('');
  L.push('## What it learned today', '',
    '- Craft: ' + st('craft').evidence.must_fixes + ' must-fixes from ' + st('craft').evidence.films_with_must_fixes + ' films became ' + k.lessons.length + ' rules (' + k.lessons.map((l: any) => l.id + ' ' + l.cat + ' ' + l.films.length + ' films').join(', ') + '). In a film agent\'s brief: ' + k.lessons.filter((l: any) => l.adopted_at).length + '. Before and after: ' + k.measured.verdict + '.',
    ...st('craft').beliefs.filter((b) => ['craft.lens', 'craft.studio_still_has', 'craft.fix_round_gain'].includes(b.key)).map((b) => '- Craft: ' + b.text.replace(/\.$/, '') + '.'),
    '- Models: ' + (m.serve ? m.serve.lora + ': ' + m.serve.verdict + '; default should be: ' + m.serve.default_should_be + (m.next_dataset_gate ? '; next dataset gated on ' + m.next_dataset_gate.first + ' first' : '') + '.' : 'no judged LoRA round on disk.') + ' Next dataset source: ' + m.source + '.',
    '- Hunt: ' + st('hunt').beliefs.filter((b) => ['hunt.prior', 'hunt.scout_model', 'hunt.groups'].includes(b.key)).map((b) => b.text).join(' '),
    '- Creative: ' + ['hook', 'first_shot', 'length', 'route', 'mode'].map((d) => d.replace('_', ' ') + ': ' + c[d].note).join('; ') + '.',
    ...st('creative').beliefs.filter((b) => b.key.startsWith('creative.plan') || b.key === 'creative.thumb_lens').map((b) => '- Plan stage: ' + b.text + '. [' + b.signal + ']'),
    '- Money: ' + $.modes.filter((x: any) => x.cost_usd_mean != null).map((x: any) => x.mode + ' USD ' + x.cost_usd_mean + ' per ad, ' + x.wall_ready + ' of ' + x.critiqued + ' over the Wall bar').join('; ') + '.', '');
  L.push('## Its senses are the sponsors\' products', '', ...(s.senses ?? []).map((x) => '- **' + x.sponsor + '**, ' + x.sense + ': ' + x.used_for + '. Today: ' + x.today + '. [' + x.signal + ']'), '');
  L.push('## Wired, and what waits on another lane', '',
    '- Wired by brain alone: the site returns the whole state at GET /api/learn to a caller with the web key (x-gl-key; 404 without it) under key `brain`; brain posts it every cycle through the learn lane\'s route). RUNS/brain/hunt.json carries the scout backtest prior and scout\'s own picks. Critic files, revision notes, RUNS/films/done.jsonl, the ledger, GPU usage, LoRA results and the event feed are read every cycle.',
    k.lessons.some((l: any) => l.adopted_at) ? '- Studio: the rules are in the film agent brief (studio/FILM_AGENT.md section 2a points at brain/LESSONS.brief.md, since ' + hhmm(k.lessons.map((l: any) => l.adopted_at).filter(Boolean).sort()[0]) + '). Brain sees which film agents read them (BL ids in the agent session log) and reports first-round scores with against without: ' + k.measured.verdict + '.' : '- Waits on studio: the rules are in no brief yet (asked in status/INTEGRATION.md). Brain sees adoption by itself (BL ids in a film agent session log) and then reports first-round scores with against without.',
    '- Waits on hunter and scout: reading RUNS/brain/hunt.json (segment shares, film_next, hunt_next) before the next hunt. Waits on director: RUNS/brain/creative.json hook priors. Waits on ltx-train and ltx-serve: RUNS/brain/dataset.json (serve, next_dataset_gate, picks).',
    '- Plan judges: read every cycle (brain/plans.ts; RUNS/biz/*/plan/judge-*.md, ' + (s.inventory.plan_judge_files ?? 0) + ' files, ' + (s.inventory.plans_judged?.length ?? 0) + ' plans with all three seats). Per segment there are 1 to 3 plans each, so the lens is called over all plans, not per segment (creative.json plan.by_segment has the counts).', '');
  L.push('## What is real and what is a stand-in', '', ...s.honest.map((x) => '- ' + x), '');
  L.push('## Known limits', '',
    '- Studio films and template films are scored by different critics on different scales; brain compares inside a kind and says so when it reads across.',
    '- A critic file is parsed for "Score: x / 10" and the list under "Must fix"; a file in another shape gives no score and is counted as notes only.',
    '- Costs: tokens at list price (the runs are on seats), GPU by metered seconds, not fleet rent. Studio critics\' tokens and ElevenLabs are not in the ledger. EUR and USD compared 1 to 1.',
    '- At 11:25 UTC another thread\'s git autostash reverted brain files for a minute; they came back at 11:26. Cycles 6 and 7 overlapped before the lock existed; their duplicate lines were removed and the reasons of cycle 5 (a code change, not new outcomes) were corrected in changes.jsonl, marked why_corrected.', '');
  return L.join('\n');
}

// brain/LOOP.md: the one page, regenerated every cycle so the numbers are the real ones.
function loopMd(s: State, stages: Stage[], changes: any[], cycles: any[]): string {
  const L: string[] = [], st = (k: string) => stages.find((x) => x.stage === k)!, cut = (t: any, n: number) => { const x = String(t ?? '').replace(/\s+/g, ' ').replace(/\|/g, '/'); return x.length > n ? x.slice(0, n - 1).replace(/[ ,;:(]+\S*$/, '') + ' ...' : x; };
  const H = st('hunt'), C = st('creative'), K = st('craft'), M = st('models'), P = st('price'), $ = st('money');
  const h = H.detail, c = C.detail, k = K.detail, m = M.detail, bel = (x: Stage, key: string) => x.beliefs.find((b) => b.key === key);
  const pc = (x: number) => Math.round(x * 100) + '%', g = (name: string) => h.groups.find((x: any) => x.group === name), bt = h.scout?.backtest;
  const proven = h.segments.filter((r: any) => r.wall_ready > 0).map((r: any) => r.segment + ' ' + r.wall_ready + ' of ' + r.critiqued).join(', ') || 'none yet';
  const judged = (m.rounds as any[]).filter((r) => r.v0 != null && r.v1 != null).slice(-1)[0];
  const mode = (name: string) => $.detail.modes.find((x: any) => x.mode.startsWith(name));
  const usd = (x: any) => (x?.cost_usd_mean != null ? 'USD ' + x.cost_usd_mean : 'n/a');
  L.push('# The loop: how Greenlight learns as a whole', '');
  L.push('Written by `bun brain/cli.ts cycle` at ' + s.at.slice(0, 10) + ' ' + hhmm(s.at) + ' (cycle ' + s.cycle + ' of today; first ' + hhmm(s.started) + '). Every number is read from disk or the live event feed in that cycle. The same as JSON: `RUNS/brain/state.json` or `GET /api/learn` (key `brain`). In full sentences: `bun brain/cli.ts explain`.', '');
  L.push('Greenlight makes an ad nobody ordered and then tries to sell it. That is six decisions. Every outcome moves one of them, and each decision says which signal it rests on today. No owner has seen an ad yet, so today the signals are stand-ins, labelled as such.', '');
  L.push('```', 'Keenable hunt -> dossier -> film agent + critics -> buyer page + CREEM -> events', '      ^              ^            ^         ^                  |', '      |              |            |         |                  v', '   hunt.json    creative.json  LESSONS.md  dataset.json   brain cycle (every 15 min)', '   who next     hook priors    craft rules LoRA clips     state.json + changes.jsonl', '', 'senses: Keenable Time Machine (prior) and Monitors (outcome), CREEM webhooks (reward), Verda GPUs (retrain)', '```', '');
  L.push('| Decision | Policy now | Signal today | Evidence |', '|---|---|---|---|');
  L.push('| Who to hunt | Thompson split over ' + h.segments.length + ' segments, prior from the scout backtest' + (bt ? ' (' + bt.businesses + ' businesses)' : ' (none yet)') + '. Over the Wall bar ' + WALL_BAR + ': ' + proven + '. Online brands ' + pc(g('online brand')?.share ?? 0) + ' of the next hunt, local ' + pc(g('local')?.share ?? 0) + '. Businesses that already run ads go first. | ' + H.signal + '; prior: backtest | ' + H.evidence.dossiers + ' dossiers, ' + H.evidence.ads_critiqued + ' ads critiqued, ' + H.evidence.real_events + ' real events |');
  L.push('| What to make | ' + cut(C.policy, 520) + ' | ' + C.signal + (c.plan?.judged ? '; plan stage: judge score (stand-in for sales)' : '') + ' | ' + C.evidence.films + ' films with a storyboard and a score, ' + (c.plan?.judged ?? 0) + ' plans judged |');
  L.push('| How to make it | ' + k.lessons.length + ' rules from the critics (brain/LESSONS.md), ' + k.lessons.filter((l: any) => l.adopted_at).length + ' in a film agent\'s brief. Top faults: ' + k.clusters.filter((x: any) => x.cat !== 'other' && x.cat !== 'unlabelled').slice(0, 3).map((x: any) => x.cat.replace(/_/g, ' ') + ' (' + x.films.length + ' films)').join(', ') + '. | ' + K.signal + ' | ' + K.evidence.must_fixes + ' must-fixes, ' + K.evidence.films_with_must_fixes + ' films |');
  L.push('| The models | ' + (judged ? (judged.lora ?? 'LoRA') + ': judge ' + judged.v1 + ' against ' + judged.v0 + ' for the base model (noise ' + judged.judge_repeat_noise + '): ' + (m.serve?.default_should_be === 'base model' ? 'keep the base model as default' : 'serve it') + '.' + (m.next_dataset_gate ? ' Next dataset: ' + m.next_dataset_gate.first + ' first.' : '') : 'No judged LoRA round yet.') + ' Next round trains on: ' + m.source + '. | ' + M.signal + ' | ' + (judged?.vs ? judged.vs.better + judged.vs.worse + judged.vs.same + ' held-out clips, ' : '') + M.evidence.critic_cleared_clips + ' critic-cleared clips |');
  L.push('| Price and offer | EUR 99, EUR 79.20 if greenlit within 48 h. One price; a test is designed and not running. | ' + P.signal + ' | ' + P.evidence.real_paid + ' real payments; sandbox: ' + P.evidence.test_paid + ' paid of ' + P.evidence.test_checkout + ' checkouts |');
  L.push('| Money | Per finished ad: template ' + usd(mode('template fast')) + ' to ' + usd(mode('template normal')) + ', studio ' + usd(mode('studio')) + ', against EUR 99. Spend is not the limit; quality is. | ' + $.signal + ' | ' + $.evidence.ledger_rows + ' ledger rows, ' + $.evidence.gpu_usage_rows + ' GPU rows |');
  L.push('', '## What it learned today', '');
  const lens = bel(K, 'craft.lens'), still = bel(K, 'craft.studio_still_has'), gain = bel(K, 'craft.fix_round_gain'), sm = bel(H, 'hunt.scout_model'), pr = bel(H, 'hunt.prior');
  L.push('- **Craft.** ' + K.evidence.must_fixes + ' must-fixes from ' + K.evidence.films_with_must_fixes + ' films, each given a root cause by Fable, became ' + k.lessons.length + ' rules: ' + k.lessons.map((l: any) => l.id + ' ' + l.cat.replace(/_/g, ' ') + ' (' + l.films.length + ')').join(', ') + '. Before and after: ' + k.measured.verdict + '.' + (gain && gain.value ? ' ' + gain.text.charAt(0).toUpperCase() + gain.text.slice(1) + '.' : ''));
  if (lens) L.push('- **The critics.** ' + cut(lens.text.charAt(0).toUpperCase() + lens.text.slice(1), 420) + '.');
  if (still) L.push('- **Studio against template.** First-round critic mean: ' + c.mode.rows.map((r: any) => r.arm + ' ' + r.mean + ' (n ' + r.n + ')').join(', ') + '; ' + c.mode.note + '. Different critics score the two kinds, so this is a reading, not a verdict.');
  L.push('- **Models.** ' + (judged ? (judged.lora ?? 'The LoRA') + ' trained on ' + (judged.selection?.selected ?? '?') + ' of ' + (judged.selection?.candidates ?? '?') + ' clips' + (judged.train ? ' (' + judged.train.minutes + ' min on ' + judged.train.gpu + ', USD ' + judged.train.cost_usd + ')' : '') + '. Blind judge on ' + (judged.vs ? judged.vs.better + judged.vs.worse + judged.vs.same : '?') + ' held-out clips: ' + judged.v0 + ' base, ' + judged.v1 + ' LoRA, ' + judged.verdict + '.' + (judged.sub ? ' Product fidelity ' + judged.sub.fidelity.base + ' -> ' + judged.sub.fidelity.lora + ', motion ' + judged.sub.motion.base + ' -> ' + judged.sub.motion.lora + '.' : '') + (m.next_dataset_gate ? ' So the next dataset is gated on fidelity first, the same fault as the critics\' most common must-fix.' : '') : 'No judged round on disk.'));
  if (pr) L.push('- **Hunt.** ' + cut(pr.text.charAt(0).toUpperCase() + pr.text.slice(1), 330) + (sm ? ' Scout\'s per-business model: ' + sm.value + ', so brain uses the segment rates only.' : ''));
  L.push('- **Hunt, our own ads.** Online brands: ' + (g('online brand')?.wall_ready ?? 0) + ' of ' + (g('online brand')?.critiqued ?? 0) + ' critiqued ads over the Wall bar; local: ' + (g('local')?.wall_ready ?? 0) + ' of ' + (g('local')?.critiqued ?? 0) + '. Dossier signals against the first-round score: ' + h.signals.map((x: any) => x.key + ' ' + x.verdict.replace(' (need 4 and 4)', '')).join(', ') + '. Hunter\'s score against the critic: Spearman ' + (h.hunter_score_vs_first_round_critic.spearman ?? 'n/a') + ' (n ' + h.hunter_score_vs_first_round_critic.n + ').');
  L.push('- **Creative.** ' + ['hook', 'first_shot', 'length', 'route'].map((d) => d.replace('_', ' ') + ': ' + (c[d].best ? c[d].best + ' leads' : 'no winner ' + (String(c[d].note ?? '').match(/\(([^)]*)\)/)?.[0] ?? ''))).join('; ') + '. A winner needs a lead larger than twice the standard error.');
  for (const b of C.beliefs.filter((x) => x.key === 'creative.plan_lens' || x.key === 'creative.thumb_lens' || x.key === 'creative.plan_seats' || x.key === 'creative.plan_notes')) L.push('- **' + ({ 'creative.plan_lens': 'Plan judges', 'creative.thumb_lens': 'The thumb judge', 'creative.plan_seats': 'Do the judges agree', 'creative.plan_notes': 'Notes from the plans' } as Record<string, string>)[b.key] + '.** ' + b.text.charAt(0).toUpperCase() + b.text.slice(1) + '.');
  L.push('- **Money.** ' + $.detail.modes.filter((x: any) => x.cost_usd_mean != null).map((x: any) => x.mode + ' USD ' + x.cost_usd_mean + ' per ad (' + x.wall_ready + ' of ' + x.critiqued + ' over the Wall bar)').join('; ') + '. Tokens at list price, the runs are on seats.');
  L.push('', '## Its senses: the sponsors\' products', '', '| Sponsor | Sense | Used for | Today | Signal |', '|---|---|---|---|---|', ...(s.senses ?? []).map((x) => '| ' + [x.sponsor, x.sense, x.used_for, cut(x.today, 230), x.signal].map((y) => String(y).replace(/\|/g, '/')).join(' | ') + ' |'));
  const later = changes.filter((x) => x.cycle > 1);
  L.push('', '## Changes of mind today', '', cycles.length + ' cycles since ' + hhmm(s.started) + '; ' + changes.length + ' lines in changes.jsonl, ' + later.length + ' after the first cycle (which only records the starting beliefs). The last ones (`bun brain/cli.ts changes` for all, with before and after):', '');
  for (const x of later.slice(-7)) L.push('- ' + hhmm(x.at) + ' **' + x.stage + '**: ' + cut(x.after_text, 200) + ' Why: ' + cut(x.why, 150));
  L.push('', '## What is real and what is a stand-in', '', ...s.honest.map((x) => '- ' + x), '');
  L.push('## Where each lane reads it', '', '| File | Reader | What for |', '|---|---|---|',
    '| `RUNS/brain/hunt.json` | hunter, scout | segment shares, film_next (runs-ads first), hunt_next, online brand against local, the backtest prior |',
    '| `RUNS/brain/creative.json` | director | hook priors; first shot, length and route tables |',
    '| `brain/LESSONS.md`, `brain/LESSONS.brief.md` | studio film agents | the craft rules (BL-nn); the brief is the short form for a prompt |',
    '| `RUNS/brain/dataset.json` | ltx-train, ltx-serve | next round\'s score source, which model should be the default, the dataset gate, critic-cleared clips |',
    '| `RUNS/brain/offers.json` | web, creem | the offers and the price test design (not running) |',
    '| `RUNS/brain/money.json` | pipeline, demo | cost per finished ad and per wall-ready ad, per way of making it |',
    '| `GET /api/learn` -> `brain` (x-gl-key) | any agent with the web key | the whole state, the last 25 changes, who is next |', '');
  return L.join('\n');
}

if (cmd === 'cycle') await cycle();
else if (cmd === 'explain') { const s = readJson<State>(BRAIN + '/state.json'); if (!s) { console.error('no state yet: run bun brain/cli.ts cycle'); process.exit(1); } console.log(flag('json') ? JSON.stringify(s, null, 1) : explainText(s, readJsonl(BRAIN + '/changes.jsonl'))); }
else if (cmd === 'changes') { const n = Number(arg('n', '30')); for (const c of readJsonl(BRAIN + '/changes.jsonl').slice(-n)) console.log(flag('json') ? JSON.stringify(c) : hhmm(c.at) + ' c' + c.cycle + ' [' + c.stage + '] ' + c.key + ': ' + JSON.stringify(c.before) + ' -> ' + JSON.stringify(c.after) + '\n      ' + c.after_text + '\n      why: ' + c.why); }
else if (cmd === 'next') { const h = readJson<any>(BRAIN + '/hunt.json'), n = Number(arg('n', '10')); if (!h) { console.error('no hunt.json yet: run cycle'); process.exit(1); } console.log(flag('json') ? JSON.stringify({ film_next: h.film_next.slice(0, n), hunt_next: h.hunt_next.slice(0, n), segments: h.segments.map((s: any) => ({ segment: s.arm, share: s.share })) }, null, 1) : ['Signal: ' + h.signal + '. ' + h.signal_note, '', 'FILM NEXT (dossier on disk, no film yet; evidence depth x segment share)', ...h.film_next.slice(0, n).map((x: any, i: number) => '  ' + (i + 1) + '. ' + x.slug + '  [' + x.segment + ']  quotes ' + x.ad_safe_quotes + ', photos ' + x.photos + (x.trigger ? ', trigger' : '') + '  rank ' + x.rank), '', 'HUNT NEXT (found by the hunter, no dossier yet; hunter score x segment share)', ...h.hunt_next.slice(0, n).map((x: any, i: number) => '  ' + (i + 1) + '. ' + x.name + '  [' + x.segment + ', ' + (x.city ?? '?') + ']  ' + x.url + '  rank ' + x.rank), '', 'SEGMENT SPLIT OF THE NEXT HUNT', '  ' + h.segments.map((s: any) => s.arm + ' ' + Math.round(s.share * 100) + '%').join(', ')].join('\n')); }
else if (cmd === 'watch') {
  const every = Number(arg('every', '15')) * 60000, until = arg('until', '16:00')!;
  const end = new Date(new Date().toISOString().slice(0, 11) + until + ':00.000Z').getTime();
  while (Date.now() < end) { const p = Bun.spawn([process.execPath, import.meta.path, 'cycle', ...process.argv.slice(3).filter((a) => a.startsWith('--no-'))], { stdio: ['ignore', 'inherit', 'inherit'] }); await p.exited; const wait = Math.min(every, end - Date.now()); if (wait <= 0) break; await new Promise((r) => setTimeout(r, wait)); }
  console.log('watch: stopped at ' + new Date().toISOString());
}
else { console.error('usage: bun brain/cli.ts cycle | explain | changes | next | watch'); process.exit(2); }
