// The gate: which candidate, if any, is published. No language model decides anything here (Touko, 14:03 EET 3.12.2026: the fine-tune
// learns from "how those ads actually performed, not with some LLM judge"). The rule was written before any candidate was scored.
//   bun gpu/train-ads/gate.ts --round ads-round1
// Every candidate and the base ("v0") generate the same held-out photos with the same prompts and seeds. critic.py then measures each clip:
//   p         P(performer) by the critic. The critic is fitted only on real ads and what actually happened to them (shown 30+ days
//             against stopped within a week; views against the account's own median) and tested on brands it never saw (critic/critic.json).
//   fidelity  CLIP similarity of the frames to the input photo: the product stays the product.
//   motion    mean change between frames: the clip is not frozen.
// Rule: a candidate passes when, against the base on the same shots,
//   1. p rises by more than twice its standard error over the shots,
//   2. fidelity does not fall by more than 0.02 and motion stays above 70% of the base's,
//   3. and, when the random-label control "r" was run, p rises by more than the control's (the gain comes from the labels, not from
//      having trained on ad footage at all).
// Among the passing ones the largest rise in p wins. If none passes, nothing is published and the report says so.
// How much the critic can be trusted is its own brand-held-out AUC, printed with the result: near 0.5 it is close to a coin.
// Scores of learn/judge.ts (a language model), when a scores.jsonl is lying in an eval folder, are copied as reference only.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { RUNS, arg, readJsonl, writeJson } from '../../learn/lib.ts';

const round = arg('round', 'ads-round1')!, DIR = `${RUNS}/learn/${round}`, E = `${DIR}/eval`;
type M = { p: number; fidelity?: number; motion: number };
const J = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const load = (name: string): Map<string, M> | null => existsSync(`${E}/${name}/critic.json`) ? new Map(Object.entries(J(`${E}/${name}/critic.json`) as Record<string, M>).filter(([, v]) => typeof v === 'object')) : null;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, xs.length - 1)); };
const r3 = (x: number) => Math.round(x * 10000) / 10000;
const base = load('v0'); if (!base) throw new Error('no eval/v0/critic.json: run round.ts score first');
const KEYS = ['p', 'fidelity', 'motion'] as const;
const stats = (s: Map<string, M>) => Object.fromEntries(KEYS.map((k) => { const ids = [...s.keys()].filter((i) => base.has(i) && s.get(i)![k] !== undefined && base.get(i)![k] !== undefined), d = ids.map((i) => s.get(i)![k]! - base.get(i)![k]!); return [k, { mean: r3(mean(ids.map((i) => s.get(i)![k]!))), diff: r3(mean(d)), se: r3(sd(d) / Math.sqrt(Math.max(1, d.length))), up: d.filter((x) => x > 0).length, down: d.filter((x) => x < 0).length, n: d.length }]; })) as Record<(typeof KEYS)[number], { mean: number; diff: number; se: number; up: number; down: number; n: number }>;
const baseMean = Object.fromEntries(KEYS.map((k) => [k, r3(mean([...base.values()].map((v) => v[k] ?? 0)))])) as Record<(typeof KEYS)[number], number>;
const names = readdirSync(E).filter((d) => d !== 'v0' && existsSync(`${E}/${d}/critic.json`));
const all = names.map((name) => ({ name, vs_base: stats(load(name)!) }));
// Controls carry no outcome information: r (random labels), s (the shared start, itself a random-label LoRA), rd* (difference of two random halves from the shared start), *_r (a method run with labels shuffled).
// A candidate must beat the best of them.
const isControl = (n: string) => /^(r|s)(\d+)?$|^rd|_r(_\d+)?$/.test(n), isNeg = (n: string) => /^ns?(\d+)?$/.test(n);
const ctrl = all.filter((c) => isControl(c.name)), control = ctrl.length ? Math.max(...ctrl.map((c) => c.vs_base.p.diff)) : null;
const tested = all.filter((c) => !isControl(c.name) && !isNeg(c.name)).length, zB = ((p: number) => { const t = Math.sqrt(-2 * Math.log(p)); return t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t ** 3); })(0.05 / Math.max(1, tested));
const llm = (name: string) => { const p = `${E}/${name}/scores.jsonl`; if (!existsSync(p)) return null; const s = readJsonl<any>(p); return { n: s.length, fidelity: r3(mean(s.map((x) => x.fidelity))), motion: r3(mean(s.map((x) => x.motion))), ad: r3(mean(s.map((x) => x.ad))) }; };
const rows = all.map((c) => {
  const v = c.vs_base, why: string[] = [];
  if (!(v.p.diff > 2 * v.p.se)) why.push('p does not rise beyond its noise');
  if (v.fidelity.n && v.fidelity.diff < -0.02) why.push('fidelity falls');
  if (v.motion.mean < 0.7 * baseMean.motion) why.push('motion collapses');
  if (control !== null && !isControl(c.name) && !(v.p.diff > control)) why.push('no more than the random-label control');
  if (isControl(c.name) || isNeg(c.name)) why.push(isControl(c.name) ? 'control, never published' : 'non-performers only, never published');
  return { ...c, pass: why.length === 0, why, z: v.p.se ? r3(v.p.diff / v.p.se) : 0, pass_after_correction_for_candidates_tried: why.length === 0 && v.p.diff > zB * v.p.se, llm_judge_reference_only: llm(c.name) };
}).sort((a, b) => Number(b.pass) - Number(a.pass) || b.vs_base.p.diff - a.vs_base.p.diff);
const winner = rows.find((r) => r.pass)?.name ?? null;
const critic = existsSync(`${DIR}/critic/critic.json`) ? J(`${DIR}/critic/critic.json`) : existsSync(`${RUNS}/learn/ads-round1/critic/critic.json`) ? J(`${RUNS}/learn/ads-round1/critic/critic.json`) : null;
writeJson(`${DIR}/gate.json`, { round, at: new Date().toISOString(), decided_by: 'critic fitted on real ad outcomes + embedding fidelity + motion; no language model', rule: 'p up by more than 2 standard errors, fidelity not down by more than 0.02, motion above 70% of base, p gain above the random-label control; largest p gain wins',
  critic, base: { n: base.size, mean: baseMean, llm_judge_reference_only: llm('v0') }, random_label_control_p_gain: control, controls: ctrl.map((c) => c.name), candidates_tried: tested, z_needed_after_correction: r3(zB), candidates: rows, winner });
const f = (x: number) => (x > 0 ? '+' : '') + x.toFixed(3);
console.log('| candidate | shots | P(performer) | shots up / down | fidelity | motion | gate |\n|---|---|---|---|---|---|---|');
console.log(`| base LTX-2.3 | ${base.size} | ${baseMean.p} | | ${baseMean.fidelity} | ${baseMean.motion} | |`);
for (const r of rows) console.log(`| ${r.name} | ${r.vs_base.p.n} | ${f(r.vs_base.p.diff)} (se ${r.vs_base.p.se}) | ${r.vs_base.p.up} / ${r.vs_base.p.down} | ${f(r.vs_base.fidelity.diff)} | ${f(r.vs_base.motion.diff)} | ${r.pass ? 'pass' : 'no: ' + r.why.join('; ')} |`);
console.log(`critic: AUC ${critic?.auc_brand_heldout ?? '?'} on brands it never saw (${critic?.clips ?? '?'} real ad clips). winner: ${winner ?? 'none: nothing is published'}`);
