// One learning round, end to end:   bun learn/round.ts all --round round2 --score events
// (run under: hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway bun learn/round.ts ...)
//
//   candidates  photos -> prompts -> jobs.jsonl + eval_jobs.jsonl                    (learn/candidates.ts, Claude vision)
//   generate    base model clips on arctic-ft1 + arctic-ft2 (LTX distilled, 704x1280, 73 frames, 24 fps)
//   judge       blind 0..10 scores -> scores.jsonl                                   (learn/judge.ts; stand-in for sales)
//   select      --score judge | events -> selection_a.json + dataset_a.json          (learn/select.ts)
//   train       LoRA runs in parallel, one per machine (official ltx-trainer), loss.jsonl, checkpoints, samples
//   eval        held-out photos, fixed seeds: v0 vs each LoRA, judged blind, side-by-side grid
//   publish     LoRA files -> /workspace/loras/ on the serving machines
//   serve       three benchmark inputs through the production path (factory/shots.ts) with and without the new LoRA
//   summary     RUNS/learn/summary.json (+ POST to web /api/learn)
//
// A real round has no candidate clips to make: with --score events the clips already exist (they are the shots of the ads
// that were watched through or paid for), so 'all' runs candidates (benchmark only) -> select -> eval0 -> train -> eval ->
// publish -> summary, and stops at select with exit 3 when no real ad has earned anything yet.
//   --include-test   dry run of that path on our own test events; marked as such everywhere, never published, not in summary.json
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { LEARN, REPO, RUNS, arg, flag, machine, readJsonl, rsync, sh, ssh, usage, writeJson } from './lib.ts';

