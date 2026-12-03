// gl make: one ad through every stage, resumable, with status + ledger at every step.
import { join, basename } from 'path';
import { copyFileSync, cpSync, writeFileSync, readFileSync, rmSync, statSync } from 'fs';
import { REPO, RUNS, bizDir, exists, nonEmpty, readJSON, writeJSON, mkdirp, nowIso, isUrl, normUrl, slugFromUrl, findSlugForUrl, ls, readText, round, hhmm, appendLine } from './common.ts';
import { run, tail, type Usage } from './proc.ts';
import { Tracker, webInfo, type Step } from './status.ts';
import { writeLedger, priceUsage } from './ledger.ts';
import { getFleet, boxRenders, Semaphore, type FleetJob } from './fleet.ts';
/** edits whose Remotion chunks go to the farm lane's render farm (Verda CPU cores): only prepare + join stay on the box, so more at once */
const farmEdits = new Semaphore(Number(process.env.GL_FARM_EDITS || 4));
import { standinDossier, standinStoryboard, movingStill, standinEdit } from '../standins/index.ts';

export type Mode = 'fast' | 'normal' | 'studio';
export interface MakeOpts { mode: Mode; force?: Set<string> | 'all'; realOnly?: boolean; standin?: Set<string> | 'all'; shots?: number; quiet?: boolean; tracker?: (t: Tracker) => void; noCritique?: boolean;
  /** --studio given on the command line (needed to work on a slug that already has a studio film) */ explicitStudio?: boolean;
  /** publish even when the quality gate fails (never for the Wall) */ noGate?: boolean; studioMinutes?: number; studioRounds?: number; order_id?: string }
interface Ctx { slug: string; url?: string; mode: Mode; opts: MakeOpts; t: Tracker; run_id: string; logs: string; dir: string; t0: number; fixRound?: boolean; gpu: Usage[]; skipped: Set<string>; earlyMusic?: Promise<any>; prev?: any }

// ---------- what the pipeline may not touch (SPEC DIRECTOR NOTES 13:10) ----------
/** greenlight-films (14 businesses) + the studio lane's own five films. Extra slugs: one per line in RUNS/pipeline/protected.txt. */
export const PROTECTED = ['xocolab', 'teetao', 'cafetoria', 'ekberg', 'slurp', 'piilola', 'stadinpanimo', 'vegaliciouspastry', 'studiomuoto', 'kaiuku', 'kakkugalleria', 'goodlifecoffee', 'leipomovayrynen', 'lumikajo',
  'creem', 'keenable', 'boat', 'verda', 'kaffaroastery'];
export const protectedSlugs = () => new Set([...PROTECTED, ...readText(join(RUNS, 'pipeline', 'protected.txt')).split(/\s+/).map(s => s.trim()).filter(Boolean)]);
export function studioAgentOn(slug: string): boolean {
  const out = Bun.spawnSync(['ps', '-eo', 'args=']).stdout.toString();
  const re = new RegExp('studio/cli\\.ts (film|revise) ' + slug.replace(/[^a-z0-9_-]/gi, '') + '(\\s|$)');
  return out.split('\n').some(l => re.test(l));
}
/** why the pipeline must leave this slug alone (undefined = free). GL_ALLOW_PROTECTED=1 overrides (director only). */
export function guardReason(slug: string, opts: { explicitStudio?: boolean } = {}): string | undefined {
  if (process.env.GL_ALLOW_PROTECTED === '1') return;
  if (protectedSlugs().has(slug)) return `${slug} is a greenlight-films / studio slug (SPEC 13:10): the pipeline does not touch its bundle`;
  if (exists(join(bizDir(slug), 'studio.bundle.json')) && !opts.explicitStudio) return `${slug} has a studio film (studio.bundle.json): refusing to overwrite it; pass --studio to work on it in studio mode`;
  if (studioAgentOn(slug)) return `a studio film agent is working on ${slug} right now`;
}
/** the Wall bar (SPEC 13:05 point 7): critique pass, score >= 7.5, no legal flag. Read from critique.json so it survives resumes. */
export const GATE_SCORE = Number(process.env.GL_GATE || 7.5);
const LEGAL_RE = /third[- ]party|trademark|copyright|recogni[sz]able (person|people|face)|someone else'?s (logo|brand|character)|book cover/i;
export function gateOf(dir: string): { pass: boolean; score?: number; legal?: string; why: string } {
  const c = readJSON<any>(join(dir, 'critique.json'), null as any);
  if (!c) return { pass: false, why: 'no critique' };
  try { if (nonEmpty(join(dir, 'final.mp4')) && statSync(join(dir, 'critique.json')).mtimeMs < statSync(join(dir, 'final.mp4')).mtimeMs - 1000) return { pass: false, score: c.score, why: 'critique is older than final.mp4' }; } catch {}
  const legal = c.legal ? String(c.legal) : (c.fixes || []).filter((f: any) => f.severity === 'blocker' && LEGAL_RE.test(String(f.issue || '') + ' ' + String(f.fix || ''))).map((f: any) => String(f.issue).slice(0, 120))[0];
  const score = typeof c.score === 'number' ? c.score : undefined;
  // an ad built on pipeline stand-ins (moving stills instead of shots) is not a made ad, whatever the critic says
  const st = readJSON<any>(join(dir, 'status.json'), {} as any);
  const standin = !exists(join(dir, 'studio.bundle.json')) && (st.standins || []).some((s: string) => s !== 'publish');
  const pass = !!c.pass && (score ?? 0) >= GATE_SCORE && !legal && !standin;
  return { pass, score, legal, why: pass ? `PASS ${score}` : legal ? 'legal flag: ' + legal : !c.pass ? `critic FAIL ${score ?? ''}` : standin ? `stand-ins: ${st.standins.join(',')}` : `score ${score} < ${GATE_SCORE}` };
}
interface StepOut { standin?: boolean; usage?: Usage; note?: string; skip?: boolean }

const CLI = { hunter: 'hunter/cli.ts', director: 'director/cli.ts', audio: 'audio/cli.ts', shots: 'factory/shots.ts', blender: 'blender/cli.ts', editor: 'editor/cli.ts', studio: 'studio/cli.ts', web: 'web/tools/sync.ts', farm: 'factory/farm.ts' } as const;
type Lane = keyof typeof CLI;
const cliPath = (l: Lane) => join(REPO, CLI[l]);
const hasCli = (l: Lane) => exists(cliPath(l));
/** a lane CLI 'supports' a flag or subcommand if its source text mentions it (cheap, no execution) */
const supports = (l: Lane, word: string) => hasCli(l) && readText(cliPath(l)).includes(word);
const bun = (l: Lane, ...args: (string | undefined | false)[]) => ['bun', CLI[l], ...args.filter((a): a is string => !!a)];

function wantStandin(ctx: Ctx, step: string) { const s = ctx.opts.standin; return s === 'all' || !!s?.has(step); }
function forced(ctx: Ctx, step: string) { const f = ctx.opts.force; return f === 'all' || !!f?.has(step); }
const log = (ctx: Ctx, step: string) => join(ctx.logs, step + '.log');

async function step(ctx: Ctx, name: Step, done: () => boolean, fn: () => Promise<StepOut>) {
  if (!forced(ctx, name) && done()) {
    ctx.skipped.add(name);
    ctx.t.step(name, 'skipped', { note: 'exists' });
    writeLedger({ at: nowIso(), slug: ctx.slug, stage: name, run_id: ctx.run_id, mode: ctx.mode, seconds: 0, cost_usd: 0, ok: true, skipped: true });
    return;
  }
  ctx.t.step(name, 'running');
  const t0 = performance.now();
  try {
    const out = await fn();
    const seconds = (performance.now() - t0) / 1000;
    const p = priceUsage(out.usage || {});
    if (out.skip) ctx.t.step(name, 'skipped', { note: out.note });     // keep the timing and cost of the run that made it
    else ctx.t.step(name, out.standin ? 'standin' : 'done', { seconds, cost_usd: p.total, note: out.note });
    writeLedger({ at: nowIso(), slug: ctx.slug, stage: name, run_id: ctx.run_id, mode: ctx.mode, seconds: round(seconds, 2), cost_usd: p.total, ok: true, standin: !!out.standin, skipped: !!out.skip,
      ...out.usage, machine: p.machine || out.usage?.machine, gpu_usd: p.gpu_usd, keenable_usd: p.keenable_usd, tokens_usd: p.tokens_usd, note: out.note });
  } catch (e: any) {
    const seconds = (performance.now() - t0) / 1000;
    ctx.t.step(name, 'failed', { seconds, note: String(e?.message || e).slice(0, 300) });
    writeLedger({ at: nowIso(), slug: ctx.slug, stage: name, run_id: ctx.run_id, mode: ctx.mode, seconds: round(seconds, 2), cost_usd: 0, ok: false, note: String(e?.message || e).slice(0, 300) });
    throw e;
  }
}

