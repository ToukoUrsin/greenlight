// Greenlight: one client for every GPU engine (lane ltx-serve).
//   import { renderShot } from '../factory/shots.ts'
//   bun factory/shots.ts --engine ltx --mode control --control X/blockout.mp4 --depth X/depth.mp4 --prompt "..." --out Y.mp4
// Balances over every endpoint file in RUNS/gpu/endpoints.d/*.json ({url, name, engine, modes}), retries on another
// machine, and appends one line per shot to RUNS/gpu/usage.jsonl (GPU seconds x the machine's hourly price).
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

/** meta.json the blender lane writes next to blockout.mp4 / depth.mp4 (product screen box per frame, size, prompt hint). */
function blockoutMeta(req: { control_video?: string; depth_video?: string; meta?: string }): any | undefined {
  // The pipeline's Fleet hands us symlinks (RUNS/fleet/local/<id>/in/control__blockout.mp4): meta.json sits next to the
  // real file, so look there first, then next to the path as given.
  const dirs: string[] = [];
  if (req.meta) dirs.push(req.meta.endsWith('.json') ? req.meta : join(req.meta, 'meta.json'));
  for (const p of [req.control_video, req.depth_video]) {
    if (!p) continue;
    try { dirs.push(join(dirname(realpathSync(p)), 'meta.json')); } catch { /* missing file is reported later */ }
    dirs.push(join(dirname(p), 'meta.json'));
  }
  for (const f of dirs) {
    if (existsSync(f)) { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { /* ignore */ } }
  }
}

/** From the blockout's camera track: the product's screen box on the first and last frame of the shot, and how far the
 *  camera swings around the product (degrees). The server pins the real product on both ends when the swing is small. */
function productTrack(meta: any, seconds: number, fps: number): { first?: number[]; last?: number[]; swing?: number; boxes?: number[][] } {
  const tr: any[] = Array.isArray(meta?.track) ? meta.track : [];
  const ok = (b: any) => Array.isArray(b) && b.length === 4 && b.every((v: any) => Number.isFinite(Number(v))) && b[2] > b[0] && b[3] > b[1];
  if (!tr.length || !ok(tr[0].product_box)) return {};
  const mfps = Number(meta.fps) || 24;
  const want = Math.round(seconds * fps);   // same snapping as the server: 8k+1 frames
  const n = Math.max(9, Math.floor((want - 1) / 8) * 8 + 1 + ((want - 1) % 8 >= 4 ? 8 : 0));
  const lastIdx = Math.min(tr.length - 1, Math.max(0, Math.round((n - 1) / fps * mfps)));
  const a = tr[0], b = tr[lastIdx];
  let swing: number | undefined;
  if (Array.isArray(a.pos)) {   // the largest angle between the first camera direction and any later one, seen from the product at the origin
    const nrm = (v: number[]) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return v.map((x) => x / l); };
    const p = nrm(a.pos);
    swing = 0;
    for (let i = 1; i <= lastIdx; i++) {
      if (!Array.isArray(tr[i].pos)) continue;
      const q = nrm(tr[i].pos);
      swing = Math.max(swing, Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))) * 180 / Math.PI);
    }
    swing = +swing.toFixed(1);
  }
  // one box per generated frame, so the server can give the depth pass the real product's outline on every frame
  const boxes: number[][] = [];
  for (let i = 0; i < n; i++) {
    const t = tr[Math.min(tr.length - 1, Math.round(i / fps * mfps))];
    if (!ok(t.product_box)) return { first: a.product_box, last: ok(b.product_box) ? b.product_box : undefined, swing };
    boxes.push(t.product_box.map((v: number) => +Number(v).toFixed(4)));
  }
  return { first: a.product_box, last: ok(b.product_box) ? b.product_box : undefined, swing, boxes };
}

export const RUNS = process.env.GL_RUNS ?? '/bulk3/runs/arctichack';
const EP_DIR = process.env.GL_ENDPOINTS_DIR ?? join(RUNS, 'gpu/endpoints.d');   // GL_ENDPOINTS_DIR: a private set of machines for a test
const USAGE = join(RUNS, 'gpu/usage.jsonl');