const round = arg('round', 'round1')!;
const DIR = `${LEARN}/${round}`;
const FT = (arg('machines', 'arctic-ft1,arctic-ft2')!).split(',').map(machine);
const SERVE = (arg('serve', 'arctic-ltx1,arctic-ltx2')!).split(',');
const BASE = { family: 'LTX-2.3', train_ckpt: '/workspace/models/ltx-2.3/ltx-2.3-22b-dev.safetensors', gen_ckpt: '/workspace/models/ltx-2.3/ltx-2.3-22b-distilled-1.1.safetensors', gemma: '/workspace/models/gemma3' };
const UV = 'export PATH=/root/.local/bin:$PATH';
const now = () => new Date().toISOString();
const FROM_ADS = ['events', 'brain'].includes(arg('score', 'judge')!);   // training clips come from real ads, not from candidates made for the round
const timingsPath = `${DIR}/timings.json`;
const timings = (): Record<string, any> => (existsSync(timingsPath) ? JSON.parse(readFileSync(timingsPath, 'utf8')) : {});
const mark = (k: string, v: any) => { const t = timings(); t[k] = { ...(t[k] ?? {}), ...v }; writeJson(timingsPath, t); };
const bun = (script: string, args: string[]) => sh(['bun', `${REPO}/learn/${script}`, ...args]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pushScripts() {
  await Promise.all(FT.map(async (m) => {
    await ssh(m.ip, `mkdir -p /workspace/gl /workspace/data/${round}/clips /workspace/runs /workspace/out/${round} /workspace/logs`);
    await rsync(`${REPO}/gpu/train-ltx/`, `root@${m.ip}:/workspace/gl/`);
  }));
}
/** Start a command in tmux on a machine, wait for its DONE marker, return seconds. */
async function remoteJob(ip: string, name: string, cmd: string, pollMs = 10000): Promise<number> {
  const log = `/workspace/logs/${name}.log`;
  const t0 = Date.now();
  await ssh(ip, `rm -f ${log}; tmux kill-session -t ${name} 2>/dev/null; tmux new -d -s ${name} "bash -c '${UV}; (${cmd}) > ${log} 2>&1; echo JOB_DONE \\$? >> ${log}'"`);
  for (;;) {
    await sleep(pollMs);
    const tail = await ssh(ip, `tail -c 400 ${log} 2>/dev/null | grep -a JOB_DONE || true`).catch(() => '');
    const m = tail.match(/JOB_DONE (\d+)/);
    if (m) { if (m[1] !== '0') throw new Error(`${name} on ${ip} failed (exit ${m[1]}); see ${log}`); return (Date.now() - t0) / 1000; }
  }
}
const genCmd = (jobs: string, out: string, shard: string, lora?: string, strength = '1.0') =>
  `cd /workspace/LTX-2 && uv run python /workspace/gl/gen_batch.py --jobs ${jobs} --out ${out} --shard ${shard}${lora ? ` --lora ${lora} ${strength}` : ''}`;

const steps: Record<string, () => Promise<void>> = {
  async candidates() {
    // --score events | brain: the training clips are shots of real ads, so only the benchmark is prepared (the held-out inputs of --eval-from, default round1)
    const extra = FROM_ADS ? ['--eval-only', '--eval-from', arg('eval-from', 'round1')!] : ['eval-from', 'per-biz', 'max-photos', 'motions', 'holdout', 'exclude'].flatMap((k) => (arg(k) ? [`--${k}`, arg(k)!] : []));
    console.log(await bun('candidates.ts', ['--round', round, ...extra]));
  },

  async generate() {
    await pushScripts();
    const t0 = Date.now(), had = existsSync(`${DIR}/cand`) ? readdirSync(`${DIR}/cand`).filter((f) => f.endsWith('.mp4')).length : 0;
    await Promise.all(FT.map((m) => rsync(`${DIR}/stage`, `root@${m.ip}:/workspace/data/${round}/`).then(() => rsync(`${DIR}/jobs.jsonl`, `root@${m.ip}:/workspace/data/${round}/`)).then(() => rsync(`${DIR}/eval_jobs.jsonl`, `root@${m.ip}:/workspace/data/${round}/`))));
    const secs = await Promise.all(FT.map((m, i) => remoteJob(m.ip, `gen_${round}`, genCmd(`/workspace/data/${round}/jobs.jsonl`, `/workspace/out/${round}/cand`, `${i}/${FT.length}`))));
    await Promise.all(FT.map((m) => rsync(`root@${m.ip}:/workspace/out/${round}/cand/`, `${DIR}/cand/`)));
    const clips = readdirSync(`${DIR}/cand`).filter((f) => f.endsWith('.mp4')).length;
    // A rerun that finds every clip already made must not replace the measured numbers of the run that made them.
    if (clips > had || !timings().generate) mark('generate', { clips, made_this_run: clips - had, wall_s: (Date.now() - t0) / 1000, gpu_s: secs.reduce((a, b) => a + b, 0), usd: secs.reduce((a, s, i) => a + (s * FT[i].usd_per_h) / 3600, 0), at: now() });
    else mark('generate_rerun', { clips, made_this_run: 0, wall_s: (Date.now() - t0) / 1000, at: now() });
    if (clips > had) FT.forEach((m, i) => usage({ id: `learn:${round}:generate:${m.name}`, machine: m.name, kind: 'candidate clips', gpu_seconds: secs[i], slug: `learn-${round}`, clips: Math.ceil((clips - had) / FT.length) }));
    console.log(`generated ${clips} candidate clips`);
  },

  async judge() { console.log(await bun('judge.ts', ['--dir', `${DIR}/cand`, '--jobs', `${DIR}/jobs.jsonl`, '--out', `${DIR}/scores.jsonl`])); },

  async select() {
    const mode = arg('score', 'judge')!;
    console.log(await bun('select.ts', ['--round', round, '--score', mode, '--name', 'a', ...(arg('events') ? ['--events', arg('events')!] : []), ...(flag('include-test') ? ['--include-test'] : [])]));
    const n = JSON.parse(readFileSync(`${DIR}/selection_a.json`, 'utf8')).selected;
    if (!n) { console.log(`STOP: 0 clips selected (--score ${mode}). ${mode === 'events' ? 'No ad has been watched through or paid for by a real owner yet, so there is nothing to train on. This is the honest state today; --include-test runs the same path on our own test events as a dry run.' : ''}`); process.exit(3); }
    if (mode === 'judge' && !flag('no-control')) console.log(await bun('select.ts', ['--round', round, '--score', 'random', '--like', 'a', '--name', 'b']));
  },

  // Evaluation clips from the base model. Independent of training, so it runs first and its first frames become the trainer's validation images.
  async eval0() {
    // A round that evaluates on an earlier round's benchmark (--eval-from) reuses that round's base-model clips: same jobs, same seeds, same model.
    const from = existsSync(`${DIR}/inputs.json`) ? JSON.parse(readFileSync(`${DIR}/inputs.json`, 'utf8')).eval_from : undefined;
    if (from && existsSync(`${LEARN}/${from}/eval/v0/_first`)) {
      mkdirSync(`${DIR}/eval/v0`, { recursive: true });
      await sh(['bash', '-c', `cp -n ${LEARN}/${from}/eval/v0/*.mp4 ${LEARN}/${from}/eval/v0/*.json ${DIR}/eval/v0/ && cp -rn ${LEARN}/${from}/eval/v0/_first ${DIR}/eval/v0/`]);
      mark('eval0', { reused_from: from, gpu_s: 0, usd: 0, at: now() }); console.log(`eval0: base-model clips reused from ${from}`); return;
    }
    await pushScripts();
    const m = FT[FT.length - 1];
    await rsync(`${DIR}/stage`, `root@${m.ip}:/workspace/data/${round}/`); await rsync(`${DIR}/eval_jobs.jsonl`, `root@${m.ip}:/workspace/data/${round}/`);
    const s = await remoteJob(m.ip, `eval0_${round}`, genCmd(`/workspace/data/${round}/eval_jobs.jsonl`, `/workspace/out/${round}/eval_v0`, '0/1'));
    await rsync(`root@${m.ip}:/workspace/out/${round}/eval_v0/`, `${DIR}/eval/v0/`);
    mark('eval0', { gpu_s: s, usd: (s * m.usd_per_h) / 3600, at: now() });
    usage({ id: `learn:${round}:eval0`, machine: m.name, kind: 'evaluation clips', gpu_seconds: s, slug: `learn-${round}`, model: 'base' });
  },

  async train() {
    await pushScripts();
    const names = (arg('runs', existsSync(`${DIR}/dataset_b.json`) ? 'a,b' : 'a')!).split(',');
    const steps = Number(arg('steps', '1000'));
    const evalJobs = readJsonl<any>(`${DIR}/eval_jobs.jsonl`);
    await Promise.all(names.map(async (name, i) => {
      const m = FT[i % FT.length], run = `${round}_${name}`, rdir = `/workspace/runs/${run}`;
      const sel = JSON.parse(readFileSync(`${DIR}/selection_${name}.json`, 'utf8'));
      // clips for this dataset -> the machine (they may have been generated on the other one, or be ad shots from RUNS/biz)
      mkdirSync(`${DIR}/clips_${name}`, { recursive: true });
      for (const p of sel.picks) if (!existsSync(`${DIR}/clips_${name}/${p.clip.split('/').pop()}`)) await sh(['cp', p.clip, `${DIR}/clips_${name}/`]);
      await ssh(m.ip, `mkdir -p ${rdir} /workspace/data/${round}/clips`);
      await rsync(`${DIR}/clips_${name}/`, `root@${m.ip}:/workspace/data/${round}/clips/`);
      await rsync(`${DIR}/dataset_${name}.json`, `root@${m.ip}:${rdir}/dataset.json`);
      if (existsSync(`${DIR}/eval/v0/_first`)) await rsync(`${DIR}/eval/v0/_first/`, `root@${m.ip}:/workspace/data/${round}/val_first/`);
      const val = evalJobs.filter((j) => existsSync(`${DIR}/eval/v0/_first/${j.id}.jpg`)).slice(0, 2);
      const cfg = trainConfig({ rdir, steps, rank: Number(arg('rank', '32')), lr: Number(arg('lr', '1e-4')), val: val.map((j) => ({ prompt: j.prompt, image: `/workspace/data/${round}/val_first/${j.id}.jpg` })) });
      writeJson(`${DIR}/runs/${name}/config.json`, cfg);
      await rsync(`${DIR}/runs/${name}/config.json`, `root@${m.ip}:${rdir}/config.yaml`);   // JSON is valid YAML
      const T = 'cd /workspace/LTX-2/packages/ltx-trainer';
      const pre = await remoteJob(m.ip, `pre_${run}`, `${T} && uv run python scripts/preprocess.py ${rdir}/config.yaml --overwrite`);
      mark(`train_${name}`, { machine: m.name, preprocess_s: pre, started_at: now(), steps, clips: sel.picks.length });
      const tr = await remoteJob(m.ip, `train_${run}`, `${T} && uv run python /workspace/gl/train_gl.py ${rdir}/config.yaml`, 20000);
      await ssh(m.ip, `${UV}; cd /workspace/LTX-2 && uv run --with matplotlib python /workspace/gl/plot_loss.py ${rdir}/out "LTX-2.3 LoRA ${run}: training loss" || true`);
      await sh(['rsync', '-a', '--exclude', 'state.pt', '--exclude', 'step_*/', '-e', `ssh -i ${process.env.HOME}/.ssh/verda_render_20260922`, `root@${m.ip}:${rdir}/out/`, `${DIR}/runs/${name}/out/`]).catch((e) => console.error(String(e)));
      const last = (await ssh(m.ip, `ls -d ${rdir}/out/checkpoints/step_* | sort | tail -1`)).trim();
      await rsync(`root@${m.ip}:${last}/weights.safetensors`, `${DIR}/runs/${name}/lora.safetensors`);
      mark(`train_${name}`, { train_s: tr, usd: ((pre + tr) * m.usd_per_h) / 3600, finished_at: now(), checkpoint: last });
      usage({ id: `learn:${round}:train_${name}`, machine: m.name, kind: 'fine-tune (LoRA)', gpu_seconds: pre + tr, slug: `learn-${round}`, steps, clips: sel.picks.length, run: name });
      console.log(`run ${name} trained on ${m.name} in ${Math.round(tr)} s`);
    }));
  },

  // eval --tag s05 --lora-strength 0.5 --runs a   an extra variant of a trained LoRA on the same benchmark (scores_a_s05.jsonl, a row in the README)
  async eval() {
    const names = (arg('runs', existsSync(`${DIR}/runs/b/lora.safetensors`) ? 'a,b' : 'a')!).split(',');
    const tag = arg('tag'), strength = arg('lora-strength', '1.0')!;
    if (tag) {
      await pushScripts();
      await Promise.all(names.map(async (name, i) => {
        const m = FT[i % FT.length], lora = `/workspace/runs/${round}_${name}/lora_${tag}.safetensors`, v = `${name}_${tag}`;
        await ssh(m.ip, `mkdir -p /workspace/runs/${round}_${name}`);
        await rsync(arg('lora-file') ?? `${DIR}/runs/${name}/lora.safetensors`, `root@${m.ip}:${lora}`);
        await rsync(`${DIR}/stage`, `root@${m.ip}:/workspace/data/${round}/`); await rsync(`${DIR}/eval_jobs.jsonl`, `root@${m.ip}:/workspace/data/${round}/`);
        const s = await remoteJob(m.ip, `eval_${round}_${v}`, genCmd(`/workspace/data/${round}/eval_jobs.jsonl`, `/workspace/out/${round}/eval_${v}`, '0/1', lora, strength));
        await rsync(`root@${m.ip}:/workspace/out/${round}/eval_${v}/`, `${DIR}/eval/${v}/`);
        mark(`eval_${v}`, { gpu_s: s, usd: (s * m.usd_per_h) / 3600, at: now(), lora_strength: Number(strength), what: arg('what') ?? `${name} at LoRA strength ${strength}` });
        usage({ id: `learn:${round}:eval_${v}`, machine: m.name, kind: 'evaluation clips', gpu_seconds: s, slug: `learn-${round}`, run: v });
        console.log(v, await bun('judge.ts', ['--dir', `${DIR}/eval/${v}`, '--jobs', `${DIR}/eval_jobs.jsonl`, '--out', `${DIR}/eval/scores_${v}.jsonl`]));
      }));
      console.log(await bun('report.ts', ['--round', round, '--no-video']));
      return;
    }
    await Promise.all(names.map(async (name, i) => {
      const m = FT[i % FT.length], lora = `/workspace/runs/${round}_${name}/lora.safetensors`;
      await rsync(`${DIR}/runs/${name}/lora.safetensors`, `root@${m.ip}:${lora}`);
      await rsync(`${DIR}/stage`, `root@${m.ip}:/workspace/data/${round}/`); await rsync(`${DIR}/eval_jobs.jsonl`, `root@${m.ip}:/workspace/data/${round}/`);
      const s = await remoteJob(m.ip, `eval_${round}_${name}`, genCmd(`/workspace/data/${round}/eval_jobs.jsonl`, `/workspace/out/${round}/eval_${name}`, '0/1', lora));
      await rsync(`root@${m.ip}:/workspace/out/${round}/eval_${name}/`, `${DIR}/eval/${name}/`);
      mark(`eval_${name}`, { gpu_s: s, usd: (s * m.usd_per_h) / 3600, at: now() });
      usage({ id: `learn:${round}:eval_${name}`, machine: m.name, kind: 'evaluation clips', gpu_seconds: s, slug: `learn-${round}`, run: name });
    }));
    for (const v of ['v0', ...names]) console.log(v, await bun('judge.ts', ['--dir', `${DIR}/eval/${v}`, '--jobs', `${DIR}/eval_jobs.jsonl`, '--out', `${DIR}/eval/scores_${v}.jsonl`]));
    // the same v0 clips judged a second time: how far the judge moves when nothing changed (report.ts prints it next to the result)
    console.log('v0 repeat', await bun('judge.ts', ['--dir', `${DIR}/eval/v0`, '--jobs', `${DIR}/eval_jobs.jsonl`, '--out', `${DIR}/eval/scores_v0_repeat.jsonl`]));
    console.log(await bun('report.ts', ['--round', round]));
  },

  async publish() {
    if (JSON.parse(readFileSync(`${DIR}/selection_a.json`, 'utf8')).include_test) { console.log('publish skipped: a dry run on test events is never served'); return; }
    const names = (arg('publish-runs', 'a')!).split(',');
    const loraName = (n: string) => arg('lora-name') ?? (n === 'a' ? `gl-ltx-v${round.replace(/\D/g, '') || '1'}` : `gl-ltx-v${round.replace(/\D/g, '') || '1'}-${n === 'b' ? 'control' : n}`);
    for (const n of names) for (const s of SERVE) {
      const m = machine(s);
      await ssh(m.ip, 'mkdir -p /workspace/loras');
      await rsync(`${DIR}/runs/${n}/lora.safetensors`, `root@${m.ip}:/workspace/loras/${loraName(n)}.safetensors`);
      console.log(`published ${loraName(n)} to ${s}:/workspace/loras/`);
      mark(`publish_${n}`, { [s]: now(), lora: loraName(n) });
    }
  },

  // Proof that the published LoRA loads and renders where the ads are made: three benchmark inputs (largest gain, judged equal,
  // largest loss) through factory/shots.ts -> the serving machines, with and without the LoRA, same photo, prompt and seed.
  async serve() {
    if (JSON.parse(readFileSync(`${DIR}/selection_a.json`, 'utf8')).include_test) { console.log('serve skipped: dry run'); return; }
    const res = JSON.parse(readFileSync(`${DIR}/results.json`, 'utf8')), lora = res.runs.a.lora as string, n = round.replace(/\D/g, '') || '1';
    const rows = [...res.runs.a.vs_v0.rows].sort((x: any, y: any) => y.delta - x.delta);
    const same = rows.filter((r: any) => r.delta === 0).sort((x: any, y: any) => y.after - x.after)[0] ?? rows[Math.floor(rows.length / 2)];
    const picks: [any, string][] = [[rows[0], 'largest gain on the benchmark'], [same, 'judged equal on the benchmark (the typical case)'], [rows[rows.length - 1], 'largest loss on the benchmark']];
    const jobs = readJsonl<any>(`${DIR}/eval_jobs.jsonl`), pairs: any[] = [];
    mkdirSync(`${DIR}/serve`, { recursive: true });
    for (const [r, why] of picks) {
      const j = jobs.find((x) => x.id === r.id), pair: any = { id: r.id, why, judge_v0: r.before, judge_lora: r.after, seed: j.seed, photo: j.local_image, prompt: j.prompt };
      for (const v of ['v0', 'lora']) {
        const file = `${DIR}/serve/${r.id}_${v === 'v0' ? 'v0' : `v${n}`}.mp4`;
        const o = await sh(['bun', `${REPO}/factory/shots.ts`, '--engine', 'ltx', '--mode', 'i2v', '--image', j.local_image, '--prompt', j.prompt, '--seconds', '3', '--aspect', '9:16', '--seed', String(j.seed), '--out', file, '--slug', `learn-${round}`, '--shot', `${r.id}_${v}`, ...(v === 'lora' ? ['--lora', lora] : [])]);
        const last = JSON.parse(o.trim().split('\n').pop()!);
        pair[v] = { file: last.file, gpu_seconds: last.gpu_seconds, machine: last.machine, model: last.model };
      }
      pairs.push(pair);
    }
    writeJson(`${DIR}/serve/serve.json`, { round, lora, at: now(), through: 'bun factory/shots.ts --engine ltx --mode i2v [--lora NAME] -> gpu/ltx/server.py on the serving machines: the path every ad shot takes', pairs });
    console.log(`served ${pairs.length} pairs with and without ${lora} on ${[...new Set(pairs.map((p) => p.lora.machine))].join(', ')}`);
  },

  async summary() { console.log(await bun('report.ts', ['--round', round, '--post'])); },
};

function trainConfig(o: { rdir: string; steps: number; rank: number; lr: number; val: { prompt: string; image: string }[] }) {
  return {
    training_strategy: {
      name: 'flexible',
      model: { model_path: BASE.train_ckpt, text_encoder_path: BASE.gemma, load_text_encoder_in_8bit: false },
      training_mode: 'lora',
      // video branch only: self-attention, text cross-attention; the audio branch is not touched
      lora: { rank: o.rank, alpha: o.rank, dropout: 0.0, target_modules: ['attn1.to_k', 'attn1.to_q', 'attn1.to_v', 'attn1.to_out.0', 'attn2.to_k', 'attn2.to_q', 'attn2.to_v', 'attn2.to_out.0'] },
      quantization: null,
      data: { preprocessed_data_root: `${o.rdir}/pre`, dataset_file: `${o.rdir}/dataset.json`, num_dataloader_workers: 2, resolution_buckets: [[704, 1280, 73]], skip_audio: true },
      // image-to-video is how the factory uses the model, so most steps train with a clean first frame
      video: { is_generated: true, latents_dir: 'latents', conditions: [{ type: 'first_frame', probability: 0.8 }] },
      optimizer: { learning_rate: o.lr, optimizer_type: 'adamw', scheduler_type: 'linear', scheduler_params: {}, gradient_checkpointing: !flag('no-grad-ckpt') },   // off needs more than 141 GB at 704x1280x73 (measured: OOM on an H200)
      timestep_sampling: { timestep_sampling_mode: 'shifted_logit_normal', timestep_sampling_params: {} },
      validation: {
        samples: o.val.map((v) => ({ prompt: v.prompt, conditions: [{ type: 'first_frame', image_or_video: v.image }] })),
        negative_prompt: 'worst quality, inconsistent motion, blurry, jittery, distorted', video_dims: [544, 960, 49], frame_rate: 24.0, seed: 42, inference_steps: 20,
        video_cfg_scale: 3.0, video_stg_scale: 1.0, stg_blocks: [28], guidance_rescale: 0.7, generate_audio: false,
      },
    },
    optimization: { steps: o.steps, batch_size: 1, gradient_accumulation_steps: 1, max_grad_norm: 1.0, mixed_precision_mode: 'bf16' },
    validation: { interval: Math.max(100, Math.round(o.steps / 4)), skip_initial_validation: false },
    checkpoints: { interval: Math.max(100, Math.round(o.steps / 4)), keep_last_n: -1, precision: 'bfloat16' },
    wandb: { enabled: false },
    seed: 42,
    output_dir: `${o.rdir}/out`,
  };
}

const want = process.argv[2];
const order = FROM_ADS ? ['candidates', 'select', 'eval0', 'train', 'eval', 'publish', 'serve', 'summary'] : ['candidates', 'generate', 'judge', 'select', 'eval0', 'train', 'eval', 'publish', 'serve', 'summary'];
if (!want || (want !== 'all' && !steps[want])) { console.log(`usage: bun learn/round.ts <${Object.keys(steps).join('|')}|all> --round NAME [--score judge|events] [--steps N] [--runs a,b]`); process.exit(1); }
mkdirSync(DIR, { recursive: true });
for (const s of want === 'all' ? order : [want]) { const t0 = Date.now(); console.log(`== ${s} (${now()})`); await steps[s](); mark(`step_${s}`, { wall_s: (Date.now() - t0) / 1000 }); }