/** Try the lane's CLI; on failure fall back to the stand-in unless --real-only. */
async function laneOrStandin(ctx: Ctx, stepName: string, lane: Lane, real: () => Promise<StepOut>, standin: () => Promise<StepOut>): Promise<StepOut> {
  if (wantStandin(ctx, stepName) || !hasCli(lane)) {
    if (ctx.opts.realOnly) throw new Error(`${lane} CLI missing (${CLI[lane]}) and --real-only`);
    const o = await standin(); return { ...o, standin: true, note: o.note || (hasCli(lane) ? 'stand-in forced' : `stand-in: ${CLI[lane]} not there yet`) };
  }
  try { return await real(); }
  catch (e: any) {
    if (ctx.opts.realOnly) throw e;
    const o = await standin(); return { ...o, standin: true, note: `stand-in after ${lane} failed: ${String(e?.message || e).slice(0, 200)}` };
  }
}
function must(r: { code: number; stderr: string; stdout: string; timedOut: boolean }, what: string) {
  if (r.code !== 0) throw new Error(`${what} exit ${r.code}${r.timedOut ? ' (timeout)' : ''}: ${tail(r.stderr || r.stdout, 300)}`);
}

function addUsage(a: Usage, b: Usage): Usage {
  const o: any = { ...a };
  for (const [k, v] of Object.entries(b)) o[k] = typeof v === 'number' ? (o[k] || 0) + v : v ?? o[k];
  return o;
}
// ---------- stages ----------
async function dossier(ctx: Ctx) {
  const p = () => join(bizDir(ctx.slug), 'dossier.json');
  await step(ctx, 'dossier', () => nonEmpty(p()), () => laneOrStandin(ctx, 'dossier', 'hunter',
    async () => {
      if (!ctx.url) throw new Error('no URL for a new dossier');
      const r = await run(bun('hunter', 'dossier', ctx.url, '--slug', ctx.slug, ctx.mode === 'fast' && supports('hunter', '--fast') && '--fast'), { log: log(ctx, 'dossier'), timeoutMs: ctx.mode === 'fast' ? 150_000 : 1_200_000, env: { GL_FAST: ctx.mode === 'fast' ? '1' : '' } });
      must(r, 'hunter dossier');
      const m = (r.stdout + r.stderr).match(/biz\/([a-z0-9][a-z0-9._-]*)\/dossier\.json/);
      const slug = (m && exists(join(RUNS, 'biz', m[1], 'dossier.json')) ? m[1] : undefined) || findSlugForUrl(ctx.url);
      if (!slug) throw new Error('hunter finished but no dossier.json found for ' + ctx.url);
      if (slug !== ctx.slug) moveTo(ctx, slug);
      const d = readJSON<any>(p());
      return { usage: { keenable_calls: d.keenable?.calls, keenable_usd: d.keenable?.cost_usd, ...r.usage } };
    },
    async () => { if (!ctx.url) throw new Error('no URL'); const d = await standinDossier(ctx.slug, ctx.url); return { note: `stand-in dossier: ${d.images.length} site images, no reviews` }; }));
}
function moveTo(ctx: Ctx, slug: string) {
  ctx.slug = slug; ctx.dir = bizDir(slug); ctx.logs = mkdirp(join(ctx.dir, 'logs')); ctx.t.rename(slug);
}

/** is a 'director/cli.ts <sub> <slug>' process running that is not a descendant of this gl process? */
function othersOn(sub: string, slug: string): boolean {
  const out = Bun.spawnSync(['ps', '-eo', 'pid=,ppid=,args=']).stdout.toString();
  const parent = new Map<number, number>(); const hits: number[] = [];
  const re = new RegExp('director/cli\\.ts ' + sub + ' ' + slug.replace(/[^a-z0-9_-]/gi, '') + '(\\s|$)');
  for (const line of out.split('\n')) { const m = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/); if (!m) continue; parent.set(+m[1], +m[2]); if (re.test(m[3]) && !m[3].startsWith('ps ')) hits.push(+m[1]); }
  const ours = (pid: number) => { for (let p = pid, i = 0; p > 1 && i < 50; p = parent.get(p) ?? 0, i++) if (p === process.pid) return true; return false; };
  return hits.some(h => !ours(h));
}
async function storyboard(ctx: Ctx) {
  const p = join(ctx.dir, 'storyboard.json');
  await step(ctx, 'storyboard', () => nonEmpty(p), () => laneOrStandin(ctx, 'storyboard', 'director',
    async () => {
      // the director lane may already be writing this board (director all): wait for it instead of racing it
      const dd = join(ctx.dir, 'director');
      const busy = () => { try { return Date.now() - statSync(dd).mtimeMs < 120_000 || ls(dd).some(f => { try { return Date.now() - statSync(join(dd, f)).mtimeMs < 120_000; } catch { return false; } }); } catch { return false; } };
      // someone else (the director lane's own batch) running 'director storyboard <slug>' right now: wait, then use its board
      const t0w = Date.now();
      if (othersOn('storyboard', ctx.slug)) {
        appendLine(log(ctx, 'storyboard'), '# another director storyboard process for this slug is running (not ours): waiting for it');
        while (Date.now() - t0w < 600_000 && othersOn('storyboard', ctx.slug)) await new Promise(r => setTimeout(r, 5000));
        try { if (nonEmpty(p) && statSync(p).mtimeMs > t0w - 60_000) return { note: 'board written by the director lane (waited for its process)' }; } catch {}
      }
      if (!forced(ctx, 'storyboard') && busy()) {
        appendLine(log(ctx, 'storyboard'), '# director lane is writing this board already: waiting for storyboard.json');
        const until = Date.now() + 600_000;
        while (Date.now() < until && !nonEmpty(p) && busy()) await new Promise(r => setTimeout(r, 5000));
        if (nonEmpty(p)) return { note: 'board written by the director lane (waited)' };
      }
      const fast = ctx.mode === 'fast';
      const r = await run(bun('director', 'storyboard', ctx.slug, fast && supports('director', '--fast') && '--fast', ctx.opts.shots && supports('director', '--shots') && '--shots', ctx.opts.shots && supports('director', '--shots') && String(ctx.opts.shots)),
        { log: log(ctx, 'storyboard'), timeoutMs: fast ? 150_000 : 900_000, env: { GL_FAST: fast ? '1' : '', GL_SHOTS: String(ctx.opts.shots || '') } });
      if (r.code === 2 && nonEmpty(p) && !ctx.opts.realOnly) {   // validator errors left after repair: keep the board, say so
        const errs = (r.lastJson?.issues || []).filter((i: any) => i.level === 'error').map((i: any) => i.msg || i.message || JSON.stringify(i)).join('; ');
        return { usage: r.usage, note: 'director validator errors: ' + errs.slice(0, 200) };
      }
      must(r, 'director storyboard');
      if (!nonEmpty(p)) throw new Error('director storyboard exited 0 but wrote no storyboard.json');
      return { usage: r.usage };
    },
    async () => { standinStoryboard(ctx.slug, { shots: ctx.opts.shots ?? (ctx.mode === 'fast' ? 4 : 5) }); return {}; }));
}