export type Engine = 'ltx' | 'wan' | 'ltx25';   // ltx25 = LTX-2.5 (its own engine name: only shots that ask for it go there)
export type Mode = 'control' | 'i2v' | 't2v' | 'ingredients';   // ingredients: --image packshot as a product reference sheet (no blockout)
export interface ShotRequest {
  engine?: Engine;                 // default: ltx for control and t2v, any engine that has the mode for i2v
  mode?: Mode;                     // default: control if a control/depth video is given, i2v if only an image, else t2v
  image?: string;                  // real product photo (first frame in i2v; first frame or reference in control)
  control_video?: string;          // Blender blockout mp4
  depth_video?: string;            // depth pass mp4, near = white
  prompt: string;
  seconds?: number;                // 3..5, default 4
  aspect?: '9:16' | '16:9' | '1:1';
  lora?: string;                   // 'gl-ltx-v1' | 'gl-ltx-v1:0.8' | 'gl-wan-v1' | 'none'
  seed?: number;                   // default: a random seed per call (returned in the result and in usage.jsonl), so a re-roll is a new take
  upscale?: false | '1080p' | '4k';
  priority?: 'high';               // a live order: head of the queue on machines whose health says priority (the others take it as a normal shot)
  ltx?: string;                    // '2.3' | '2.5': pin the LTX model version (default: the newest that serves the mode; a LoRA pins it to the machines that hold it)
  meta?: string;                   // blockout meta.json (or its directory) when it is not next to the control video
  product_box?: number[];          // [x0,y0,x1,y1] 0..1 from top-left: where the product is on frame 0 (default: from meta.json)
  out?: string;                    // where to write the mp4 (default RUNS/gpu/shots/<id>.mp4)
  slug?: string; shot?: string;    // for the usage log
  params?: Record<string, unknown>; // engine-specific extras passed through (control_strength, control_source, image_mode, fps, res, quality, negative ...)
  timeout_s?: number;              // per attempt, default 900
  retries?: number;                // default 2 (so up to 3 attempts)
  onStatus?: (s: { endpoint: string; status: string; position?: number }) => void;
}
export interface ShotResult { file: string; seconds: number; gpu: string; endpoint: string; engine: Engine; id: string; usd: number; attempts: number; seed: number; mode: Mode; model?: string; product?: ProductCheck; warnings?: string[]; detail?: unknown }
/** control + image only. held: the server looked at the product at the end of the take and it is still the real one.
 *  held === false after the server's own re-rolls means: do not use this take for a shot where the label must be right. */
export interface ProductCheck { held?: boolean; score?: number; rolls?: number; keyframes?: string; note?: string }
const randomSeed = () => 1 + Math.floor(Math.random() * 2147483646);
const MAX_WAIT_S = Number(process.env.GL_SHOT_MAX_WAIT_S ?? (process.env.GL_WORKER === '1' ? 480 : 0)) || 0;   // see renderShot
export interface Endpoint { url: string; name: string; engine: Engine; modes: Mode[]; usd_per_h?: number; machine?: string; version?: string; model?: string }
const machineOf = (e: Endpoint) => e.machine ?? e.name;   // two services can share one GPU machine (arctic-ltx2 and arctic-ltx2-25)
const ver = (e: Endpoint) => Number(e.version ?? (/(\d+\.\d+)/.exec(e.model ?? '')?.[1]) ?? 0);

