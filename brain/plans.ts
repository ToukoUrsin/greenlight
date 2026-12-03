// brain/plans.ts: the plan stage as a lesson. Five strategists write one concept each through a fixed lens, three judges
// (owner, thumb, truth) score all five from their seat, a creative director decides. Brain reads the judges' scores:
// which lens wins, which hook the thumb judge stops for, how often the seats agree. Judge scores are a stand-in for sales.
import { RUNS, ls, readText, mean, sum, r2 } from './lib.ts';

export const LENSES: Record<number, string> = { 1: 'the first second', 2: 'the customer\'s own words', 3: 'the offer and the moment', 4: 'craft and material', 5: 'the opposite of the category' };
export const SEATS = ['owner', 'thumb', 'truth'] as const;
export type Seat = (typeof SEATS)[number];
export type Plan = { slug: string; at?: string; seats: Partial<Record<Seat, Record<number, number>>>; sums: Record<number, number>; complete: boolean; winner_by_sum: number | null; chosen: number | null; seat_winner: Partial<Record<Seat, number>>; seats_agree: boolean | null; has_plan: boolean; lesson?: string };

const num = (s: string) => Number(s.replace(',', '.'));
const okScore = (x: number) => x >= 1 && x <= 10;
// One judge file -> score per concept number. The judges write their own tables, so the header says which column is which:
// a "score" column, and the concept number in the "concept" column (or in "#" when there is no "concept" column; "rank" is never it).
export function parseJudge(t: string): Record<number, number> {
  const out: Record<number, number> = {};
  let ci = -1, si = -1;
  for (const line of t.split('\n')) {
    if (!line.trim().startsWith('|')) { if (ci >= 0 && Object.keys(out).length) break; ci = si = -1; continue; }
    const cells = line.split('|').slice(1, -1).map((c) => c.replace(/\*/g, '').trim());
    if (ci < 0) {
      const h = cells.map((c) => c.toLowerCase());
      si = h.findIndex((c) => c === 'score');
      ci = h.indexOf('#'); if (ci < 0) ci = h.indexOf('concept'); if (ci < 0) ci = h.indexOf('lens');
      if (si < 0 || ci < 0) ci = si = -1;
      continue;
    }
    if (/^[-: ]+$/.test(cells.join(''))) continue;
    const k = (cells[ci] ?? '').match(/^\W*(?:concept[- ]?)?([1-5])(?!\d)/i), v = (cells[si] ?? '').match(/^(\d{1,2}(?:[.,]\d+)?)\s*(?:\/\s*10)?$/);
    if (k && v && okScore(num(v[1])) && out[Number(k[1])] === undefined) out[Number(k[1])] = num(v[1]);
  }
  return out;
}
const argmax = (o: Record<number, number>): number | null => { const e = Object.entries(o).sort((a, b) => b[1] - a[1]); return e.length && (e.length === 1 || e[0][1] > e[1][1]) ? Number(e[0][0]) : null; };

export function collectPlans(): Plan[] {
  const out: Plan[] = [];
  for (const slug of ls(RUNS + '/biz')) {
    const dir = RUNS + '/biz/' + slug + '/plan', files = ls(dir);
    if (!files.some((f) => /^judge-/.test(f))) continue;
    const seats: Plan['seats'] = {};
    for (const s of SEATS) { const sc = parseJudge(readText(dir + '/judge-' + s + '.md')); if (Object.keys(sc).length >= 4) seats[s] = sc; }
    const have = SEATS.filter((s) => seats[s]), complete = have.length === 3 && [1, 2, 3, 4, 5].every((k) => have.every((s) => seats[s]![k] !== undefined));
    const sums: Record<number, number> = {};
    if (complete) for (const k of [1, 2, 3, 4, 5]) sums[k] = r2(sum(SEATS.map((s) => seats[s]![k])));
    const planMd = readText(dir + '/PLAN.md'), ch = planMd.match(/\bwinner\b[^\d]{0,14}concept[- ]?([1-5])\b/i) ?? planMd.match(/concept[- ]?([1-5])\b[^\n]{0,40}?\bwins\b/i);
    const lesson = planMd.split('\n').find((l) => /^\W*lessons? for (the )?brain/i.test(l))?.replace(/^\W*lessons? for (the )?brain[^:]*:\s*/i, '').trim();
    const seat_winner: Plan['seat_winner'] = {};
    for (const s of have) { const w = argmax(seats[s]!); if (w) seat_winner[s] = w; }
    const sw = SEATS.map((s) => seat_winner[s]);
    out.push({ slug, seats, sums, complete, winner_by_sum: complete ? argmax(sums) : null, chosen: ch ? Number(ch[1]) : null, seat_winner, seats_agree: have.length === 3 && sw.every((x) => x) ? sw.every((x) => x === sw[0]) : null, has_plan: !!planMd, lesson });
  }
  return out;
}