const musicFile = (ctx: Ctx) => ['audio/mix.mp3', 'audio/music.mp3', 'audio/music.wav'].map(f => join(ctx.dir, f)).find(nonEmpty);
const musicDone = (ctx: Ctx) => nonEmpty(join(ctx.dir, 'audio', 'music.json')) && (!supports('audio', 'grid') || nonEmpty(join(ctx.dir, 'audio', 'grid.json')));
async function music(ctx: Ctx) {
  await step(ctx, 'music', () => musicDone(ctx), () => laneOrStandin(ctx, 'music', 'audio',
    async () => {
      const sb = readJSON<any>(join(ctx.dir, 'storyboard.json'));
      const m = sb.music || {};
      let r: any = ctx.earlyMusic ? await ctx.earlyMusic : undefined;   // live mode: scored from the dossier while the director boarded
      const early = !!r && r.code === 0;
      if (!early) {
        const args = ['score', '--slug', ctx.slug, '--seconds', String(Math.round(sb.duration_s || 15))];
        if (m.bpm) args.push('--bpm', String(m.bpm));
        if (m.mood) args.push('--mood', m.mood);
        if (m.prompt) args.push('--prompt', m.prompt);
        if (ctx.mode === 'fast') args.push('--tries', '1');
        r = await run(bun('audio', ...args), { log: log(ctx, 'music'), timeoutMs: ctx.mode === 'fast' ? 240_000 : 900_000 });
        must(r, 'audio score');
      }
      if (supports('audio', 'grid')) {
        const g = await run(bun('audio', 'grid', '--slug', ctx.slug, '--shots', String(sb.shots?.length || 5)), { log: log(ctx, 'music'), timeoutMs: 120_000 });
        must(g, 'audio grid');
        // the director adopts the grid into the storyboard (t0, dur, beats, drop, blockout seconds) before any shot is rendered
        if (supports('director', "'retime'")) { const rt = await run(bun('director', 'retime', ctx.slug), { log: log(ctx, 'music'), timeoutMs: 60_000 }); must(rt, 'director retime'); }
      }
      return { usage: r.usage, note: (early ? 'scored during the storyboard (dossier mood); ' : '') + (r.lastJson ? `${r.lastJson.bpm || '?'} bpm, drop ${r.lastJson.drop_s ?? '?'} s, ${r.lastJson.analyzer || ''}` : '') };
    },
    async () => ({ note: 'no music: audio lane CLI not there yet (ad is silent)' })));
}

// ---- shots: every route as a Fleet job; candidates by a second route where cheap ----
interface Take { engine: string; file: string; ok: boolean; standin?: boolean; seconds: number; usage?: Usage; error?: string }
const RENDERED = new Set(['blockout', 'i2v', '3d', 'still', 'screen']);
/** Shot.candidates live in storyboard.json (director pick reads them there). Re-read, change one shot, write. */
function setCandidates(ctx: Ctx, id: string, list: any[]) {
  const p = join(ctx.dir, 'storyboard.json'); const sb = readJSON<any>(p); const s = sb.shots.find((x: any) => x.id === id); if (!s) return;
  s.candidates = list.map(c => ({ engine: c.engine, file: c.file, ...(c.note ? { note: c.note } : {}) }));
  s.file = join(ctx.dir, 'shots', id + '.mp4');
  writeJSON(p, sb);
}
const absAsset = (ctx: Ctx, f?: string) => (!f ? undefined : f.startsWith('/') ? f : join(ctx.dir, f));

/** live queue length of the least loaded endpoint of an engine (RUNS/gpu/endpoints.d + GET /v1/health); Infinity if none answers */
async function engineQueue(engine: string): Promise<number> {
  const d = join(RUNS, 'gpu', 'endpoints.d'); let best = Infinity;
  await Promise.all(ls(d).map(async f => {
    const e = readJSON<any>(join(d, f), null as any); if (!e?.url || e.engine !== engine) return;
    try { const h: any = await (await fetch(e.url + '/v1/health', { signal: AbortSignal.timeout(3000) })).json(); const q = Number(h.queue || 0) + (h.running || h.busy ? 1 : 0); if (q < best) best = q; } catch {}
  }));
  return best;
}
/** one take = one route for one shot slot */
interface Route { key: string; type: string; engine?: string; image?: string; prompt?: string; camera?: string }
function routesFor(ctx: Ctx, sb: any, s: any): Route[] {
  const prompt = s.prompt || sb.look?.prompt_style || 'subtle natural motion, locked camera';
  const primary: Route = { key: s.type + (s.engine && ['i2v', 'blockout'].includes(s.type) ? '-' + s.engine : ''), type: s.type, engine: s.engine, image: s.source_image, prompt, camera: s.camera };
  if (ctx.mode === 'fast') {
    // live mode (SPEC 13:05 points 4 and 6, review 11:08): LTX never invents the product. A blockout or 3d slot becomes i2v from a real photo
    // (the shot's own, its alt's, else a dossier photo no other shot uses); only a slot with no photo at all keeps its blockout. One take per shot.
    if (s.type === 'blockout' || s.type === '3d') {
      const img = s.source_image || s.alt?.source_image || freePhoto(ctx, sb, s.id);
      if (img) return [{ key: 'i2v-ltx', type: 'i2v', engine: 'ltx', image: img, prompt: (s.alt?.type === 'i2v' && s.alt?.prompt) || prompt, camera: s.camera }];
    }
    // a still slot gets real motion from the same photo (LTX i2v is 11-13 s on a B200, in parallel); the moving still stays the fallback
    if (s.type === 'still' && s.source_image && process.env.GL_FAST_STILLS !== '1') return [{ key: 'i2v-ltx', type: 'i2v', engine: 'ltx', image: s.source_image, prompt, camera: s.camera }];
    return [primary];
  }
  const out = [primary];
  const a = s.alt;
  // the director's alt route, as a second take (skipped in live mode unless it is a cheap still)
  if (a && a.type && a.type !== 'none' && (ctx.mode !== 'fast' || a.type === 'still')) {
    const alt: Route = { key: a.type + (a.engine && ['i2v', 'blockout'].includes(a.type) ? '-' + a.engine : ''), type: a.type, engine: a.engine, image: a.source_image || s.source_image, prompt: a.prompt || prompt, camera: a.camera || s.camera };
    if (alt.key === primary.key) alt.key += '-alt';
    out.push(alt);
  }
  return out;
}

/** a dossier product (else place) photo that no shot of the board uses yet (no reused photo: critique 11:00) */
function freePhoto(ctx: Ctx, sb: any, id: string): string | undefined {
  const d = readJSON<any>(join(ctx.dir, 'dossier.json'), {} as any);
  const taken: Map<string, string> = ((ctx as any).photoFor ||= new Map());
  if (taken.has(id)) return taken.get(id);
  const used = new Set([...(sb.shots || []).filter((x: any) => x.id !== id).flatMap((x: any) => [x.source_image, x.alt?.source_image]).filter(Boolean), ...taken.values()]);
  const imgs = (d.images || []).filter((i: any) => i.file && !used.has(i.file) && exists(absAsset(ctx, i.file)));
  const pick = imgs.find((i: any) => i.kind === 'product') || imgs.find((i: any) => i.kind === 'place');
  if (pick) taken.set(id, pick.file);
  return pick?.file;
}
/** GPU takes get one retry (a server restart or a lost job id should not cost the shot) */
async function renderTake(ctx: Ctx, sb: any, s: any, rt: Route, out: string): Promise<Take> {
  const t = await renderTakeOnce(ctx, sb, s, rt, out);
  if (t.ok || rt.type === 'still' || rt.type === 'screen') return t;
  appendLine(log(ctx, 'shots'), `# ${s.id}/${rt.key}: retry after: ${t.error}`);
  const t2 = await renderTakeOnce(ctx, sb, s, rt, out);
  if (!t2.ok && t.usage?.gpu_seconds) ctx.gpu.push(t.usage);
  return t2;
}
/** live agent orders go first on the GPUs: a fast make holds RUNS/pipeline/live/<slug> (its pid) during shots;
 *  other modes wait before submitting a GPU take while one is held (the LTX servers have no priority queue). */