const token = () => readFileSync(join(RUNS, 'env/gpu_token'), 'utf8').trim();
const auth = () => ({ Authorization: 'Bearer ' + token() });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const inflight = new Map<string, number>();   // shots this process has on each endpoint
// 12:58 UTC 13 high-priority shots sent at the same moment all read the same health and all went to the one idle machine
// (arctic-ltx8, about 20 min of queue): picks in this process are made one at a time, and every pick is written to
// PICKS so other processes count it for 20 s (until the server's own queue shows it)
const PICKS = join(RUNS, 'gpu/picks.jsonl');
function recentPicks(): Map<string, number> {
  const m = new Map<string, number>();
  try {
    const now = Date.now(), txt = readFileSync(PICKS, 'utf8');
    for (const l of txt.slice(-8000).split('\n')) {
      try { const p = JSON.parse(l); if (now - p.t < 20000) m.set(p.n, (m.get(p.n) ?? 0) + 1); } catch { /* partial line */ }
    }
  } catch { /* no file yet */ }
  return m;
}
let pickLock: Promise<void> = Promise.resolve();
async function choose(...args: Parameters<typeof candidates>): Promise<Endpoint> {
  const prev = pickLock; let release!: () => void; pickLock = new Promise<void>((r) => (release = r));
  await prev;
  try {
    const ep = (await candidates(...args))[0];
    inflight.set(ep.name, (inflight.get(ep.name) ?? 0) + 1);
    try { appendFileSync(PICKS, JSON.stringify({ n: ep.name, t: Date.now() }) + '\n'); } catch { /* read-only RUNS: in-process spread only */ }
    return ep;
  } finally { release(); }
}

export function endpoints(): Endpoint[] {
  if (!existsSync(EP_DIR)) return [];
  const out: Endpoint[] = [];
  for (const f of readdirSync(EP_DIR).filter((f) => f.endsWith('.json')).sort()) {
    try { const e = JSON.parse(readFileSync(join(EP_DIR, f), 'utf8')); if (e.url && e.engine) out.push({ modes: ['i2v'], ...e, url: String(e.url).replace(/\/$/, '') }); } catch { /* half-written file: skip */ }
  }
  return out;
}

function price(name: string, ep?: Endpoint): number {
  try {
    const m = JSON.parse(readFileSync(join(RUNS, 'gpu/machines.json'), 'utf8')) as { name: string; usd_per_h: number }[];
    const hit = m.find((x) => x.name === name);
    if (hit) return hit.usd_per_h;
  } catch { /* fall through */ }
  return ep?.usd_per_h ?? 0;
}

export async function health(ep: Endpoint, ms = 4000): Promise<{ ok: boolean; load: number; raw?: any }> {
  try {
    const r = await fetch(ep.url + '/v1/health', { signal: AbortSignal.timeout(ms) });
    if (!r.ok) return { ok: false, load: 1e9 };
    const h: any = await r.json();
    const q = Number(h.queue ?? h.queued ?? 0) + (h.busy ? 1 : 0);
    return { ok: h.ok !== false, load: q, raw: h };
  } catch { return { ok: false, load: 1e9 }; }
}

