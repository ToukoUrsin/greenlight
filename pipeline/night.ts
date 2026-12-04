#!/usr/bin/env bun
// Night film factory (4 Dec 2026): runs studio films through the night, as many at once as the limits allow.
//   bun pipeline/night.ts run        the driver (restartable: films in flight are separate processes and are picked up again)
//   bun pipeline/night.ts status     write and print STATUS.md once
// Files in RUNS/pipeline/night/: the lists in this order (friend.txt, network.txt, ecom.txt, ny.txt, boston.txt, au.txt, uswest.txt, helsinki.txt,
// then revise.txt only when ALLOW_REVISE exists), state.json, STATUS.md, metrics.jsonl, logs/SLUG.log, and the control files: concurrency
// (a number: fixed), max_concurrency (ceiling for the automatic ramp), STOP (no new films), publish.cmd (the command that publishes slugs to the owner site).
import { join } from 'path';
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, readdirSync, statSync, openSync, closeSync, renameSync, readSync, fstatSync } from 'fs';
import { gateOf, protectedSlugs } from './lib/make.ts';
import { lookViaKeenable, aiStandInDossier, type ShopLook } from './lib/shopopen.ts';

const REPO = '/home/ubuntu/work/arctichack', RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
const NIGHT = join(RUNS, 'pipeline', 'night'), BIZ = join(RUNS, 'biz'), LOGS = join(NIGHT, 'logs');
// The bar for offering a film to an owner (coordinator 4 Dec 00:41 UTC): the critic's own PASS, score 7 or more, and every on-screen text backed.
// A film from 5 up, or one with unbacked text, gets one revise round on the critic's notes; under 5 it fails without one.
const GATE = Number(process.env.GL_GATE || 7); process.env.GL_GATE = String(GATE);
const FLOOR = Number(process.env.NIGHT_REVISE_FLOOR || 5);
const PRIORITY = ['friend', 'network'], KNOWN = [...PRIORITY, 'ecom', 'ny', 'boston', 'au', 'uswest', 'us', 'ca', 'uk', 'nz'], LAST = ['helsinki'];
const NOT_LISTS = new Set(['revise', 'no-email']);   // no-email.txt: leads the hunter found no address for; the coordinator says skip them (23:50 UTC)
// every *.txt in the night dir is a list (lead lists are added through the night); revise.txt only with ALLOW_REVISE
let LISTS: string[] = [...KNOWN, ...LAST];
// coordinator 4 Dec 07:10 UTC (Touko: reach the marketing people, only the film): from now only the list marketers.txt starts NEW films (consumer brands with a
// named marketing person; thread 830bb569 writes the file and it grows, so it is read every pass like every list), first in the queue, until LAST_START,
// at most MK_MAX films. Every other list: films that already ran (edit and critique left) and repairs go on, nothing new starts. Marketers films are never
// sent by the night campaign: at start the slug goes on RUNS/outreach/hold.txt, no reach-out text is written (a later thread writes the new one), and the
// new-films.jsonl line carries "hold": true. Not a PRIORITY list: same pass score, rounds and shot budget as any film.
const MK_PER_10 = Number(process.env.NIGHT_MARKETERS_PER_10 || 90);   // coordinator 4 Dec 08:52 UTC: VERDA topped up, pace as high as the film slots allow so that all of marketers.txt has started by 10:15, 3 shots a film, finland 3 too; the fleet keeps the wait under 4 min (the hold over 6 min stays as a guard). 08:48:   // coordinator 4 Dec 08:48 UTC: 21 per 10 minutes while the GPUs are up (16 H200, falling to 12 at 08:57, 10 at 09:08, 6 at 09:26, 2 at 09:55), 3 shots under 4 min of queue and 2 above, hold over 6 min; mkPace() follows the machine count. Before:   // coordinator 4 Dec 07:55 UTC: 8 per 10 minutes and 2 shots a film (GPU money ends about 09:00-09:30 at 600 shot arrivals an hour); was 16 from 07:29:   // pace: 16 new marketers films in any 10 minutes (96 an hour), so each keeps its 3 shots on the 300 shots an hour the GPUs serve and 300 films still fit before 10:15 (4 Dec 07:29 UTC: the list came early and 46 started in 3 minutes)
const MK_GPU_WAIT = Number(process.env.NIGHT_MARKETERS_GPU_WAIT_MIN || 6);   // coordinator 4 Dec 08:20 UTC: no new marketers film starts while a shot waits over 6 minutes on the least loaded LTX machine (finland goes first, all of it)
const MK = 'marketers', MK_MAX = Number(process.env.NIGHT_MARKETERS_MAX || 1000), MK_HOLD_WHY = "marketer list: waits for Touko's yes on the new text";
// coordinator 4 Dec 07:40 UTC (Touko 07:13: "now sell to finland and then only start east coast later"): finland.txt (thread d9d610b3 writes it, Finnish consumer brands with a
// named marketer or founder, read every pass) starts new films BEFORE marketers, outside the marketers pace and the cap of MK_MAX, until LAST_START. Same hold as
// marketers: hold.txt at start and at pass, no reach-out text from the driver (that thread writes and sends them). The film's language is the dossier's (fi).
const FI = 'finland', FI_HOLD_WHY = 'finland list: thread d9d610b3 writes and sends the Finnish text';
const noSend = (l: string) => l === MK || l === FI;
const holdWhy = (l: string) => l === FI ? FI_HOLD_WHY : MK_HOLD_WHY;
const mkStarts = (ms: number) => Object.values(state.films).filter(f => f.list === MK && !f.revise && !f.revised && !!f.started_at && now() - Date.parse(f.started_at) < ms).length;   // first starts only: a revise round also sets started_at and had counted toward the pace (08:50 UTC: 12 new films and the repair rounds filled the 21)
const fiStarted = () => Object.values(state.films).filter(f => f.list === FI && !!f.started_at).length;   // 4 Dec 08:18 UTC: finland.txt was announced as 40 to 80 slugs and held 136 with 117 started (3 priority shots each, GPU queue 87): new finland starts stop at RUNS/pipeline/night/finland_max (120 when the file is absent) until the coordinator raises it
const mkStarted = () => Object.values(state.films).filter(f => f.list === MK && !!f.started_at).length;
function mkHold(slug: string, why = MK_HOLD_WHY) {
  try { const hp = join(RUNS, 'outreach', 'hold.txt'); mkdirSync(join(RUNS, 'outreach'), { recursive: true });
    if (!txt(hp).split('\n').some(l => l.trim() === slug)) { appendFileSync(hp, (txt(hp) && !txt(hp).endsWith('\n') ? '\n' : '') + slug + '\n'); appendFileSync(join(RUNS, 'outreach', 'hold-reasons.tsv'), slug + '\tHOLD: ' + why + '\n'); }
  } catch (e: any) { event('hold.txt not written for ' + slug + ': ' + String(e?.message || e).slice(0, 100)); }
}
function listNames(): string[] { let all: string[] = []; try { all = readdirSync(NIGHT).filter(x => x.endsWith('.txt')).map(x => x.slice(0, -4)); } catch {} return [...KNOWN, ...all.filter(x => !NOT_LISTS.has(x) && !KNOWN.includes(x) && !LAST.includes(x)).sort(), ...LAST]; }
// GPU money (Verda is the hard cap, coordinator 4 Dec 01:00 EET): at most this many generated LTX shots per film, except friend and network films
const NO_GPU = 'GPU budget for this film: no new generated (LTX) shot at all. Do not call factory/shots.ts or any other video generation (it answers no at once). Keep the takes that are already in shots/ and build or fix every other scene from their own photos with camera moves, parallax, cut-outs, type and cuts in the edit; never drop a planned picture or stretch a neighbouring shot over its slot.';
const BUDGET = (n: number) => 'GPU budget for this film: at most ' + n + ' generated (LTX) shots in total, and the takes already in shots/ count toward it. Do not request more generated video (no factory/shots.ts or other LTX call beyond that budget). Build every other scene from their own photos with camera moves, parallax, cut-outs, type and cuts in the edit; an empty slot in shots/ is meant to be built that way: build that scene from the photo the plan names for it, and never drop a planned picture or stretch a neighbouring shot over its slot. Spend the effort on direction, copy, rhythm and checking instead.';
const LAST_REVISE = Date.parse(process.env.NIGHT_LAST_REVISE || '2026-12-04T12:15:00Z');   // coordinator 4 Dec 09:14 UTC: starts to 11:15, repairs to 12:15 (was 10:15 and 11:15)   // a film that exists (revise round, repair, a verdict to fetch) may still start until this; a new film not after LAST_START
const LAST_START = Date.parse(process.env.NIGHT_LAST_START || '2026-12-04T11:15:00Z');   // a film takes about an hour: none is started after this
const OWNER_SITE = 'https://tomorrowsstudio.com';   // live since 4 Dec 01:00 EET (the same app as tomorrowstudio.fly.dev); every page address we write uses it
const NEW_FILMS = join(RUNS, 'outreach', 'new-films.jsonl');
const DROP = new Set(['standin-roastery']);
const CARE_GATE = 7.5, READY = join(NIGHT, 'network-ready.jsonl');
// direction the film agent gets on top of its brief, per list (Touko 4 Dec 00:50 EET for online sellers; the director for the priority lists)
const NOTES: Record<string, string> = {
  ecom: 'This business sells online (e-commerce shop, dropshipper, Amazon seller or card dealer). Make a product ad that can run on Meta and TikTok exactly as it is: one hero product on screen from the first second, their real price or offer exactly as their own page states it (never an invented or rounded price, no offer they do not make), their own line (a headline or product line verbatim from their site), and the end card with their shop address. Deliver both cuts: 9:16 (out/final.mp4) and 16:9 (out/final-16x9.mp4). If it is a card dealer (trading cards, packs, slabs, box breaks): show the shop and its own photos of packs, slabs and breaks as they are; do NOT generate, redraw or animate licensed characters or any other brand\'s artwork beyond what is already in their own product photos (no image-to-video that moves a character or card art: keep such photos as stills with camera moves done in the edit).',
  finland: 'This business is a Finnish consumer brand that sells online. Make a product ad that can run on Meta and TikTok exactly as it is: one hero product on screen from the first second, their own line (a headline or product line verbatim from their site), and the end card with their shop address. Numbers and offers: a price, pack size, weight, count, delivery time or delivery fee, discount, campaign, date or model name goes on screen ONLY when that exact figure or name stands in BIZ/dossier.json or in your own site capture (studio/capture/copy.md or a page you captured) and you can point to the line. If you want a price, capture that product page first and copy the figure exactly as it is written there. With no backed figure show no price at all: the film is judged against the dossier and the capture, and one unbacked number, offer or claim fails it (4 Dec 08:25 UTC: four of the first seven films of this list failed on exactly that). The same for claims (handmade, materials, founding year, where it is made): their own words verbatim or nothing. All on-screen text and voice in the language of dossier.language, in natural wording of their own. Deliver both cuts: 9:16 (out/final.mp4) and 16:9 (out/final-16x9.mp4).',
  network: 'Take extra care with this film: it is for someone the founder knows personally. Check every word on screen against their own site twice, keep their name and wordmark exactly as they write it, and look at every frame of the final cut before you finish.',
  friend: 'Take extra care with this film: it is a gift from the founder to someone he knows. Check every word on screen against their own site twice, keep their name and wordmark exactly as they write it, and look at every frame of the final cut before you finish.',
};
mkdirSync(LOGS, { recursive: true });