const LIVE_DIR = join(RUNS, 'pipeline', 'live');
const liveHeld = () => ls(LIVE_DIR).some(f => { const pid = Number(readText(join(LIVE_DIR, f)).trim()); try { return !!pid && pid !== process.pid && (process.kill(pid, 0), true); } catch { return false; } });
async function yieldToLive(ctx: Ctx) {
  if (ctx.mode === 'fast') return;
  const t0 = Date.now(); let said = false;
  while (liveHeld() && Date.now() - t0 < 600_000) { if (!said) { appendLine(log(ctx, 'shots'), '# a live agent order is rendering: waiting for it before submitting GPU takes'); said = true; } await new Promise(r => setTimeout(r, 2000)); }
}
async function renderTakeOnce(ctx: Ctx, sb: any, s: any, rt: Route, out: string): Promise<Take> {
  const fleet = getFleet();
  if (rt.type !== 'still' && rt.type !== 'screen') await yieldToLive(ctx); const img = absAsset(ctx, rt.image); const secs = String(s.dur || 3);
  const base: FleetJob = { id: `${ctx.slug}-${s.id}-${rt.key}`, cmd: [], inputs: {}, outputs: { take: out }, log: log(ctx, 'shots'), timeoutMs: ctx.mode === 'fast' ? 180_000 : 420_000 };
  const t0 = performance.now();
  const fin = (r: any, engine: string): Take => ({ engine, file: out, ok: r.code === 0 && nonEmpty(out), seconds: (performance.now() - t0) / 1000, usage: { ...r.usage, ...shotUsage(r) }, error: r.code !== 0 ? tail(r.stderr || r.stdout, 300) : r.missing?.length ? 'no output' : undefined });
  const up = ctx.mode === 'fast' ? [] : ['--upscale', '1080p'];
  // live orders jump the GPU queue as soon as factory/shots.ts takes --priority (asked of ltx-serve, INTEGRATION 11:25)
  const prio = ctx.mode === 'fast' && supports('shots', '--priority') ? ['--priority', 'high'] : [];
  const common = ['--prompt', rt.prompt || '', '--seconds', secs, '--aspect', '9:16', '--out', '{out:take}', '--slug', ctx.slug, '--shot', s.id, ...(s.seed !== undefined ? ['--seed', String(s.seed)] : []), ...up, ...prio];
  if (rt.type === 'i2v') {
    if (!hasCli('shots')) throw new Error('factory/shots.ts missing');
    if (!img || !exists(img)) throw new Error('no source_image for i2v');
    // live mode: LTX on the B200s answers in seconds; Wan takes minutes
    let engine = ctx.mode === 'fast' ? 'ltx' : rt.engine || 'ltx';
    if (engine === 'wan') {   // Wan does ~62 s per 720p shot on one GPU; if its queue is long and an LTX B200 is free, take LTX
      const [qw, ql] = await Promise.all([engineQueue('wan'), engineQueue('ltx')]);
      if (qw >= 2 && ql <= 1) { engine = 'ltx'; appendLine(log(ctx, 'shots'), `# ${s.id}: wan queue ${qw}, ltx queue ${ql}: routed to ltx`); }
    }
    const r = await fleet.run({ ...base, inputs: { image: img }, cmd: bun('shots', '--engine', engine, '--mode', 'i2v', '--image', '{in:image}', ...common) });
    return fin(r, engine);
  }
  if (rt.type === 'blockout') {
    if (!hasCli('blender') || !supports('blender', 'blockout') || !hasCli('shots')) throw new Error('blender blockout or factory/shots.ts missing');
    const bdir = mkdirp(join(ctx.dir, 'blockout', s.id));
    const blk = join(bdir, 'blockout.mp4'), depth = join(bdir, 'depth.mp4');
    if (!nonEmpty(blk) || forced(ctx, 'shots')) {
      const scene = absAsset(ctx, s.blockout) || join(bdir, 'scene.json');
      const b = await fleet.run({ ...base, id: base.id + '-blk', outputs: {}, cmd: bun('blender', 'blockout', '--scene', scene, '--out', bdir, '--seconds', secs, '--aspect', '9:16') });
      if (b.code !== 0 || !nonEmpty(blk)) throw new Error('blender blockout failed: ' + tail(b.stderr || b.stdout, 300));
      ctx.gpu.push({ gpu_seconds: Number(b.lastJson?.gpu_seconds ?? b.lastJson?.seconds ?? b.seconds), machine: b.lastJson?.machine || 'arctic-3d' });
    }
    const r = await fleet.run({ ...base, inputs: { control: blk, ...(nonEmpty(depth) ? { depth } : {}), ...(img ? { image: img } : {}) },
      cmd: bun('shots', '--engine', rt.engine || 'ltx', '--mode', 'control', '--control', '{in:control}', ...(nonEmpty(depth) ? ['--depth', '{in:depth}'] : []), ...(img ? ['--image', '{in:image}'] : []), ...common) });
    return fin(r, rt.engine || 'ltx');
  }
  if (rt.type === 't2v') {   // fallback for a blockout slot whose blockout failed: same prompt, LTX text-to-video
    if (!hasCli('shots')) throw new Error('factory/shots.ts missing');
    const r = await fleet.run({ ...base, cmd: bun('shots', '--engine', 'ltx', '--mode', 't2v', ...common) });
    return fin(r, 'ltx');
  }
  if (rt.type === '3d') {
    if (!hasCli('blender') || !supports('blender', 'hero') || !img) throw new Error('blender hero missing or no image');
    const r = await fleet.run({ ...base, inputs: { image: img }, cmd: bun('blender', 'hero', '--image', '{in:image}', '--out', '{out:take}', '--seconds', secs) });
    return fin(r, 'blender');
  }
  if (rt.type === 'still' || rt.type === 'screen') {   // a moving still is a real route when the director asks for one
    if (!img || !exists(img)) throw new Error('no image for still');
    const r = await boxRenders.with(() => movingStill(img, out, s.dur || 3, { log: log(ctx, 'shots'), seed: Number(s.id.replace(/\D/g, '')) || 0 }));
    return { ...fin({ ...r, missing: [] }, 'ffmpeg-still') };
  }
  throw new Error('no route for type ' + rt.type);
}
/** renderShot CLI prints its result as JSON {file, seconds, gpu, endpoint}; turn that into usage */
function shotUsage(r: any): Usage { const j = r.lastJson; if (!j) return {}; return { gpu_seconds: Number(j.gpu_seconds ?? j.seconds) || undefined, machine: j.machine || j.endpoint || j.gpu_name || j.gpu, usd: typeof j.usd === 'number' ? j.usd : undefined }; }

async function standinTake(ctx: Ctx, s: any, out: string, seed = 0): Promise<Take> {
  const t0 = performance.now();
  // the shot's photo, else the alt's, else any dossier photo (blockout shots often have none), else a flat card
  const d = readJSON<any>(join(ctx.dir, 'dossier.json'), {} as any);
  const pool = (d.images || []).filter((i: any) => i.kind === 'product' || i.kind === 'place').map((i: any) => i.file);
  const img = [s.source_image, s.alt?.source_image, pool.length ? pool[seed % pool.length] : undefined].map(f => absAsset(ctx, f)).find(f => f && exists(f));
  if (!img) { const { colorCard } = await import('../standins/index.ts'); const r = await colorCard(readJSON<any>(join(ctx.dir, 'storyboard.json')).palette?.bg || '#222222', out, s.dur || 3, log(ctx, 'shots')); return { engine: 'standin-card', file: out, ok: r.code === 0, standin: true, seconds: (performance.now() - t0) / 1000 }; }
  const r = await boxRenders.with(() => movingStill(img, out, s.dur || 3, { log: log(ctx, 'shots'), seed }));
  return { engine: 'standin-still', file: out, ok: r.code === 0 && nonEmpty(out), standin: true, seconds: (performance.now() - t0) / 1000, error: r.code ? tail(r.stderr, 200) : undefined };
}