/** Live endpoints for this engine/mode, least loaded first (server queue + what this process already sent). */
async function candidates(engine: Engine | undefined, mode: Mode, avoid: Set<string>, lora?: string, ltx?: string, high = false): Promise<Endpoint[]> {
  const want = lora && lora !== 'none' ? lora.split(':')[0] : undefined;   // prefer machines that already hold this LoRA
  const only = process.env.GL_ENDPOINT;   // testing: pin every shot of this process to one machine by name
  let eps = endpoints().filter((e) => (engine ? e.engine === engine : e.engine !== 'ltx25') && e.modes.includes(mode) && (!only || e.name === only) && (!ltx || e.engine !== 'ltx' || ver(e) === Number(ltx)));
  // night fleet 4 Dec: LTX-2.3 serves control only. An i2v or t2v shot asked of `ltx` (or of no engine) that no 2.3 or Wan machine
  // serves goes to LTX-2.5 full, so every product shot of a film lands on ltx25 whichever engine name the caller wrote.
  if (!eps.length && engine !== 'wan' && engine !== 'ltx25' && (mode === 'i2v' || mode === 't2v') && !want && String(ltx ?? '') !== '2.3')
    eps = endpoints().filter((e) => e.engine === 'ltx25' && e.modes.includes(mode) && (!only || e.name === only));
  if (!eps.length) throw new Error('no endpoint in ' + EP_DIR + ' serves engine=' + (engine ?? 'any') + ' mode=' + mode);
  const hs = await Promise.all(eps.map((e) => health(e)));
  const recent = recentPicks();
  // a LoRA only loads on the model it was trained on: when any live machine holds it, only those are asked
  const holds = (i: number) => !want || !Array.isArray(hs[i].raw?.loras) || hs[i].raw.loras.includes(want);
  const anyHolds = !!want && eps.some((e, i) => hs[i].ok && Array.isArray(hs[i].raw?.loras) && hs[i].raw.loras.includes(want));
  // newest LTX first: an older model takes the shot only when the newest one's queue is 2 or more longer
  const newest = Math.max(0, ...eps.filter((e, i) => hs[i].ok && e.engine === 'ltx' && (!anyHolds || holds(i))).map(ver));
  const scored = eps.map((e, i) => ({ e, ok: hs[i].ok && (!anyHolds || holds(i)), load: ((high && hs[i].raw?.priority ? (hs[i].raw.busy ? 1 : 0) + Number(hs[i].raw.queue_high ?? 0) : hs[i].load) + (inflight.get(e.name) ?? 0) + (recent.get(e.name) ?? 0)) * (e.engine === 'ltx25' && /H200/.test(String(hs[i].raw?.gpu ?? (e as any).gpu ?? '')) ? 1.35 : 1) + (avoid.has(e.name) ? 100 : 0) + (e.engine === 'ltx' ? (ver(e) < newest ? 1.5 : 0) : 0.5) + (!holds(i) ? 50 : 0) }))
    .filter((x) => x.ok).sort((a, b) => a.load - b.load);
  if (!scored.length) throw new Error('no healthy endpoint for engine=' + (engine ?? 'any') + ' mode=' + mode + ' (tried ' + eps.map((e) => e.name).join(', ') + ')');
  return scored.map((x) => x.e);
}

