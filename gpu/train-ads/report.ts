// The proof of a round as one README, written from the round's files only (numbers are never typed by hand), null results included.
//   bun gpu/train-ads/report.ts --round ads-round1      -> RUNS/learn/<round>/README.md
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { RUNS, arg } from '../../learn/lib.ts';

const round = arg('round', 'ads-round1')!, DIR = `${RUNS}/learn/${round}`;
const J = (p: string) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
const c = J(`${DIR}/counts.json`), st = J(`${DIR}/round.json`) ?? { runs: {}, cands: {} }, gate = J(`${DIR}/gate.json`), critic = J(`${DIR}/critic/critic.json`) ?? J(`${RUNS}/learn/ads-round1/critic/critic.json`);
const f = (x: number, d = 3) => (x > 0 ? '+' : '') + x.toFixed(d), n = (x: number) => x.toLocaleString('en');
const runs = Object.values(st.runs ?? {}).filter((r: any) => r.train_s) as any[];
const usd = runs.reduce((a, r) => a + (r.gpu_usd ?? 0), 0), min = runs.reduce((a, r) => a + (r.train_s + r.preprocess_s) / 60, 0);
const merged = Object.entries(st.runs_merged ?? {}) as [string, any][];
const prefDir = `${DIR}/pref`, pref = existsSync(prefDir) ? readdirSync(prefDir).filter((x) => x.endsWith('.json')).map((x) => ({ file: x.replace(/\.json$/, ''), ...J(`${prefDir}/${x}`) })).filter((p: any) => typeof p.auc === 'number') : [];
const t2v = J(`${DIR}-t2v/gate.json`), t2vSt = J(`${DIR}-t2v/round.json`), desc = J(`${DIR}-t2v/description_carries_signal.json`), ctext = J(`${DIR}/critic_text_ho/critic_text.json`), ctextExt = J(`${DIR}/critic_text_ho/external_test.json`);
const gateRows = (g: any, s: any) => g.candidates.map((r: any) => `| ${r.name}${s?.runs_merged?.[r.name] ? ' = ' + s.runs_merged[r.name].formula : ''}${s?.cands?.[r.name]?.strength && s.cands[r.name].strength !== 1 ? ' at strength ' + s.cands[r.name].strength : ''} | ${f(r.vs_base.p.diff)} (se ${r.vs_base.p.se.toFixed(3)}) | ${r.vs_base.p.up} / ${r.vs_base.p.down} | ${f(r.vs_base.fidelity.diff)} | ${f(r.vs_base.motion.diff)} | ${r.pass ? 'PASS' : 'no: ' + r.why.join('; ')} |`).join('\n');
const src = c?.by_source ? Object.entries(c.by_source).map(([k, v]) => `${k}: ${v}`).join(', ') : '';
const md = `# ${round}: fine-tune on ads that performed against ads that did not

Written ${new Date().toISOString().slice(0, 16)}Z by gpu/train-ads/report.ts from the files in this folder.

## What the signal is (and is not)
Every label is a real outcome of a real ad, never a model's opinion: Meta Ad Library run time (performer = the advertiser kept it running 30 days or more, non-performer = stopped within 7 days; in between is left out)${src.includes('tiktok') ? " and, for accounts Keenable found, TikTok views against the same account's own median" : ''}. It is not sales. No ad of ours has outcome data yet; when it has, it joins signal.jsonl as rows with source "greenlight-events".

## Data
- ${n(c.clips_captioned)} single-shot clips cut and described; ${n(c.usable)} usable after screening (${Object.entries(c.dropped).map(([k, v]) => `${v} ${k}`).join(', ')} dropped).
- Usable: ${c.by_label.performer} performer, ${c.by_label.non_performer} non-performer, ${c.brands} brands, ${c.paired_brands} brands with both kinds.${src ? ' By source: ' + src + '.' : ''}
- Training sets: P ${c.train.p} clips, N ${c.train.n} clips, tagged C ${c.train.c}, random-label control R ${c.train.r}. Held-out brands (in no training set): ${c.heldout.performer ?? 0} performer and ${c.heldout.non_performer ?? 0} non-performer clips.
- Files: signal.jsonl (one row per clip with its evidence), brands.json, train/, heldout.jsonl, counts.json.

## Training (LTX-2.3 22B dev, LoRA rank 32 on video attention, official ltx-trainer)
| run | clips | steps | machine | minutes | GPU USD | loss first 50 -> last 50 steps |
|---|---|---|---|---|---|---|
${runs.map((r) => `| ${r.name}${r.from ? ' (from ' + r.from + ')' : ''} | ${r.clips} | ${r.steps} | ${r.machine} | ${((r.train_s + r.preprocess_s) / 60).toFixed(1)} | ${r.gpu_usd} | ${r.loss_first50} -> ${r.loss_last50} |`).join('\n')}

Total: ${runs.length} runs, ${min.toFixed(0)} GPU minutes, ${usd.toFixed(2)} USD. Loss curves: runs/<run>/loss.png. The flow-matching loss is noisy by nature; the curves show the runs trained, not that they sell.
${merged.length ? '\nMixes (exact sums of LoRAs, merge_diff.py): ' + merged.map(([k, v]) => `${k} = ${v.formula}`).join('; ') + '.' : ''}

## The gate (no language model)
${gate ? `Same ${gate.base.n} held-out product photos, prompts and seeds through the base and every candidate. Measured per clip by critic.py: P(performer) by a critic fitted only on real ad outcomes (AUC ${gate.critic?.auc_brand_heldout ?? critic?.auc_brand_heldout} on brands it never saw, 90% interval ${(gate.critic?.auc_ci90 ?? critic?.auc_ci90)?.join(' to ')}, ${gate.critic?.clips ?? critic?.clips} clips: a weak instrument, and that is said here on purpose), CLIP fidelity to the input photo, frame-to-frame motion.
Rule, fixed before any candidate was scored: ${gate.rule}.