async function shots(ctx: Ctx) {
  const sbPath = join(ctx.dir, 'storyboard.json');
  const sb = () => readJSON<any>(sbPath);
  const todo = () => sb().shots.filter((s: any) => RENDERED.has(s.type));
  const anyShotForced = () => ctx.opts.force instanceof Set && [...ctx.opts.force].some(f => f.startsWith('shot:'));
  const done = () => !anyShotForced() && todo().every((s: any) => nonEmpty(join(ctx.dir, 'shots', s.id + '.mp4')));
  await step(ctx, 'shots', done, async () => {
    if (ctx.mode === 'fast') { writeFileSync(join(mkdirp(LIVE_DIR), ctx.slug), String(process.pid)); }
    try { return await shotsInner(ctx); } finally { if (ctx.mode === 'fast') rmSync(join(LIVE_DIR, ctx.slug), { force: true }); }
  });
}
async function shotsInner(ctx: Ctx): Promise<StepOut> {
  const sbPath = join(ctx.dir, 'storyboard.json');
  const sb = () => readJSON<any>(sbPath);
  const todo = () => sb().shots.filter((s: any) => RENDERED.has(s.type));
  {
    const board = sb(); const list = todo(); mkdirp(join(ctx.dir, 'shots'));
    const candPath = join(ctx.dir, 'shots', 'candidates.json');
    const cands = readJSON<Record<string, any[]>>(candPath, {});
    let n = 0, standins = 0, failures: string[] = [], gpu_s = 0; const usage: Usage = {};
    ctx.t.set({ shots_total: list.length, shots_done: 0 });
    await Promise.all(list.map(async (s: any) => {
      const final = join(ctx.dir, 'shots', s.id + '.mp4');
      const forceThis = forced(ctx, 'shots') || (ctx.opts.force instanceof Set && ctx.opts.force.has('shot:' + s.id));
      if (nonEmpty(final) && !forceThis) { n++; ctx.t.set({ shots_done: n }); return; }
      if (forceThis) for (const f of ls(join(ctx.dir, 'shots'))) if (f.startsWith(s.id + '.')) rmSync(join(ctx.dir, 'shots', f), { force: true });
      const takes: Take[] = [];
      const routes = wantStandin(ctx, 'shots') ? [] : routesFor(ctx, board, s);
      await Promise.all(routes.map(async route => {
        const out = join(ctx.dir, 'shots', `${s.id}.${route.key}.mp4`);
        try { const t = await renderTake(ctx, board, s, route, out); takes.push(t); if (!t.ok) failures.push(`${s.id}/${route.key}: ${t.error}`); }
        catch (e: any) { failures.push(`${s.id}/${route.key}: ${String(e?.message || e).slice(0, 160)}`); }
      }));
      let ok = takes.filter(t => t.ok);
      if (!ok.length && s.type === 'blockout' && !wantStandin(ctx, 'shots') && hasCli('shots')) {   // real fallback before any stand-in
        const out = join(ctx.dir, 'shots', `${s.id}.t2v-ltx.mp4`);
        try { const t = await renderTake(ctx, board, s, { key: 't2v-ltx', type: 't2v', engine: 'ltx', prompt: s.prompt }, out); t.engine = 'ltx'; takes.push(t); if (t.ok) { ok = [t]; appendLine(log(ctx, 'shots'), `# ${s.id}: blockout failed, LTX t2v from the same prompt kept`); } else failures.push(`${s.id}/t2v-ltx: ${t.error}`); }
        catch (e: any) { failures.push(`${s.id}/t2v-ltx: ${String(e?.message || e).slice(0, 160)}`); }
      }
      if (!ok.length && s.type === 'still' && routes.length && routes[0].type !== 'still') {   // live mode tried LTX on a still slot: the director's still is the fallback
        const out = join(ctx.dir, 'shots', `${s.id}.still.mp4`);
        try { const t = await renderTake(ctx, board, s, { key: 'still', type: 'still', image: s.source_image, prompt: s.prompt }, out); takes.push(t); if (t.ok) ok = [t]; } catch (e: any) { failures.push(`${s.id}/still: ${String(e?.message || e).slice(0, 160)}`); }
      }
      if (!ok.length) {
        if (ctx.opts.realOnly && routes.length) throw new Error(`shot ${s.id}: no real take (${failures.join('; ')})`);
        const t = await standinTake(ctx, s, join(ctx.dir, 'shots', `${s.id}.standin.mp4`), Number(s.id.replace(/\D/g, '')) || 0);
        if (t.ok) { takes.push(t); ok = [t]; standins++; }
      }
      for (const t of takes) if (t.ok && t.usage?.gpu_seconds) gpu_s += t.usage.gpu_seconds;
      cands[s.id] = ok.map(t => ({ engine: t.engine, file: t.file, note: t.standin ? 'pipeline stand-in (moving still)' : undefined, seconds: round(t.seconds, 1), gpu_seconds: t.usage?.gpu_seconds, machine: t.usage?.machine, usd: t.usage?.usd, fresh: true }));
      // failed GPU takes cost money too
      for (const t of takes) if (!t.ok && t.usage?.gpu_seconds) ctx.gpu.push({ gpu_seconds: t.usage.gpu_seconds, machine: t.usage.machine, usd: t.usage.usd });
      writeJSON(candPath, Object.fromEntries(Object.entries(cands).map(([k, v]) => [k, v.map(({ fresh, ...c }: any) => c)])));
      setCandidates(ctx, s.id, cands[s.id]);
      if (ok[0]) copyFileSync(ok[0].file, final);     // provisional pick (first ok take); 'pick' step may replace it
      n++; ctx.t.set({ shots_done: n });
    }));
    // price GPU time per take (machines differ), sum as one usage figure
    let usd = 0; const prices = (await import('./ledger.ts')).priceUsage;
    const priced = (g: Usage) => typeof g.usd === 'number' ? g.usd : prices(g).gpu_usd;
    for (const id of list.map((s: any) => s.id)) for (const c of cands[id] || []) if (c.gpu_seconds && c.fresh) usd += priced(c);
    for (const g of ctx.gpu.splice(0)) { usd += priced(g); gpu_s += g.gpu_seconds || 0; }
    const missing = list.filter((s: any) => !nonEmpty(join(ctx.dir, 'shots', s.id + '.mp4'))).map((s: any) => s.id);
    if (missing.length && ctx.opts.realOnly) throw new Error('shots missing: ' + missing.join(','));
    if (failures.length) appendLine(log(ctx, 'shots'), '# route failures:\n' + failures.join('\n'));
    const standinShots = list.filter((s: any) => { const c = cands[s.id] || []; return c.length > 0 && c.every((x: any) => String(x.engine).startsWith('standin')); }).length;
    standins = standinShots;
    return { standin: standinShots > 0, usage: { gpu_seconds: gpu_s || undefined, usd: round(usd) },
      note: `${list.length - missing.length}/${list.length} shots, ${standins} stand-in${failures.length ? `, ${failures.length} route failures (see logs/shots.log)` : ''}${missing.length ? ', missing ' + missing.join(',') : ''}` };
  }
}

async function pick(ctx: Ctx) {
  const sbp = join(ctx.dir, 'storyboard.json');
  const multi = () => readJSON<any>(sbp).shots.filter((s: any) => (s.candidates || []).length > 1);
  const picked = (id: string) => nonEmpty(join(ctx.dir, 'director', 'picks', id, 'pick.json'));
  await step(ctx, 'pick', () => multi().every((s: any) => picked(s.id)), async () => {
    const todo = multi().filter((s: any) => forced(ctx, 'pick') || !picked(s.id));
    if (!todo.length) return { skip: true, note: 'one take per shot: nothing to pick' };
    if (!hasCli('director') || !supports('director', "'pick'")) return { skip: true, note: 'director pick not there yet: first ok take kept' };
    let usage: Usage = {}; const notes: string[] = [];
    await Promise.all(todo.map(async (s: any) => {
      const r = await run(bun('director', 'pick', ctx.slug, s.id), { log: log(ctx, 'pick'), timeoutMs: 300_000 });
      if (r.code !== 0) { notes.push(`${s.id}: pick failed`); return; }
      usage = addUsage(usage, r.usage);
    }));
    // apply every pick result (parallel picks may race on storyboard.json; pick.json per shot is the record)
    const sb = readJSON<any>(sbp);
    for (const s of sb.shots) {
      const pj = readJSON<any>(join(ctx.dir, 'director', 'picks', s.id, 'pick.json'), null as any);
      if (!pj?.kept) continue;
      const kept = pj.kept.startsWith('/') ? pj.kept : join(ctx.dir, pj.kept);
      if (nonEmpty(kept)) { copyFileSync(kept, join(ctx.dir, 'shots', s.id + '.mp4')); notes.push(`${s.id}: ${pj.engine} ${pj.score}${pj.usable ? '' : ' NOT usable'}`); }
      if (!s.pick) { s.pick = { file: pj.kept, engine: pj.engine, score: pj.score, usable: pj.usable, why: pj.why, at: nowIso() }; s.file = pj.kept; }
    }
    writeJSON(sbp, sb);
    return { usage, note: notes.join('; ') };
  });
}