async function once(ep: Endpoint, req: ShotRequest, mode: Mode, outFile: string, seed: number, warn: string[]): Promise<{ id: string; seconds: number; detail: any }> {
  const meta = mode === 'control' ? blockoutMeta(req) : undefined;
  const mw = Number(meta?.width ?? meta?.size?.[0] ?? 0), mh = Number(meta?.height ?? meta?.size?.[1] ?? 0);
  const metaAspect = mw && mh ? (mw > mh ? '16:9' : mw < mh ? '9:16' : '1:1') : undefined;
  // control + real product photo: the server pastes the cut-out product into the blockout's product box on frame 0
  // (two passes, see gpu/ltx/README.md). The box comes from the blender lane's meta.json unless params.product_box is given.
  const seconds = req.seconds ?? 4;
  const pt = productTrack(meta, seconds, Number((req.params as any)?.fps ?? 24));
  const box = req.product_box ?? (req.params as any)?.product_box ?? pt.first;
  const hasBox = Array.isArray(box) && box.length === 4;
  const params: Record<string, unknown> = {
    mode, prompt: req.prompt, seconds, aspect: req.aspect ?? metaAspect ?? '9:16', seed,
    ...(req.lora ? { lora: req.lora } : {}), ...(req.upscale ? { upscale: req.upscale } : {}), ...(req.priority ? { priority: req.priority } : {}),
    ...(mode === 'control' && req.image && hasBox ? { product_box: box, ...(pt.last && !req.product_box ? { product_box_last: pt.last, product_swing_deg: pt.swing, ...(pt.boxes ? { product_track: pt.boxes } : {}) } : {}) } : {}),
    ...(req.params ?? {}),
  };
  if (mode === 'control' && req.image && ep.engine === 'ltx' && !hasBox && !(req.params as any)?.image_mode && !warn.length) {
    // Without the product's screen box the photo cannot be placed on the blockout's product: say so loudly instead of
    // silently cropping the whole photo into frame 0 (that gave blank or invented products in pipeline shots before 11:20 UTC).
    warn.push('no product_box: no meta.json next to ' + (req.control_video ?? req.depth_video) + ' and no --product-box; the photo was used as the whole first frame, so the real product is NOT placed on the blockout product. Pass --meta DIR or --product-box x0,y0,x1,y1, or use --mode i2v for this photo.');
  }
  const fd = new FormData();
  fd.append('params', JSON.stringify(params));
  for (const [k, p] of [['image', req.image], ['control_video', req.control_video], ['depth_video', req.depth_video]] as const) {
    if (!p) continue;
    if (!existsSync(p)) throw new Error(k + ' not found: ' + p);
    fd.append(k, Bun.file(p), basename(p));
  }
  const r = await fetch(ep.url + '/v1/shots', { method: 'POST', headers: auth(), body: fd, signal: AbortSignal.timeout(120_000) });
  if (!r.ok) throw new Error(ep.name + ' POST /v1/shots ' + r.status + ': ' + (await r.text()).slice(0, 400));
  const { id } = (await r.json()) as { id: string };
  const deadline = Date.now() + (req.timeout_s ?? (ep.engine === 'wan' ? 5400 : ep.engine === 'ltx25' ? 3600 : 900)) * 1000;   // wan: full 40-step base model at 720p is ~minutes per shot, plus its queue (wan-full lane, 12:30 UTC)
  let last = '', misses = 0; const t0q = Date.now();
  for (;;) {
    await sleep(1500);
    if (Date.now() > deadline) throw new Error(ep.name + ' shot ' + id + ' timed out');
    if (MAX_WAIT_S > 0 && req.priority !== 'high' && ep.engine === 'ltx25' && Date.now() - t0q > (MAX_WAIT_S + 300) * 1000) throw Object.assign(new Error(ep.name + ' shot ' + id + ' not done ' + Math.round((Date.now() - t0q) / 60000) + ' min after it was asked (limit ' + Math.round(MAX_WAIT_S / 60) + ' min in the queue plus 5 for the take). No generated take for this slot: build it from their own product photos.'), { giveUp: true });
    let s: any;
    try {
      const pr = await fetch(ep.url + '/v1/shots/' + id, { headers: auth(), signal: AbortSignal.timeout(15_000) });
      // a restarted server has forgotten the job: fail this attempt so the shot is sent again (to another machine first)
      if (pr.status === 404) throw Object.assign(new Error(ep.name + ' forgot shot ' + id + ' (server restarted)'), { fatal: true });
      s = await pr.json();
      if (!s || typeof s.status !== 'string') throw new Error('no status');
      misses = 0;
    } catch (e) {
      if ((e as any)?.fatal) throw e;
      if (++misses >= (ep.engine === 'ltx25' ? 40 : 12)) throw new Error(ep.name + ' stopped answering for shot ' + id);   // about 20 s to 3 min of silence
      continue;
    }
    if (s.status !== last) { last = s.status; req.onStatus?.({ endpoint: ep.name, status: s.status, position: s.position }); }
    if (s.status === 'failed' || s.status === 'error') throw new Error(ep.name + ' shot ' + id + ' failed: ' + String(s.error ?? '').slice(0, 600));
    if (s.status === 'done') {
      const v = await fetch(ep.url + '/v1/shots/' + id + '.mp4', { headers: auth(), signal: AbortSignal.timeout(300_000) });
      if (!v.ok) throw new Error(ep.name + ' GET mp4 ' + v.status);
      mkdirSync(dirname(outFile), { recursive: true });
      await Bun.write(outFile, v);
      for (const w of [...warn, ...((s.warnings ?? []) as string[])]) req.onStatus?.({ endpoint: ep.name, status: 'warning: ' + w });
      return { id, seconds: Number(s.seconds ?? 0), detail: s };
    }
  }
}

