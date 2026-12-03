// wan-train lane: the Wan 2.2 fine-tune loop, run from the box, heavy work on machine B (arctic-train, A100 80 GB).
//   bun gpu/train-wan/wan.ts status
//   hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway bun gpu/train-wan/wan.ts judge --split cand|eval_v0|eval_v1
//   bun gpu/train-wan/wan.ts select [--scores FILE] [--floor 6] [--fidelity-floor 6] [--max 24] [--per-photo 4]
//   bun gpu/train-wan/wan.ts train [--steps 400] [--rank 32] [--lr 1e-4]
//   bun gpu/train-wan/wan.ts select --score events [--events FILE|URL]   (real events: Wan shots of ads watched through or paid, synced to B)
//   bun gpu/train-wan/wan.ts eval [--ckpt FILE] [--split eval_v1_s100]   (held-out photos, fixed seeds, base + LoRA; one split per checkpoint)
//   bun gpu/train-wan/wan.ts grid [--split eval_v1]      (hero 1920x1080, compare, pairs, loss curve, pixel metrics)
//   bun gpu/train-wan/wan.ts publish [--ckpt FILE]        (to arctic-video:/workspace/loras/gl-wan-v1_{high,low}.safetensors)
//   bun gpu/train-wan/wan.ts summary                      (RUNS/learn/wan-round1/summary.json)
// Round 1 uses a stand-in score (Claude vision judge, the same rubric and code as the ltx-train lane: learn/judge.ts).
// Swapping it for real sales is one flag: select --score events (clips of ads watched through or paid for, read from GLEvents, synced to B).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, appendFileSync } from 'node:fs';