type Film = { slug: string; list: string; state: 'queued' | 'running' | 'passed' | 'failed' | 'skipped'; attempts: number; queued_at: string; started_at?: string; ended_at?: string; pid?: number; retry_after?: number;
  where?: 'box' | 'remote'; t?: Record<string, number>; gpu_usd?: number; score?: number; critic_pass?: boolean; why?: string; hard_blockers?: string[]; minutes?: number; note?: string;
  publish?: { state: 'pending' | 'running' | 'ok' | 'failed'; tries: number; at?: string; page?: string; error?: string; next?: number };
  reachout?: { state: 'pending' | 'running' | 'ok' | 'failed'; tries: number; at?: string; pid?: number; started?: number; error?: string };
  pool_errs?: number; revise?: boolean; revised?: number; gate_run?: number; directed?: boolean; unpublish?: { state: 'pending' | 'done' | 'failed'; tries: number; error?: string };
  recorded?: string; cleaned?: string; hold?: boolean; pre?: ShopLook; ready?: { state: 'pending' | 'running' | 'done'; pid?: number; started?: number; tries: number } };
type State = { started_at: string; gate: number; films: Record<string, Film>; conc: number; limit_note: string; events: string[] };
const SP = join(NIGHT, 'state.json');
const readJ = <T>(p: string, d: T): T => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const state: State = readJ<State>(SP, { started_at: new Date().toISOString(), gate: GATE, films: {}, conc: 8, limit_note: '', events: [] });
const save = () => { const t = SP + '.tmp'; writeFileSync(t, JSON.stringify(state, null, 1)); renameSync(t, SP); };
const now = () => Date.now(), iso = () => new Date().toISOString(), hm = (t?: string | number) => t ? new Date(t).toISOString().slice(11, 16) : '';
const event = (s: string) => { const l = hm(now()) + ' ' + s; state.events.push(l); if (state.events.length > 400) state.events.shift(); console.log(iso().slice(11, 19), s); };
const alive = (pid?: number) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch { return false; } };
const txt = (p: string) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
const num = (p: string) => { const n = Number(txt(p).trim()); return Number.isFinite(n) && n > 0 ? n : undefined; };
const tailOf = (p: string, bytes = 4000) => { try { const fd = openSync(p, 'r'); const size = fstatSync(fd).size; const n = Math.min(bytes, size); const b = Buffer.alloc(n); readSync(fd, b, 0, n, size - n); closeSync(fd); return b.toString('utf8'); } catch { return ''; } };
const held = (f: Film) => !!f.hold || noSend(f.list) || PRIORITY.includes(f.list) || existsSync(join(BIZ, f.slug, 'NETWORK')) || existsSync(join(BIZ, f.slug, 'NO-OUTREACH'));