| candidate | P(performer) vs base | shots up / down | fidelity | motion | gate |
|---|---|---|---|---|---|
| base LTX-2.3 | ${gate.base.mean.p} | | ${gate.base.mean.fidelity} | ${gate.base.mean.motion} | |
${gateRows(gate, st)}

Result: ${gate.winner ? `**${gate.winner}** passes and is published.` : '**no candidate passes; nothing is published from this round.**'}${gate.candidates_tried ? ` Candidates tried: ${gate.candidates_tried}; controls: ${(gate.controls ?? []).join(', ')}.` : ''}` : 'Not run yet.'}
${pref.length ? `
## Held-out preference test (real unseen ads, no generated clips, no language model)
For each clip of the held-out brands: how much the LoRA lowers the training loss against the base. AUC = how well that separates unseen performers from unseen non-performers (0.5 = not at all; LoRA N should be below 0.5).

| LoRA | AUC | 95% interval (brands resampled) | n |
|---|---|---|---|
${pref.map((p: any) => `| ${p.A ? p.A + ' against ' + p.B + ' (contrast)' : p.name + (p.scale !== undefined && p.scale !== 1 ? ' at ' + p.scale : '')} | ${p.auc.toFixed(3)} | ${(p.auc_ci95_brand_bootstrap ?? p.ci95 ?? []).join(' to ')} | ${typeof p.n === 'object' ? p.n.performer + ' P / ' + p.n.non_performer + ' N' : p.n} |`).join('\n')}