export const RUNS = process.env.GL_RUNS ?? '/bulk3/runs/arctichack';
export const ROUND = process.env.GL_WAN_ROUND ?? 'wan-round1';
export const OUT = `${RUNS}/learn/${ROUND}`;
export const NAME = process.env.GL_WAN_LORA ?? 'gl-wan-v1';
const KEY = `${process.env.HOME}/.ssh/verda_render_20260922`;
const machines = () => JSON.parse(readFileSync(`${RUNS}/gpu/machines.json`, 'utf8')) as { name: string; ip: string; usd_per_h: number }[];
const M = (n: string) => machines().find((m) => m.name === n)!;
export const B = () => M('arctic-train');
export const A = () => M('arctic-video');
const SSHO = ['-i', KEY, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15'];

export async function sh(cmd: string[]): Promise<string> {
  const p = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe' });
  const [o, e, c] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (c !== 0) throw new Error(`${cmd.slice(0, 3).join(' ')} exit ${c}: ${e.slice(-600)}`);
  return o;
}
export const ssh = (ip: string, cmd: string) => sh(['ssh', ...SSHO, `root@${ip}`, `export PATH=$HOME/.local/bin:$PATH; ${cmd}`]);
export const rsync = (from: string, to: string) => sh(['rsync', '-a', '-e', `ssh ${SSHO.join(' ')}`, from, to]);
const arg = (n: string, d?: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : d; };
const readJsonl = (p: string): any[] => (existsSync(p) ? readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const writeJson = (p: string, v: unknown) => writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
const jobs = () => new Map(readJsonl(`${OUT}/jobs.jsonl`).map((j) => [j.id, j]));
const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);

// ---- judge: frames are cut on B (frames.py), then learn/judge.ts (ltx-train lane) scores them blind
async function judge(split: string) {
  const { judgeClip, JUDGE_VERSION } = await import('../../learn/judge.ts');
  const srcs = split === 'cand' ? ['cand', 'cand_biz'] : [split]; // B dirs: cand (Wikimedia stand-ins), cand_biz (hunter photos), eval_v0, eval_v1
  for (const src of srcs) console.log(await ssh(B().ip, `[ -d /workspace/gl/${src} ] && python3 /workspace/gl/frames.py /workspace/gl/jobs.jsonl /workspace/gl/${src} /workspace/gl/judge/${split} || echo no ${src}`));
  mkdirSync(`${OUT}/${split}`, { recursive: true });
  await rsync(`root@${B().ip}:/workspace/gl/judge/${split}/`, `${OUT}/${split}/`);
  const out = (arg('out') && (arg('out')!.startsWith('/') ? arg('out') : `${OUT}/${arg('out')}`)) ?? (split === 'cand' ? `${OUT}/scores.jsonl` : `${OUT}/eval_scores.jsonl`);   // --out eval_scores_repeat.jsonl: judge the same clips again to measure judge noise
  const model = split === 'cand' ? 'v0' : split.replace('eval_', '');
  // which checkpoint made these clips (eval_gen.sh writes CKPT); rows are keyed by it, so a re-run with another checkpoint is judged again
  const ckpt = split.startsWith('eval_v1') ? (await ssh(B().ip, `cat /workspace/gl/${split}/CKPT 2>/dev/null || true`)).trim() || null : null;
  const have = new Set(readJsonl(out).map((s) => `${s.model ?? ''}/${s.id}/${s.ckpt ?? ''}`));
  const J = jobs();
  const todo = readdirSync(`${OUT}/${split}`).filter((f) => f.endsWith('.mp4')).map((f) => f.slice(0, -4)).filter((id) => !have.has(`${split === 'cand' ? '' : model}/${id}/${ckpt ?? ''}`));
  let k = 0, n = 0;
  await Promise.all(Array.from({ length: Math.min(8, todo.length) }, async () => {
    while (k < todo.length) {
      const id = todo[k++], j: any = J.get(id) ?? {};
      try {
        const s = await judgeClip(`${OUT}/${split}/${id}.mp4`, `${OUT}/${split}/_frames/${id}_ref.jpg`, `${OUT}/${split}/_frames`);
        const row = { id, clip: `${OUT}/${split}/${id}.mp4`, ...s, ...(split === 'cand' ? {} : { model, ckpt }), photo: j.photo, motion_type: j.motion, seed: j.seed, prompt: j.prompt, judge_version: JUDGE_VERSION, engine: 'wan2.2-i2v-a14b+lightx2v-4step' };
        appendFileSync(out, JSON.stringify(row) + '\n'); n++;
      } catch (e) { console.error('judge failed', id, String(e).slice(0, 200)); }
    }
  }));
  const all = readJsonl(out).filter((s) => split === 'cand' || (s.model === model && (s.ckpt ?? null) === ckpt));
  console.log(JSON.stringify({ split, judged_now: n, total: all.length, mean_total: mean(all.map((s) => s.total)), mean_fidelity: mean(all.map((s) => s.fidelity)), mean_motion: mean(all.map((s) => s.motion)), mean_ad: mean(all.map((s) => s.ad)) }));
}

// ---- select: top clips by score with a floor -> training set on B (video + caption)
// THE ONE LINE: --scores defaults to the judge's file today; point it at an events-derived file to train on what sells.
export function pick(scores: any[], o: { floor: number; fidFloor: number; max: number; perPhoto: number; minN: number }) {
  const ranked = [...scores].sort((a, b) => b.total - a.total || b.fidelity - a.fidelity);
  const per = new Map<string, number>(), chosen: any[] = [];
  for (const s of ranked) {
    if (chosen.length >= o.max) break;
    if (s.total < o.floor || (s.fidelity ?? 10) < o.fidFloor) continue;
    if ((per.get(s.photo) ?? 0) >= o.perPhoto) continue;
    per.set(s.photo, (per.get(s.photo) ?? 0) + 1); chosen.push(s);
  }
  return { chosen, passed_floor: ranked.filter((s) => s.total >= o.floor && (s.fidelity ?? 10) >= o.fidFloor).length };
}
// Real events: Wan-made shots of ads that real viewers watched through or paid for (GLEvents from the web API or a JSONL file).
// Same weighting as learn/select.ts: a paid ad's clips count 3x. Returns rows in the judge's shape, with the box path in clip.
export async function eventPicks(): Promise<any[]> {
  const L: any = await import('../../learn/select.ts');
  const events = await L.loadEvents(arg('events'));
  const out: any[] = [];
  for (const a of L.adOutcomes(events, process.argv.includes('--include-test'))) {
    if (a.paid === 0 && a.watched === 0) continue;
    const dir = `${RUNS}/biz/${a.slug}`; if (!existsSync(`${dir}/storyboard.json`)) continue;
    const sb = JSON.parse(readFileSync(`${dir}/storyboard.json`, 'utf8'));
    for (const s of sb.shots ?? []) {
      if (s.engine !== 'wan' || !s.prompt) continue;   // only Wan-made footage trains the Wan LoRA
      const clip = s.file && existsSync(s.file) ? s.file : `${dir}/shots/${s.id}.mp4`; if (!existsSync(clip)) continue;
      out.push({ id: `${a.slug}_${s.id}`, clip, prompt: s.prompt, photo: a.slug, total: a.paid > 0 ? 10 : 7, fidelity: 10, weight: a.paid > 0 ? 3 : 1, reason: a.paid > 0 ? `paid (${a.paid}), watched through by ${a.watched}` : `watched through by ${a.watched} of ${a.opened}` });
    }
  }
  console.error(`events: ${events.length} read, ${out.length} Wan clips from ads watched through or paid`);
  return out;
}
async function select() {
  const byEvents = arg('score') === 'events';
  if (byEvents && ROUND === 'wan-round1') throw new Error('events mode starts a new round: GL_WAN_ROUND=wan-round2 GL_WAN_LORA=gl-wan-v2 bun gpu/train-wan/wan.ts select --score events');
  const scoresFile = byEvents ? `events:${arg('events') ?? 'GET <web_url>/api/events'}` : arg('scores', `${OUT}/scores.jsonl`)!;
  const o = { floor: Number(arg('floor', '6')), fidFloor: Number(arg('fidelity-floor', '6')), max: Number(arg('max', '24')), perPhoto: Number(arg('per-photo', '4')), minN: 8 };
  const scores = byEvents ? await eventPicks() : readJsonl(scoresFile);
  // Same rule as the LTX fine-tune when learn/select.ts is there (floors fidelity 6, motion 5, ad 4, total 6; top 45%, <= 28, <= 3 per photo)
  let chosen: any[], passed_floor: number, rule: any = o;
  try {
    if (byEvents) throw new Error('events mode: every clip of an ad watched through or paid for is taken');
    if (arg('rule') === 'own') throw new Error('--rule own');
    const L: any = await import('../../learn/select.ts');
    const r = L.selectByJudge(scores, { top: Number(arg('top', '0.45')), max: Number(arg('max', '28')), perPhoto: Number(arg('per-photo', '3')) });
    const byId = new Map(scores.map((s) => [s.id, s]));
    chosen = r.picks.map((p: any) => byId.get(p.id)); passed_floor = r.passed; rule = { shared: 'learn/select.ts selectByJudge', floor: L.FLOOR, top: Number(arg('top', '0.45')), max: Number(arg('max', '28')), perPhoto: Number(arg('per-photo', '3')) };
  } catch (e) {
    console.error('learn/select.ts not usable, own rule:', String(e).slice(0, 120));
    if (byEvents) { chosen = scores; passed_floor = scores.length; rule = { events: true, weight: 'paid 3x, watched through 1x' }; }
    else { ({ chosen, passed_floor } = pick(scores, o)); rule = { own: true, ...o, why: arg('why') }; }
  }
  const J = jobs();
  const sel = { round: ROUND, score_source: byEvents ? 'events (real opens, watch-throughs and payments)' : 'judge-standin (Claude vision, not sales)', scores_file: scoresFile, rule, candidates: scores.length, passed_floor, selected: chosen.map((s) => ({ id: s.id, photo: s.photo, total: s.total, fidelity: s.fidelity, motion: s.motion, ad: s.ad, reason: s.reason })), mean_total_all: mean(scores.map((s) => s.total)), mean_total_selected: mean(chosen.map((s) => s.total)), at: new Date().toISOString() };
  writeJson(`${OUT}/selected.json`, sel);
  const ds = `/workspace/gl/ds/${ROUND}`;
  // clips of this round's candidate pool are already on B; any other clip (a sold ad's shot) is copied to B and resampled to 16 fps
  const inbox = `/workspace/gl/ds_in/${ROUND}`;
  const foreign = chosen.filter((s) => !existsSync(`${OUT}/cand/${s.id}.mp4`));
  if (foreign.length) {
    await ssh(B().ip, `mkdir -p ${inbox}`);
    for (const s of foreign) await sh(['scp', ...SSHO, s.clip, `root@${B().ip}:${inbox}/${s.id}.src.mp4`]);
  }
  const lines = chosen.flatMap((s) => {
    const cap = (J.get(s.id)?.prompt ?? s.prompt ?? '').replace(/'/g, '');
    const src = existsSync(`${OUT}/cand/${s.id}.mp4`) ? `ln -f /workspace/gl/judge/cand/${s.id}.mp4 ${ds}/${s.id}.mp4` : `ffmpeg -v error -y -i ${inbox}/${s.id}.src.mp4 -vf fps=16 -an -c:v libx264 -crf 16 ${ds}/${s.id}.mp4`;
    const reps = Array.from({ length: Math.max(0, (s.weight ?? 1) - 1) }, (_, k) => `ln -f ${ds}/${s.id}.mp4 ${ds}/${s.id}_r${k + 2}.mp4 && cp ${ds}/${s.id}.txt ${ds}/${s.id}_r${k + 2}.txt`);
    return [`${src} && printf '%s' '${cap}' > ${ds}/${s.id}.txt`, ...reps];
  });
  if (!lines.length) throw new Error('nothing selected: no training set written');
  await ssh(B().ip, `rm -rf ${ds} && mkdir -p ${ds} && ${lines.join(' && ')} && ls ${ds} | wc -l`);
  console.log(JSON.stringify({ selected: chosen.length, passed_floor, of: scores.length, mean_all: sel.mean_total_all, mean_selected: sel.mean_total_selected, dataset: `B:${ds}` }));
}

async function train() {
  const steps = arg('steps', '400'), rank = arg('rank', '32'), lr = arg('lr', '1e-4');
  await ssh(B().ip, `tmux kill-session -t train 2>/dev/null; tmux new -d -s train "bash -c '/workspace/gl/train.sh ${NAME} /workspace/gl/ds/${ROUND} ${steps} ${rank} ${lr} 2>&1 | tee /workspace/logs/train_${NAME}.log'"`);
  writeJson(`${OUT}/train_started.json`, { name: NAME, steps: Number(steps), rank: Number(rank), lr, started_at: new Date().toISOString(), machine: 'arctic-train A100 80GB' });
  console.log('training started in tmux train on B; log /workspace/logs/train_' + NAME + '.log');
}

async function latestCkpt(): Promise<string> {
  const ls = await ssh(B().ip, `ls -t /workspace/gl/train/${NAME}/out/*.safetensors 2>/dev/null | head -1`);
  return ls.trim();
}
async function evalv1() {
  const ck = arg('ckpt') ?? (await latestCkpt());
  if (!ck) throw new Error('no checkpoint yet');
  const mult = arg('mult', '1.0'), split = arg('split', 'eval_v1')!;
  await ssh(B().ip, `tmux kill-session -t eval 2>/dev/null; tmux new -d -s eval "bash -c '/workspace/gl/eval_gen.sh ${ck} ${mult} ${split} 2>&1 | tee /workspace/logs/eval_${split}.log'"`);
  console.log('eval (v0 if missing, then', split, ') started with', ck, 'x', mult, '; tmux eval on B, log /workspace/logs/eval_' + split + '.log');
}

async function grid() {
  const split = arg('split', 'eval_v1')!, m1 = split.replace('eval_', '');
  const ev = readJsonl(`${OUT}/eval_scores.jsonl`), map: Record<string, any> = {};
  for (const s of ev) if (s.model === 'v0' || s.model === m1) (map[s.id] ??= {})[s.model === 'v0' ? 'v0' : 'v1'] = s.total;
  writeFileSync('/tmp/gw_scores_map.json', JSON.stringify(map));
  await sh(['scp', ...SSHO, '/tmp/gw_scores_map.json', `root@${B().ip}:/workspace/gl/eval_scores_map.json`]);
  console.log(await ssh(B().ip, `V1=${split} NAME=${NAME} python3 /workspace/gl/grid.py`));
  await rsync(`root@${B().ip}:/workspace/gl/out_r1/`, `${OUT}/`);
  console.log(readdirSync(OUT).filter((f) => /grid|hero|compare|loss|metrics/.test(f)).join('\n'));
}

async function publish() {
  const ck = arg('ckpt') ?? (await latestCkpt());
  const local = `${OUT}/lora/${NAME}.safetensors`;
  mkdirSync(`${OUT}/lora`, { recursive: true });
  await sh(['scp', ...SSHO, `root@${B().ip}:${ck}`, local]);
  await ssh(A().ip, 'mkdir -p /workspace/loras');
  for (const s of ['high', 'low']) await sh(['scp', ...SSHO, local, `root@${A().ip}:/workspace/loras/${NAME}_${s}.safetensors`]);
  const meta = { name: NAME, files: [`${NAME}_high.safetensors`, `${NAME}_low.safetensors`], note: 'one LoRA trained across both Wan 2.2 experts (timestep boundary 900); the same file serves the high- and low-noise DiT', from: ck, published_at: new Date().toISOString(), machine: 'arctic-video', score_source: 'judge-standin',
    serving_default: false, gate: 'evaluated at 480p on B only; not a serving default. No lane passes lora:"gl-wan-v1" in production ads until wan-serve has run its 720p v0/v1 grid on director-style prompts and it holds.' };
  writeJson(`${OUT}/published.json`, meta);
  console.log(JSON.stringify(meta));
}

async function status() {
  console.log(await ssh(B().ip, `tmux ls 2>&1; nvidia-smi --query-gpu=memory.used,utilization.gpu --format=csv,noheader; for d in cand cand_biz eval_v0 eval_v1; do echo "$d: $(ls /workspace/gl/$d 2>/dev/null | grep -c mp4)"; done; tail -c 300 /workspace/logs/train_${NAME}.log 2>/dev/null | tr '\\r' '\\n' | tail -2`));
}

// summary.json in the ltx lane's shape (learn/report.ts merges it into RUNS/learn/summary.json as one entry of models[])
const r2 = (x: number) => Math.round(x * 100) / 100;
function paired(ev: any[], m1: string, ck: string | null) {
  const v0 = new Map(ev.filter((s) => s.model === 'v0').map((s) => [s.id, s]));
  const v1 = ev.filter((s) => s.model === m1 && (ck === undefined || (s.ckpt ?? null) === ck));
  const rows = v1.filter((s) => v0.has(s.id)).map((s) => ({ id: s.id, before: v0.get(s.id).total, after: s.total, delta: r2(s.total - v0.get(s.id).total) }));
  const d = rows.map((r) => r.delta), md = d.length ? d.reduce((a, b) => a + b, 0) / d.length : null;
  const se = d.length > 1 ? r2(Math.sqrt(d.reduce((a, b) => a + (b - md!) ** 2, 0) / (d.length - 1) / d.length)) : null;
  const verdict = md === null ? 'not evaluated' : md > 2 * (se ?? 0.5) ? 'better than' : md < -2 * (se ?? 0.5) ? 'worse than' : 'not distinguishable from';
  const dim = (xs: any[], k: string) => mean(xs.map((s) => s[k]));
  const ids = new Set(rows.map((r) => r.id)), b = [...v0.values()].filter((s) => ids.has(s.id)), a = v1.filter((s) => ids.has(s.id));
  return { n: rows.length, before: { n: b.length, fidelity: dim(b, 'fidelity'), motion: dim(b, 'motion'), ad: dim(b, 'ad'), total: dim(b, 'total') }, after: { n: a.length, fidelity: dim(a, 'fidelity'), motion: dim(a, 'motion'), ad: dim(a, 'ad'), total: dim(a, 'total') },
    better: d.filter((x) => x > 0).length, worse: d.filter((x) => x < 0).length, same: d.filter((x) => x === 0).length, mean_delta: md === null ? null : r2(md), se, verdict: md === null ? 'not evaluated yet' : `v1 is ${verdict} v0 (|delta| < 2 SE is noise)`, rows };
}
async function summary() {
  const rd = (f: string) => (existsSync(`${OUT}/${f}`) ? JSON.parse(readFileSync(`${OUT}/${f}`, 'utf8')) : null);
  const sel = rd('selected.json'), t = rd('train_times.json'), pub = rd('published.json'), loss = rd('loss.json'), met = rd('metrics.json');
  const ev = readJsonl(`${OUT}/eval_scores.jsonl`), cand = readJsonl(`${OUT}/scores.jsonl`);
  const v1rows = ev.filter((s) => s.model === 'v1'); const lastCk = v1rows.length ? v1rows[v1rows.length - 1].ckpt ?? null : null;
  const P = paired(ev, 'v1', lastCk);
  const g = { ...(rd('gen_times.json') ?? {}), ...(rd('gen_times_biz.json') ?? {}), ...(rd('eval_times.json') ?? {}) };
  const mB = B(), usdH = mB.usd_per_h;
  const candS = (g.candidates_s ?? 0) + (g.cand_biz_s ?? 0), evalS = (g.eval_v0_s ?? 0) + (g.eval_v1_s ?? 0), trainS = t ? t.cache_s + t.train_s : 0;
  const gpuS = candS + evalS + trainS;
  const rentalH = ((Date.now() - Date.parse((machines() as any[]).find((m) => m.name === 'arctic-train')?.started_at ?? new Date().toISOString())) / 3.6e6);
  const pm = (m: string) => { const r = met?.[m]; if (!r) return null; const v = Object.values(r) as any[]; return { n: v.length, motion_amount: mean(v.map((x) => x.motion_amount)), exposure_swing: mean(v.map((x) => x.exposure_swing)) }; };
  // paired pixel deltas (v1 - v0 on the same input), with a standard error
  const pp = (k: string) => { if (!met?.v0 || !met?.v1) return null; const d = Object.keys(met.v1).filter((id) => met.v0[id]).map((id) => met.v1[id][k] - met.v0[id][k]); if (d.length < 2) return null;
    const m = d.reduce((a, b) => a + b, 0) / d.length, se = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / (d.length - 1) / d.length);
    return { mean_delta: r2(m), se: r2(se), up: d.filter((x) => x > 0).length, down: d.filter((x) => x < 0).length, n: d.length, verdict: m > 2 * se ? 'v1 higher' : m < -2 * se ? 'v1 lower' : 'not distinguishable' }; };
  const exists = (f: string) => (existsSync(`${OUT}/${f}`) ? `${OUT}/${f}` : null);
  const round = {
    round: ROUND.replace(/^wan-/, ''), dir: OUT,
    score_source: 'judge-standin', score_note: 'Claude vision judge (learn/judge.ts, same rubric and model as the LTX fine-tune, blind) on 6 frames + the source photo. Not sales: no ad has been sold yet.',
    selection_rule: sel?.rule?.own ? 'relaxed' : 'shared', selection_detail: sel?.rule ?? null,
    selection_note: sel?.rule?.own ? 'Not the LTX recipe: the shared floor (fidelity 6, motion 5, ad 4, total 6) passed 6 of 108 Wan clips, so Wan used fidelity >= 5 and total >= 5, no motion floor, <= 3 clips per photo.' : undefined,
    dataset_size: sel?.selected?.length ?? null, dataset_judge_mean: sel?.mean_total_selected ?? null, candidates: cand.length, candidates_judge_mean: mean(cand.map((s) => s.total)),
    steps: t?.steps ?? null, rank: t?.rank ?? null, learning_rate: t?.lr ?? null, resolution: '368x640, 49 frames (3 s at 16 fps)', experts: 'one LoRA across both Wan 2.2 experts (timestep boundary 900)',
    minutes: t ? r2(trainS / 60) : null, train_cost_usd: t ? r2((trainS / 3600) * usdH) : null,
    cost_usd: r2((gpuS / 3600) * usdH), cost_basis: `GPU compute seconds (candidates ${Math.round(candS)} s + latent/text cache and training ${Math.round(trainS)} s + eval generation ${Math.round(evalS)} s) x USD ${usdH}/h. Setup, downloads and idle time are not in it; see rental_usd.`,
    rental_usd: r2(rentalH * usdH), rental_note: `wall-clock rental of arctic-train since it was started (${r2(rentalH)} h x USD ${usdH}/h), whatever it was doing`,
    machine: mB.name, gpu: (mB as any).gpu ?? 'A100 80GB',
    judge_before: P.n ? P.before.total : null, judge_after: P.n ? P.after.total : null,
    judge_detail: { before: P.before, after: P.after, better: P.better, worse: P.worse, same: P.same, mean_delta: P.mean_delta, se: P.se, verdict: P.verdict, ckpt: lastCk },
    n_eval: P.n, eval_rows: P.rows,
    pixel_metrics: { v0: pm('v0'), v1: pm('v1'), exposure_swing_paired: pp('exposure_swing'), motion_amount_paired: pp('motion_amount'), note: 'ffmpeg, no judge: motion_amount = mean luma change between frames; exposure_swing = max-min of per-frame mean luma (a light sweep or flash raises it)' },
    hero_video: exists('hero_v0_v1.mp4'), comparison_video: exists('compare_v0_v1.mp4'), grid_video: exists('grid_v0_v1.mp4'), pairs: readdirSync(OUT).filter((f) => f.startsWith('pair_')).length ? `${OUT}/pair_<id>.mp4` : null,
    loss_curve: exists('loss.png'), loss_json: exists('loss.json'), loss: loss?.summary ?? null,
    serving: pub ? pub.files : [], gate: pub?.gate ?? 'not published yet',
    status: P.n ? 'evaluated' : t ? 'trained' : 'training',
    finding: rd('finding.json') ?? undefined,
  };
  const s = { model: 'wan', base: 'Wan 2.2 I2V-A14B (fp16, + lightx2v 4-step LoRAs at inference)', lora: NAME, trainer: 'musubi-tuner (kohya-ss)', updated_at: new Date().toISOString(), rounds: [round] };
  writeJson(`${OUT}/summary.json`, s);
  console.log(JSON.stringify({ ...s, rounds: [{ ...round, eval_rows: `${P.rows.length} rows` }] }, null, 1));
}


// The round README, written from summary.json and the files (no adjectives the numbers do not carry)
async function readme() {
  const S = JSON.parse(readFileSync(`${OUT}/summary.json`, 'utf8')), r = S.rounds[0], d = r.judge_detail, sel = JSON.parse(readFileSync(`${OUT}/selected.json`, 'utf8'));
  const rep = readJsonl(`${OUT}/eval_scores_repeat.jsonl`), v0 = new Map(readJsonl(`${OUT}/eval_scores.jsonl`).filter((s) => s.model === 'v0').map((s) => [s.id, s.total]));
  const noise = rep.filter((s) => v0.has(s.id)).map((s) => Math.abs(s.total - v0.get(s.id)!));
  const pm = r.pixel_metrics ?? {}, L: string[] = [];
  const sgn = (x: number | null) => (x === null ? '?' : (x > 0 ? '+' : '') + x);
  L.push(`# Wan 2.2 fine-tune, round 1: ${S.lora}`, '', `Written by \`bun gpu/train-wan/wan.ts readme\` at ${new Date().toISOString()} from summary.json. Every number is measured.`, '');
  L.push('**What this is.** A real LoRA fine-tune of Wan 2.2 I2V-A14B (both experts), run today on a rented Verda A100. **What it is not.** It is not trained on sales: no ad has been sold yet. The clips that trained it were picked by a blind Claude vision judge (learn/judge.ts, the same rubric, model and call as the LTX fine-tune: product fidelity, plausible motion, looks like a paid ad, 0 to 10 each). Swapping the judge for real watch-throughs and payments is one flag: \`select --score events\`.', '');
  L.push('## What was done',
    `- ${r.candidates} candidate clips (3 s, 480x832, 16 fps) from 24 photos with base Wan 2.2 + the lightx2v 4-step LoRAs; 12 licensed Wikimedia stand-in photos (photos/SOURCES.json) and 12 real photos from three Helsinki businesses found by the hunter lane (photos_biz/SOURCES.json). Judge mean ${r.candidates_judge_mean} / 10. The usual failure: invented or melting label text, the product changing shape.`,
    `- Selection (${r.selection_rule}): ${r.selection_note ?? ''} ${sel.passed_floor} clips passed, ${r.dataset_size} trained (judge mean ${r.dataset_judge_mean}).`,
    `- Training: musubi-tuner, rank ${r.rank}, lr ${r.learning_rate}, ${r.steps} steps, ${r.resolution}, ${r.experts}. ${r.minutes} min of training (latent and text caches: ${Math.round((JSON.parse(readFileSync(`${OUT}/train_times.json`, 'utf8')).cache_s ?? 0))} s, built before) on ${r.machine} (${r.gpu}), USD ${r.train_cost_usd}.`,
    `- Cost of the whole round: USD ${r.cost_usd} (${r.cost_basis}). Wall-clock rental of the machine so far: USD ${r.rental_usd}.`, '');
  L.push(`## Result on ${r.n_eval} held-out clips (7 photos never used in training: 4 Wikimedia, Kaffa Roastery, Kakkugalleria, MuroLe Ceramics; 3 seeds and prompts each; v0 and v1 with the same seed and prompt; judged blind)`, '',
    '| | fidelity | motion | ad | total |', '|---|---|---|---|---|',
    `| v0 base | ${d.before.fidelity} | ${d.before.motion} | ${d.before.ad} | ${d.before.total} |`, `| v1 ${S.lora} | ${d.after.fidelity} | ${d.after.motion} | ${d.after.ad} | ${d.after.total} |`, '',
    `**${d.verdict}.** Mean paired difference ${sgn(d.mean_delta)} (standard error ${d.se}); v1 better on ${d.better} clips, worse on ${d.worse}, same on ${d.same}.`);
  if (noise.length) L.push(`Judge noise: the same ${noise.length} v0 clips judged a second time differ by ${mean(noise)} points per clip on average. A model difference inside that is not a finding.`);
  if (pm.v0 && pm.v1) L.push(`Pixel metrics (ffmpeg, no judge): motion amount v0 ${pm.v0.motion_amount}, v1 ${pm.v1.motion_amount}; exposure swing (max minus min frame brightness, 0 to 255; light sweeps and flashes raise it) v0 ${pm.v0.exposure_swing}, v1 ${pm.v1.exposure_swing}` + (pm.exposure_swing_paired ? `, paired difference ${sgn(pm.exposure_swing_paired.mean_delta)} (standard error ${pm.exposure_swing_paired.se}, higher on ${pm.exposure_swing_paired.up} of ${pm.exposure_swing_paired.n} inputs): ${pm.exposure_swing_paired.verdict}.` : '.'));
  if (r.loss) L.push(`Loss: mean of the first third of steps ${r.loss.first_third_mean}, last third ${r.loss.last_third_mean} (${sgn(r.loss.change_pct)}%). The per-step loss swings with the noise level drawn at each step (min ${r.loss.min}, max ${r.loss.max}), so only the thirds are worth reading.`);
  if (r.finding) { L.push('', '## What this means', r.finding.text, '', '| training step | judge total | exposure swing |', '|---|---|---|', ...(r.finding.checkpoints ?? []).map((c: any) => `| ${c.step} | ${c.judge_total} | ${c.exposure_swing} |`), '', `Evidence: ${r.finding.evidence_still ?? ''}`, '', `**Recommendation: ${r.finding.recommendation}**`); }
  L.push('', '## Limits, plainly',
    `- ${r.dataset_size} training clips is little for a 14B video model, and they are the base model's own outputs filtered by the judge: this can only move the model toward what the judge likes, it cannot teach it anything a camera would.`,
    '- The training set leans on "light sweep" clips (9 of 15), several with exposure pumping; two pull-back clips are captioned as push-ins; three business clips carry flat letterbox bands from photo preparation; 7 of 15 come from three photos. The eval prompts use the same three motions (push, light, orbit) as the candidates.',
    '- One judge call per clip, 21 clips: differences under two standard errors are noise. The judge was fixed before training and not changed after seeing v1.',
    '- Evaluated at 480p on the training machine with the lightx2v 4-step LoRAs (the serving setup when the round started). Serving now defaults to the full 20-step base model at 720p; gl-wan-v1 was not tested there. It is not a serving default and should not be used (see the recommendation).',
    '- One round. Round 2 needs real events; today the events API holds only test events and no Wan shot is in a watched ad yet.', '',
    '## Files', '- hero_v0_v1.mp4 (1920x1080, 6 held-out inputs at once, fixed pick rule in hero.json), compare_v0_v1.mp4 (1920x1080, all 21 in turn), pair_<id>.mp4, grid_v0_v1.mp4',
    '- loss.png, loss.json, metrics.json, scores.jsonl (candidates), selected.json, eval_scores.jsonl (v0/v1, with checkpoint), summary.json, published.json, lora/gl-wan-v1.safetensors');
  writeFileSync(`${OUT}/README.md`, L.join('\n') + '\n');
  console.log(L.join('\n'));
}

if (import.meta.main) {
  const cmd = process.argv[2];
  const f: Record<string, () => Promise<void>> = { judge: () => judge(arg('split', 'cand')!), select, train, eval: evalv1, grid, publish, status, summary, readme };
  if (!f[cmd]) { console.log('commands: ' + Object.keys(f).join(' ')); process.exit(1); }
  await f[cmd]();
}
