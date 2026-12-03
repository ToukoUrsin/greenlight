// Round step (e): the evidence. Reads the blind judge scores of the held-out evaluation clips for v0 (base model) and each LoRA,
// builds the side-by-side videos, copies the loss curves, adds up time and GPU cost, and writes
//   RUNS/learn/<round>/results.json, RUNS/learn/<round>/compare_v0_v1.mp4, grid_v0_v1.mp4, loss_<run>.png|json
//   RUNS/learn/summary.json (the web Learning view; merges RUNS/learn/wan-round1/summary.json when it exists)
//   bun learn/report.ts --round round1 [--post]
import { existsSync, readFileSync, readdirSync, copyFileSync } from 'node:fs';
import { LEARN, RUNS, arg, flag, machine, readJsonl, sh, writeJson } from './lib.ts';
import type { Score } from './judge.ts';
import { JUDGE_MODEL, JUDGE_VERSION } from './judge.ts';

const round = arg('round', 'round1')!, DIR = `${LEARN}/${round}`;
const FONT = ['/home/ubuntu/.local/share/fonts/inter-tt/InterTT-Regular.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find(existsSync)!;
const r2 = (x: number) => Math.round(x * 100) / 100;
const mean = (xs: number[]) => (xs.length ? r2(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const json = (p: string) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : undefined);
const num = round.replace(/\D/g, '') || '1';
const CMP = `${DIR}/compare_v0_v${num}.mp4`, GRID = `${DIR}/grid_v0_v${num}.mp4`;
const LORA: Record<string, { lora: string; label: string }> = { a: { lora: `gl-ltx-v${num}`, label: `v${num}  LoRA trained on the clips the judge scored highest` }, b: { lora: `gl-ltx-v${num}-control`, label: 'control  same recipe, clips picked at random' } };

let KEEP: Set<string> | null = null;   // once the common inputs are known, every mean is over those inputs only
function stats(v: string) {
  const s = readJsonl<Score>(`${DIR}/eval/scores_${v}.jsonl`).filter((x) => !KEEP || KEEP.has(x.id));
  return { n: s.length, fidelity: mean(s.map((x) => x.fidelity)), motion: mean(s.map((x) => x.motion)), ad: mean(s.map((x) => x.ad)), total: mean(s.map((x) => x.total)), by: new Map(s.map((x) => [x.id, x])) };
}
function versus(a: ReturnType<typeof stats>, b: ReturnType<typeof stats>) {
  let better = 0, worse = 0, same = 0; const rows: any[] = [];
  for (const [id, sb] of b.by) { const sa = a.by.get(id); if (!sa) continue; const d = r2(sb.total - sa.total); d > 0 ? better++ : d < 0 ? worse++ : same++; rows.push({ id, before: sa.total, after: sb.total, delta: d, before_reason: sa.reason, after_reason: sb.reason }); }
  return { better, worse, same, mean_delta: mean(rows.map((r) => r.delta)), rows };
}
const esc = (t: string) => t.replace(/:/g, '\\:').replace(/'/g, '');
async function sideBySide(ids: string[], versions: string[], labelOf: (id: string) => string[], out: string) {
  // sequential: each evaluation input for 3 s, versions next to each other, label bar on top
  const W = 540, H = 960, parts: string[] = ids.map((_, k) => `/tmp/gl-cmp-${round}-${k}.mp4`);
  const one = async (k: number, id: string) => {
    const f = `/tmp/gl-cmp-${round}-${k}.mp4`, labels = labelOf(id);
    const inputs = versions.flatMap((v) => ['-i', `${DIR}/eval/${v}/${id}.mp4`]);
    const chain = versions.map((_, i) => `[${i}:v]scale=${W}:${H},setsar=1,pad=${W}:${H + 56}:0:56:color=0x111111,drawtext=fontfile=${FONT}:text='${esc(labels[i])}':x=16:y=18:fontsize=20:fontcolor=white[v${i}]`).join(';');
    await sh(['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-y', ...inputs, '-filter_complex', `${chain};${versions.map((_, i) => `[v${i}]`).join('')}hstack=inputs=${versions.length}[o]`, '-map', '[o]', '-an', '-r', '24', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-g', '24', '-pix_fmt', 'yuv420p', f]);
  };
  for (let i = 0; i < ids.length; i += 6) await Promise.all(ids.slice(i, i + 6).map((id, j) => one(i + j, id)));   // six encodes at a time, all niced
  const list = `/tmp/gl-cmp-${round}.txt`; await Bun.write(list, parts.map((p) => `file '${p}'`).join('\n'));
  await sh(['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', out]);
}
async function grid(ids: string[], versions: string[], labels: string[], out: string) {
  // eight evaluation inputs at once (spread over the list): one row per version, one column per input
  if (ids.length > 8) ids = Array.from({ length: 8 }, (_, i) => ids[Math.floor((i * ids.length) / 8)]);
  const w = Math.floor(1920 / ids.length / 2) * 2, h = Math.round((w * 16) / 9 / 2) * 2;
  const inputs = versions.flatMap((v) => ids.flatMap((id) => ['-i', `${DIR}/eval/${v}/${id}.mp4`]));
  const n = ids.length; let fc = '';
  versions.forEach((_, r) => { ids.forEach((_, c) => { fc += `[${r * n + c}:v]scale=${w}:${h},setsar=1[c${r}_${c}];`; }); fc += `${ids.map((_, c) => `[c${r}_${c}]`).join('')}hstack=inputs=${n},pad=iw:ih+44:0:44:color=0x111111,drawtext=fontfile=${FONT}:text='${esc(labels[r])}':x=12:y=12:fontsize=20:fontcolor=white[r${r}];`; });
  fc += `${versions.map((_, r) => `[r${r}]`).join('')}vstack=inputs=${versions.length}[o]`;
  await sh(['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-y', ...inputs, '-filter_complex', fc, '-map', '[o]', '-an', '-r', '24', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
}

/** How much a clip moves: mean absolute luma change between consecutive frames (0 to 255, at 180x320). A LoRA that scores well by freezing the picture shows up here. */
async function motionAmount(clip: string): Promise<number | null> {
  const out = await sh(['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-i', clip, '-vf', 'scale=180:320,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-']).catch(() => '');
  const v = [...out.matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1])).slice(1);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
async function motionOf(v: string, ids: string[]) { const xs = (await Promise.all(ids.map((id) => motionAmount(`${DIR}/eval/${v}/${id}.mp4`)))).filter((x): x is number => x !== null); return mean(xs); }
const t = json(`${DIR}/timings.json`) ?? {}, inputs = json(`${DIR}/inputs.json`) ?? {};
let v0 = stats('v0');
const runs = ['a', 'b'].filter((n) => existsSync(`${DIR}/eval/scores_${n}.jsonl`));
const ids = [...v0.by.keys()].filter((id) => runs.every((n) => existsSync(`${DIR}/eval/${n}/${id}.mp4`))).sort();
const planned = v0.by.size; KEEP = new Set(ids); v0 = stats('v0');   // a version with fewer clips (an interrupted run) shrinks the comparison for all, never just for itself
const clipSecs = (d: string) => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => json(`${d}/${f}`)).filter((j) => j?.seconds) : []);
const cand = clipSecs(`${DIR}/cand`);
const ft = machine('arctic-ft1');
const genGpuS = cand.reduce((a, c) => a + c.seconds, 0);
const scores = readJsonl<Score>(`${DIR}/scores.jsonl`);
const selA = json(`${DIR}/selection_a.json`);
const SOURCE = selA?.score === 'events' ? (selA.include_test ? 'test-events-dry-run' : 'events') : selA?.score === 'brain' ? 'critic-standin' : 'judge-standin';
const NOTE1 = 'Round 1 is a real fine-tune on a stand-in score: a blind Claude vision judge, not sales. No ad has been sold yet. learn/select.ts --score events swaps in real opens, watch-throughs and payments.';
const results: any = {
  round, updated_at: new Date().toISOString(),
  score_source: SOURCE,
  note: SOURCE === 'test-events-dry-run' ? `${round}: DRY RUN of the real-events path on our own test events. Not customer behaviour.` : SOURCE === 'critic-standin' ? `${round}: trained on LTX shots from critiqued ads that no critic must-fix points at (the brain lane's list). A stand-in, not sales.` : SOURCE === 'events' ? `${round}: trained on clips from ads that real owners watched through or paid for.` : round === 'round1' ? NOTE1
    : `${round} ${t.eval_interrupted ? 'ran as one command (learn/round.ts all) from the candidates to the end of training and was cut in the evaluation step' : 'is the whole loop run as one command (learn/round.ts all)'}${inputs.source ? `, candidates from ${inputs.source}` : ''}${inputs.eval_from ? `, measured on the same held-out inputs and seeds as ${inputs.eval_from}` : ''}. The score is still the stand-in: a blind Claude vision judge, not sales.`,
  eval_from: inputs.eval_from, candidate_source: inputs.source,
  judge: { model: JUDGE_MODEL, version: JUDGE_VERSION, blind: true, frames_per_clip: 6 },
  base: { family: 'LTX-2.3', train_checkpoint: 'ltx-2.3-22b-dev', inference_checkpoint: 'ltx-2.3-22b-distilled-1.1', why: 'LTX-2.5 weights are gated and the licence had not been accepted when the round started' },
  candidates: { clips: scores.length, photos: inputs.train_photos?.length, heldout_photos: inputs.heldout_photos, judge_mean: mean(scores.map((s) => s.total)), gpu_seconds: r2(genGpuS), seconds_per_clip: mean(cand.map((c) => c.seconds)), cost_usd: r2((genGpuS * ft.usd_per_h) / 3600), resolution: '704x1280, 73 frames, 24 fps' },
  eval: { n: ids.length, planned, interrupted: t.eval_interrupted, inputs: ids, v0: { ...v0, by: undefined, motion_amount: await motionOf('v0', ids) } },
  runs: {} as Record<string, any>,
};
for (const n of runs) {
  const sel = json(`${DIR}/selection_${n}.json`), st = stats(n), tm = t[`train_${n}`] ?? {}, loss = json(`${DIR}/runs/${n}/out/loss.json`), cfg = json(`${DIR}/runs/${n}/config.json`);
  for (const ext of ['png', 'json']) if (existsSync(`${DIR}/runs/${n}/out/loss.${ext}`)) copyFileSync(`${DIR}/runs/${n}/out/loss.${ext}`, `${DIR}/loss_${n}.${ext}`);
  results.runs[n] = {
    lora: LORA[n].lora, what: sel?.note, dataset_size: sel?.selected, dataset_judge_mean: sel?.judge_mean_selected, machine: tm.machine, gpu: tm.machine ? machine(tm.machine).gpu : undefined,
    steps: loss?.summary?.steps ?? tm.steps, rank: cfg?.training_strategy?.lora?.rank, learning_rate: cfg?.training_strategy?.optimizer?.learning_rate, resolution: cfg?.training_strategy?.data?.resolution_buckets?.[0],
    preprocess_s: r2(tm.preprocess_s ?? 0), train_s: r2(tm.train_s ?? 0), minutes: r2(((tm.preprocess_s ?? 0) + (tm.train_s ?? 0)) / 60), cost_usd: r2(tm.usd ?? 0),
    loss: loss?.summary, loss_png: `${DIR}/loss_${n}.png`, loss_json: `${DIR}/loss_${n}.json`,
    eval: { ...st, by: undefined, motion_amount: await motionOf(n, ids) }, vs_v0: versus(v0, st), serving: Object.entries(t[`publish_${n}`] ?? {}).filter(([k]) => k !== 'lora').map(([k]) => k),
  };
}
// Variants of a trained LoRA on the same benchmark (round.ts eval --tag T --lora-strength S): eval/scores_<run>_<tag>.jsonl
results.variants = {} as Record<string, any>;
for (const f of existsSync(`${DIR}/eval`) ? readdirSync(`${DIR}/eval`).sort() : []) {
  const m = f.match(/^scores_([ab]_[A-Za-z0-9]+)\.jsonl$/); if (!m) continue;
  const st = stats(m[1]), vs = versus(v0, st), tm = t[`eval_${m[1]}`] ?? {};
  results.variants[m[1]] = { what: tm.what ?? m[1], lora_strength: tm.lora_strength, eval: { ...st, by: undefined, motion_amount: await motionOf(m[1], [...st.by.keys()]) }, vs_v0: { better: vs.better, worse: vs.worse, same: vs.same, mean_delta: vs.mean_delta, se: se(vs.rows) } };
}
if (runs.length && ids.length && !flag('no-video')) {
  const sa = stats('a');   // each cell carries its own judge score, so the video cannot be read as better than the numbers
  await sideBySide(ids, ['v0', 'a'], (id) => [`v0  base LTX-2.3   judge ${v0.by.get(id)?.total ?? '?'}`, `v${num}  LoRA, judge-picked clips   judge ${sa.by.get(id)?.total ?? '?'}`], CMP);
  await grid(ids, ['v0', ...runs], ['v0  base LTX-2.3', ...runs.map((n) => LORA[n].label)], GRID);
}
if (existsSync(CMP)) results.comparison_video = CMP;   // --no-video keeps the videos of the last full run
if (existsSync(GRID)) results.grid_video = GRID;
// loss.png / loss.json: run A's curve under the plain name the demo film's recipe looks for (RUNS/learn/*/loss.png)
for (const ext of ['png', 'json']) if (existsSync(`${DIR}/loss_a.${ext}`)) copyFileSync(`${DIR}/loss_a.${ext}`, `${DIR}/loss.${ext}`);
// The earlier round's LoRA on the same benchmark (its clips were judged blind in that round by the same fixed judge).
if (inputs.eval_from && existsSync(`${LEARN}/${inputs.eval_from}/eval/scores_a.jsonl`)) {
  const p = readJsonl<Score>(`${LEARN}/${inputs.eval_from}/eval/scores_a.jsonl`).filter((x) => ids.includes(x.id)), pr = json(`${LEARN}/${inputs.eval_from}/results.json`)?.runs?.a;
  results.previous = { round: inputs.eval_from, lora: pr?.lora, steps: pr?.steps, dataset_size: pr?.dataset_size, eval: { n: p.length, fidelity: mean(p.map((x) => x.fidelity)), motion: mean(p.map((x) => x.motion)), ad: mean(p.map((x) => x.ad)), total: mean(p.map((x) => x.total)) } };
}
// For the demo film: where to cut, and the one line that is true. Each input holds the screen for 73 frames at 24 fps in the compare video.
if (results.runs.a) {
  const rows = [...results.runs.a.vs_v0.rows].sort((x: any, y: any) => y.delta - x.delta), at = (id: string) => r2((ids.indexOf(id) * 73) / 24);
  const pick = (r: any, what: string) => r && ({ at_s: at(r.id), id: r.id, v0: r.before, [`v${num}`]: r.after, what, v0_reason: r.before_reason, [`v${num}_reason`]: r.after_reason });
  const A = results.runs.a, d = A.vs_v0.mean_delta;
  results.demo = {
    line: SOURCE === 'events' ? undefined : `The loop runs end to end. ${round} trained on a stand-in score (a blind judge, not sales): ${A.eval.total} against ${results.eval.v0.total} for the base model on ${results.eval.n} held-out inputs, ${Math.abs(d) < 2 * (se(A.vs_v0.rows) ?? 0.5) ? 'no measurable gain' : d > 0 ? 'a measured gain on the judge' : 'a measured loss on the judge'}. Real opens, watch-throughs and payments are the missing input.`,
    do_not_say: SOURCE === 'events' ? undefined : `v${num} is better, or "trained on what sells"`,
    grid: results.grid_video && { file: results.grid_video, use: 'cut-ready: 3.04 s, 1920 wide, one labelled row per model, eight real inputs, matched seeds', still_at_s: 2 },
    compare: results.comparison_video && { file: results.comparison_video, seconds_per_input: r2(73 / 24), moments: [pick(rows[0], `largest gain for v${num}`), pick(rows[rows.length - 1], `largest loss for v${num}`)].filter(Boolean) },
    loss_png: existsSync(`${DIR}/loss.png`) ? `${DIR}/loss.png` : undefined,
  };
  // one base clip and one LoRA clip on the same photo and seed, rendered through the serving path (round.ts serve): the judged-equal input, i.e. the typical case
  const served = json(`${DIR}/serve/serve.json`);
  if (served?.pairs?.length) {
    results.served = served;
    const p = served.pairs.find((x: any) => /equal/.test(x.why)) ?? served.pairs[0];
    results.demo.pair = { id: p.id, v0: p.v0.file, [`v${num}`]: p.lora.file, machine: p.lora.machine, why: `${p.why}; judge ${p.judge_v0} against ${p.judge_lora} on the benchmark render of this input`, others: served.pairs.filter((x: any) => x !== p).map((x: any) => ({ id: x.id, why: x.why, v0: x.v0.file, [`v${num}`]: x.lora.file })) };
    results.demo.prep = `bun demo/film/prep.ts lora --v0 ${p.v0.file} --v1 ${p.lora.file} --loss ${DIR}/loss.png`;
  }
}

// The honest README of the round, written from the numbers (no adjectives the numbers do not carry).
function se(rows: any[]) { const d = rows.map((r) => r.delta as number); if (d.length < 2) return null; const m = d.reduce((a, b) => a + b, 0) / d.length; return r2(Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / (d.length - 1) / d.length)); }
function verdict(delta: number | null, err: number | null) { if (delta === null) return 'not evaluated'; const e = err ?? 0.5; return delta > 2 * e ? 'better than' : delta < -2 * e ? 'worse than' : 'not distinguishable from'; }
{
  const A = results.runs.a, B = results.runs.b, V = results.eval.v0, L: string[] = [];
  L.push(`# Learning ${round}: LTX-2.3 LoRA on the clips that scored best`, '', `Written by learn/report.ts at ${results.updated_at} from results.json. Every number here is measured.`, '');
  L.push('**What this is.** A real fine-tune of the video model, run today on Verda. **What it is not.** It is not trained on sales: no ad has been sold yet. The score that picked the training clips is a blind Claude vision judge (6 frames per clip, next to the real product photo; product fidelity, plausible motion, looks like a paid ad; 0 to 10 each). The loop is built so that one flag, `--score events`, replaces the judge with real opens, watch-throughs and payments.', '');
  if (round !== 'round1') L.push(`**This round.** ${results.note}`, '');
  if (selA?.include_test) L.push('**DRY RUN.** The training clips were picked by our own test events (sandbox payments and our own clicks), to prove the real-events path runs end to end. It says nothing about customers, is not served and is not in summary.json.', '');
  if (!scores.length) L.push('## What was done', `- No candidates were generated: the training clips are shots of finished ads. ${selA?.note ?? ''}`);
  else L.push('## What was done', `- ${results.candidates.clips} candidate clips from ${results.candidates.photos} product photos with the base model (${results.base.inference_checkpoint}, ${results.candidates.resolution}), ${results.candidates.seconds_per_clip} s per clip on an H200, ${results.candidates.gpu_seconds} GPU seconds, USD ${results.candidates.cost_usd}.`, `- Judge mean over all candidates: ${results.candidates.judge_mean} / 10.`);
  if (A) L.push(`- Run A \`${A.lora}\`: ${A.dataset_size} clips selected (judge mean ${A.dataset_judge_mean}), rank ${A.rank}, ${A.steps} steps at ${(A.resolution ?? []).join('x')}, lr ${A.learning_rate}, on ${A.machine} (${A.gpu}): ${A.minutes} min including preprocessing, USD ${A.cost_usd}. Loss, mean of the first 10% of steps ${A.loss?.first_10pct_mean?.toFixed(3) ?? '?'} -> last 10% ${A.loss?.last_10pct_mean?.toFixed(3) ?? '?'}. The per-step loss depends mostly on the noise level drawn at that step, so the fair reading is inside one noise bucket, first third of training -> last third: ${Object.entries(A.loss?.by_sigma ?? {}).map(([k, v]: any) => `sigma ${k}: ${v.first_third} -> ${v.last_third}`).join('; ') || 'not recorded'} (loss_a.png).`);
  if (B) L.push(`- Run B \`${B.lora}\` (control, in parallel on ${B.machine}): the same recipe on ${B.dataset_size} clips picked at random from all candidates (judge mean ${B.dataset_judge_mean}). It answers one question: does picking by score matter, or does any fine-tune on the model's own clips do the same? ${B.minutes} min, USD ${B.cost_usd}.`);
  if (t.eval_interrupted) L.push('', `**Cut short.** ${t.eval_interrupted.note}`);
  L.push('', `## Result on ${results.eval.n} held-out inputs (photos never used in training, fixed seeds, same prompts, judged blind)`, '', '| | fidelity | motion | ad | total |', '|---|---|---|---|---|', `| v0 base | ${V.fidelity} | ${V.motion} | ${V.ad} | ${V.total} |`);
  for (const [n, R] of [[`v${num} (run A)`, A], ['control (run B)', B]] as const) if (R) L.push(`| ${n} | ${R.eval.fidelity} | ${R.eval.motion} | ${R.eval.ad} | ${R.eval.total} |`);
  for (const [k, X] of Object.entries<any>(results.variants ?? {})) L.push(`| ${X.what} (${X.eval.n} clips; vs v0 ${X.vs_v0.mean_delta! > 0 ? '+' : ''}${X.vs_v0.mean_delta}, standard error ${X.vs_v0.se}) | ${X.eval.fidelity} | ${X.eval.motion} | ${X.eval.ad} | ${X.eval.total} |`);
  const P = results.previous; if (P) L.push(`| ${P.lora} (${P.round}, ${P.steps} steps, judged in ${P.round}) | ${P.eval.fidelity} | ${P.eval.motion} | ${P.eval.ad} | ${P.eval.total} |`);
  L.push('');
  if (A) { const e = se(A.vs_v0.rows), d = A.vs_v0.mean_delta; L.push(`**v${num} is ${verdict(d, e)} v0.** Mean paired difference ${d! > 0 ? '+' : ''}${d} (standard error ${e}); better on ${A.vs_v0.better} inputs, worse on ${A.vs_v0.worse}, same on ${A.vs_v0.same}.`);
    const dims = (['fidelity', 'motion', 'ad'] as const).map((k) => [k, r2(A.eval[k] - V[k])] as const);
    L.push(`What moved: ${dims.map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ')}.`);
    L.push(`How much the picture moves (mean change between consecutive frames, 0 to 255, measured with ffmpeg, no judge involved): v0 ${V.motion_amount}, v${num} ${A.eval.motion_amount}${B ? `, control ${B.eval.motion_amount}` : ''}. A fine-tune can raise fidelity simply by moving less; this number shows whether it did.`); }
  if (A && B) { const vs = versus({ by: new Map(readJsonl<Score>(`${DIR}/eval/scores_b.jsonl`).map((x) => [x.id, x])) } as any, { by: new Map(readJsonl<Score>(`${DIR}/eval/scores_a.jsonl`).map((x) => [x.id, x])) } as any), e = se(vs.rows);
    L.push(`**Selected clips versus random clips:** v${num} is ${verdict(vs.mean_delta, e)} the control (mean paired difference ${vs.mean_delta! > 0 ? '+' : ''}${vs.mean_delta}, standard error ${e}).`); results.a_vs_control = { ...vs, se: e }; }
  const rep = existsSync(`${DIR}/eval/scores_v0_repeat.jsonl`) ? versus(v0, { by: new Map(readJsonl<Score>(`${DIR}/eval/scores_v0_repeat.jsonl`).map((x) => [x.id, x])) } as any) : undefined;
  if (rep?.rows.length) { const mad = mean(rep.rows.map((r) => Math.abs(r.delta))); results.judge_noise = { n: rep.rows.length, mean_abs_diff: mad, mean_diff: rep.mean_delta, se: se(rep.rows) };
    L.push('', `**How noisy is the judge?** The same ${rep.rows.length} v0 clips judged a second time: mean absolute difference ${mad} points per clip, mean shift ${rep.mean_delta! > 0 ? '+' : ''}${rep.mean_delta}. A model difference inside that range is not a finding.`); }
  L.push('', '## Limits, plainly', `- ${results.eval.n} evaluation clips and one judge call per clip: differences smaller than about two standard errors are noise.`, '- The training clips are the base model\'s own outputs, filtered by the judge. That can only move the model toward what the judge likes; it cannot teach it anything a camera would.', '- The judge is a stand-in for buyers. It was fixed before training and was not changed after seeing any LoRA.', '- The next round needs real events: nothing has been sent to an owner yet, so there is no open, watch-through or payment to learn from.', '', '## Files', `- compare_v0_v${num}.mp4 (side by side, one input after another, each cell with its judge score), grid_v0_v${num}.mp4 (eight of the inputs at once, one row per model)`, '- loss.png and loss.json (run A; same as loss_a.*), loss_b.png, loss_b.json', '- scores.jsonl (candidates), selection_a.json, selection_b.json, eval/scores_*.jsonl, results.json (results.demo: where the film should cut), timings.json', `- runs/a/lora.safetensors (= ${A?.lora ?? LORA.a.lora}), runs/a/out/samples/ (validation samples during training)`);
  await Bun.write(`${DIR}/README.md`, L.join('\n') + '\n');
}
writeJson(`${DIR}/results.json`, results);

// summary.json for the web Learning view: one entry per model family, one row per round
const a = results.runs.a;
const ltxRound = a && { round, score_source: results.score_source, dataset_size: a.dataset_size, candidates: results.candidates.clips, steps: a.steps, minutes: a.minutes, cost_usd: r2(a.cost_usd + results.candidates.cost_usd), train_cost_usd: a.cost_usd, machine: a.machine, gpu: a.gpu,
  judge_before: results.eval.v0.total, judge_after: a.eval.total, judge_detail: { before: results.eval.v0, after: a.eval, better: a.vs_v0.better, worse: a.vs_v0.worse, same: a.vs_v0.same }, n_eval: results.eval.n,
  control: results.runs.b && { what: results.runs.b.what, judge_after: results.runs.b.eval.total, minutes: results.runs.b.minutes },
  comparison_video: results.comparison_video, grid_video: results.grid_video, loss_curve: a.loss_png, loss_json: a.loss_json, loss: a.loss, serving: a.serving };
if (ltxRound) Object.assign(ltxRound, { lora: a.lora, rank: a.rank, note: results.note, eval_from: results.eval_from, verdict: `v${num} is ${verdict(a.vs_v0.mean_delta, se(a.vs_v0.rows))} v0`, mean_delta: a.vs_v0.mean_delta, se: se(a.vs_v0.rows), demo: results.demo });
const prev = json(`${LEARN}/summary.json`) ?? {};
const ltxPrev = (prev.models ?? []).find((m: any) => m.model === 'ltx');
const rounds = [...(ltxPrev?.rounds ?? []).filter((r: any) => r.round !== round), ...(ltxRound ? [ltxRound] : [])].sort((x: any, y: any) => String(x.round).localeCompare(String(y.round)));
// The headline round is the one the film shows (its grid, its loss curve, its minutes). It stays round1 until --headline names another.
const headlineRound = arg('headline') ?? prev.headline_round ?? 'round1', H = rounds.find((r: any) => r.round === headlineRound) ?? rounds[0];
const ltx = { model: 'ltx', base: 'LTX-2.3 22B', lora: H?.lora ?? LORA.a.lora, trainer: 'Lightricks ltx-trainer (official)', rounds };
// Other model families write their own summary.json next to ours (wan-train: wan-round1/, ads-train: ads-round1/). Every entry is
// brought to one shape, {model, base, lora, trainer, rounds: [{round, steps, minutes, judge_before, judge_after, ...}]}, so a
// consumer can loop over models[].rounds without knowing who wrote it.
const numOrNull = (x: any) => (typeof x === 'number' ? x : typeof x?.total === 'number' ? x.total : null);
function normal(m: any, dirName: string): any {
  const one = (r: any) => ({ ...r, round: typeof r.round === 'number' ? `round${r.round}` : (r.round ?? 'round1'), score_source: String(r.score_source ?? 'judge-standin').split(':')[0], minutes: r.minutes ?? r.train_minutes ?? null, steps: r.steps ?? null, dataset_size: r.dataset_size ?? null,
    judge_before: numOrNull(r.judge_before), judge_after: numOrNull(r.judge_after), loss_curve: r.loss_curve ?? r.loss_curve_png ?? null, loss_json: r.loss_json ?? r.loss_curve_json ?? null, comparison_video: r.comparison_video ?? null, status: r.status ?? (numOrNull(r.judge_after) === null ? 'not evaluated yet' : 'evaluated') });
  const model = m.model ?? (String(m.engine ?? dirName).toLowerCase().includes('wan') ? 'wan' : String(m.engine ?? dirName));
  if (Array.isArray(m.rounds)) return { ...m, model, rounds: m.rounds.map(one) };
  const { engine, lora, trainer, base, ...flat } = m;
  return { model, base: base ?? engine ?? null, lora: lora ?? null, trainer: trainer ?? null, rounds: [one(flat)] };
}
const others: any[] = [];
for (const d of readdirSync(LEARN).sort()) {
  if (/^round\d+$/.test(d) || !existsSync(`${LEARN}/${d}/summary.json`)) continue;
  try { const s = json(`${LEARN}/${d}/summary.json`); for (const m of Array.isArray(s.models) ? s.models : [s]) others.push({ ...normal(m, d), source: `${LEARN}/${d}/summary.json` }); } catch (e) { console.error(`skip ${d}/summary.json: ${e}`); }
}
if (selA?.include_test) { console.log(JSON.stringify({ dry_run: true, eval_n: ids.length, v0: results.eval.v0.total, a: results.runs.a && { total: results.runs.a.eval.total, minutes: results.runs.a.minutes } })); process.exit(0); }   // a dry run on test events never reaches summary.json
const summary = {
  updated_at: new Date().toISOString(), score_source: H?.score_source ?? SOURCE, note: H?.note ?? results.note,
  // Flat fields for the demo film (demo/numbers.ts reads train_minutes, train_seconds, clips, lora at the top level): the headline round.
  headline_round: H?.round, lora: H?.lora, train_minutes: H?.minutes, train_seconds: H ? Math.round(H.minutes * 60) : undefined, clips: H?.dataset_size, steps: H?.steps,
  judge_before: H?.judge_before, judge_after: H?.judge_after, verdict: H?.verdict, headline: H?.demo?.line, demo: H?.demo,
  direction: json(`${LEARN}/direction.json`),   // a decision above this lane about what the numbers may be used for
  models: [ltx, ...others.filter((m) => m.model !== 'ltx')],
};
writeJson(`${LEARN}/summary.json`, summary);
if (flag('post') && existsSync(`${RUNS}/env/web_url`)) {
  const base = readFileSync(`${RUNS}/env/web_url`, 'utf8').trim().replace(/\/$/, ''), key = existsSync(`${RUNS}/env/web_key`) ? readFileSync(`${RUNS}/env/web_key`, 'utf8').trim() : '';
  const r = await fetch(`${base}/api/learn`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gl-key': key }, body: JSON.stringify(summary) }).catch((e) => ({ status: String(e) }) as any);
  console.log(`POST ${base}/api/learn -> ${r.status}`);
}
console.log(JSON.stringify({ eval_n: ids.length, v0: results.eval.v0.total, ...Object.fromEntries(runs.map((n) => [n, { total: results.runs[n].eval.total, better: results.runs[n].vs_v0.better, worse: results.runs[n].vs_v0.worse, minutes: results.runs[n].minutes, usd: results.runs[n].cost_usd }])) }));