export async function renderShot(req: ShotRequest): Promise<ShotResult> {
  const mode: Mode = req.mode ?? (req.control_video || req.depth_video ? 'control' : req.image ? 'i2v' : 't2v');
  // LTX-2.5 is asked for by name (--engine ltx25, or --ltx 2.5); every other call stays on what it used before
  const want25 = String(req.ltx ?? (req.params as any)?.ltx ?? '') === '2.5';
  const engine: Engine | undefined = req.engine ?? (want25 ? 'ltx25' : mode === 'i2v' || mode === 'ingredients' ? undefined : 'ltx');
  // night line, coordinator 4 Dec 07:55 UTC (GPU money ends about 09:00-09:30): GL_LTX_OFF=1 (old-list films: repairs and returned films) = no generated shot at all,
  // said at once; GL_LTX_PRIORITY=high (finland list) = this film's shots go to the head of the queue. Both come from the night driver's environment per film.
  if (process.env.GL_LTX_OFF === '1') throw new Error('No generated shot for this film now (GPU budget): do not ask again. Keep the takes that are in shots/ and build this slot from their own product photos (camera move, parallax, type in the edit).');
  if (!req.priority && process.env.GL_LTX_PRIORITY === 'high') req.priority = 'high';
  const high = (req.priority ?? (req.params as any)?.priority) === 'high';
  if (!req.prompt) throw new Error('prompt required');
  if (mode === 'control' && !req.control_video && !req.depth_video) throw new Error('control mode needs control_video and/or depth_video');
  if ((mode === 'i2v' || mode === 'ingredients') && !req.image) throw new Error(mode + ' mode needs image');
  const outFile = resolve(req.out ?? join(RUNS, 'gpu/shots', Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) + '.mp4'));
  const tries = (req.retries ?? 2) + 1;
  const seed = Number.isFinite(req.seed as number) ? Number(req.seed) : randomSeed();
  const avoid = new Set<string>();
  let lastErr: unknown;
  for (let attempt = 1; attempt <= tries; attempt++) {
    let ep: Endpoint;
    try { ep = await choose(engine, mode, avoid, req.lora, req.ltx ?? (req.params as any)?.ltx, high); } catch (e) { lastErr = e; await sleep(3000 * attempt); continue; }
    // The night line never waits long for a generated shot (coordinator 4 Dec 06:19 UTC: the queue stood at 343 shots, 41 minutes). On a film worker
    // (GL_WORKER=1), or wherever GL_SHOT_MAX_WAIT_S is set, a shot is not sent when the least loaded machine's queue is longer than that many seconds
    // (default 480 there; 0 = off): the caller gets the reason at once and builds the slot from the business's own photos. The servers have no cancel,
    // so asking and then giving up would only lengthen the queue for everyone. --priority high is not held back.
    if (MAX_WAIT_S > 0 && !high && ep.engine === 'ltx25') {
      const h = await health(ep); const per = /B200/i.test(String(h.raw?.gpu ?? (ep as any).gpu ?? '')) ? 65 : 100; const est = h.ok ? h.load * per : 0;
      if (est > MAX_WAIT_S) throw new Error('LTX queue too long: ' + h.load + ' shots ahead on the least loaded machine (' + ep.name + '), about ' + Math.round(est / 60) + ' min, over the ' + Math.round(MAX_WAIT_S / 60) + ' min limit. No generated take for this slot now: do not wait or ask again, build it from their own product photos (camera move, parallax, type in the edit).');
    }
    try {
      const warn: string[] = [];
      const { id, seconds, detail } = await once(ep, req, mode, outFile, seed, warn);
      const warnings = [...warn, ...(((detail as any)?.warnings ?? []) as string[])];
      const product = (detail as any)?.product as ProductCheck | undefined;
      const usedSeed = Number((detail as any)?.seed ?? seed);   // the server reports the seed of the take it kept (it may re-roll)
      const usd = +(seconds / 3600 * price(machineOf(ep), ep)).toFixed(5);
      mkdirSync(dirname(USAGE), { recursive: true });
      appendFileSync(USAGE, JSON.stringify({ at: new Date().toISOString(), slug: req.slug, shot: req.shot ?? basename(outFile), engine: ep.engine, mode, gpu: machineOf(ep), gpu_seconds: seconds, usd, seed: usedSeed, upscale: req.upscale || undefined, lora: req.lora, attempts: attempt, model: (detail as any)?.model, product_held: product?.held, warnings: warnings.length || undefined }) + '\n');
      return { file: outFile, seconds, gpu: machineOf(ep), endpoint: ep.url, model: (detail as any)?.model ?? ep.model, engine: ep.engine, id, usd, attempts: attempt, seed: usedSeed, mode, product, warnings: warnings.length ? warnings : undefined, detail };
    } catch (e) {
      if ((e as any)?.giveUp) throw e;
      lastErr = e; avoid.add(ep.name);
      req.onStatus?.({ endpoint: ep.name, status: 'retry: ' + String((e as Error).message).slice(0, 200) });
      await sleep(1000 * attempt);
    } finally {
      inflight.set(ep.name, Math.max(0, (inflight.get(ep.name) ?? 1) - 1));
    }
  }
  throw new Error('renderShot failed after ' + tries + ' attempts: ' + String((lastErr as Error)?.message ?? lastErr));
}

