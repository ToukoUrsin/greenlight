// One round of the ads fine-tune as commands, so a round is run the same way every time and the next one needs no new code.
// The box only sends commands and copies small files; training, merging, generation and video work run on our own Verda machines
// (RUNS/learn/ads-round1/machines.json). RUNS/learn/<round>/ is the hub: datasets go out from it, weights, clips and scores come back.
//
//   bun gpu/train-ads/round.ts train   --round ads-round2 --runs p=arctic-ads:0,n=arctic-ads2:0,c=arctic-ads4:0 [--steps 600]
//   bun gpu/train-ads/round.ts wait    --round ads-round2            waits for every training job
//   bun gpu/train-ads/round.ts collect --round ads-round2            loss, time, cost and weights back to RUNS
//   bun gpu/train-ads/round.ts train   --round ads-round2 --runs ps=arctic-ads3:0:p,ns=arctic-ads2:0:n --from s --steps 500   P and N from the shared LoRA s
//   bun gpu/train-ads/round.ts merge   --round ads-round2 --mix sd10=s:1+ps:1+ns:-1,d05=p:1+n:-0.5 [--center s] [--on arctic-ads]   sums of LoRAs (merge_diff.py)
//   bun gpu/train-ads/round.ts eval    --round ads-round2 --cands p=arctic-ads:0,d05=arctic-ads2:0:1.0,p06=arctic-ads:0:0.6:p
//                                      name=machine:gpu[:strength[:weights of run[:lane]]]; same held-out photos, prompts and seeds as the base
//   bun gpu/train-ads/round.ts evalwait --round ads-round2
//   bun gpu/train-ads/round.ts score   --round ads-round2            critic.py on every candidate (P(performer), fidelity, motion): no language model
//   (reference only, decides nothing: hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway bun gpu/train-ads/round.ts judge --round ads-round2)
//   bun gpu/train-ads/round.ts gate    --round ads-round2            gate.ts: which candidate is published, if any
//   bun gpu/train-ads/round.ts proof   --round ads-round2 --ours d05 [--on arctic-ads]            side-by-side video (proof.py)
//   bun gpu/train-ads/round.ts publish --round ads-round2 --name d05 --strength 1.0 --as gl-ads-v2
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { RUNS, SSH_KEY, arg, readJsonl, rsync, sh, ssh, writeJson } from '../../learn/lib.ts';
import { trainConfig } from './config.ts';

const step = process.argv[2], round = arg('round', 'ads-round1')!, DIR = `${RUNS}/learn/${round}`, HUB = `${RUNS}/learn/ads-round1`;
const CLIPS = '/workspace/data/ads-round1/clips', LORAS = '/workspace/loras-ads', PY = '/workspace/LTX-2/.venv/bin/python', E = `ssh -i ${SSH_KEY} -o StrictHostKeyChecking=accept-new`;
const MACH: Record<string, { name: string; ip: string; usd_h: number; gpus: number }> = Object.fromEntries(JSON.parse(readFileSync(`${HUB}/machines.json`, 'utf8')).machines.map((m: any) => [m.name, m]));
const statePath = `${DIR}/round.json`;
const state: { round: string; runs: Record<string, any>; cands: Record<string, any>; [k: string]: any } = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : { round, runs: {}, cands: {} };
const save = () => writeJson(statePath, state);
const spec = (s: string) => s.split(',').filter(Boolean).map((x) => { const [name, rest] = x.split('='), [machine, gpu = '0', a, b, lane = ''] = rest.split(':'); if (!MACH[machine]) throw new Error('no machine ' + machine); return { name, machine, gpu, a: a || undefined, b: b || undefined, lane, ip: MACH[machine].ip }; });
// a job in tmux on the machine: the log ends with JOB_DONE <exit code>. The command must not contain single quotes.
const tmux = (ip: string, name: string, cmd: string) => ssh(ip, `tmux kill-session -t ${name} 2>/dev/null; mkdir -p /workspace/logs; rm -f /workspace/logs/${name}.log; tmux new -d -s ${name} "bash -c 'export PATH=/root/.local/bin:$PATH; (${cmd}) > /workspace/logs/${name}.log 2>&1; echo JOB_DONE \\$? >> /workspace/logs/${name}.log'"`);
const tail = (ip: string, job: string) => ssh(ip, `tail -c 600 /workspace/logs/${job}.log 2>/dev/null || true`).catch(() => '');
const waitJobs = async (jobs: { name: string; ip: string; job: string }[]) => {
  for (;;) {
    const st = await Promise.all(jobs.map(async (j) => { const t = await tail(j.ip, j.job), d = /JOB_DONE (\d+)/.exec(t); return { ...j, done: d ? Number(d[1]) : null, at: (t.match(/(?:step |\[gen\] )(\d+)/g) ?? []).pop() ?? '' }; }));
    console.log(new Date().toISOString().slice(11, 19), st.map((s) => `${s.name}: ${s.done === null ? s.at || 'running' : s.done === 0 ? 'done' : 'FAILED ' + s.done}`).join(' | '));
    if (st.every((s) => s.done !== null)) return st;
    await Bun.sleep(30000);
  }
};
const push = async (local: string, ip: string, remote: string) => { await ssh(ip, `mkdir -p ${remote.replace(/\/[^\/]*$/, '')}`); await rsync(local, `root@${ip}:${remote}`); };