// ---------- the queue ----------
function readLists() {
  const rank = (l: string) => LISTS.indexOf(l) < 0 ? -5000 : PRIORITY.includes(l) ? LISTS.indexOf(l) - 1000 : l === FI ? -2 : l === MK ? -1 : LISTS.indexOf(l);
  const prot = protectedSlugs(); LISTS = listNames();
  const noMail = new Set(txt(join(NIGHT, 'no-email.txt')).split(/\s+/).filter(Boolean));
  for (const f of Object.values(state.films)) if (f.state === 'queued' && (f.list === 'no-email' || (noMail.has(f.slug) && !PRIORITY.includes(f.list)))) { f.state = 'skipped'; f.why = 'no e-mail address found (no-email.txt)'; }
  const lists = [...LISTS, ...(existsSync(join(NIGHT, 'ALLOW_REVISE')) ? ['revise'] : [])];
  for (const list of lists) for (const raw of txt(join(NIGHT, list + '.txt')).split('\n')) {
    const slug = raw.replace(/#.*/, '').trim().split(/\s+/)[0]; if (!slug || !/^[a-z0-9][a-z0-9._-]*$/.test(slug)) continue;
    const have = state.films[slug];
    if (have) { if (LISTS.indexOf(list) >= 0 && rank(list) < rank(have.list) && have.state === 'queued') have.list = list; continue; }   // a slug moves up to the earliest list that names it; finland and marketers count as earlier than every general list (4 Dec 07:40 UTC: a slug that sat queued under ecom would otherwise never start)
    const f: Film = { slug, list, state: 'queued', attempts: 0, queued_at: iso() };
    if (DROP.has(slug) || /^(_|standin)/.test(slug)) { f.state = 'skipped'; f.why = 'test dir'; }
    else if (prot.has(slug)) { f.state = 'skipped'; f.why = 'PROTECTED slug'; }
    state.films[slug] = f; if (f.state === 'skipped') event('skip ' + slug + ': ' + f.why);
  }
}
/** ready = has a dossier the hunter says we may show; a slug without a dossier yet stays queued and is looked at again */
function ready(f: Film): boolean {
  if (txt(join(NIGHT, 'reserved')).split(/\s+/).includes(f.slug)) return false;   // another agent is making this one (e.g. the off-box runner's test film)
  const d = readJ<any>(join(BIZ, f.slug, 'dossier.json'), null); if (!d) return false;
  if (d.standin || d.stand_in) { f.state = 'skipped'; f.why = 'stand-in dossier'; return false; }
  if ((d.show ?? d.signals?.show)?.ok === false && !PRIORITY.includes(f.list)) { f.state = 'skipped'; f.why = 'hunter: may not be shown (' + String((d.show ?? d.signals?.show)?.reasons || '').slice(0, 80) + ')'; event('skip ' + f.slug + ': ' + f.why); return false; }
  // coordinator 4 Dec 06:33 UTC (Touko's decision on saramccandless and chopchopgames): a shop whose own words take a stand against AI or machine-made work gets no film, priority lists included
  if (!f.revise && !standSeen.has(f.slug)) { standSeen.add(f.slug); const ai = aiStandInDossier(d); if (ai) { f.state = 'skipped'; f.why = 'shop takes a stand against AI or machine-made work: "' + ai.slice(0, 200) + '"'; event('skip ' + f.slug + ': ' + f.why); return false; } }
  return !(f.retry_after && now() < f.retry_after);
}
const standSeen = new Set<string>();
// priority lists first, then every film that waits for a revise round (25 minutes to a likely pass, against an hour for a new film), then new films list by list
// from 05:45 UTC on 4 Dec (coordinator): among new films, shops in Europe go first, since their mail lands in working hours
const EUROPE = new Set('FI FINLAND SUOMI GB UK UNITED KINGDOM ENGLAND SCOTLAND WALES IE IRELAND SE SWEDEN NO NORWAY DK DENMARK DE GERMANY FR FRANCE NL NETHERLANDS BE BELGIUM ES SPAIN IT ITALY PT PORTUGAL AT AUSTRIA CH SWITZERLAND EE ESTONIA LV LATVIA LT LITHUANIA PL POLAND CZ IS ICELAND LU GR GREECE'.split(' ').concat(['UNITED KINGDOM']));
const euSeen = new Map<string, boolean>();
function inEurope(f: Film): boolean {
  if (f.list === 'helsinki' || f.list === 'uk' || f.list === 'ie') return true; const had = euSeen.get(f.slug); if (had !== undefined) return had;
  const d = readJ<any>(join(BIZ, f.slug, 'dossier.json'), null); if (!d) return false;   // no dossier yet: asked again next time
  const c = String(d.country || d.contact?.country || '').trim().toUpperCase(); const eu = EUROPE.has(c) || (!c && /\.(fi|uk|ie|se|no|dk|de|fr|nl|be|es|it|pt|at|ch|ee|eu)(\/|$)/i.test(String(d.url || '')));
  euSeen.set(f.slug, eu); return eu;
}
const order = (f: Film) => { const i = LISTS.indexOf(f.list); const k = i < 0 ? 99 : i; return PRIORITY.includes(f.list) ? k : f.list === FI && !f.revise ? 30 : f.list === MK && !f.revise ? (inEurope(f) ? 40 : 45) : f.revise ? 50 : f.started_at ? 60 : inEurope(f) ? 90 : 100 + k; };   // 60: a film that already ran and was sent back (pool error, a stopped agent) has its storyboard, shots and edit files: it finishes before a new film starts (4 Dec 06:48 UTC: 100 such films sat behind 3,000 new ones, 75 of them since midnight)
const queued = () => Object.values(state.films).filter(f => f.state === 'queued').sort((a, b) => order(a) - order(b) || (a.revise && b.revise ? (b.score || 0) - (a.score || 0) : 0) || a.queued_at.localeCompare(b.queued_at));   // revise and repair rounds: the best score first (coordinator 05:13 UTC: 7+ first)
const running = () => Object.values(state.films).filter(f => f.state === 'running');

// ---------- before a film is made: is the shop open, is there anything to buy? (coordinator 4 Dec 02:10 UTC) ----------
// One look at their own site (lib/shopopen.ts: the home page's words and Shopify's products.json, read through Keenable fetch, 1 included credit a URL) for a
// new, non-priority film that is next to start; it starts on the next tick, or is skipped when the site says closed or nothing can be bought. Unclear = it starts.
// Off: RUNS/pipeline/night/shoplook holding "off"; it also stops by itself when the plan has fewer than SHOPLOOK_FLOOR credits left (the hunter needs them).
const SHOPLOOK_FLOOR = Number(process.env.NIGHT_SHOPLOOK_FLOOR || 3000); const looking = new Set<string>(); let lookCredits = Infinity, lookOffSaid = false;
const shoplookOn = () => { if (/off|0/i.test(txt(join(NIGHT, 'shoplook')).trim())) return false; if (lookCredits < SHOPLOOK_FLOOR) { if (!lookOffSaid) { lookOffSaid = true; event('shop look off: ' + lookCredits + ' Keenable credits left (floor ' + SHOPLOOK_FLOOR + ')'); } return false; } return true; };
function look(f: Film) {
  looking.add(f.slug); const d = readJ<any>(join(BIZ, f.slug, 'dossier.json'), {});
  lookViaKeenable(String(d.url || '')).catch(e => ({ at: iso(), note: 'look failed: ' + String(e?.message || e).slice(0, 100) } as ShopLook)).then(r => {
    looking.delete(f.slug); f.pre = r; if (typeof r.credits === 'number') lookCredits = r.credits;
    if (r.stand && f.state === 'queued') { f.state = 'skipped'; f.why = 'shop takes a stand against AI or machine-made work, seen before the film was made: ' + r.stand.slice(0, 230); event('skip ' + f.slug + ': ' + f.why.slice(0, 200)); }
    // marketers list (bigger brands, often a headless shop front): products.json alone is not their stock (celticandco 07:19 UTC: 0 of 410 variants "can be bought" on a shop that sells). Only the site's own words or a password page close it; the critic still blocks a film whose capture shows sold out.
    if (r.closed && noSend(f.list) && /^every product is sold out/.test(r.closed)) { r.note = 'not skipped (marketers list): ' + r.closed; delete r.closed; }
    if (r.closed && f.state === 'queued') { f.state = 'skipped'; f.why = 'shop closed or sold out, seen before the film was made: ' + r.closed.slice(0, 230); event('skip ' + f.slug + ': ' + f.why.slice(0, 200)); }
  });
}

// ---------- one film = one detached gl make ----------
function lockPid(slug: string) { return Number(txt(join(BIZ, slug, '.gl.lock')).trim()) || 0; }
function start(f: Film) {
  const log = join(LOGS, f.slug + '.log'); const fd = openSync(log, 'a');
  const care = PRIORITY.includes(f.list);
  // every film revises only while it is under its pass score or hard-blocked. Priority films (gift, network) are held to the default 7.5 with three
  // rounds; whether a film is sendable tonight is then judged here, at tonight's pass score, from its last verdict.
  const args = ['setsid', 'nice', '-n', '5', 'bun', 'pipeline/gl.ts', 'make', f.slug, '--studio', '--gate', care ? String(CARE_GATE) : String(GATE), '--rounds', care ? (f.revise ? '2' : '3') : (process.env.NIGHT_ROUNDS || '1')];
  const env: Record<string, string> = { ...(process.env as any), GL_GATE: care ? String(CARE_GATE) : String(GATE), GL_SHOT_ENGINE: 'ltx25', GL_NO_STANDIN_SHOTS: '1', GL_NO_STANDIN_STORYBOARD: '1' };
  if (care || noSend(f.list)) delete env.GL_REVISE_FLOOR; else env.GL_REVISE_FLOOR = String(FLOOR);   // 4 Dec 08:40 UTC: finland and marketers films get their revise round whatever the score (an unbacked price caps a film under 5, and under the floor of 5 no round ran: djusie, catteco, miiko)
  // a film sent back for a revise round: its verdict is in critique.json; taking fix_round_done out of status.json lets gl make run the round (lib/make.ts critique step)
  // RUNS/biz/SLUG/night-revise-note.txt: the director's own note for this revise round (it runs whatever the verdict in hand says; lib/make.ts GL_REVISE_NOTE)
  const noteP = join(BIZ, f.slug, 'night-revise-note.txt'); const dnote = f.revise ? txt(noteP).trim() : '';
  const force: string[] = [];
  if (dnote) { env.GL_REVISE_NOTE = dnote; force.push('critique'); f.directed = true; } else delete env.GL_REVISE_NOTE;
  // 4 Dec 10:41 UTC: a revise round revises. Until now gl make began the round with a new judgement of the unchanged cut, and a film whose second opinion
  // passed was done with no change (192 of the night's passes, RUNS/pipeline/night/rejudged-pass.json). GL_KEEP_VERDICT=1: lib/make.ts uses the failing verdict in hand.
  if (f.revise && !dnote) env.GL_KEEP_VERDICT = '1'; else delete env.GL_KEEP_VERDICT;
  // a storyboard written before the language rule (4 Dec 01:00 UTC: the film speaks dossier.language) for a business that does not speak English, and no
  // film made from it yet: the storyboard and everything after it are made again, so the copy is in their language from the start
  if (!f.revise && !existsSync(join(BIZ, f.slug, 'final.mp4'))) { const d = readJ<any>(join(BIZ, f.slug, 'dossier.json'), {}), sb0 = readJ<any>(join(BIZ, f.slug, 'storyboard.json'), null);
    const lang = String(d.language || 'en').trim().toLowerCase().slice(0, 2) || 'en'; if (sb0 && lang !== 'en' && String(sb0.language || 'en').toLowerCase().slice(0, 2) !== lang) force.push('storyboard', 'music', 'shots', 'pick', 'edit'); }
  if (force.length) args.push('--force=' + force.join(','));
  if (f.revise) { try { const sp = join(BIZ, f.slug, 'status.json'); const s = JSON.parse(readFileSync(sp, 'utf8')); delete s.fix_round_done; delete s.revise_note_done; delete s.revise_pool_miss; writeFileSync(sp + '.night.tmp', JSON.stringify(s, null, 1)); renameSync(sp + '.night.tmp', sp); } catch {} }
  let cap = care ? 0 : (num(join(NIGHT, 'ltx_max_shots')) ?? 2);
  if (f.list === MK) env.GL_SHOT_MAX_WAIT_S = '600';   // coordinator 4 Dec 08:20 UTC: a marketers film must not go to photos only because finland jumped the queue: its shot is sent while the queue is under 10 min and waits up to 15 min (factory/shots.ts: the limit plus 5 min) before it gives up; every other film keeps 8 + 5
  // 08:52 UTC: marketers and finland both 3 shots (RUNS/pipeline/night/ltx_max_shots). 08:48: if (f.list === FI && cap > 2) cap = 2; if (f.list === MK) cap = gpuWaitMin < 4 ? Math.min(cap || 3, 3) : 2;   // 08:48 UTC: marketers 3 shots while the least loaded machine is under 4 min, else 2   // same message: finland starts from now also get 2 shots (still with priority)
  //   // coordinator 4 Dec 07:55 UTC: 2 generated shots a marketers film (was: 3 at up to 100 starts an hour)
  // same message: an old-list film (repair, or a returned film) gets no new generated shot, edit and critique only; finland keeps 3 and goes to the head of the shot queue
  const noGpu = !care && !noSend(f.list); if (noGpu) { env.GL_LTX_OFF = '1'; cap = 0; } else delete env.GL_LTX_OFF;
  if (f.list === FI) env.GL_LTX_PRIORITY = 'high'; else delete env.GL_LTX_PRIORITY;   // coordinator 4 Dec 07:12 UTC: the GPUs serve 300 shots an hour from 08:15, so 3 shots a film at up to 100 starts an hour (measured over 30 min), 2 above that
  if (noSend(f.list)) mkHold(f.slug, holdWhy(f.list));
  if (cap) env.GL_LTX_MAX_SHOTS = String(cap); else delete env.GL_LTX_MAX_SHOTS;
  const note = [NOTES[f.list === MK ? 'ecom' : f.list], f.list === MK ? MK_NUMBERS : '', noGpu ? NO_GPU : cap ? BUDGET(cap) : ''].filter(Boolean).join(' ');
  if (note) env.GL_STUDIO_NOTE = note; else delete env.GL_STUDIO_NOTE;
  // off-box runner: when RUNS/pipeline/night/remote.json says {enabled: true, cmd: [...], slots: N}, a film starts through that wrapper (it takes the
  // arguments of gl make and the GL_* environment, runs the whole film on a worker machine and leaves RUNS/biz/SLUG here as a local run would)
  const rem = readJ<any>(join(NIGHT, 'remote.json'), null); const remBusy = running().filter(x => x.where === 'remote').length;
  // a revise round goes back to where the film was made (the film agent's session is on that machine): the box, or the same worker when it has room
  const backToBox = !!f.revise && f.where === 'box'; delete env.GL_REMOTE_WORKER;
  if (f.revise && f.where === 'remote') { const m = [...txt(log).matchAll(/runs on worker (w\d+)/g)].pop(); if (m) env.GL_REMOTE_WORKER = m[1]; }
  const useRemote = !!rem?.enabled && Array.isArray(rem.cmd) && rem.cmd.length > 0 && remBusy < Number(rem.slots || 0) && !(care && rem.priority === false) && !backToBox;
  if (!useRemote && !care && Number(txt('/proc/loadavg').split(' ')[0]) >= 60) { closeSync(fd); return; }   // the remote slot went to a priority-less race: never start on a busy box
  if (!useRemote && care && Number(txt('/proc/loadavg').split(' ')[0]) >= 76) { closeSync(fd); return; }    // box load stays under 80: a priority film that has to run on the box waits for the next tick
  const argv = useRemote ? ['setsid', 'nice', '-n', '5', ...rem.cmd, ...args.slice(args.indexOf('make') + 1)] : args;
  const p = Bun.spawn(argv, { cwd: REPO, env, stdin: 'ignore', stdout: fd, stderr: fd }); p.unref(); closeSync(fd);
  f.where = useRemote ? 'remote' : 'box';
  // what the film's logs hold from earlier attempts is history: the pool-error scan starts at their present end (02:03 UTC a new start read as "503 auth_unavailable" lines written at 00:06)
  try { const d = join(BIZ, f.slug); for (const p of [log, ...['logs', 'studio'].flatMap(sub => { try { return readdirSync(join(d, sub)).filter(x => /\.(log|jsonl)$/.test(x)).map(x => join(d, sub, x)); } catch { return [] as string[]; } })]) { try { offsets.set(p, statSync(p).size); } catch {} } } catch {}
  f.state = 'running'; f.attempts++; f.started_at = iso(); f.pid = p.pid; f.ended_at = undefined; f.why = undefined; f.gate_run = care ? CARE_GATE : GATE;
  if (f.revise) { f.revise = false; f.revised = (f.revised || 0) + 1; }
  event('start ' + f.slug + ' (' + f.list + ', attempt ' + f.attempts + (f.revised ? ', revise round' : '') + (f.pool_errs ? ', after ' + f.pool_errs + ' pool error(s)' : '') + ')');
}
let attachSaid = 0;
function reap(f: Film) {
  if (alive(f.pid) || alive(lockPid(f.slug))) return;
  if (f.started_at && now() - Date.parse(f.started_at) < 15000) return;   // just spawned
  // a film on a worker whose box-side wrapper died while the film ran on (4 Dec 03:45 UTC: the box's agent server restarted, all 280 wrappers got SIGTERM,
  // 251 films kept running): follow it again (night-remote.sh GL_REMOTE_ATTACH) instead of judging the stale box copy or starting it a second time
  if (f.where === 'remote') { const lp = join(LOGS, f.slug + '.log'); const full = txt(lp); const lastOff = full.split('\n').filter(l => l.startsWith('[off-box')).pop() || ''; const w = [...full.matchAll(/runs on worker (w\d+)/g)].pop()?.[1];
    const ended = /ended on worker|could not|fetched from worker|fetch of|giving up|no worker ha[sd] room|process is gone|has no /.test(lastOff);
    if (w && lastOff && !ended && ((f as any).attach_tries || 0) < 2) { (f as any).attach_tries = ((f as any).attach_tries || 0) + 1; const fd = openSync(lp, 'a');
      const p = Bun.spawn(['setsid', 'nice', '-n', '5', 'bash', 'pipeline/night-remote.sh', f.slug], { cwd: REPO, env: { ...(process.env as any), GL_REMOTE_ATTACH: '1', GL_REMOTE_WORKER: w }, stdin: 'ignore', stdout: fd, stderr: fd });
      p.unref(); closeSync(fd); f.pid = p.pid; if (!attachSaid++) event('following films on the workers again (their wrappers were lost)'); return; }
    // the wrapper's stop reached the worker before the wrapper died: the film was stopped there (exit 143). Not the film's fault: it runs again, no attempt counted
    if ((((f as any).attach_tries && /ended on worker \w+ with exit \d+/.test(lastOff) && /exit 143|\[worker\] stop asked/.test(tailOf(lp, 3000) + String(readJ<any>(join(BIZ, f.slug, 'status.json'), {}).error || ''))) || /no worker has room right now/.test(lastOff)) && !(f as any).stop_requeued) { (f as any).stop_requeued = 1; f.attempts = Math.max(0, f.attempts - 1); f.state = 'queued'; f.retry_after = 0;   // (gl make itself ends with exit 1 when its stage got the 143: calmerchai, mamasmoke at 03:52)
      if (f.revised && existsSync(join(BIZ, f.slug, 'final.mp4'))) { f.revise = true; f.revised = Math.max(0, f.revised - 1); }
      f.note = 'stopped on its worker when the box restarted (no attempt counted): runs again'; event('requeue ' + f.slug + ': stopped on its worker when the box restarted'); return; } }
  // a film that ended on a worker while its files did not all come home (night-remote.sh "could not be fetched"): fetch them before it is judged, up to 3 tries
  if (f.where === 'remote') { const lp = join(LOGS, f.slug + '.log'); const last = tailOf(lp, 2500).split('\n').filter(l => l.startsWith('[off-box')).pop() || '';
    if (/could not be fetched|fetch of \S+ from worker \w+ failed/.test(last) && ((f as any).fetch_tries || 0) < 3) { const w = [...txt(lp).matchAll(/runs on worker (w\d+)/g)].pop()?.[1];
      if (w) { (f as any).fetch_tries = ((f as any).fetch_tries || 0) + 1; const fd = openSync(lp, 'a');
        const p = Bun.spawn(['setsid', 'nice', '-n', '5', 'bash', 'pipeline/night-remote.sh', f.slug], { cwd: REPO, env: { ...(process.env as any), GL_REMOTE_FETCH: '1', GL_REMOTE_WORKER: w }, stdin: 'ignore', stdout: fd, stderr: fd });
        p.unref(); closeSync(fd); f.pid = p.pid; event('fetching ' + f.slug + ' from worker ' + w + ' (its files did not all come home)'); return; } } }
  const dir = join(BIZ, f.slug); const st = readJ<any>(join(dir, 'status.json'), {}); const g = gateOf(dir); const c = readJ<any>(join(dir, 'critique.json'), null);
  f.t = st.timings_s; f.gpu_usd = typeof st.costs_usd?.shots === 'number' ? st.costs_usd.shots : undefined;
  f.ended_at = iso(); f.minutes = +((now() - Date.parse(f.started_at!)) / 60000).toFixed(1); f.score = g.score; f.critic_pass = !!c?.pass; f.hard_blockers = g.hard_blockers || [];
  const haveFilm = ['final.mp4', 'preview.mp4', 'poster.jpg'].every(x => existsSync(join(dir, x)));
  const logTail = tailOf(join(LOGS, f.slug + '.log'), 3000);
  // priority films (gift, network): the bar is 7.5, not tonight's 5 (Touko 4 Dec: "make sure the videos are actually good"); every finished one goes to
  // network-ready.jsonl with a contact sheet, and the coordinator looks at it before anything goes out
  const care = PRIORITY.includes(f.list); const judged = haveFilm && !!c && typeof g.score === 'number' && !/older than final/.test(g.why);
  // a round on the director's own note that did not run to its end: the film in hand is still the old one, whatever its verdict says
  const directedMiss = !!f.directed && !st.revise_note_done;
  if (f.directed && st.revise_note_done) { f.directed = false; try { renameSync(join(dir, 'night-revise-note.txt'), join(dir, 'night-revise-note.' + Date.now() + '.done')); } catch {} }
  if (directedMiss) {
    const err = String(st.error || logTail.split('\n').filter(Boolean).slice(-1)[0] || 'ended early').slice(0, 240); f.pool_errs = (f.pool_errs || 0) + 1; f.attempts = Math.max(0, f.attempts - 1);
    if (f.pool_errs <= 4) { f.state = 'queued'; f.revise = true; f.retry_after = now() + 3 * 60000; f.note = "the round on the director's note did not finish (" + f.pool_errs + '), again at ' + hm(f.retry_after) + ': ' + err; event('directed revise retry ' + f.slug + ': ' + err.slice(0, 140)); }
    else { f.state = 'failed'; f.why = "no film: the round on the director's note did not finish in 4 tries: " + err; event('FAILED ' + f.slug + ': ' + f.why.slice(0, 160)); }
    return;
  }
  // a revise round that did not run (Claude gateway; make.ts sets revise_pool_miss), or a revised film whose critic left no verdict: not a verdict on the film.
  // It goes back for that round with no attempt counted, up to 3 times (4 Dec 04:20 to 04:45 UTC: 113 such films were failed on their old verdict).
  if (st.revise_pool_miss && ((f as any).rev_miss || 0) < 3) { (f as any).rev_miss = ((f as any).rev_miss || 0) + 1; f.attempts = Math.max(0, f.attempts - 1); f.state = 'queued'; f.revise = true; f.revised = Math.max(0, (f.revised || 0) - 1);
    f.retry_after = now() + 2 * 60000 * (f as any).rev_miss; f.note = 'the revise round did not run (Claude gateway, ' + (f as any).rev_miss + '), again at ' + hm(f.retry_after); event('revise retry ' + f.slug + ': the round did not run (Claude gateway)'); return; }
  if (care && judged) f.ready = { state: 'pending', tries: 0 };
  if (care && judged && g.pass && g.score! < CARE_GATE) { f.state = 'failed'; f.why = 'priority bar ' + CARE_GATE + ': ' + g.score + ' after the revise rounds (no hard block; passes the general bar ' + GATE + ')'; event('UNDER BAR ' + f.slug + ' ' + g.score + ' (priority bar ' + CARE_GATE + ')'); }
  else if (g.pass && haveFilm) {
    f.state = 'passed'; f.why = g.why; f.publish = { state: 'pending', tries: 0 }; f.reachout = noSend(f.list) ? undefined : { state: 'pending', tries: 0 }; f.hold = held(f); if (noSend(f.list)) mkHold(f.slug, holdWhy(f.list));
    if (st.stage === 'failed') f.note = 'gate passed here at ' + GATE + '; make ended: ' + String(st.error || '').slice(0, 100);
    event('PASSED ' + f.slug + ' ' + g.score + ' in ' + f.minutes + ' min');
  } else if (/"refused":true|refused: /.test(logTail)) { f.state = 'skipped'; f.why = (logTail.match(/refused: [^"\n]*/)?.[0] || 'refused').slice(0, 160); event('skip ' + f.slug + ': ' + f.why); }
  else if (judged && (g.hard_blockers || []).some(x => x.startsWith('shop closed'))) { f.state = 'skipped'; f.why = 'gate: ' + g.why; event('skip ' + f.slug + ' (film made, not offered): ' + g.why.slice(0, 160)); }
  else if (judged && !st.fix_round_done && !f.revised && g.score! >= FLOOR) {
    // judged by a run that made no revise round (it was started at the earlier pass score of 5 and stopped there): one revise round at tonight's bar
    f.state = 'queued'; f.revise = true; f.attempts = Math.max(0, f.attempts - 1); f.retry_after = 0; f.note = 'one revise round: ' + g.why.slice(0, 200); event('revise ' + f.slug + ' ' + g.score + ': ' + g.why.slice(0, 120));
  }
  else if (judged && !care && !(f as any).near && g.score! >= 7 && !(g.hard_blockers || []).length) {
    // a near miss after its revise round (7 or more, no hard block: what is left is a text or a polish point): one more round on the critic's notes
    (f as any).near = 1; f.state = 'queued'; f.revise = true; f.attempts = Math.max(0, f.attempts - 1); f.retry_after = 0; f.note = 'near miss, one more revise round: ' + g.why.slice(0, 200); event('revise again (near miss) ' + f.slug + ' ' + g.score + ': ' + g.why.slice(0, 120));
  }
  else if (judged && noSend(f.list) && !(f as any).fi_fix) {   // 09:22 UTC: also after a hard block (an unbacked claim card, a garbled label, an invented price: saarentaika, caamos, realessentials): the round removes or rebuilds that scene, and the critic judges the new cut in full
    // finland list, 4 Dec 08:30 UTC: 4 of the first 7 films failed at 4.4 to 4.9 on prices and offers that are not in the dossier or the capture (these dossiers carry no prices, and the films
    // started before the list had its own note). One repair round on the critic's notes, whatever the score; no new generated shot is needed for it.
    (f as any).fi_fix = 1; f.state = 'queued'; f.revise = true; f.attempts = Math.max(0, f.attempts - 1); f.retry_after = 0; f.note = f.list + ': one repair round on the critic\'s notes: ' + g.why.slice(0, 200); event('revise (' + f.list + ' repair) ' + f.slug + ' ' + g.score + ': ' + g.why.slice(0, 120));
  }
  else if (judged) { f.state = 'failed'; f.why = 'gate: ' + g.why; event('FAILED gate ' + f.slug + ' ' + g.why.slice(0, 120)); }
  else {
    const err = String(st.error || logTail.split('\n').filter(Boolean).slice(-1)[0] || 'ended without a film').slice(0, 240);
    // a Claude gateway error (or a critic that left no verdict on a finished film) is not the film's fault: it never burns an attempt. Back off and try
    // again, longer each time (3, 6, 12, 24, 30 min). After 8 such ends in a row the attempts count again, so a film cannot circle for ever.
    const infra = POOL_RE.test(err) || POOL_RE.test(logTail) || /no critique|critic crashed/.test(err) || (haveFilm && !c);
    if (infra && (f.pool_errs || 0) < 8) {
      f.pool_errs = (f.pool_errs || 0) + 1; f.attempts = Math.max(0, f.attempts - 1); f.state = 'queued';
      f.retry_after = now() + Math.min(30, 3 * 2 ** (f.pool_errs - 1)) * 60000 * (0.8 + Math.random() * 0.4); f.note = 'pool error ' + f.pool_errs + ' (no attempt counted), again at ' + hm(f.retry_after) + ': ' + err;
      if (POOL_RE.test(err) || POOL_RE.test(logTail)) rateHits.push({ at: now(), file: '/pipeline/night/logs/' + f.slug + '.log', line: err.slice(0, 200) });
      event('pool retry ' + f.slug + ' (' + f.pool_errs + ', again at ' + hm(f.retry_after) + '): ' + err.slice(0, 120));
    }
    else if (f.attempts < 2) { f.state = 'queued'; f.retry_after = now() + 120000; f.note = 'retry after: ' + err; event('retry ' + f.slug + ': ' + err.slice(0, 140)); }
    else { f.state = 'failed'; f.why = 'no film: ' + err; event('FAILED ' + f.slug + ': ' + err.slice(0, 140)); }
  }
}

// ---------- after a pass: publish to the owner site, write the reach-out, record the line ----------
let publishing = false;
async function publishStep() {
  if (publishing) return; const cmd = txt(join(NIGHT, 'publish.cmd')).trim(); if (!cmd) return;
  const todo = Object.values(state.films).filter(f => f.state === 'passed' && f.publish && f.unpublish?.state !== 'pending' && (f.publish.state === 'pending' || (f.publish.state === 'failed' && f.publish.tries < 4 && now() > (f.publish.next || 0))));
  if (!todo.length) return;
  todo.splice(Number(txt(join(NIGHT, 'publish_batch')).trim()) || 30);   // a batch is one process with one push at its end: a small batch puts films on the site sooner and stays well inside the 20 minute limit
  publishing = true; for (const f of todo) { f.publish!.state = 'running'; f.publish!.tries++; }
  event('publish ' + todo.map(f => f.slug).join(' '));
  try {
    const p = Bun.spawn(['bash', '-lc', cmd + ' ' + todo.map(f => f.slug).join(' ')], { cwd: REPO, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', env: { ...process.env } });
    const timer = setTimeout(() => { try { p.kill(); } catch {} }, 20 * 60000);
    const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); await p.exited; clearTimeout(timer);
    appendFileSync(join(LOGS, '_publish.log'), '\n# ' + iso() + ' ' + todo.map(f => f.slug).join(' ') + ' exit ' + p.exitCode + '\n' + out + (err ? '\n[stderr]\n' + err.slice(-3000) : ''));
    const res = new Map<string, any>(); for (const l of out.split('\n')) { try { const j = JSON.parse(l); if (j?.slug) res.set(j.slug, j); } catch {} }
    for (const f of todo) { const r = res.get(f.slug);
      if (r?.ok) { f.unpublish = undefined; f.publish = { state: 'ok', tries: f.publish!.tries, at: iso(), page: OWNER_SITE + '/v/' + f.slug }; event('published ' + f.slug + ' ' + f.publish.page); }
      else { f.publish = { state: 'failed', tries: f.publish!.tries, error: String(r?.error || err.slice(-200) || 'no result line').slice(0, 240), next: now() + 5 * 60000 }; event('publish FAILED ' + f.slug + ': ' + f.publish.error); } }
  } catch (e: any) { for (const f of todo) f.publish = { state: 'failed', tries: f.publish!.tries, error: String(e?.message || e).slice(0, 200), next: now() + 5 * 60000 }; }
  publishing = false; save();
}
const remoteFree = () => { const r = readJ<any>(join(NIGHT, 'remote.json'), null); return !!r?.enabled && Array.isArray(r.cmd) && running().filter(x => x.where === 'remote').length < Number(r.slots || 0); };
const remoteSlots = () => { const r = readJ<any>(join(NIGHT, 'remote.json'), null); return r?.enabled ? Number(r.slots || 0) : 0; };
const PER_TICK = Number(process.env.NIGHT_PER_TICK || 10);
const SB_MAX = Number(process.env.NIGHT_SB_MAX || 60);
const REACH_MAX = Number(process.env.NIGHT_REACHOUT_SLOTS || 16), REACH_CAP_MS = 22 * 60000;
function reachoutOk(f: Film, since: number): string | true {
  const slug = f.slug; const p = join(BIZ, slug, 'reachout.json'); let j: any; try { if (statSync(p).mtimeMs < since - 1000) return 'reachout.json not written in this run'; j = JSON.parse(readFileSync(p, 'utf8')); } catch { return 'reachout.json missing or not JSON'; }
  const m = String(j.message || ''); if (!existsSync(join(BIZ, slug, 'reachout.md'))) return 'reachout.md missing';
  const all = m + ' ' + String(j.followup || '') + ' ' + String(j.subject || '');
  if (/greenlight|\bAI\b|\bagents?\b|automated|generated|pipeline/i.test(all)) return 'forbidden word in the message';
  if (j.sent !== false) return 'sent must be false';
  if (!/Touko/.test(m)) return 'not signed by Touko';
  if (held(f)) return j.hold === true ? true : 'reachout.json must carry "hold": true';   // a personal note: no cold-mail template checks
  if ((m.match(/\{LINK\}/g) || []).length !== 1) return 'message must hold {LINK} exactly once';
  if (!/Touko, Tomorrows Studio\s*$/.test(m.trim())) return 'not signed "Touko, Tomorrows Studio"';
  if (!/EUR 99|99 EUR|€ ?99|99 ?€/.test(m)) return 'price missing (EUR 99)';
  if (/79[.,]20|\b48[ -]?(?:h\b|hours?|tuntia|timmar|stunden|heures|horas|uur)/i.test(all)) return 'old offer in the text (79.20 or the 48 hour line): the price is EUR 99 and nothing else';
  return true;
}
function reachoutStep() {
  const fs = Object.values(state.films).filter(f => f.state === 'passed' && f.reachout);
  for (const f of fs.filter(f => f.reachout!.state === 'running')) {
    const r = f.reachout!; const over = now() - (r.started || 0) > REACH_CAP_MS;
    if (alive(r.pid) && !over) continue;
    if (alive(r.pid)) { try { process.kill(-r.pid!, 'SIGTERM'); } catch { try { process.kill(r.pid!, 'SIGTERM'); } catch {} } }
    const ok = reachoutOk(f, r.started || 0);
    if (ok === true) { f.reachout = { state: 'ok', tries: r.tries, at: iso() }; event('reach-out written ' + f.slug); }
    else { f.reachout = { state: r.tries < 2 ? 'pending' : 'failed', tries: r.tries, error: ok + (over ? ' (time cap)' : '') }; event('reach-out ' + (r.tries < 2 ? 'retry ' : 'FAILED ') + f.slug + ': ' + ok); }
  }
  let free = REACH_MAX - fs.filter(f => f.reachout!.state === 'running').length;
  for (const f of fs.filter(f => f.reachout!.state === 'pending')) {
    if (free-- <= 0) break;
    const personal = held(f) ? '\nTHIS ONE IS DIFFERENT: the film is for someone in the founder\'s own network, or a gift from him (list "' + f.list + '"; read BIZ/NETWORK, BIZ/NO-OUTREACH and any note file in BIZ if they exist: they say who this is to him). It is never mailed by the general campaign. Write it as a short personal note from Touko to someone he knows or was introduced to; do not write "without being asked" unless the files say so, and leave the price out if the files say it is a gift (otherwise keep the price line). Everything else holds: facts only, nothing about method, {LINK} once, never "Greenlight", nothing is sent. Sign it "Touko" (add ", Tomorrows Studio" only if it fits the note). Put "hold": true at the top level of reachout.json and the line "HOLD: personal, never in the general campaign." under the heading of reachout.md.\n' : '';
    const prompt = txt(join(NIGHT, 'reachout-brief.md')).replaceAll('SLUG', f.slug) + personal + (f.reachout!.error ? '\nA first attempt was rejected by the check: ' + f.reachout!.error + '. Fix exactly that.\n' : '');
    const env: Record<string, string> = {}; for (const [k, v] of Object.entries(process.env)) { if (v === undefined || /^(CLAUDE_CODE_|CLAUDECODE$|CLAUDE_PID$|CLAUDE_EFFORT$|CLAUDE_AGENT_SDK|CLAUDE_AUTOCOMPACT|ANTHROPIC_)/.test(k)) continue; env[k] = v; }
    const TOOLS = 'Bash,Read,Write,Edit,Glob,Grep,Skill,WebFetch,WebSearch';
    const fd = openSync(join(LOGS, f.slug + '.reachout.jsonl'), 'a');
    const p = Bun.spawn(['setsid', 'nice', '-n', '5', 'hsec', 'exec', '--only', 'CLAUDE_GATEWAY_KEY', '--', 'claude-gateway', 'claude', '-p', '--model', process.env.NIGHT_REACHOUT_MODEL || 'claude-opus-5-5', '--effort', 'high', '--output-format', 'stream-json', '--verbose',
      '--permission-mode', 'dontAsk', '--tools', TOOLS, '--allowed-tools', TOOLS.replaceAll(',', ' '), '--strict-mcp-config', '--add-dir', REPO, RUNS],
      { cwd: join(BIZ, f.slug), env, stdin: new Blob([prompt]), stdout: fd, stderr: fd }); p.unref(); closeSync(fd);
    f.reachout = { state: 'running', tries: f.reachout!.tries + 1, pid: p.pid, started: now() }; event('reach-out start ' + f.slug);
  }
}
/** priority films: a contact sheet (made on the farm by look.ts), then one line in network-ready.jsonl for the coordinator */
function readyStep() {
  for (const f of Object.values(state.films)) {
    const r = f.ready; if (!r || r.state === 'done') continue; const dir = join(BIZ, f.slug); const sheet = join(dir, 'night-sheet', 'sheet.jpg');
    if (r.state === 'running' && alive(r.pid) && now() - (r.started || 0) < 6 * 60000) continue;
    const fresh = existsSync(sheet) && statSync(sheet).mtimeMs >= statSync(join(dir, 'final.mp4')).mtimeMs - 1000;
    if (!fresh && r.tries < 3) {
      const fd = openSync(join(LOGS, f.slug + '.sheet.log'), 'a');
      const p = Bun.spawn(['setsid', 'nice', '-n', '5', 'timeout', '300', 'bun', 'studio/tools/look.ts', join(dir, 'final.mp4'), join(dir, 'night-sheet'), '--n', '12'], { cwd: REPO, env: { ...process.env }, stdin: 'ignore', stdout: fd, stderr: fd }); p.unref(); closeSync(fd);
      f.ready = { state: 'running', pid: p.pid, started: now(), tries: r.tries + 1 }; continue;
    }
    const g = gateOf(dir); const wide = join(dir, 'final-16x9.mp4'), wide2 = join(dir, 'studio', 'out', 'final-16x9.mp4');
    const line = { slug: f.slug, list: f.list, name: readJ<any>(join(dir, 'dossier.json'), {}).name || f.slug, score: g.score, bar: CARE_GATE, met_bar: !!g.pass && g.score >= CARE_GATE, critic_pass: !!f.critic_pass, hard_blockers: g.hard_blockers || [],
      preview: join(dir, 'preview.mp4'), final: join(dir, 'final.mp4'), final_16x9: existsSync(wide) ? wide : existsSync(wide2) ? wide2 : null, sheet: fresh ? sheet : null, poster: join(dir, 'poster.jpg'), critique: join(dir, 'critique.json'), why: g.why, at: iso() };
    appendFileSync(READY, JSON.stringify(line) + '\n'); f.ready = { state: 'done', tries: r.tries }; event('network-ready ' + f.slug + ' ' + g.score + (line.met_bar ? '' : ' (under the bar)'));
  }
}
// ---------- disk: /bulk3 fills at about 30 GB an hour (coordinator 23:40 UTC); drop what nobody reads again ----------
const rmrf = (p: string) => { try { Bun.spawnSync(['rm', '-rf', '--', p]); } catch {} };
const kids = (d: string) => { try { return readdirSync(d); } catch { return [] as string[]; } };
const ageMin = (p: string) => { try { return (now() - statSync(p).mtimeMs) / 60000; } catch { return -1; } };
let lastJanitor = 0; let freed = 0;
function janitor() {
  if (now() - lastJanitor < 120000) return; lastJanitor = now();
  for (const f of Object.values(state.films)) {
    // the render browser and package caches a film agent leaves in its work folder (up to 2.3 GB): never needed in the box copy of a film that runs or ran off-box
    if (f.where === 'remote' && f.state !== 'skipped') for (const x of ['.cache', '.remotion']) { const p = join(BIZ, f.slug, 'studio', x); if (existsSync(p)) rmrf(p); }
    if (f.state === 'queued' || f.state === 'skipped' || f.cleaned) continue;
    const dir = join(BIZ, f.slug), S = join(dir, 'studio'); if (!existsSync(S)) continue;
    const ended = f.state === 'passed' || f.state === 'failed';
    // Remotion bundles: each render makes a new one (about 100 MB); only the newest can still be in use
    const bundles = kids(join(S, '.bundles')).map(x => join(S, '.bundles', x)).sort((a, b) => ageMin(a) - ageMin(b));
    for (const b of ended ? bundles : bundles.slice(1)) if (ended || ageMin(b) > 12) rmrf(b);
    // site captures: the full-page PNGs (15 MB each) are read while the film is planned; the cut tiles stay until the film ends
    for (const c of kids(S).filter(x => /^capture/.test(x) && !x.endsWith('.log'))) for (const x of kids(join(S, c))) {
      const p = join(S, c, x); if (!/\.png$/i.test(x)) continue;
      if (ended || (/-full\.png$/.test(x) && ageMin(p) > 25)) rmrf(p);
    }
    if (!ended) continue;
    // the agent transcripts compress to about a tenth
    for (const x of kids(S)) if (/^agent\..*\.jsonl$/.test(x)) { try { Bun.spawn(['nice', '-n', '15', 'gzip', '-f', join(S, x)], { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' }).unref(); } catch {} }
    for (const x of ['review', 'tmp', 'film/.remotion', 'film/build', '.cache', '.remotion']) rmrf(join(S, x));   // .cache and .remotion: the worker's render browser (490 MB a film) came home with the film until 01:05 UTC
    // a passed film that is on the owner site: the takes behind the picked shots and the agent's own LTX takes are not needed again
    if (f.state === 'passed' && f.publish?.state === 'ok') {
      for (const x of kids(join(dir, 'shots'))) if (/\.(i2v|t2v|blockout|3d|still)[-.\w]*\.mp4$/.test(x) && !/^s\d+\.mp4$/.test(x)) rmrf(join(dir, 'shots', x));
      f.cleaned = iso();
    } else if (f.state === 'failed') f.cleaned = iso();
  }
}
// one line per film the moment it is published, reach-out text or not (coordinator 00:41 UTC: the outreach agent writes the text itself when reachout.json is missing)
const MAILED: Record<string, string> = { caffepanna: 'mailed by the coordinator 4 Dec 00:40 UTC: do not mail again' };
const instaOf = (d: any): string | null => {
  const own = { url: d.url, contact: d.contact, brand: d.brand, facts: d.facts, social: d.social, socials: d.socials, links: d.links, profiles: d.profiles, instagram: d.instagram };
  const m = JSON.stringify(own).match(/instagram\.com\/(?!p\/|reel\/|reels\/|explore\/|stories\/|accounts\/|share)([A-Za-z0-9_.]{2,30})/i);
  return m ? 'https://www.instagram.com/' + m[1].replace(/\.+$/, '') : typeof d.instagram === 'string' && d.instagram ? d.instagram : null;
};
function recordStep() {
  for (const f of Object.values(state.films)) {
    if (f.state !== 'passed' || f.recorded || f.publish?.state !== 'ok') continue;
    const dir = join(BIZ, f.slug); const d = readJ<any>(join(dir, 'dossier.json'), {}); const g = gateOf(dir);
    if (!g.pass) { f.note = 'not recorded: the gate no longer passes (' + g.why + ')'; continue; }
    const hold = held(f);
    const cut = join(RUNS, 'web', 'prev', f.slug, 'preview.mp4');   // the cut owners see (Tomorrows Studio watermark); biz/SLUG/preview.mp4 carries the old one
    const ro = join(dir, 'reachout.json');
    const line: any = { slug: f.slug, name: d.name || f.slug, score: g.score, country: d.country || null, language: d.language || null, email: d.contact?.email || null, instagram: instaOf(d), page: f.publish!.page,
      preview: existsSync(cut) ? cut : null, preview_url: OWNER_SITE + '/media/' + f.slug + '/preview.mp4', at: iso(), ...(hold ? { hold: true } : {}), ...(MAILED[f.slug] ? { mailed: MAILED[f.slug] } : {}),
      city: d.city || null, list: f.list, critic_pass: !!f.critic_pass, gate: GATE, reachout: f.reachout?.state === 'ok' && existsSync(ro) ? ro : null };
    mkdirSync(join(RUNS, 'outreach'), { recursive: true }); appendFileSync(NEW_FILMS, JSON.stringify(line) + '\n'); f.recorded = line.at; f.hold = hold; event('recorded ' + f.slug + (hold ? ' (hold)' : ''));
  }
}

// ---------- sending films back: at start-up (migrate), and through the control file requeue.cmd ("SLUG" or "SLUG revise" per line) ----------
function requeue(f: Film, why: string, revise = false) {
  f.state = 'queued'; f.attempts = 0; f.pool_errs = 0; f.retry_after = 0; f.note = 'requeued: ' + why.slice(0, 200); f.why = undefined; f.ended_at = undefined; f.cleaned = undefined;
  f.publish = undefined; f.reachout = undefined; f.recorded = undefined; if (revise) { f.revise = true; f.revised = 0; delete (f as any).near; delete (f as any).rev_miss; }
}
function migrate() {
  let pool = 0;
  for (const f of Object.values(state.films)) {
    const w = String(f.why || '');
    // 0. a publish that failed on greenlight-arctic (its volume was full 01:31 to 01:46 UTC, 4 Dec): tried again at once, with a clean count
    if (f.state === 'passed' && f.publish?.state === 'failed' && /greenlight-arctic|sync\.ts/.test(String(f.publish.error || ''))) f.publish = { state: 'pending', tries: 0 };
    if (f.state === 'passed' && f.publish?.state === 'running') f.publish = { state: 'pending', tries: 0 };
    // 1. films the Claude gateway failed (00:00 UTC collapse) or whose critic left no verdict: back in the queue with a clean count
    if (f.state === 'failed' && !/^(gate|priority bar)/.test(w) && (POOL_RE.test(w) || /no critique|critic crashed/.test(w))) { requeue(f, w); pool++; }
    // 2. a film that passed the earlier bar but not tonight's: off the owner site, one revise round (or failed when it is under the revise floor)
    else if (f.state === 'passed') { const g = gateOf(join(BIZ, f.slug)); if (g.pass) continue;
      const wasLive = f.publish?.state === 'ok' || f.publish?.state === 'running';
      if (typeof g.score === 'number' && g.score >= FLOOR) { requeue(f, 'passed at the earlier bar, not at ' + GATE + ': ' + g.why, true); event('DEMOTED ' + f.slug + ' ' + g.score + ' -> revise round: ' + g.why.slice(0, 140)); }
      else { f.state = 'failed'; f.why = 'gate: ' + g.why; f.publish = undefined; f.reachout = undefined; event('DEMOTED ' + f.slug + ' -> failed: ' + g.why.slice(0, 140)); }
      if (wasLive) f.unpublish = { state: 'pending', tries: 0 };
    }
  }
  if (pool) event('requeued ' + pool + ' films that ended on a Claude gateway error or without a verdict (attempts back to 0)');
  // concurrency now counts every film in flight, on the box and off it (until 00:50 UTC it counted box films on top of the off-box slots)
  if (!(state as any).conc_total) { const ceil = num(join(NIGHT, 'max_concurrency')) ?? 150; state.conc = Math.min(ceil, Math.max(state.conc, running().length)); (state as any).conc_total = true; event('concurrency counts all films in flight from now: ' + state.conc); }
}
function requeueFile() {
  const p = join(NIGHT, 'requeue.cmd'); const t = txt(p); if (!t.trim()) return;
  try { renameSync(p, join(LOGS, '_requeue.' + Date.now() + '.done')); } catch { return; }
  for (const raw of t.split('\n')) { const [slug, how] = raw.replace(/#.*/, '').trim().split(/\s+/); if (!slug) continue; const f = state.films[slug];
    if (!f) { event('requeue.cmd: no such film ' + slug); continue; } if (f.state === 'running') { event('requeue.cmd: ' + slug + ' is running: left alone'); continue; }
    // "SLUG revise": a live film stays on the owner site while its revise round runs (the owner may hold the link already; 4 Dec 01:49 five films were off for 80 s); the new cut replaces it when it passes. A plain requeue of a live film takes it off.
    const wasLive = f.state === 'passed' && f.publish?.state === 'ok' && how !== 'revise';
    requeue(f, 'requeue.cmd' + (how === 'revise' ? ' (revise round)' : ''), how === 'revise'); if (wasLive) f.unpublish = { state: 'pending', tries: 0 };
    event('requeued ' + slug + (how === 'revise' ? ' for a revise round' : '') + ' (requeue.cmd)'); }
}
let unpublishing = false;
async function unpublishStep() {
  if (unpublishing) return; const todo = Object.values(state.films).filter(f => f.unpublish?.state === 'pending' && f.unpublish.tries < 4); if (!todo.length) return;
  unpublishing = true; for (const f of todo) f.unpublish!.tries++;
  try {
    const p = Bun.spawn(['bash', '-lc', 'bun pipeline/night-publish.ts --unpublish ' + todo.map(f => f.slug).join(' ')], { cwd: REPO, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', env: { ...process.env } });
    const timer = setTimeout(() => { try { p.kill(); } catch {} }, 10 * 60000);
    const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); await p.exited; clearTimeout(timer);
    appendFileSync(join(LOGS, '_publish.log'), '\n# ' + iso() + ' unpublish ' + todo.map(f => f.slug).join(' ') + ' exit ' + p.exitCode + '\n' + out + (err ? '\n[stderr]\n' + err.slice(-3000) : ''));
    const res = new Map<string, any>(); for (const l of out.split('\n')) { try { const j = JSON.parse(l); if (j?.slug) res.set(j.slug, j); } catch {} }
    for (const f of todo) { const r = res.get(f.slug); if (r?.ok) { f.unpublish = { state: 'done', tries: f.unpublish!.tries }; event('unpublished ' + f.slug + ' from the owner site'); } else { f.unpublish!.error = String(r?.error || err.slice(-200) || 'no result line').slice(0, 240); if (f.unpublish!.tries >= 4) f.unpublish!.state = 'failed'; event('unpublish FAILED ' + f.slug + ': ' + f.unpublish!.error); } }
  } catch (e: any) { for (const f of todo) f.unpublish!.error = String(e?.message || e).slice(0, 200); }
  unpublishing = false; save();
}

// ---------- limits: box load, GPU queue, Claude gateway errors ----------
const M: { at: number; load1: number; gpu_wait_min: number; gpu_n: number; gpu_queue: number; rate: number; conc: number; running: number }[] = [];
const offsets = new Map<string, number>(); let rateHits: { at: number; file: string; line: string }[] = [];
// only the Claude gateway's own answers count (the claude CLI's "API Error: 429/529", its api_retry events and error fields, the SDK's RateLimitError in the director's
// and critic's logs). Not the music API's concurrency limit, not a business site answering 429 to a capture (coordinator 23:40 UTC).
const RATE_RE = /API Error: (429|503|529)|RateLimitError|OverloadedError|"type":\s*"(rate_limit_error|overloaded_error)"|"error":\s*"(rate_limit|overloaded)"|"error_status":\s*(429|503|529)|usage limit reached|auth_unavailable|no auth available/;
// how a film's end reads when the Claude gateway, not the film, failed (the pool's own 503 text of 4 Dec 00:00 UTC is "auth_unavailable: no auth available ... cooldown state")
const POOL_RE = /auth_unavailable|no auth available|cooldown state|try again later|API Error: (429|500|502|503|529)|rate_limit|RateLimitError|overloaded|usage limit reached|Claude gateway credentials|127\.0\.0\.1:8317|Connection error\b|director \w+ exit 124|oldown state|gain later/i;
const NOT_POOL_RE = /ElevenLabs|elevenlabs|xi-api|concurrent_limit_exceeded|Too Many Requests|capture/;
let firstScan = true;
function scanRate() {
  const files: string[] = [];
  for (const f of running()) { const d = join(BIZ, f.slug); files.push(join(LOGS, f.slug + '.log'));
    for (const sub of ['logs', 'studio']) { try { for (const x of readdirSync(join(d, sub))) if (/\.(log|jsonl)$/.test(x)) { const p = join(d, sub, x); try { if (now() - statSync(p).mtimeMs < 10 * 60000) files.push(p); } catch {} } } catch {} } }
  for (const f of Object.values(state.films)) if (f.reachout?.state === 'running') files.push(join(LOGS, f.slug + '.reachout.jsonl'));
  for (const p of files) { try {
    // at start-up the tails of the films in flight are history, not news: counting them made every restart read as a pool storm (00:51 UTC: 446 "errors")
    const size = statSync(p).size; const from = offsets.has(p) ? offsets.get(p)! : firstScan ? size : Math.max(0, size - 20000); if (size <= from) { offsets.set(p, size); continue; }
    const n = Math.min(size - from, 400000); const fd = openSync(p, 'r'); const b = Buffer.alloc(n); readSync(fd, b, 0, n, size - n); closeSync(fd); offsets.set(p, size);
    for (const line of b.toString('utf8').split('\n')) { const head = line.slice(0, 80); if (/"type":"user"/.test(head) || NOT_POOL_RE.test(line)) continue; const m = line.match(RATE_RE); if (m) { rateHits.push({ at: now(), file: p.replace(RUNS, ''), line: line.slice(Math.max(0, (m.index || 0) - 80), (m.index || 0) + 160) }); appendFileSync(join(NIGHT, 'rate-hits.log'), iso() + ' ' + p.replace(RUNS, '') + ' ' + line.slice(Math.max(0, (m.index || 0) - 80), (m.index || 0) + 160).replace(/\s+/g, ' ') + '\n'); } }
  } catch {} }
  rateHits = rateHits.filter(h => now() - h.at < 30 * 60000); firstScan = false;
}
let gpuN = 0; const mkPace = () => MK_PER_10;   // coordinator 4 Dec 08:52 UTC: GPU money is no longer the limit (was: 2 starts per 10 minutes for each machine that answers);   // 2 marketers starts per 10 minutes for each LTX machine that answers (36 shots an hour a machine, 3 shots a film)
const MK_NUMBERS = 'Numbers and offers (rule for this list, 4 Dec 08:48 UTC): a price, pack size, weight, count, delivery time or fee, discount, campaign, date or model name goes on screen ONLY when that exact figure or name stands in BIZ/dossier.json or in your own site capture (studio/capture/copy.md or a page you captured) and you can point to the line. If you want a price that is not there, capture that product page first and copy the figure exactly as written. With no backed figure show no price at all: the film is judged against the dossier and the capture, and one unbacked number, offer or claim fails it.';
let gpuWaitMin = NaN;   // the least loaded LTX machine's queue in minutes, read once a minute in limits()
async function gpu() {
  const d = join(RUNS, 'gpu', 'endpoints.d'); let n = 0, queue = 0, waitS = Infinity; const rows: string[] = [];
  let files: string[] = []; try { files = readdirSync(d).filter(x => x.endsWith('.json')); } catch {}
  await Promise.all(files.map(async x => { const e = readJ<any>(join(d, x), null); if (!e?.url || e.engine !== 'ltx25') return;
    try { const h: any = await (await fetch(e.url + '/v1/health', { signal: AbortSignal.timeout(4000) })).json(); const q = Number(h.queue || 0) + (h.running || h.busy ? 1 : 0); const per = /B200/i.test(String(e.gpu || '')) ? 65 : 100;
      n++; queue += q; waitS = Math.min(waitS, q * per); rows.push(e.name + ':' + q); } catch { rows.push(e.name + ':down'); } }));
  return { n, queue, wait_min: n ? +(waitS / 60).toFixed(1) : NaN, rows: rows.sort() };
}
let lastRamp = 0; const POOL_STEP = Number(process.env.NIGHT_POOL_STEP || 15);
let farm = { cores: 0, load: 0, jobs: 0, at: 0 };
async function farmStatus() { try { const p = Bun.spawn(['timeout', '40', 'bun', 'factory/farm.ts', 'status'], { cwd: REPO, stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' }); const o = await new Response(p.stdout).text(); const a: any[] = (JSON.parse(o.slice(o.indexOf('['))) as any[]).filter(x => !(Number(x.load1) >= 1e6));   // a machine that does not answer reports load 1e9: not a busy farm
  farm = { cores: a.reduce((s, x) => s + (x.cores || 0), 0), load: a.reduce((s, x) => s + (x.cores ? x.load1 || 0 : 0), 0), jobs: a.reduce((s, x) => s + (x.farm_jobs || 0), 0), at: now() }; } catch {} }
async function limits() {
  const load1 = Number(txt('/proc/loadavg').split(' ')[0]); const g = await gpu(); gpuWaitMin = g.wait_min; gpuN = g.n; scanRate();
  const rate5 = rateHits.filter(h => now() - h.at < 5 * 60000).length;
  const fixed = num(join(NIGHT, 'concurrency'));
  // ceiling: what the LTX machines can feed (about 7 films in flight per machine keeps the queue wait under 10 min), unless max_concurrency says otherwise
  const ceil = num(join(NIGHT, 'max_concurrency')) ?? 150;
  farmStatus();   // not awaited: the next minute reads it
  const farmHigh = farm.cores > 0 && now() - farm.at < 5 * 60000 && farm.load > 1.5 * farm.cores;
  let conc = state.conc, note = '';
  const m3 = M.slice(-3); const loadHigh = m3.length >= 3 && m3.every(x => x.load1 > 70) && load1 > 70;
  if (fixed) { conc = fixed; note = 'fixed by control file'; }
  else if (!g.n) { note = 'no LTX-2.5 endpoint answers: films go on with their product photos only (coordinator 4 Dec 05:45 UTC: never wait for GPUs)'; }
  else if (now() - lastRamp > 2 * 60000) {
    // coordinator 00:58 UTC: one stray 429 is noise. Down only at POOL_STEP or more pool errors in 5 min; the LTX queue never holds films (GPUs are being added).
    // "about 2 % of pool calls in the window (or 15 in 5 min)": a film in flight makes about 30 pool calls in 5 minutes, so 2 % is 0.6 errors a film; one retried call logs one line per attempt
    const poolStep = Math.max(POOL_STEP, Math.round(0.6 * running().length));
    if (rate5 >= poolStep) { conc = Math.max(8, Math.min(conc - 4, Math.floor(conc * 0.85))); note = 'Claude gateway: ' + rate5 + ' errors in 5 min (' + poolStep + ' or more, 2 % of calls): stepped down'; lastRamp = now(); }
    else if (loadHigh && running().filter(x => x.where === 'box').length > 24) { conc = Math.max(4, conc - 6); note = 'box load1 ' + load1 + ' (over 70 for 3 min) with over 24 films on the box: stepped down'; lastRamp = now(); }
    else if (loadHigh) { note = 'box load1 ' + load1 + ' (over 70 for 3 min): films start off-box only, box starts wait'; }   // off-box films cost the box one ssh poll a minute: cutting them does not cool the box
    else if (farmHigh) { note = 'render farm load ' + farm.load.toFixed(0) + ' on ' + farm.cores + ' cores: holding'; }
    else if (conc < ceil && load1 < 68 && running().length >= conc - 10) { conc = Math.min(ceil, Math.max(conc, running().length) + 20); note = 'limits clear (' + rate5 + ' pool errors in 5 min): stepped up'; lastRamp = now(); }
    else if (conc > ceil) { conc = ceil; note = 'ceiling ' + ceil; lastRamp = now(); }
  }
  if (note && conc !== state.conc) event('concurrency ' + state.conc + ' -> ' + conc + ': ' + note);
  if (note) state.limit_note = hm(now()) + ' ' + note; state.conc = conc;
  const row = { at: now(), load1, gpu_wait_min: g.wait_min, gpu_n: g.n, gpu_queue: g.queue, rate: rate5, conc, running: running().length, farm_load: +farm.load.toFixed(1), farm_cores: farm.cores, farm_jobs: farm.jobs }; M.push(row); if (M.length > 600) M.shift();
  appendFileSync(join(NIGHT, 'metrics.jsonl'), JSON.stringify({ ...row, at: iso(), ceil }) + '\n');
  return { load1, g, rate5, ceil, farm: { ...farm } };
}

// ---------- STATUS.md ----------
function stageOf(slug: string) { const s = readJ<any>(join(BIZ, slug, 'status.json'), {}); return (s.substage || s.stage || '?') + (s.round ? ' r' + s.round : '') + (s.shots_total ? ' shots ' + s.shots_done + '/' + s.shots_total : ''); }
const med = (a: number[]) => a.length ? a.sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN;
/** finished tonight: median minutes per stage (the slowest first) and GPU dollars per film as gl make counted them (shots stage) */
function stageLine(): string {
  const done = Object.values(state.films).filter(f => (f.state === 'passed' || f.state === 'failed') && f.t);
  if (!done.length) return 'no film finished yet: no stage times';
  const keys = new Set<string>(); for (const f of done) for (const k of Object.keys(f.t!)) keys.add(k);
  const rows = [...keys].map(k => [k, med(done.map(f => f.t![k]).filter(x => typeof x === 'number')) / 60] as [string, number]).filter(r => r[1] > 0).sort((a, b) => b[1] - a[1]);
  const usd = done.map(f => f.gpu_usd).filter((x): x is number => typeof x === 'number');
  return 'median minutes per stage over ' + done.length + ' finished: ' + rows.map(r => r[0] + ' ' + r[1].toFixed(1)).join(', ') + '; GPU USD per film (shots stage): ' + (usd.length ? (usd.reduce((a, b) => a + b, 0) / usd.length).toFixed(2) : '?');
}
/** why a film failed: the film itself (quality) or the line around it (infrastructure) */
function failKind(f: Film): { kind: 'quality' | 'infra'; key: string } {
  const w = String(f.why || ''), s = f.score;
  if (/^priority bar/.test(w)) return { kind: 'quality', key: 'priority film under ' + CARE_GATE };
  if (/^gate: /.test(w)) { const r = w.slice(6);
    const key = /^legal flag/.test(r) ? 'legal flag' : /^stand-ins/.test(r) ? 'stand-in footage' : /^another brand/.test(r) ? "another brand's product" : /^own name/.test(r) ? 'own name garbled' : /^unbacked/.test(r) ? 'unbacked on-screen text (score ' + GATE + '+)'
      : typeof s !== 'number' ? 'no score' : s < 5 ? 'score under 5' : s < 6 ? 'score 5 to 6' : s < 7 ? 'score 6 to 7' : 'critic FAIL at 7+ (a sub-score floor)';
    return { kind: 'quality', key }; }
  const m = w.replace(/^no film: /, '');
  const stage = /no critique|critic crashed/.test(m) ? 'critic left no verdict' : (m.match(/^([a-z]+ [a-z]+) exit/)?.[1] || m.split(/[:(]/)[0].slice(0, 40) || 'unknown');
  return { kind: 'infra', key: (POOL_RE.test(w) ? 'Claude gateway: ' : '') + stage };
}
const tally = (xs: string[]) => { const m = new Map<string, number>(); for (const x of xs) m.set(x, (m.get(x) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => n + ' ' + k).join(', ') || 'none'; };
function writeStatus(l?: Awaited<ReturnType<typeof limits>>) {
  const fs = Object.values(state.films); const by = (s: string) => fs.filter(f => f.state === s);
  const passed = by('passed'), failed = by('failed'), run = by('running'), q = queued(), skipped = by('skipped');
  const hours = Math.max(0.01, (now() - Date.parse(state.started_at)) / 3600000);
  const lastH = passed.filter(f => now() - Date.parse(f.ended_at!) < 3600000).length;
  const mins = passed.map(f => f.minutes || 0).sort((a, b) => a - b);
  const last = M[M.length - 1];
  const bottleneck = (() => {
    if (!l) return state.limit_note || '';
    if (!l.g.n) return 'no LTX-2.5 endpoint answers';
    if (l.rate5 >= POOL_STEP) return 'Claude gateway: ' + l.rate5 + ' errors in the last 5 min';
    if (l.g.wait_min > 10 && state.conc >= l.ceil) return 'GPU: LTX queue wait about ' + l.g.wait_min + ' min on ' + l.g.n + ' machine(s) (films are not held for it)';
    if (l.farm.cores && l.farm.load > l.farm.cores) return 'render farm: load ' + l.farm.load.toFixed(0) + ' on ' + l.farm.cores + ' cores, ' + l.farm.jobs + ' jobs';
    if (l.load1 > 70) return 'box: load1 ' + l.load1 + ' of 80 cores' + (run.length < 6 ? ' (not from the films: ' + run.length + ' in flight)' : '');
    if (!q.length && run.length < state.conc) return 'inputs: no slug left in the lists (' + run.length + ' films in flight, room for ' + state.conc + ')';
    if (state.conc >= l.ceil) return 'ceiling: ' + l.ceil + ' films at once (control file max_concurrency raises it); GPU queue wait now ' + l.g.wait_min + ' min, box load1 ' + l.load1;
    return 'ramping: ' + state.conc + ' at once, next step when the limits stay clear';
  })();
  const L: string[] = [];
  L.push('# Night film factory, 4 Dec 2026', '', 'Updated ' + iso().slice(0, 16).replace('T', ' ') + ' UTC. Driver: bun pipeline/night.ts run (log RUNS/pipeline/night/driver.log). Bar for a film to be offered (since 00:50 UTC): the critic\'s PASS, score ' + GATE + ' or more, every on-screen text backed, no hard block (legal flag, stand-in footage, another brand\'s product shown as theirs, own name or wordmark garbled); from ' + FLOOR + ' up one revise round on the critic\'s notes. A friend and network films: ' + CARE_GATE + ', each finished one in network-ready.jsonl for the coordinator to look at before it goes. Models: Fable 5.2 for the final storyboard call and the critique, Opus 5.5 for the rest. Shots on LTX 2.5 (2 generated shots per film, friend and network films uncapped). Order: ' + LISTS.join(', ') + '.', '');
  L.push('## Now', '- started ' + state.started_at.slice(0, 16).replace('T', ' ') + ' UTC; no new film is started after ' + new Date(LAST_START).toISOString().slice(11, 16) + ' UTC' + (existsSync(join(NIGHT, 'STOP')) ? '; STOP file present: nothing new starts' : ''),
    '- films: ' + run.length + ' running, ' + q.length + ' queued, **' + passed.length + ' passed**, ' + failed.length + ' failed, ' + skipped.length + ' skipped',
    '- of the passed: ' + passed.filter(f => f.publish?.state === 'ok').length + ' published on the owner site, ' + passed.filter(f => f.reachout?.state === 'ok').length + ' with a reach-out written, ' + passed.filter(f => f.recorded).length + ' recorded in outreach/new-films.jsonl',
    '- films per hour: ' + (passed.length / hours).toFixed(1) + ' passed over the whole run (' + hours.toFixed(1) + ' h), ' + lastH + ' in the last 60 min' + (mins.length ? '; minutes per passed film: median ' + mins[Math.floor(mins.length / 2)] + ', longest ' + mins[mins.length - 1] : ''),
    '- concurrency ' + state.conc + ' films in flight, box and off-box together' + (l ? ' (ceiling ' + l.ceil + ')' : '') + '; box load1 ' + (l?.load1 ?? last?.load1 ?? '?') + ' of 80 cores; LTX 2.5: ' + (l ? l.g.n + ' machine(s), queue ' + l.g.queue + ' shots, wait about ' + l.g.wait_min + ' min [' + l.g.rows.join(' ') + ']' : '?') + '; Claude gateway errors (429, 503, overload) last 5 min: ' + (l?.rate5 ?? '?') + ', last 30 min: ' + rateHits.length,
    '- render farm: ' + (l?.farm.cores ? 'load ' + l.farm.load.toFixed(0) + ' on ' + l.farm.cores + ' cores, ' + l.farm.jobs + ' jobs' : '?') + '; ' + stageLine(),
    '- **what limits throughput now: ' + bottleneck + '**', '- last concurrency note: ' + (state.limit_note || 'none'), '');
  { const kinds = failed.map(f => ({ f, k: failKind(f) })); const ql = kinds.filter(x => x.k.kind === 'quality'), inf = kinds.filter(x => x.k.kind === 'infra');
    const inH = (f: Film) => !!f.ended_at && now() - Date.parse(f.ended_at) < 3600000; const poolWait = fs.filter(f => f.state === 'queued' && (f.pool_errs || 0) > 0), rev = fs.filter(f => f.revise || (f.state === 'running' && f.revised));
    L.push('## Yield', '- ended: ' + (passed.length + failed.length) + ' (' + passed.length + ' passed, ' + ql.length + ' failed on quality, ' + inf.length + ' failed on infrastructure); in the last 60 min: ' + lastH + ' passed, ' + ql.filter(x => inH(x.f)).length + ' quality fails, ' + inf.filter(x => inH(x.f)).length + ' infrastructure fails',
      '- quality fails by reason: ' + tally(ql.map(x => x.k.key)), '- infrastructure fails by reason: ' + tally(inf.map(x => x.k.key)),
      '- waiting to run again after a Claude gateway error (no attempt counted): ' + poolWait.length + '; in or waiting for a revise round: ' + rev.length + '; films taken off the owner site: ' + (fs.filter(f => f.unpublish && f.publish?.state !== 'ok').map(f => f.slug + ' (' + f.unpublish!.state + ')').join(', ') || 'none'), ''); }
  L.push('## Running (' + run.length + ')', ...(run.length ? ['| slug | list | started UTC | min | stage |', '|---|---|---|---|---|', ...run.sort((a, b) => a.started_at!.localeCompare(b.started_at!)).map(f => '| ' + f.slug + (f.where === 'remote' ? ' (off-box)' : '') + ' | ' + f.list + ' | ' + hm(f.started_at) + ' | ' + ((now() - Date.parse(f.started_at!)) / 60000).toFixed(0) + ' | ' + stageOf(f.slug) + (f.attempts > 1 ? ' (attempt ' + f.attempts + ')' : '') + ' |')] : ['none']), '');
  L.push('## Passed (' + passed.length + ')', ...(passed.length ? ['| slug | list | score | critic | min | done UTC | owner page | reach-out | recorded |', '|---|---|---|---|---|---|---|---|---|', ...passed.sort((a, b) => a.ended_at!.localeCompare(b.ended_at!)).map(f => '| ' + f.slug + ' | ' + f.list + ' | ' + f.score + ' | ' + (f.critic_pass ? 'PASS' : 'fail') + ' | ' + f.minutes + ' | ' + hm(f.ended_at) + ' | ' + (f.publish?.state === 'ok' ? f.publish.page : (f.publish?.state || '-') + (f.publish?.error ? ': ' + f.publish.error.slice(0, 60) : '')) + ' | ' + (f.reachout?.state || '-') + (f.reachout?.error ? ': ' + f.reachout.error.slice(0, 50) : '') + ' | ' + (f.recorded ? 'yes' + (f.hold ? ' (hold)' : '') : 'no') + ' |')] : ['none yet']), '');
  L.push('## Failed (' + failed.length + ')', ...(failed.length ? ['| slug | list | score | min | reason |', '|---|---|---|---|---|', ...failed.map(f => '| ' + f.slug + ' | ' + f.list + ' | ' + (f.score ?? '') + ' | ' + (f.minutes ?? '') + ' | ' + String(f.why || '').replace(/\|/g, '/').slice(0, 260) + ' |')] : ['none']), '');
  if (skipped.length) L.push('## Skipped (' + skipped.length + ')', ...skipped.map(f => '- ' + f.slug + ' (' + f.list + '): ' + f.why), '');
  const perList = LISTS.concat(existsSync(join(NIGHT, 'ALLOW_REVISE')) ? ['revise'] : []).map(n => { const xs = fs.filter(f => f.list === n); return n + ' ' + xs.filter(f => f.state === 'passed').length + '/' + xs.length + (xs.some(f => f.state === 'queued') ? ' (' + xs.filter(f => f.state === 'queued').length + ' queued)' : ''); });
  const noDossier = q.filter(f => !existsSync(join(BIZ, f.slug, 'dossier.json'))).map(f => f.slug);
  L.push('## Queue (' + q.length + ')', '- passed/total per list: ' + perList.join(', '), '- next: ' + (q.slice(0, 12).map(f => f.slug).join(', ') || 'nothing'), ...(noDossier.length ? ['- waiting for a dossier: ' + noDossier.join(', ')] : []), '');
  L.push('## Last events', ...state.events.slice(-25).map(e => '- ' + e), '');
  writeFileSync(join(NIGHT, 'STATUS.md.tmp'), L.join('\n')); renameSync(join(NIGHT, 'STATUS.md.tmp'), join(NIGHT, 'STATUS.md'));
}

// ---------- main ----------
const cmd = process.argv[2];
if (cmd === 'status') { readLists(); writeStatus(await limits()); console.log(txt(join(NIGHT, 'STATUS.md'))); process.exit(0); }
if (cmd !== 'run') { console.error('usage: bun pipeline/night.ts run|status'); process.exit(2); }
const pidFile = join(NIGHT, 'driver.pid'); if (alive(num(pidFile)) && num(pidFile) !== process.pid) { console.error('driver already running, pid ' + num(pidFile)); process.exit(3); }
writeFileSync(pidFile, String(process.pid));
event('driver up, gate ' + GATE + ', pid ' + process.pid); migrate();
let lastLimits = 0, lim: Awaited<ReturnType<typeof limits>> | undefined;
for (;;) {
  try {
    readLists();
    for (const f of running()) reap(f);
    if (now() - lastLimits > 60000) { lim = await limits(); lastLimits = now(); }
    const stop = existsSync(join(NIGHT, 'STOP')) || now() > LAST_REVISE; const noNew = now() > LAST_START;
    const boxBusy = Number(txt('/proc/loadavg').split(' ')[0]) >= 60;   // coordinator 23:21 UTC: nothing new starts ON THE BOX while load1 is 60 or more (off-box films are not held)
    // the storyboard stage is the burst on the Claude gateway (five strategists and three judges a film, in parallel): at most SB_MAX new films in it at once (a wave of 100 new starts gave 357 pool errors in 5 min at 01:18 UTC)
    let sbNow = running().filter(x => { if (x.revised) return false; const s = readJ<any>(join(BIZ, x.slug, 'status.json'), {}); const young = !!x.started_at && now() - Date.parse(x.started_at) < 120000; const sb = s.stages?.storyboard?.state;   // only the director's storyboard call is the burst. The film agent's own 'plan' and 'sound' phases also write stage 'storyboard' (studio/cli.ts emit), and so does the music step: counted here until 4 Dec 03:25 UTC, they took 30 to 40 of the 60 places and held fresh starts to about 170 an hour
      return sb === 'running' || (sb === 'pending' && (s.stage === 'storyboard' || s.stage === 'dossier' || s.stage === 'queued')) || (young && sb !== 'done' && sb !== 'skipped' && s.stage !== 'shots' && s.stage !== 'edit' && s.stage !== 'music'); }).length;
    if (!stop) { let started = 0; for (const f of queued()) { if (!PRIORITY.includes(f.list) && (running().length >= state.conc || started >= PER_TICK)) break; if (!PRIORITY.includes(f.list) && !f.revise && !f.started_at && (!noSend(f.list) || noNew || (f.list === FI && fiStarted() >= (num(join(NIGHT, 'finland_max')) ?? 120)) || (f.list === MK && (mkStarted() >= MK_MAX || mkStarts(600000) >= mkPace() || !(gpuWaitMin <= MK_GPU_WAIT))))) continue;   // never ran: only the marketers list starts new films now (see MK)
      if (!ready(f)) continue; if (noNew && !existsSync(join(BIZ, f.slug, 'final.mp4'))) continue; if (boxBusy && !PRIORITY.includes(f.list) && !remoteFree()) continue;
      const fresh = !f.revise && !existsSync(join(BIZ, f.slug, 'final.mp4')); if (fresh && !PRIORITY.includes(f.list) && sbNow >= (num(join(NIGHT, 'sb_max')) ?? SB_MAX)) continue;   // RUNS/pipeline/night/sb_max: the cap without a restart
      if (fresh && !PRIORITY.includes(f.list) && !f.pre && shoplookOn()) { if (looking.has(f.slug)) continue; if (looking.size >= 16) break; look(f); continue; }   // its site is looked at first; it starts on the next tick
      start(f); started++; if (fresh) sbNow++; } }   // priority films never wait for a slot; at most PER_TICK other films per tick
    requeueFile(); unpublishStep().catch(e => event('unpublish step error: ' + String(e?.message || e).slice(0, 160))); reachoutStep(); readyStep(); recordStep(); try { janitor(); } catch (e: any) { console.error('janitor', e?.message || e); } publishStep().catch(e => event('publish step error: ' + String(e?.message || e).slice(0, 160)));
    save(); writeStatus(lim);
  } catch (e: any) { console.error(iso(), 'loop error', e?.stack || e); }
  await Bun.sleep(20000);
}