/** Render many shots at once; each call balances by itself, so N shots spread over all GPUs. */
export const renderShots = (reqs: ShotRequest[]) => Promise.allSettled(reqs.map(renderShot));

if (import.meta.main) {
  const a = process.argv.slice(2);
  const get = (k: string) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
  if (a.includes('--health') || a[0] === 'health') {
    for (const e of endpoints()) { const h = await health(e); console.log(e.name.padEnd(14), e.engine.padEnd(4), e.modes.join(',').padEnd(16), h.ok ? 'ok   load ' + h.load : 'DOWN', h.raw?.model ?? '', h.raw?.loras?.length ? 'loras: ' + h.raw.loras.join(',') : ''); }
    process.exit(0);
  }
  if (!get('prompt')) {
    console.error('usage: bun factory/shots.ts --engine ltx|wan|ltx25 --mode control|i2v|t2v|ingredients [--control blockout.mp4] [--depth depth.mp4] [--image photo.jpg] --prompt "..." --out Y.mp4\n       [--seconds 4] [--aspect 9:16|16:9] [--seed N (default random)] [--lora name[:w]] [--upscale 1080p|4k] [--params \'{"control_strength":0.9}\'] [--slug S --shot ID]\n       [--priority high (a live order: head of the queue)] [--ltx 2.3|2.5] [--meta blockout/meta.json] [--product-box x0,y0,x1,y1]   control + --image: where the real product goes (default: meta.json next to the control video)\n       last stdout line = JSON {file, seconds, gpu, seed, usd, product?: {held, score, rolls}, warnings?}\n       bun factory/shots.ts --health');
    process.exit(2);
  }
  const t0 = Date.now();
  const r = await renderShot({
    engine: get('engine') as Engine | undefined, mode: get('mode') as Mode | undefined, image: get('image'),
    control_video: get('control'), depth_video: get('depth'), prompt: get('prompt')!, seconds: get('seconds') ? Number(get('seconds')) : undefined,
    aspect: get('aspect') as ShotRequest['aspect'], lora: get('lora'), seed: get('seed') ? Number(get('seed')) : undefined,
    upscale: (get('upscale') as ShotRequest['upscale']) ?? false, out: get('out'), slug: get('slug'), shot: get('shot'),
    params: get('params') ? JSON.parse(get('params')!) : undefined, meta: get('meta'), ltx: get('ltx'), priority: get('priority') === 'high' ? 'high' : undefined, retries: get('retries') ? Number(get('retries')) : undefined,
    product_box: get('product-box') ? get('product-box')!.split(',').map(Number) : undefined,
    onStatus: (s) => console.error('[' + s.endpoint + '] ' + s.status + (s.position ? ' (position ' + s.position + ')' : '')),
  });
  // last stdout line = JSON; gpu_seconds and machine (machines.json name) are what the pipeline reads for cost per ad
  console.log(JSON.stringify({ ...r, detail: undefined, gpu_seconds: r.seconds, machine: r.gpu, wall_s: +((Date.now() - t0) / 1000).toFixed(1) }));
}