const outputsDone = (ctx: Ctx) => ['final.mp4', 'preview.mp4', 'poster.jpg'].every(f => nonEmpty(join(ctx.dir, f)));
/** farm: GL_FARM=0 turns it off. Prefer the editor's own GL_FARM wiring, else 'farm.ts ad' (editor plan + farm chunks + editor join). */
const editorFarmWired = () => hasCli('editor') && exists(join(REPO, 'editor/lib/core.ts')) && readText(join(REPO, 'editor/lib/core.ts')).includes('GL_FARM');
const farmOn = () => process.env.GL_FARM !== '0' && hasCli('farm') && (editorFarmWired() || supports('farm', "'ad'"));
function editCmd(ctx: Ctx, draft: boolean, farm: boolean): { cmd: string[]; env?: Record<string, string> } {
  if (farm && !editorFarmWired()) return { cmd: bun('farm', 'ad', ctx.slug, draft && '--draft'), env: { GL_FARM: '1', GL_CHUNKS: '12' } };
  return { cmd: bun('editor', 'render', ctx.slug, draft && '--draft'), env: farm ? { GL_FARM: '1', GL_CHUNKS: '12' } : { GL_FARM: '0' } };
}
async function editRender(ctx: Ctx, draft: boolean, timeoutMs: number) {
  if (farmOn()) {
    const e = editCmd(ctx, draft, true);
    const r = await farmEdits.with(() => run(e.cmd, { log: log(ctx, 'edit'), timeoutMs, env: e.env }));
    if (r.code === 0) return { ...r, farm: true };
    appendLine(log(ctx, 'edit'), '# farm render failed (exit ' + r.code + '): rendering on the box');
  }
  const e = editCmd(ctx, draft, false);
  return { ...(await boxRenders.with(() => run(e.cmd, { log: log(ctx, 'edit'), timeoutMs, env: e.env }))), farm: false };
}
async function edit(ctx: Ctx, opts: { draftPublish?: () => Promise<void> } = {}) {
  // studio mode: the film is the studio film agent's (a template final.mp4 on disk does not count)
  const done = () => outputsDone(ctx) && (ctx.mode !== 'studio' || exists(join(ctx.dir, 'studio.bundle.json')));
  await step(ctx, 'edit', done, async () => {
    if (ctx.mode === 'studio' && !wantStandin(ctx, 'edit')) {
      // "our normal thing" (SPEC 13:10): a Fable film agent writes the ad as code, renders on the farm, looks at its frames. No template fallback.
      if (!hasCli('studio')) throw new Error('studio/cli.ts missing');
      const r = await run(bun('studio', 'film', ctx.slug, '--minutes', String(ctx.opts.studioMinutes || Number(process.env.GL_STUDIO_MINUTES || 70))), { log: log(ctx, 'edit'), timeoutMs: 6_600_000 });   // SPEC 14:16 EET: 70-minute film pass (+15 % grace + finish)
      must(r, 'studio film');
      if (!outputsDone(ctx)) throw new Error('studio film exited 0 but final/preview/poster missing');
      return { usage: r.usage, note: 'studio film agent (Fable 5.2)' };
    }
    return laneOrStandin(ctx, 'edit', 'editor',
      async () => {
        const usage: Usage = {};
        let where = '';
        if (ctx.mode === 'fast' && supports('editor', '--draft')) {
          const d = await editRender(ctx, true, 300_000);
          must(d, 'editor render --draft'); where = d.farm ? 'draft on farm' : 'draft on box';
          await opts.draftPublish?.();
        }
        const r = await editRender(ctx, false, ctx.mode === 'fast' ? 300_000 : 1_200_000);
        must(r, 'editor render');
        if (!outputsDone(ctx)) throw new Error('editor render exited 0 but final/preview/poster missing');
        return { usage: { ...usage, ...r.usage }, note: [where, r.farm ? 'final on farm' : 'final on box'].filter(Boolean).join(', ') };
      },
      async () => { const o = await boxRenders.with(() => standinEdit(ctx.slug, { log: log(ctx, 'edit'), draft: ctx.mode === 'fast' })); return { note: `stand-in ffmpeg edit${o.music ? ' with music' : ', silent'}` }; });
  });
}

/** director critique: pass/fail + fixes; one automatic fix round outside fast mode. */
async function critiqueOnce(ctx: Ctx) {
  const p = join(ctx.dir, 'critique.json');
  const r = await run(bun('director', 'critique', ctx.slug), { log: log(ctx, 'critique'), timeoutMs: 400_000 });
  if (r.code !== 0 && r.code !== 2) must(r, 'director critique');       // exit 2 = verdict FAIL, not an error
  const j = r.lastJson?.pass !== undefined ? r.lastJson : readJSON<any>(p, {});
  const fixes: any[] = (j.fixes || []).filter((f: any) => ['blocker', 'major'].includes(f.severity));
  return { pass: !!j.pass, score: j.score, fixes, tech: j.tech_issues || [], usage: r.usage };
}
const critiqueSummary = (c: any) => `${c.pass ? 'PASS' : 'FAIL'} ${c.score ?? ''}${c.tech.length ? ' tech: ' + c.tech.join(', ') : ''}${c.fixes.length ? ` ${c.fixes.length} blocker/major (${[...new Set(c.fixes.map((f: any) => f.lane + ':' + f.shot_id))].join(' ')})` : ''}`;
const gateOk = (c: { pass: boolean; score?: number }) => !!c.pass && typeof c.score === 'number' && c.score >= GATE_SCORE;
async function critique(ctx: Ctx) {
  const cp = join(ctx.dir, 'critique.json'), fp = join(ctx.dir, 'final.mp4');
  // resume: a verdict on the current final.mp4 is kept; it is only redone when the film changed or its rounds never ran (review 11:08 MAJOR 2)
  const fresh = () => { try { return statSync(cp).mtimeMs >= statSync(fp).mtimeMs - 1000; } catch { return false; } };
  const settled = () => { const c = readJSON<any>(cp, {} as any); return fresh() && (gateOk(c) || ctx.mode === 'fast' || !!ctx.prev?.fix_round_done); };
  await step(ctx, 'critique', settled, async () => {
    if (ctx.opts.noCritique) return { skip: true, note: 'critique off' };
    if (!hasCli('director') || !supports('director', "'critique'")) return { skip: true, note: 'director critique not there yet: not checked' };
    let c: Awaited<ReturnType<typeof critiqueOnce>>;
    try { c = await critiqueOnce(ctx); }
    catch (e: any) { if (ctx.opts.realOnly) throw e; return { skip: true, note: 'critic crashed, not checked: ' + String(e?.message || e).slice(0, 160) }; }
    if (gateOk(c) || ctx.mode === 'fast' || ctx.fixRound) return { usage: c.usage, note: critiqueSummary(c) + (gateOk(c) ? '' : ctx.mode === 'fast' ? ' (live mode: published as draft, no fix round)' : '') };
    if (ctx.mode === 'studio') return studioRounds(ctx, c);
    // template (hidden --template mode): one fix round that keeps the shots the critic did not flag (SPEC 13:05 point 7)
    ctx.fixRound = true; ctx.t.set({ substage: 'fix' });
    appendLine(log(ctx, 'critique'), '# fix round: ' + critiqueSummary(c));
    const lanes = new Set(c.fixes.map((f: any) => String(f.lane || '')));
    const boardFix = c.fixes.some((f: any) => f.lane === 'director' && !f.shot_id);   // only a whole-film note re-boards
    const shotFix = [...new Set(c.fixes.filter((f: any) => f.shot_id && f.lane !== 'editor' && f.lane !== 'audio').map((f: any) => String(f.shot_id)))];
    const force = new Set<string>();
    if (boardFix) ['storyboard', 'music', 'shots', 'pick', 'edit'].forEach(x => force.add(x));
    else if (shotFix.length) { ['pick', 'edit'].forEach(x => force.add(x)); shotFix.forEach(id => force.add('shot:' + id)); }
    else ['edit'].forEach(x => force.add(x));
    if (lanes.has('audio') || c.tech.some((t: string) => /audio/i.test(t))) force.add('music');
    snapshotRound(ctx, 'save');   // keep round 1: a fix round can make the ad worse (kaffaroastery 10:57: 7.0 -> 6.57)
    const saved = ctx.opts.force; ctx.opts.force = force;
    try {
      if (force.has('storyboard')) await storyboard(ctx);
      if (force.has('music')) await music(ctx);
      await shots(ctx); await pick(ctx); await edit(ctx);
    } finally { ctx.opts.force = saved; }
    const c2 = await critiqueOnce(ctx).catch((e: any) => ({ pass: false, score: undefined, fixes: [], tech: ['critic crashed: ' + String(e?.message || e).slice(0, 80)], usage: {} as Usage }));
    const worse = !c2.pass && typeof c.score === 'number' && (typeof c2.score !== 'number' || c2.score < c.score);
    if (worse) { snapshotRound(ctx, 'restore'); appendLine(log(ctx, 'critique'), `# round 2 scored ${c2.score} < round 1 ${c.score}: round 1 restored`); }
    ctx.t.set({ fix_round_done: true } as any);
    return { usage: addUsage(c.usage, c2.usage), note: `round 1 ${critiqueSummary(c)} -> fix [${[...force].join(',')}] -> round 2 ${critiqueSummary(c2)}${worse ? ' -> kept round 1 (better score)' : ''}` };
  });
}