Names: r1_p, r1_n, r1_d05 = round-1 P, N, P - 0.5 N; s = the shared start (random labels); slider_m1 = the slider at -1 (the non-performer direction). Details and the output-space cosine: pref/README.md.${existsSync(`${DIR}/runs/dpo/eval_heldout.json`) ? ' DPO child, own script, 90% interval: ' + Object.entries(J(`${DIR}/runs/dpo/eval_heldout.json`).results).map(([k, v]: any) => `${k} ${v.auc.toFixed(3)} (${v.auc_90.map((x: number) => x.toFixed(3)).join(' to ')})`).join(', ') + '.' : ''}${existsSync(`${DIR}/runs/kto/eval_heldout.json`) ? ' KTO: ' + JSON.stringify(Object.fromEntries(Object.entries(J(`${DIR}/runs/kto/eval_heldout.json`).results).map(([k, v]: any) => [k, +v.auc.toFixed(3)]))) + ' (it fits held-out clips worse than the base: failed run).' : ''}` : ''}
${critic?.variants ? `
## Where the signal is: content, not motion
The critic on ${critic.clips} real clips of ${critic.brands} brands, brands never on both sides: ${Object.entries(critic.variants).map(([k, v]: any) => `${k === 'static' ? 'what is in the frames' : k === 'dyn' ? 'how the shot moves' : 'both'} AUC ${v.auc_brand_heldout} (${v.auc_ci90_brand_bootstrap.join(' to ')})`).join('; ')}. The product path animates a given photo: the content is fixed and a video LoRA can only change the motion, where this data shows no outcome signal.` : ''}
${ctext ? `
## The text critic (the part that can be used before generation)
From the description of a shot alone (critic_text.py; ${ctext.clips} clips, ${ctext.brands} brands, held-out brands excluded): AUC ${ctext.variants.words.auc_brand_heldout} (${ctext.variants.words.auc_ci90_brand_bootstrap.join(' to ')}) with words, ${ctext.variants.clip.auc_brand_heldout} with CLIP text.${ctextExt ? ` On the ${ctextExt.p_words.brands} brands held out of everything (${ctextExt.p_words.n.join(' P / ')} N clips): ${ctextExt.p_words.auc} (${ctextExt.p_words.ci90.join(' to ')}).` : ''} Words leaning performer: ${ctext.words_leaning_performer.slice(0, 14).join(', ')}. Leaning non-performer: ${ctext.words_leaning_non_performer.slice(0, 14).join(', ')}. This is a description of the data (confounded by product category), not a law.` : ''}
${t2v ? `
## Text-only test (no photo: the LoRA is free to change the content)
${t2v.base.n} prompts = descriptions of real shots of held-out brands, same prompt and seed, critic fitted without those brands (AUC ${t2v.critic?.auc_brand_heldout}).

| candidate | P(performer) vs base | shots up / down | fidelity | motion | gate |
|---|---|---|---|---|---|
| base LTX-2.3 | ${t2v.base.mean.p} | | | ${t2v.base.mean.motion} | |
${gateRows(t2v, t2vSt)}
${desc ? `
Does the description carry the signal through generation (base model only, all held-out descriptions)? Clips generated from descriptions of performer shots score ${desc.gen_from_P} against ${desc.gen_from_N} from non-performer shots (difference ${desc.diff}, se ${desc.se} over clips; AUC ${desc.auc}, 90% interval over brands ${(desc.auc_ci90_brand_bootstrap ?? []).join(' to ')}; n ${desc.n.join(' + ')}).` : ''}` : ''}

## Side by side
${st.proof ? `${st.proof.video} (16:9) and ${st.proof.vertical}: base left, ${st.proof.ours} right, same photo, prompt and seed. The montage shows the ${st.proof.montage_ids.length} shots where the critic saw the largest gain; all pairs are in ${st.proof.pairs}.` : 'Not built yet.'}
${st.publish ? `
## Published
${st.publish.file}: ${st.publish.formula}, tested at strength ${st.publish.strength}. Same key format as gl-ltx-v1 (official ltx-trainer LoRA).` : ''}
`;
writeFileSync(`${DIR}/README.md`, md);
console.log(md);