const sd = (x: number[]) => (x.length > 1 ? Math.sqrt(sum(x.map((v) => (v - mean(x)) ** 2)) / (x.length - 1)) : 0);
// A lens leads only if, plan by plan, it beats the runner-up by more than twice the standard error of that difference (paired, 4 plans at least).
function lead(plans: Plan[], val: (p: Plan, k: number) => number | undefined) {
  const rows = [1, 2, 3, 4, 5].map((k) => { const v = plans.map((p) => val(p, k)).filter((x): x is number => typeof x === 'number'); return { k, lens: LENSES[k], n: v.length, mean: v.length ? r2(mean(v)) : null as number | null }; }).filter((r) => r.n > 0).sort((a, b) => (b.mean ?? 0) - (a.mean ?? 0));
  if (rows.length < 2) return { rows, best: null as string | null, level: [] as string[], behind: [] as string[], note: 'no plans judged yet' };
  const paired = (i: number, j: number) => plans.map((p) => { const x = val(p, i), y = val(p, j); return typeof x === 'number' && typeof y === 'number' ? x - y : NaN; }).filter((x) => !Number.isNaN(x));
  const a = rows[0], b = rows[1], n = paired(a.k, b.k).length;
  const vs = rows.slice(1).map((o) => { const d = paired(a.k, o.k), l = d.length ? mean(d) : 0, noise = d.length > 1 ? 2 * sd(d) / Math.sqrt(d.length) : Infinity; return { lens: o.lens, mean: o.mean, lead: r2(l), noise: r2(noise), behind: d.length >= 4 && l > noise }; });
  const level = [a.lens, ...vs.filter((o) => !o.behind).map((o) => o.lens)], behind = vs.filter((o) => o.behind).map((o) => o.lens);
  const best = level.length === 1 ? a.lens : null;
  const note = n < 4 ? 'too few plans to call a lens (' + n + ' judged, 4 needed): ' + a.lens + ' ' + a.mean + ', ' + b.lens + ' ' + b.mean
    : best ? a.lens + ' leads (' + a.mean + ' against ' + b.mean + ' for ' + b.lens + ' over ' + n + ' plans; the lead ' + vs[0].lead + ' is larger than the noise ' + vs[0].noise + ')'
    : behind.length ? level.map((l) => l + ' ' + rows.find((r) => r.lens === l)!.mean).join(' and ') + ' are level (no gap larger than the noise); ' + behind.map((l) => l + ' ' + rows.find((r) => r.lens === l)!.mean).join(', ') + ' ' + (behind.length === 1 ? 'is' : 'are') + ' behind the top one by more than the noise'
    : 'no lens is ahead by more than the noise (' + a.lens + ' ' + a.mean + ' against ' + b.lens + ' ' + b.mean + ', lead ' + vs[0].lead + ', noise ' + vs[0].noise + ', ' + n + ' plans)';
  return { rows, best, level, behind, vs, note };
}

export function planLessons(plans: Plan[], segOf: (slug: string) => string | undefined) {
  const full = plans.filter((p) => p.complete);
  const all = lead(full, (p, k) => p.sums[k]), thumb = lead(plans.filter((p) => p.seats.thumb), (p, k) => p.seats.thumb?.[k]), owner = lead(plans.filter((p) => p.seats.owner), (p, k) => p.seats.owner?.[k]), truth = lead(plans.filter((p) => p.seats.truth), (p, k) => p.seats.truth?.[k]);
  const count = (xs: (number | null | undefined)[]) => { const c: Record<string, number> = {}; for (const x of xs) if (x) c[LENSES[x]] = (c[LENSES[x]] ?? 0) + 1; return c; };
  const agree = plans.filter((p) => p.seats_agree !== null);
  const decided = plans.filter((p) => p.chosen);
  const followed = (s: Seat) => decided.filter((p) => p.seat_winner[s] && p.seat_winner[s] === p.chosen).length;
  return {
    plans: plans.length, judged: full.length, decided: decided.length,
    lens: all, thumb, owner, truth,
    wins_by_sum: count(full.map((p) => p.winner_by_sum)), chosen: count(decided.map((p) => p.chosen)), thumb_top: count(plans.map((p) => p.seat_winner.thumb)), owner_top: count(plans.map((p) => p.seat_winner.owner)), truth_top: count(plans.map((p) => p.seat_winner.truth)),
    seats_agree: { all_three_same: agree.filter((p) => p.seats_agree).length, of: agree.length },
    decision_matches: { owner: followed('owner'), thumb: followed('thumb'), truth: followed('truth'), by_sum: decided.filter((p) => p.winner_by_sum && p.winner_by_sum === p.chosen).length, of: decided.length },
    director_lessons: { n: plans.filter((p) => p.lesson).length, say_generated_product_lost: plans.filter((p) => p.lesson && /generated|redrawn|\bCG\b|invented/i.test(p.lesson)).length },
    by_segment: Object.fromEntries(Object.entries(plans.reduce((g: Record<string, Plan[]>, p) => { (g[segOf(p.slug) ?? 'unknown'] ??= []).push(p); return g; }, {})).map(([s, ps]) => [s, { plans: ps.length, highest_sum: count(ps.map((p) => p.winner_by_sum)), chosen: count(ps.map((p) => p.chosen)) }])),
    by_plan: plans.map((p) => ({ slug: p.slug, segment: segOf(p.slug) ?? null, complete: p.complete, sums: p.sums, seat_winner: Object.fromEntries(Object.entries(p.seat_winner).map(([s, k]) => [s, LENSES[k as number]])), winner_by_sum: p.winner_by_sum ? LENSES[p.winner_by_sum] : null, chosen: p.chosen ? LENSES[p.chosen] : null, lesson: p.lesson ?? null })),
  };
}

if (import.meta.main) { const p = collectPlans(); console.log(JSON.stringify(process.argv.includes('--raw') ? p : planLessons(p, () => undefined), null, 1)); }