if (step === 'train') {
  const steps = Number(arg('steps', '600'));
  for (const r of spec(arg('runs')!)) {
    const set = r.a ?? r.name, rdir = `/workspace/runs/${round}_${r.name}`, job = `train_${round}_${r.name}`.replace(/[^a-z0-9_]/gi, '_');
    const ds: { video: string }[] = JSON.parse(readFileSync(`${DIR}/train/dataset_${set}.json`, 'utf8'));
    const from = arg('from');   // --from s: start from the shared LoRA RUNS/learn/<round>/runs/s/weights.safetensors
    if (from) await push(`${DIR}/runs/${from}/weights.safetensors`, r.ip, `${LORAS}/${round}_${from}.safetensors`);
    writeJson(`${DIR}/runs/${r.name}/config.json`, trainConfig({ rdir, steps, rank: Number(arg('rank', '32')), lr: Number(arg('lr', '1e-4')), gradCkpt: true, ckptEvery: Math.max(100, Math.round(steps / 3)), from: from ? `${LORAS}/${round}_${from}.safetensors` : undefined }));
    writeFileSync(`${DIR}/runs/${r.name}/files.txt`, ds.map((d) => d.video.split('/').pop()).join('\n') + '\n');
    await ssh(r.ip, `mkdir -p ${rdir} ${CLIPS}`);
    await sh(['rsync', '-a', '--files-from', `${DIR}/runs/${r.name}/files.txt`, '-e', E, `${HUB}/clips/`, `root@${r.ip}:${CLIPS}/`]);
    await rsync(`${DIR}/train/dataset_${set}.json`, `root@${r.ip}:${rdir}/dataset.json`);
    await rsync(`${DIR}/runs/${r.name}/config.json`, `root@${r.ip}:${rdir}/config.yaml`);
    await tmux(r.ip, job, `cd /workspace/LTX-2/packages/ltx-trainer && export CUDA_VISIBLE_DEVICES=${r.gpu} && date -u +%s > ${rdir}/t_start && uv run python scripts/preprocess.py ${rdir}/config.yaml --overwrite && date -u +%s > ${rdir}/t_pre && uv run python /workspace/gl/train_gl.py ${rdir}/config.yaml && date -u +%s > ${rdir}/t_end; cd /workspace/LTX-2 && uv run --with matplotlib python /workspace/gl/plot_loss.py ${rdir}/out \\"LTX-2.3 LoRA ${round} ${r.name}: training loss\\"`);
    state.runs[r.name] = { name: r.name, machine: r.machine, ip: r.ip, gpu: r.gpu, set, clips: ds.length, steps, from: from ?? null, rdir, job, started: new Date().toISOString() };
    save(); console.log('started', r.name, 'on', r.machine, 'gpu', r.gpu, ds.length, 'clips', steps, 'steps');
  }
} else if (step === 'wait') {
  await waitJobs(Object.values(state.runs).map((r: any) => ({ name: r.name, ip: r.ip, job: r.job })));
} else if (step === 'collect') {
  for (const r of Object.values(state.runs) as any[]) {
    const out = `${DIR}/runs/${r.name}`; mkdirSync(out, { recursive: true });
    const [t0, t1, t2] = (await ssh(r.ip, `cat ${r.rdir}/t_start ${r.rdir}/t_pre ${r.rdir}/t_end 2>/dev/null || true`)).trim().split(/\s+/).map(Number);
    const last = (await ssh(r.ip, `ls ${r.rdir}/out/checkpoints 2>/dev/null | tail -1`)).trim();
    if (!last || !t2) { console.log(r.name, 'not finished'); continue; }
    if (r.train_s && existsSync(`${out}/weights.safetensors`)) continue;
    await sh(['rsync', '-a', '-e', E, '--include=loss.jsonl', '--include=run.json', '--include=*.png', '--exclude=*', `root@${r.ip}:${r.rdir}/out/`, `${out}/`]);
    await rsync(`root@${r.ip}:${r.rdir}/out/checkpoints/${last}/weights.safetensors`, `${out}/weights.safetensors`);
    const loss = readJsonl<any>(`${out}/loss.jsonl`).map((l) => l['train/loss']).filter((x) => typeof x === 'number'), avg = (xs: number[]) => Math.round((xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)) * 1000) / 1000;
    const m = MACH[r.machine];
    Object.assign(r, { checkpoint: last, preprocess_s: t1 - t0, train_s: t2 - t1, gpu_usd: Math.round(((t2 - t0) / 3600) * (m.usd_h / (m.gpus ?? 1)) * 100) / 100, loss_first50: avg(loss.slice(0, 50)), loss_last50: avg(loss.slice(-50)), weights: `${out}/weights.safetensors` });
    save(); console.log(r.name, last, `preprocess ${r.preprocess_s}s train ${r.train_s}s`, `${r.gpu_usd} USD`, `loss ${r.loss_first50} -> ${r.loss_last50}`);
  }
} else if (step === 'merge') {
  // --mix name=run:scale+run:scale,...   d05=p:1+n:-0.5 is P - 0.5 N;  sd10=s:1+ps:1+ns:-1 is S + (P_s - N_s), with --center s
  const on = MACH[arg('on', 'arctic-ads')!], center = arg('center'), pushed = new Set<string>();
  const need = async (k: string) => { if (!pushed.has(k)) { pushed.add(k); await push(`${DIR}/runs/${k}/weights.safetensors`, on.ip, `${LORAS}/${round}_${k}.safetensors`); } return `${LORAS}/${round}_${k}.safetensors`; };
  await rsync(new URL('./merge_diff.py', import.meta.url).pathname, `root@${on.ip}:/workspace/ads/merge_diff.py`);
  for (const [name, mix] of arg('mix')!.split(',').map((x) => x.split('='))) {
    const terms = mix.split('+').map((t) => { const [run, scale] = t.split(':'); return { run, scale: Number(scale) }; }), args: string[] = [];
    for (const t of terms) args.push(`--term ${await need(t.run)} ${t.scale}`);
    if (center) args.push(`--center ${await need(center)}`);
    console.log(name, (await ssh(on.ip, `${PY} /workspace/ads/merge_diff.py ${args.join(' ')} --out ${LORAS}/${round}_${name}.safetensors`)).trim());
    await rsync(`root@${on.ip}:${LORAS}/${round}_${name}.safetensors`, `${DIR}/runs/${name}/weights.safetensors`);
    await rsync(`root@${on.ip}:${LORAS}/${round}_${name}.json`, `${DIR}/runs/${name}/merge.json`);
    state.runs_merged = { ...(state.runs_merged ?? {}), [name]: { formula: terms.map((t) => `${t.scale} x ${t.run}`).join(' + '), terms, weights: `${DIR}/runs/${name}/weights.safetensors` } }; save();
  }
} else if (step === 'eval') {
  if (!existsSync(`${DIR}/eval_jobs.jsonl`)) { copyFileSync(`${HUB}/eval_jobs.jsonl`, `${DIR}/eval_jobs.jsonl`); copyFileSync(`${HUB}/eval_jobs_c.jsonl`, `${DIR}/eval_jobs_c.jsonl`); }
  const cands = spec(arg('cands')!), groups = new Map<string, typeof cands>();
  for (const c of cands) { const k = `${c.machine}:${c.gpu}${c.lane ? ':' + c.lane : ''}`; groups.set(k, [...(groups.get(k) ?? []), c]); }   // a fifth field (lane) runs two queues on one large GPU
  const jobs = readJsonl<any>(`${DIR}/eval_jobs.jsonl`);
  for (const [key, cs] of groups) {
    const ip = cs[0].ip, data = `/workspace/data/${round}`, cmds: string[] = [];
    await ssh(ip, `mkdir -p ${data} /workspace/data/round1/stage ${LORAS} /workspace/data/ads-round1/critic`);
    for (const f of ['eval_jobs.jsonl', 'eval_jobs_c.jsonl']) await rsync(`${DIR}/${f}`, `root@${ip}:${data}/${f}`);
    for (const img of new Map(jobs.filter((j) => j.image).map((j) => [j.image, j.local_image]))) await rsync(img[1], `root@${ip}:${img[0]}`);
    for (const c of cs) {
      const from = c.b ?? c.name, strength = c.a ?? '1.0', out = `/workspace/out/${round}/eval_${c.name}`, tagged = /^c\d*$/.test(from);
      if (from !== 'v0') await push(`${DIR}/runs/${from}/weights.safetensors`, ip, `${LORAS}/${round}_${from}.safetensors`);
      cmds.push(`cd /workspace/LTX-2 && CUDA_VISIBLE_DEVICES=${c.gpu} uv run python /workspace/gl/gen_batch.py --jobs ${data}/${tagged ? 'eval_jobs_c.jsonl' : 'eval_jobs.jsonl'} --out ${out}` + (from !== 'v0' ? ` --lora ${LORAS}/${round}_${from}.safetensors ${strength}` : '')
        );
      state.cands[c.name] = { name: c.name, weights_of: from, strength: Number(strength), tagged_prompts: tagged, machine: c.machine, ip, gpu: c.gpu, out, job: `eval_${round}_${key}`.replace(/[^a-z0-9_]/gi, '_') };
    }
    await tmux(ip, `eval_${round}_${key}`.replace(/[^a-z0-9_]/gi, '_'), cmds.join('; ')); save();
    console.log('eval on', key, cs.map((c) => c.name).join(', '));
  }
} else if (step === 'evalwait') {
  const seen = new Map<string, any>(); for (const c of Object.values(state.cands) as any[]) seen.set(c.job, { name: c.job, ip: c.ip, job: c.job });
  await waitJobs([...seen.values()]);
} else if (step === 'score') {
  // critic2.py (static + motion features) when the round has one, else critic.py
  const v3 = existsSync(`${DIR}/critic/critic2.pkl`), PYC = v3 ? 'critic2.py' : 'critic.py';
  const CR = v3 ? `/workspace/data/${round}/critic/critic2.pkl` : '/workspace/data/ads-round1/critic/critic.pkl', src = v3 ? `${DIR}/critic/critic2.pkl` : existsSync(`${DIR}/critic/critic.pkl`) ? `${DIR}/critic/critic.pkl` : `${HUB}/critic/critic.pkl`;
  const pushed = new Set<string>();
  await Promise.all(Object.values(state.cands).map(async (c: any) => {
    if (!pushed.has(c.ip)) { pushed.add(c.ip); await ssh(c.ip, `mkdir -p /workspace/data/ads-round1/critic /workspace/data/${round}/critic /workspace/ads`); await rsync(src, `root@${c.ip}:${CR}`); await rsync(new URL(`./${PYC}`, import.meta.url).pathname, `root@${c.ip}:/workspace/ads/${PYC}`); }
  }));
  const only = arg('only')?.split(',');   // --only a,b: score these (the others may still be generating)
  for (const c of (Object.values(state.cands) as any[]).filter((c) => !only || only.includes(c.name))) {
    const dir = `${DIR}/eval/${c.name}`; mkdirSync(dir, { recursive: true });
    if (!existsSync(`${dir}/critic.json`) || process.argv.includes('--force')) console.log(c.name, (await ssh(c.ip, `CUDA_VISIBLE_DEVICES=${c.gpu} ${PY} /workspace/ads/${PYC} score --critic ${CR} --dir ${c.out} --out ${c.out}/critic.json 2>/dev/null | tail -n 1`)).trim());
    await sh(['rsync', '-a', '--exclude=*.tmp.mp4', '-e', E, `root@${c.ip}:${c.out}/`, `${dir}/`]);
  }
} else if (step === 'judge') {
  for (const c of Object.values(state.cands) as any[]) {
    const dir = `${DIR}/eval/${c.name}`; mkdirSync(dir, { recursive: true });
    await sh(['rsync', '-a', '--exclude=*.tmp.mp4', '-e', E, `root@${c.ip}:${c.out}/`, `${dir}/`]);
    const passes = c.name === 'v0' ? ['scores.jsonl', 'scores_repeat.jsonl'] : ['scores.jsonl'];
    for (const p of passes) console.log(c.name, p, (await sh(['nice', '-n', '10', 'bun', 'learn/judge.ts', '--dir', dir, '--jobs', `${DIR}/eval_jobs.jsonl`, '--out', `${dir}/${p}`, '--concurrency', '8'])).trim().split('\n').pop());
  }
} else if (step === 'gate') {
  console.log(await sh(['bun', 'gpu/train-ads/gate.ts', '--round', round]));
} else if (step === 'proof') {
  const ours = arg('ours')!, on = MACH[arg('on', 'arctic-ads')!], src = `/workspace/out/${round}/proofsrc`, out = `/workspace/out/${round}/proof_${ours}`;
  await ssh(on.ip, `mkdir -p ${src}/v0 ${src}/${ours}`);
  for (const k of ['v0', ours]) await sh(['rsync', '-a', '--include=*.mp4', '--exclude=*', '-e', E, `${DIR}/eval/${k}/`, `root@${on.ip}:${src}/${k}/`]);
  // the montage shows the shots where the critic (fitted on real ad outcomes) saw the largest gain; every pair is kept in pairs/
  const cj = (k: string) => JSON.parse(readFileSync(`${DIR}/eval/${k}/critic.json`, 'utf8')) as Record<string, { p: number }>, b = cj('v0'), o = cj(ours);
  const ids = arg('ids') ?? Object.keys(o).filter((i) => b[i]).sort((x, y) => (o[y].p - b[y].p) - (o[x].p - b[x].p)).slice(0, Number(arg('top', '6'))).join(',');
  console.log((await ssh(on.ip, `${PY} /workspace/ads/proof.py --base ${src}/v0 --ours ${src}/${ours} --out ${out} --left "${arg('left', 'LTX-2.3 base')}" --right "${arg('right', 'ours: tuned on ads that ran')}" --ids ${ids}`)).trim());
  mkdirSync(`${DIR}/proof/${ours}`, { recursive: true });
  await sh(['rsync', '-a', '--exclude=_list.txt', '-e', E, `root@${on.ip}:${out}/`, `${DIR}/proof/${ours}/`]);
  state.proof = { ours, montage_ids: ids.split(','), video: `${DIR}/proof/${ours}/proof.mp4`, vertical: `${DIR}/proof/${ours}/proof_vertical.mp4`, pairs: `${DIR}/proof/${ours}/pairs/` }; save();
} else if (step === 'publish') {
  const name = arg('name')!, as = arg('as', 'gl-ads-v1')!, dst = `${DIR}/publish/${as}.safetensors`;
  mkdirSync(`${DIR}/publish`, { recursive: true }); copyFileSync(`${DIR}/runs/${name}/weights.safetensors`, dst);
  const gate = existsSync(`${DIR}/gate.json`) ? JSON.parse(readFileSync(`${DIR}/gate.json`, 'utf8')) : null;
  state.publish = { as, file: dst, from: name, formula: state.runs_merged?.[name]?.formula ?? name, strength: Number(arg('strength', '1.0')), base: 'ltx-2.3-22b-dev (serves on distilled 1.1)', gate: gate?.candidates?.find((c: any) => c.name === name) ?? null, at: new Date().toISOString() };
  writeJson(`${DIR}/publish/${as}.json`, state.publish); save(); console.log(JSON.stringify(state.publish));
} else {
  console.log('steps: train wait collect merge eval evalwait score gate proof publish (judge: reference only)');
}