/** the critic's blockers and majors as one note for the film agent */
function revisionNote(c: any): string {
  const lines = c.fixes.map((f: any) => `- [${f.severity}${f.shot_id ? ' ' + f.shot_id : ''}${typeof f.t === 'number' ? ' @' + f.t + 's' : ''}] ${f.issue}  FIX: ${f.fix}`);
  return (`Independent critic (director critique) scored this film ${c.score ?? '?'} / 10, ${c.pass ? 'PASS' : 'FAIL'}; the Wall needs PASS and ${GATE_SCORE}+. Fix every point below, look at your own frames again, then render and finish.\n` + lines.join('\n') + (c.tech.length ? '\nTech: ' + c.tech.join('; ') : '')).slice(0, 4000);
}
/** studio mode: the film agent revises on the critic's notes until the gate passes (max GL_STUDIO_ROUNDS), keeping the best-scoring round */
async function studioRounds(ctx: Ctx, c1: Awaited<ReturnType<typeof critiqueOnce>>): Promise<StepOut> {
  const max = ctx.opts.studioRounds ?? Number(process.env.GL_STUDIO_ROUNDS || 3);   // revise rounds take 2-10 min; klaush missed by 0.07 after 2
  let best = c1, usage: Usage = c1.usage || {}; const notes = [`round 1 ${critiqueSummary(c1)}`];
  ctx.fixRound = true;
  for (let i = 2; i <= max + 1 && !gateOk(best); i++) {
    ctx.t.set({ substage: 'fix', round: i } as any);
    snapshotRound(ctx, 'save');   // the best round so far
    const r = await run(bun('studio', 'revise', ctx.slug, '--note', revisionNote(best), '--minutes', String(process.env.GL_REVISE_MINUTES || 25)), { log: log(ctx, 'critique'), timeoutMs: 2_700_000 });   // 25-minute revisions
    if (r.code !== 0 || !outputsDone(ctx)) { notes.push(`revise ${i - 1} failed (exit ${r.code})`); snapshotRound(ctx, 'restore'); break; }
    usage = addUsage(usage, r.usage || {});
    const c = await critiqueOnce(ctx).catch((e: any) => ({ pass: false, score: undefined, fixes: [], tech: ['critic crashed: ' + String(e?.message || e).slice(0, 80)], usage: {} as Usage }));
    usage = addUsage(usage, c.usage || {});
    notes.push(`round ${i} ${critiqueSummary(c)}`);
    if (gateOk(c) || (typeof c.score === 'number' && c.score >= (best.score ?? 0))) best = c;
    else { snapshotRound(ctx, 'restore'); notes.push(`kept round ${i - 1} (better)`); }
  }
  ctx.t.set({ fix_round_done: true } as any);
  return { usage, note: notes.join(' -> ') };
}

/** round-1 copy of everything the fix round may overwrite (and that publish uploads), in <biz>/round1/ */
const ROUND_FILES = ['storyboard.json', 'final.mp4', 'preview.mp4', 'poster.jpg', 'MAKING.md', 'studio.bundle.json', 'shots', 'audio', 'blockout', 'critique.json'];   // critique last: it must stay newer than final.mp4
function snapshotRound(ctx: Ctx, how: 'save' | 'restore') {
  const snap = join(ctx.dir, 'round1');
  if (how === 'save') { rmSync(snap, { recursive: true, force: true }); mkdirp(snap); }
  for (const f of ROUND_FILES) {
    const [from, to] = how === 'save' ? [join(ctx.dir, f), join(snap, f)] : [join(snap, f), join(ctx.dir, f)];
    if (!exists(from)) continue;
    rmSync(to, { recursive: true, force: true });
    cpSync(from, to, { recursive: true, preserveTimestamps: true });
  }
}

/** POST the bundle to web /api/ingest/:slug (field name = path relative to the biz dir). */
export async function ingest(slug: string, which: 'all' | 'preview' = 'all'): Promise<{ ok: boolean; status?: number; files: number; error?: string }> {
  const { url, key } = webInfo(); if (!url) return { ok: false, files: 0, error: 'no RUNS/env/web_url' };
  const dir = bizDir(slug); const fd = new FormData(); let files = 0;
  const add = (rel: string) => { const p = join(dir, rel); if (nonEmpty(p)) { fd.append(rel, Bun.file(p), rel); files++; } };
  for (const f of ['dossier.json', 'storyboard.json', 'status.json', 'preview.mp4', 'poster.jpg', 'MAKING.md', 'critique.json']) add(f);
  if (which === 'all') {
    add('final.mp4');
    for (const f of ls(join(dir, 'shots'))) if (/^[^.]+\.mp4$/.test(f) || f === 'candidates.json') add('shots/' + f);
    for (const id of ls(join(dir, 'blockout'))) for (const f of ['blockout.mp4', 'depth.mp4']) add(`blockout/${id}/${f}`);
    for (const f of ['music.json', 'grid.json', 'mix.json', 'music.mp3', 'music.wav', 'mix.mp3', 'mix.wav']) add('audio/' + f);
    for (const f of ls(join(dir, 'assets'))) add('assets/' + f);
  }
  try {
    const r = await fetch(`${url}/api/ingest/${encodeURIComponent(slug)}`, { method: 'POST', headers: { 'x-gl-key': key }, body: fd, signal: AbortSignal.timeout(180_000) });
    return { ok: r.ok, status: r.status, files, error: r.ok ? undefined : (await r.text()).slice(0, 200) };
  } catch (e: any) { return { ok: false, files, error: String(e?.message || e) }; }
}

async function publish(ctx: Ctx) {
  await step(ctx, 'publish', () => false, async () => {
    const why = guardReason(ctx.slug, { explicitStudio: ctx.mode === 'studio' });
    if (why) throw new Error('not published: ' + why);
    const { url } = webInfo();
    if (!url) { if (ctx.opts.realOnly) throw new Error('no RUNS/env/web_url'); return { standin: true, note: 'web not deployed yet (no RUNS/env/web_url): bundle complete on disk only' }; }
    const r = await ingest(ctx.slug, 'all');
    if (!r.ok) throw new Error(`ingest ${r.status || ''} ${r.error || ''}`);
    ctx.t.set({ preview_url: `${url}/v/${ctx.slug}` });
    return { note: `${r.files} files to ${url}` };
  });
}

function lock(dir: string): () => void {
  const p = join(mkdirp(dir), '.gl.lock');
  if (exists(p)) { const pid = Number(readText(p)); try { if (pid && pid !== process.pid) { process.kill(pid, 0); throw new Error(`another gl (pid ${pid}) is working on ${dir}`); } } catch (e: any) { if (String(e.message).startsWith('another')) throw e; } }
  writeFileSync(p, String(process.pid));
  return () => { try { if (readText(p) === String(process.pid)) rmSync(p); } catch {} };
}

export async function make(input: string, opts: MakeOpts): Promise<{ slug: string; ok: boolean; seconds: number; cost: number; error?: string; preview_url?: string; standins: string[] }> {
  const url = isUrl(input) && !exists(join(RUNS, 'biz', input)) ? normUrl(input) : undefined;
  const slug = url ? findSlugForUrl(url) || slugFromUrl(url) : input;
  if (!url && !exists(join(bizDir(slug), 'dossier.json')) && !exists(bizDir(slug))) throw new Error(`'${input}' is neither a URL nor a slug in RUNS/biz`);
  // never touch a greenlight-films / studio bundle (SPEC 13:10), nor another lane's test dir. Nothing is written, not even status.json.
  const why = /^(_|standin)/.test(slug) ? `${slug} is another lane's test dir` : guardReason(slug, { explicitStudio: opts.explicitStudio });
  if (why) return { slug, ok: false, seconds: 0, cost: 0, error: 'refused: ' + why, standins: [], refused: true } as any;
  const prev = readJSON<any>(join(bizDir(slug), 'status.json'), null as any);
  const run_id = new Date().toISOString().replace(/[-:.]/g, '').slice(0, 15) + '-' + Math.random().toString(36).slice(2, 6);
  const dir = mkdirp(bizDir(slug));
  const t = new Tracker(slug, { mode: opts.mode, url, run_id });
  const ctx: Ctx = { slug, url, mode: opts.mode, opts, t, run_id, dir, logs: mkdirp(join(dir, 'logs')), t0: Date.now(), gpu: [], skipped: new Set(), prev };
  if (prev?.fix_round_done && !(opts.force && (opts.force === 'all' || opts.force.has('edit') || opts.force.has('critique')))) t.s.fix_round_done = true as any;
  if (opts.order_id) (t.s as any).order_id = opts.order_id;
  opts.tracker?.(t);
  const live: Set<any> | undefined = (globalThis as any).__glLive; live?.add(t);
  if (opts.force && opts.force !== 'all') {   // forcing a step forces everything downstream
    const order = ['dossier', 'storyboard', 'music', 'shots', 'pick', 'edit', 'critique', 'publish'];
    const first = Math.min(...[...opts.force].map(f => order.indexOf(f)).filter(i => i >= 0));
    if (isFinite(first)) for (const s of order.slice(first)) opts.force.add(s);
  }
  const unlock = lock(dir);
  t.set({ stage: 'queued' });
  try {
    await dossier(ctx);
    const unlock2 = ctx.dir !== dir ? lock(ctx.dir) : () => {};
    try {
      if (ctx.dir !== dir) { const w = guardReason(ctx.slug, { explicitStudio: opts.explicitStudio }); if (w) throw new Error('refused after dossier: ' + w); }
      // live mode: the music does not need the board. Score from the dossier's mood while the director boards (about 60 s saved);
      // grid + retime fit the board to it afterwards.
      if (ctx.mode === 'fast' && !musicDone(ctx) && !nonEmpty(join(ctx.dir, 'storyboard.json')) && hasCli('audio') && !wantStandin(ctx, 'music')) {
        const d = readJSON<any>(join(ctx.dir, 'dossier.json'), {} as any);
        const mood = [...(Array.isArray(d.brand?.feel) ? d.brand.feel : []), d.brand?.tone].filter(Boolean).join(', ').slice(0, 160);
        appendLine(log(ctx, 'music'), '# live mode: scoring from the dossier mood while the storyboard is written');
        ctx.earlyMusic = run(bun('audio', 'score', '--slug', ctx.slug, '--seconds', '12', '--tries', '1', ...(mood ? ['--mood', mood] : [])), { log: log(ctx, 'music'), timeoutMs: 240_000 }).catch((e: any) => ({ code: 1, stderr: String(e), stdout: '' }));
      }
      await storyboard(ctx);
      // music first: the director retimes the board to the beat grid, then shots render at their final lengths
      await music(ctx);
      await shots(ctx);
      await pick(ctx);
      await edit(ctx, { draftPublish: async () => {
        const r = await ingest(ctx.slug, 'preview');
        const secs = (Date.now() - ctx.t0) / 1000;
        if (r.ok) t.set({ preview_url: webInfo().url + '/v/' + ctx.slug, first_preview_s: round(secs, 1) } as any);
        writeLedger({ at: nowIso(), slug: ctx.slug, stage: 'first_preview', run_id, mode: opts.mode, seconds: round(secs, 1), cost_usd: 0, ok: r.ok, note: r.ok ? 'draft preview on the web' : 'draft ingest failed: ' + (r.error || r.status) });
      } });
      if (ctx.mode === 'fast') {   // live agent order: on screen first (marked draft), verdict after
        t.set({ draft: true } as any);
        await publish(ctx); (t.s as any).published_s = round((Date.now() - ctx.t0) / 1000, 1);
        // 1 fps sheet + black-frame check next to the critique (RUNS/review/pipeline/<slug>.jpg)
        const rv = import('./review.ts').then(m => m.reviewFilm(ctx.slug, join(ctx.dir, 'final.mp4'))).catch(() => null);
        await critique(ctx);
        const rr = await rv; if (rr) t.set({ review: { sheet: rr.sheet, black: rr.black } } as any);
        const g = gateOf(ctx.dir); t.set({ gate: g, draft: !g.pass } as any);
      } else {
        await critique(ctx);
        const g = gateOf(ctx.dir); t.set({ gate: g } as any);
        if (!g.pass && !opts.noGate) {   // the Wall bar (SPEC 13:05 point 7): not published; studio or drop
          t.set({ stage: 'failed', substage: 'critique', error: 'quality gate: ' + g.why } as any);
          const seconds = (Date.now() - ctx.t0) / 1000;
          writeLedger({ at: nowIso(), slug: ctx.slug, stage: 'total', run_id, mode: opts.mode, seconds: round(seconds, 1), cost_usd: t.s.cost_total_usd || 0, ok: false, gate: g, note: 'failed_gate: ' + g.why } as any);
          return { slug: ctx.slug, ok: false, seconds, cost: t.s.cost_total_usd || 0, error: 'failed_gate: ' + g.why, standins: t.s.standins || [], failed_gate: true } as any;
        }
        await publish(ctx);
      }
    } finally { unlock2(); }
    // honesty pass: a kept shot whose every take is a pipeline stand-in marks the ad, whatever run made it
    const cj = readJSON<Record<string, any[]>>(join(ctx.dir, 'shots', 'candidates.json'), {});
    const sbNow = readJSON<any>(join(ctx.dir, 'storyboard.json'), { shots: [] });
    const standinShots = sbNow.shots.filter((s: any) => (cj[s.id] || []).length && cj[s.id].every((c: any) => String(c.engine).startsWith('standin'))).map((s: any) => s.id);
    if (standinShots.length && !t.s.standins!.includes('shots')) t.s.standins!.push('shots');
    if (standinShots.length) t.s.stages!.shots = { ...t.s.stages!.shots, state: 'standin', note: 'stand-in shots: ' + standinShots.join(',') };
    const standins = t.s.standins || [];
    t.set({ stage: 'published', substage: undefined, error: undefined });
    const seconds = (Date.now() - ctx.t0) / 1000;
    writeLedger({ at: nowIso(), slug: ctx.slug, stage: 'total', run_id, mode: opts.mode, seconds: round(seconds, 1), cost_usd: t.s.cost_total_usd || 0, ok: true, standin: standins.length > 0, from_scratch: !ctx.skipped.has('dossier'), gate: (t.s as any).gate, first_preview_s: (t.s as any).first_preview_s, published_s: (t.s as any).published_s, note: standins.length ? 'stand-ins: ' + standins.join(',') : undefined } as any);
    return { slug: ctx.slug, ok: true, seconds, cost: t.s.cost_total_usd || 0, preview_url: t.s.preview_url, standins };
  } catch (e: any) {
    t.set({ stage: 'failed', error: String(e?.message || e).slice(0, 500) });
    const seconds = (Date.now() - ctx.t0) / 1000;
    writeLedger({ at: nowIso(), slug: ctx.slug, stage: 'total', run_id, mode: opts.mode, seconds: round(seconds, 1), cost_usd: t.s.cost_total_usd || 0, ok: false, note: String(e?.message || e).slice(0, 300) });
    return { slug: ctx.slug, ok: false, seconds, cost: t.s.cost_total_usd || 0, error: String(e?.message || e), standins: t.s.standins || [] };
  } finally { unlock(); live?.delete(t); }
}
