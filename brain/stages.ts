// brain: one function per stage of the loop. Each returns the current policy, the signal it rests on (honestly labelled),
// how much evidence there is, the beliefs that the change log tracks, and the file other lanes read.
import { RUNS, WALL_BAR, readJson, existsSync, mean, sum, r2, r3, spearman, type Belief, type Signal } from './lib.ts';
import { firstScore, bestScore, allViews, templateView, funnels, normSeg, type Ad, type Ev, type Funnel } from './collect.ts';
import { sampleBeta, rng } from '../learn/bandit.ts';
import { isMust, clusterCounts, mustFixes, catsOf, type LessonBook, measure } from './lessons.ts';

export type Stage = { stage: string; question: string; policy: string; signal: Signal; signal_note: string; evidence: Record<string, unknown>; next_signal: string; reads: string[]; writes: string[]; read_by: string[]; beliefs: Belief[]; detail: any };
const CRITIC: Signal = 'critic score (stand-in for sales)';
const smb = (ads: Ad[]) => ads.filter((a) => !a.sponsor);
const pct = (x: number) => Math.round(x * 100) + '%';

// ---------- 1. Who to hunt ----------
// Director's note 13:25 EET: small founder-run online brands with their own product are the first segment, local cafes and bakeries the second; the bandit compares the two. The mapping from hunter's segment names is brain's own.
const ONLINE = new Set(['skincare', 'fragrance', 'supplements', 'candles', 'chocolate', 'tea', 'ceramics', 'design', 'jewellery', 'jewelry', 'fashion', 'cosmetics', 'pantry', 'objects', 'nordic', 'skin', 'body-care', 'online-brand', 'plant-based-meat']);
export function hunt(ads: Ad[], events: Ev[], scout: any, candidates: any[]): Stage {
  const pool = smb(ads), segs = [...new Set([...pool.map((a) => a.segment), ...candidates.filter((c) => c.qualified !== false).map((c) => normSeg(c.segment))].filter((s) => s && s !== 'unknown' && s !== 'tech-launch'))].sort();
  const real = funnels(pool, events, (a) => a.segment, false), test = funnels(pool, events, (a) => a.segment, true);
  const zero: Funnel = { sent: 0, opened: 0, watched: 0, checkout: 0, paid: 0, ads: [] };
  const rows = segs.map((s) => {
    const mine = pool.filter((a) => a.segment === s), scored = mine.filter((a) => !Number.isNaN(bestScore(a)));
    const pass = scored.filter((a) => bestScore(a) >= WALL_BAR).length;
    return { segment: s, dossiers: mine.length, ads: mine.filter((a) => a.has_final).length, critiqued: scored.length, wall_ready: pass, best_score_mean: scored.length ? r2(mean(scored.map(bestScore))) : null,
      real: real[s] ?? zero, test: test[s] ?? zero, scout_prior: scout?.prior?.[s] ?? null, group: ONLINE.has(s) ? 'online brand' : 'local', runs_ads: mine.filter((a) => (a.dossier.own_ads_running ?? 0) > 0).length, share: 0 };
  });
  const sp = rows.map((r) => r.scout_prior).filter((x): x is number => typeof x === 'number'), spMean = scout?.prior_is_ratio ? 1 : sp.length ? mean(sp) : 1;
  // The prior of every segment is the pooled wall-ready rate with the weight of 2 ads, so an untried segment sits at the average, not above the tried ones.
  const allN = sum(rows.map((r) => r.critiqued)), allP = sum(rows.map((r) => r.wall_ready)), p0 = (allP + 1) / (allN + 2), A0 = 2 * p0, B0 = 2 * (1 - p0);
  const u = rng(20261203), draws = 20000, wins = rows.map(() => 0), floor = rows.length ? Math.min(0.05, 0.5 / rows.length) : 0;      // the floors together never take more than half the hunt
  for (let d = 0; d < draws; d++) {
    let best = -1, bi = 0;
    rows.forEach((r, i) => {
      const f = r.real, prior = typeof r.scout_prior === 'number' && spMean > 0 ? r.scout_prior / spMean : 1;
      const v = prior * sampleBeta(A0 + r.wall_ready, B0 + r.critiqued - r.wall_ready, u) * sampleBeta(1 + f.opened, 1 + f.sent - f.opened, u) * sampleBeta(1 + f.watched, 1 + f.opened - f.watched, u) * sampleBeta(1 + f.paid, 1 + f.watched - f.paid, u);
      if (v > best) { best = v; bi = i; }
    });
    wins[bi]++;
  }
  rows.forEach((r, i) => (r.share = r3(floor + (1 - floor * rows.length) * (wins[i] / draws))));
  rows.sort((a, b) => b.share - a.share || a.segment.localeCompare(b.segment));
  const realEvents = events.filter((e) => !e.test).length, realPaid = sum(rows.map((r) => r.real.paid)), critN = sum(rows.map((r) => r.critiqued));
  const share = Object.fromEntries(rows.map((r) => [r.segment, r.share]));

  // Which dossier signals predict an ad that scores well? (first-round critic score, so fix rounds do not hide a weak dossier)
  const scored = pool.filter((a) => !Number.isNaN(firstScore(a)));
  const feats: [string, string, (a: Ad) => boolean][] = [
    ['trigger', 'a dated reason to buy now (news, launch, season)', (a) => a.dossier.trigger],
    ['quotes3', '3 or more ad-safe verbatim customer quotes', (a) => a.dossier.ad_safe_quotes >= 3],
    ['photos5', '5 or more clean product or place photos', (a) => a.dossier.photos >= 5],
    ['own_ads', 'already runs ads in the Meta Ad Library', (a) => (a.dossier.own_ads_running ?? 0) > 0],
    ['hunter80', "hunter's own score 80 or more", (a) => (a.dossier.score ?? 0) >= 80],
  ];
  const signals = feats.map(([key, label, f]) => {
    const y = scored.filter(f).map(firstScore), n = scored.filter((a) => !f(a)).map(firstScore);
    const enough = y.length >= 4 && n.length >= 4, diff = y.length && n.length ? r2(mean(y) - mean(n)) : null, noise = enough ? r2(2 * Math.sqrt(sdv(y) ** 2 / y.length + sdv(n) ** 2 / n.length)) : null;      // twice the standard error of the difference
    return { key, label, with: { n: y.length, first_round_mean: y.length ? r2(mean(y)) : null }, without: { n: n.length, first_round_mean: n.length ? r2(mean(n)) : null }, diff,
      noise, verdict: !enough ? 'too little evidence (need 4 and 4)' : Math.abs(diff!) <= noise! ? 'no clear effect' : Math.abs(diff!) < 1.5 * noise! ? (diff! > 0 ? 'helps' : 'hurts') + ' at the edge of the noise (' + diff + ' against ' + noise + '; 5 dossier signals were tested, so a hit this close to the noise may be chance; the films without are mostly cheap template-fast films, so the mode may be the cause)' : diff! > 0 ? 'helps' : 'hurts' };
  });
  const rho = spearman(scored.map((a) => a.dossier.score ?? 0), scored.map(firstScore));

  const RUNS_ADS_BOOST = 1.5;      // director's rule 13:25 EET: a business that already runs ads goes first (designed, not learned)
  // Who is next. (a) dossiers without a film, by evidence depth times the segment share; (b) hunted candidates without a dossier.
  const depth = (a: Ad) => Math.min(a.dossier.ad_safe_quotes, 5) * 2 + Math.min(a.dossier.usable_photos ?? a.dossier.photos, 6) + (a.dossier.trigger ? 3 : 0) + (a.dossier.deep ? 2 : 0);
  const film_next = pool.filter((a) => !a.has_final && a.dossier.show_ok !== false && a.dossier.makes_own !== false).map((a) => ({ slug: a.slug, segment: a.segment, depth: depth(a), ad_safe_quotes: a.dossier.ad_safe_quotes, photos: a.dossier.usable_photos ?? a.dossier.photos, trigger: a.dossier.trigger, runs_ads: a.dossier.own_ads_running ?? 0, rank: r2(depth(a) * (0.5 + (share[a.segment] ?? floor) * rows.length / 2) * ((a.dossier.own_ads_running ?? 0) > 0 ? RUNS_ADS_BOOST : 1)) })).sort((p, q) => q.rank - p.rank).slice(0, 15);
  const dom = (u: any) => String(u ?? '').replace(/^https?:\/\/(www\.|en\.|fi\.|shop\.)?/, '').split('/')[0].toLowerCase();
  const have = new Set(ads.map((a) => a.name.toLowerCase())), haveSlug = new Set(ads.map((a) => a.slug)), haveDom = new Set(ads.map((a) => dom(a.url)).filter(Boolean));
  const seen = new Set<string>();
  const hunt_next = candidates.filter((c) => c.qualified !== false && c.url && !haveDom.has(dom(c.url)) && !haveSlug.has(dom(c.url).split('.')[0].replace(/[^a-z0-9]/g, '')) && !have.has(String(c.name ?? '').toLowerCase()) && !haveSlug.has(String(c.name ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''))).filter((c) => { const k = String(c.url).replace(/^https?:\/\/(www\.)?/, '').split('/')[0]; if (seen.has(k)) return false; seen.add(k); return true; })
    .map((c) => ({ name: c.name, url: c.url, segment: normSeg(c.segment), city: c.city, hunter_score: c.score, rank: r2((c.score ?? 0) * (0.5 + (share[normSeg(c.segment)] ?? floor) * rows.length / 2)) })).sort((p, q) => q.rank - p.rank).slice(0, 20);

  const signal: Signal = realPaid > 0 ? 'real sales' : CRITIC;
  const groups = ['online brand', 'local'].map((g) => { const rs = rows.filter((r) => r.group === g), cr = sum(rs.map((r) => r.critiqued)), wr = sum(rs.map((r) => r.wall_ready)); const sc = pool.filter((a) => (ONLINE.has(a.segment) ? 'online brand' : 'local') === g).map(bestScore).filter((x) => !Number.isNaN(x));
    return { group: g, segments: rs.map((r) => r.segment), dossiers: sum(rs.map((r) => r.dossiers)), critiqued: cr, wall_ready: wr, best_score_mean: sc.length ? r2(mean(sc)) : null, runs_ads: sum(rs.map((r) => r.runs_ads)), share: r3(sum(rs.map((r) => r.share))), buyer_pages: sum(rs.map((r) => r.real.sent)), real_paid: sum(rs.map((r) => r.real.paid)) }; });
  const bt = scout?.backtest, p10 = bt?.model?.precision_at_10, auc = bt?.model?.auc;
  const modelVerdict = !p10 ? null : p10.scout_oof > p10.random_p95 ? 'beats random picking' : p10.scout_oof > p10.random_mean ? 'above the random average, inside what random picking reaches 1 time in 20' : 'no better than random picking';
  const runsAds = pool.filter((a) => (a.dossier.own_ads_running ?? 0) > 0), ownSig = signals.find((x) => x.key === 'own_ads');
  const priorSegs = rows.filter((r) => typeof r.scout_prior === 'number');
  const top = rows.slice(0, 3).map((r) => r.segment + ' ' + pct(r.share));
  const untried = rows.filter((r) => r.critiqued === 0 && r.real.sent === 0), proven = rows.filter((r) => r.wall_ready > 0 || r.real.paid > 0), losing = rows.filter((r) => r.critiqued >= 2 && r.wall_ready === 0 && r.real.paid === 0);
  const wallAds = pool.filter((a) => bestScore(a) >= WALL_BAR), wallTpl = wallAds.filter((a) => (templateView(a)?.lastScore ?? 0) >= WALL_BAR).length;
  const confound = wallAds.length ? ' Caution: ' + wallTpl + ' of the ' + wallAds.length + ' ads over the Wall bar got there on the template critic\'s scale; studio films are scored by other, stricter critics, so a segment\'s count mostly shows which mode its films were made in, not the segment.' : '';
  const policyText = 'Split the next hunt by segment (every segment keeps at least ' + pct(floor) + '). ' + (proven.length ? 'Ahead so far, on ' + Math.min(...proven.map((r) => r.critiqued)) + ' to ' + Math.max(...proven.map((r) => r.critiqued)) + ' ads per segment (not proof): ' + proven.map((r) => r.segment + ' ' + pct(r.share) + ' (' + r.wall_ready + ' of ' + r.critiqued + ' ads over the Wall bar)').join(', ') + '. ' : 'No segment has an ad over the Wall bar yet. ') + (untried.length ? 'Untried, so explored (nothing is known, so the chance is widest): ' + untried.map((r) => r.segment + ' ' + pct(r.share)).join(', ') + '. ' : '') + (losing.length ? 'Losing share: ' + losing.map((r) => r.segment + ' ' + pct(r.share) + ' (0 of ' + r.critiqued + ')').join(', ') + '. ' : '') + 'Inside a segment, film the business with the deepest evidence first.' + confound;
  const beliefs: Belief[] = [
    { key: 'hunt.split', stage: 'hunt', value: { proven: proven.map((r) => r.segment).sort(), untried: untried.map((r) => r.segment).sort(), losing: losing.map((r) => r.segment).sort() }, text: policyText, signal, n: critN + realEvents },
    ...rows.filter((r) => r.critiqued > 0 || r.real.sent > 0).map((r): Belief => ({ key: 'hunt.share.' + r.segment, stage: 'hunt', value: Math.round(r.share * 20) / 20, text: r.segment + ' gets about ' + pct(Math.round(r.share * 20) / 20) + ' of the next hunt (' + r.wall_ready + ' of ' + r.critiqued + ' ads wall-ready; real opens ' + r.real.opened + ', paid ' + r.real.paid + ')', signal: r.real.paid > 0 ? 'real sales' : CRITIC, n: r.critiqued + r.real.sent })),
    ...signals.map((s): Belief => ({ key: 'hunt.signal.' + s.key, stage: 'hunt', value: s.verdict, text: s.label + ': ' + s.verdict + (s.diff != null ? ' (' + (s.diff > 0 ? '+' : '') + s.diff + ' on the first-round score, ' + s.with.n + ' with, ' + s.without.n + ' without)' : ''), signal: CRITIC, n: s.with.n + s.without.n })),
    { key: 'hunt.prior', stage: 'hunt', value: bt ? Object.fromEntries(priorSegs.map((r) => [r.segment, Math.round((r.scout_prior as number) * 10) / 10])) : 'flat',
      text: bt ? 'segment prior from the scout backtest (Keenable Time Machine as of ' + String(bt.as_of).slice(0, 10) + ', ' + bt.businesses + ' businesses, ' + bt.invests + ' were seen running Meta ads that started after that date, or expanding, by today (scout\'s label; a business that only rotated its creatives also counts), base rate ' + pct(bt.base_rate) + '), shrunk to the pooled rate with the weight of 20 businesses: ' + (priorSegs.map((r) => r.segment + ' x' + r2(r.scout_prior as number) + ' (' + bt.segments[r.segment].invests + ' of ' + bt.segments[r.segment].n + ')').join(', ') || 'none of our segments is in the backtest yet') + '. Segments the backtest did not cover stay at x1.' : 'no backtest prior yet: every segment starts equal', signal: bt ? 'backtest' : 'designed (no data)', n: bt?.businesses ?? 0 },
    ...(modelVerdict ? [{ key: 'hunt.scout_model', stage: 'hunt', value: modelVerdict, text: "scout's propensity model (" + bt.model.label + '): ' + pct(p10.scout_oof) + ' of its top 10 (' + Math.round(p10.scout_oof * 10) + ' businesses) carry the started-ads label a year later, against ' + pct(p10.random_mean) + ' for random picks (1 random draw in 20 reaches ' + pct(p10.random_p95) + ')' + (auc ? '; AUC ' + auc.scout_oof + ' against ' + auc.naive_mentions + ' for plain web visibility' : '') + '. Verdict: ' + modelVerdict + ' (the model was chosen among 5 variants on the same folds, so even this is optimistic). So brain takes the segment rates from the backtest and does not yet rank single businesses by the model.', signal: 'backtest' as Signal, n: bt.businesses } as Belief] : []),
    { key: 'hunt.runs_ads_rule', stage: 'hunt', value: 'runs ads first (x' + RUNS_ADS_BOOST + ')', text: "director's rule (13:25 EET, from one seller's self-reported figures, not our result): a business that already runs paid ads goes first. " + runsAds.length + ' of ' + pool.length + ' dossiers run ads now; they get x' + RUNS_ADS_BOOST + ' in film_next. Our own evidence so far: ' + (ownSig ? ownSig.verdict + ' (' + ownSig.with.n + ' critiqued ads with, ' + ownSig.without.n + ' without)' : 'none') + '.', signal: 'designed (no data)', n: runsAds.length },
    { key: 'hunt.groups', stage: 'hunt', value: Object.fromEntries(groups.map((g) => [g.group, g.wall_ready + ' of ' + g.critiqued])), text: groups.map((g) => g.group + ': ' + g.wall_ready + ' of ' + g.critiqued + ' critiqued ads over the Wall bar' + (g.best_score_mean != null ? ', mean ' + g.best_score_mean : '') + ', ' + g.dossiers + ' dossiers, ' + pct(g.share) + ' of the next hunt').join('; ') + '. The two groups score the same; the share differs only because ' + groups[0].segments.length + ' of ' + rows.length + ' segments are online brands, several of them untried (each untried segment keeps an exploration share), not because online brands did better.', signal: CRITIC, n: sum(groups.map((g) => g.critiqued)) },
  ];
  return { stage: 'hunt', question: 'Who do we make the next ad for?',
    policy: policyText,
    signal, signal_note: 'Thompson sampling over: scout prior (' + (bt ? 'backtest on Keenable Time Machine, ' + bt.businesses + ' businesses' : 'none yet') + ') x chance our ad for that segment reaches the Wall bar ' + WALL_BAR + ' (critic score, ' + critN + ' ads) x open, watch-through and paid rates from real events (' + realEvents + ' real events, ' + realPaid + ' real payments). Test events are counted apart and never move the split.',
    evidence: { segments: rows.length, dossiers: pool.length, ads_critiqued: critN, real_events: realEvents, real_paid: realPaid, test_events: events.length - realEvents, hunter_score_vs_critic_spearman: Number.isNaN(rho) ? null : r2(rho), candidates_waiting: hunt_next.length, backtest_businesses: bt?.businesses ?? 0, dossiers_running_ads: runsAds.length },
    next_signal: 'real opens, watch-throughs and payments per segment (CREEM webhooks), and after that what Keenable sees the business do: started video ads, our film or its idea in their Ad Library or channels, a changed site. Nothing has been sent to any business, so none of it exists yet',
    reads: ['RUNS/biz/*/dossier.json', 'RUNS/biz/*/critique.json', 'web /api/events', 'RUNS/scout/* (when it exists)', 'RUNS/hunter/candidates.jsonl'], writes: ['RUNS/brain/hunt.json'], read_by: ['hunter (segment split, next businesses)', 'scout (prior check)'],
    beliefs, detail: { segments: rows, signals, hunter_score_vs_first_round_critic: { spearman: Number.isNaN(rho) ? null : r2(rho), n: scored.length }, film_next, hunt_next, groups, scout: scout ? { backtest: bt ?? null, next: scout.next ?? null, monitors: scout.monitors ?? [], monitor_results: scout.monitor_results ?? null } : null } };
}

// ---------- 2. What to make ----------
type ArmRow = { arm: string; n: number; mean: number; shrunk: number; sd: number | null; slugs: string[] };
const sdv = (x: number[]) => (x.length > 1 ? Math.sqrt(sum(x.map((v) => (v - mean(x)) ** 2)) / (x.length - 1)) : 0);
function arms<T extends { slug: string }>(ads: T[], key: (a: T) => string | undefined, val: (a: T) => number): { rows: ArmRow[]; best: string | null; note: string } {
  const g: Record<string, { v: number[]; slugs: string[] }> = {}, all: number[] = [];
  for (const a of ads) { const k = key(a), v = val(a); if (!k || Number.isNaN(v)) continue; (g[k] ??= { v: [], slugs: [] }).v.push(v); g[k].slugs.push(a.slug); all.push(v); }
  const gm = mean(all), K = 3;    // shrink every arm toward the overall mean with the weight of 3 films, so one lucky film cannot crown an arm
  const rows = Object.entries(g).map(([arm, x]) => ({ arm, n: x.v.length, mean: r2(mean(x.v)), shrunk: r2((gm * K + sum(x.v)) / (K + x.v.length)), sd: x.v.length > 1 ? r2(sdv(x.v)) : null, slugs: x.slugs })).sort((a, b) => b.shrunk - a.shrunk);
  const ok = rows.filter((r) => r.n >= 3);
  // A winner needs a lead over the runner-up that is larger than twice the standard error of the difference, so two more films cannot flip it.
  const lead = ok.length >= 2 ? ok[0].mean - ok[1].mean : 0, noise = ok.length >= 2 ? 2 * Math.sqrt((ok[0].sd ?? 0) ** 2 / ok[0].n + (ok[1].sd ?? 0) ** 2 / ok[1].n) : 0;
  const best = ok.length >= 2 && lead >= 0.2 && lead > noise ? ok[0].arm : null;
  return { rows, best, note: best ? best + ' leads (' + ok[0].mean + ' against ' + ok[1].mean + ', ' + ok[0].n + ' and ' + ok[1].n + ' films; the lead ' + r2(lead) + ' is larger than the noise ' + r2(noise) + ')' : ok.length < 2 ? 'fewer than two options have 3 films: keep trying all of them' : 'no option is ahead by more than the noise (' + ok[0].arm + ' ' + ok[0].mean + ' against ' + ok[1].arm + ' ' + ok[1].mean + ', lead ' + r2(lead) + ', noise ' + r2(noise) + '): keep trying all of them' };
}
export function creative(ads: Ad[], events: Ev[], plan?: any): Stage {
  // The storyboard belongs to the template film, so board choices are judged on the pipeline critic's first round only.
  const tv = (a: Ad) => templateView(a), tFirst = (a: Ad) => tv(a)?.firstScore ?? NaN;
  const pool = ads.filter((a) => a.board && !Number.isNaN(tFirst(a)));
  const hookScore = (a: Ad) => { const s = (tv(a)?.first ?? []).map((c) => c.scores?.hook).filter((x): x is number => typeof x === 'number'); return s.length ? mean(s) : NaN; };
  const dominant = (a: Ad) => { const e = Object.entries(a.board!.route_s).filter(([k]) => k !== 'type-mg').sort((p, q) => q[1] - p[1])[0]; return e ? e[0] : 'type-mg only'; };
  const named = (a: Ad) => (a.board!.hook_type === 'unnamed' || a.board!.hook_type === 'unknown' ? undefined : a.board!.hook_type);
  const dims = {
    hook: arms(pool, named, hookScore),      // only boards the director has named (Storyboard.hook_type); an unnamed board stays out
    first_shot: arms(pool, (a) => a.board!.first_shot, hookScore),
    length: arms(pool, (a) => (a.board!.duration_s <= 14 ? '12-14 s' : a.board!.duration_s <= 17 ? '15-17 s' : '18-20 s'), tFirst),
    route: arms(pool, dominant, tFirst),
    mode: arms(allViews(ads).filter((v) => !Number.isNaN(v.firstScore)), (v) => (v.mode === 'studio' ? 'studio (film agent)' : v.mode), (v) => v.firstScore),
  };
  if (!dims.mode.rows.some((r) => r.arm.startsWith('studio'))) { dims.mode.best = null; dims.mode.note = 'studio films have no critic score on disk yet, so template against studio cannot be called (template fast ' + (dims.mode.rows.find((r) => r.arm === 'template fast')?.mean ?? 'n/a') + ', template normal ' + (dims.mode.rows.find((r) => r.arm === 'template normal')?.mean ?? 'n/a') + ' on the first round)'; }
  // Does the lens the plan stage chose show in the finished film? First-round studio critic score by chosen lens.
  const lensOf = new Map<string, string>(((plan?.by_plan ?? []) as any[]).filter((p) => p.chosen).map((p) => [p.slug, p.chosen]));
  const lensFilms = arms(allViews(ads).filter((v) => v.source === 'studio-critic' && !Number.isNaN(v.firstScore) && lensOf.has(v.slug)), (v) => lensOf.get(v.slug), (v) => v.firstScore);
  if (lensFilms.rows.length) (dims as any).plan_lens_in_film = lensFilms;
  const realHook = funnels(ads.filter((a) => a.board), events, named, false), testHook = funnels(ads.filter((a) => a.board), events, named, true);
  const realWatched = sum(Object.values(realHook).map((f) => f.watched));
  const total = sum(dims.hook.rows.map((r) => Math.max(0.01, r.shrunk)));
  const hook_priors = dims.hook.rows.map((r) => ({ hook_type: r.arm, films: r.n, critic_hook_score: r.mean, shrunk: r.shrunk, weight: r3(Math.max(0.01, r.shrunk) / total), real: realHook[r.arm] ?? null, test: testHook[r.arm] ?? null }));
  const label: Record<string, string> = { plan_lens_in_film: 'the plan lens of the finished film (first-round critic score)', hook: 'how the ad opens', first_shot: 'the kind of first shot', length: 'length', route: 'the main footage route', mode: 'template or studio' };
  const beliefs: Belief[] = Object.entries(dims).map(([k, d]): Belief => ({ key: 'creative.' + k, stage: 'creative', value: d.best, text: label[k] + ': ' + d.note, signal: CRITIC, n: sum(d.rows.map((r) => r.n)) }));
  const lead = Object.entries(dims).filter(([, d]) => d.best).map(([k, d]) => label[k] + ' = ' + d.best);
  // The plan stage: five concepts per business, each through a fixed lens, scored by three judges (owner, thumb, truth).
  const JUDGE = 'judge score (stand-in for sales)' as const, cnt = (o: Record<string, number>) => Object.entries(o).sort((p, q) => q[1] - p[1]).map(([k, v]) => k + ' ' + v).join(', ') || 'none';
  const lensVal = (x: any) => x.best ?? { level: [...x.level].sort(), behind: [...x.behind].sort() };
  if (plan && plan.judged > 0) {
    beliefs.push({ key: 'creative.plan_lens', stage: 'creative', value: lensVal(plan.lens), text: 'plan stage, ' + plan.judged + ' plans of five concepts, each scored by three judges (owner, thumb, truth; sum of 30): ' + plan.lens.note + '. Highest sum per plan: ' + cnt(plan.wins_by_sum) + '. Chosen by the creative director (' + plan.decided + ' decided): ' + cnt(plan.chosen), signal: JUDGE, n: plan.judged });
    beliefs.push({ key: 'creative.thumb_lens', stage: 'creative', value: lensVal(plan.thumb), text: 'the thumb judge (does a viewer stop in the first second), ' + plan.thumb.rows[0].n + ' plans: ' + plan.thumb.note + '. Its first pick per plan: ' + cnt(plan.thumb_top) + '. The owner judge puts first: ' + cnt(plan.owner_top) + '; the truth judge: ' + cnt(plan.truth_top), signal: JUDGE, n: plan.thumb.rows[0].n });
    beliefs.push({ key: 'creative.plan_seats', stage: 'creative', value: plan.seats_agree.all_three_same + ' of ' + plan.seats_agree.of, text: 'the three judges put the same concept first in ' + plan.seats_agree.all_three_same + ' of ' + plan.seats_agree.of + ' plans. Of ' + plan.decision_matches.of + ' decisions, ' + plan.decision_matches.by_sum + ' took the highest sum; the choice was the first pick of the owner judge in ' + plan.decision_matches.owner + ', of the thumb judge in ' + plan.decision_matches.thumb + ', of the truth judge in ' + plan.decision_matches.truth, signal: JUDGE, n: plan.seats_agree.of });
    if (plan.director_lessons.n) beliefs.push({ key: 'creative.plan_notes', stage: 'creative', value: plan.director_lessons.say_generated_product_lost + ' of ' + plan.director_lessons.n, text: 'the creative directors left ' + plan.director_lessons.n + ' notes for brain in PLAN.md; ' + plan.director_lessons.say_generated_product_lost + ' of them say a generated, redrawn or invented product or place lost points with the judges, which is the same fault as craft rule BL-01 and as the fidelity drop of the first LoRA', signal: JUDGE, n: plan.director_lessons.n });
  }
  const planLine = plan && plan.judged > 0 ? ' Plan stage (' + plan.judged + ' plans, judge scores): ' + (plan.lens.best ? 'the lens "' + plan.lens.best + '" leads.' : plan.lens.behind.length ? 'the lenses ' + plan.lens.level.map((l: string) => '"' + l + '"').join(' and ') + ' are level at the top; ' + plan.lens.behind.map((l: string) => '"' + l + '"').join(', ') + ' scored lower by more than the noise.' : 'no lens is ahead by more than the noise.') + ' ' + (plan.thumb.best ? 'The thumb judge stops most for "' + plan.thumb.best + '".' : 'The thumb judge has no clear favourite.') : '';

  return { stage: 'creative', question: 'What ad do we make for them?',
    policy: (lead.length ? 'Prefer: ' + lead.join('; ') + '. Everything else stays open and keeps being tried.' : 'No creative choice in the finished films is clearly ahead yet: the director keeps trying every hook type, first shot, length and route.') + planLine,
    signal: realWatched > 0 ? 'real sales' : CRITIC, signal_note: 'First-round critic score per film (' + pool.length + ' films with a storyboard and a critique); for the hook and the first shot the critic\'s own hook sub-score. Each option is pulled toward the overall mean with the weight of 3 films. Real watch-throughs per hook type: ' + realWatched + '.',
    evidence: { films: pool.length, plans_judged: plan?.judged ?? 0, real_watch_throughs: realWatched, options: Object.fromEntries(Object.entries(dims).map(([k, d]) => [k, d.rows.length])) },
    next_signal: 'watch-through and payment per hook type from the buyer pages (the web lane already records progress 25/50/75 and complete)',
    reads: ['RUNS/biz/*/storyboard.json', 'RUNS/biz/*/critique.json', 'RUNS/biz/*/studio/review/critic-*.md', 'RUNS/biz/*/plan/judge-*.md', 'RUNS/biz/*/plan/PLAN.md', 'web /api/events'], writes: ['RUNS/brain/creative.json'], read_by: ['director (hook priors, first shot, length)', 'plan stage (which lens the judges reward)', 'studio (route mix)'],
    beliefs, detail: { ...dims, hook_priors, plan: plan ?? null } };
}

// ---------- 3. How to make it ----------
export function craft(ads: Ad[], book: LessonBook): Stage {
  const fixes = mustFixes(ads), counts = clusterCounts(fixes), m = measure(ads, book);
  const films = new Set(fixes.map((f) => f.slug)).size, adopted = book.lessons.filter((l) => l.adopted_at);
  const top = counts.filter((c) => c.cat !== 'other' && c.cat !== 'unlabelled').slice(0, 5);
  const firsts = allViews(ads).filter((v) => !Number.isNaN(v.firstScore));
  const rounds = allViews(ads).filter((v) => !Number.isNaN(v.firstScore) && !Number.isNaN(v.lastScore) && v.first[0].round !== v.last[0].round);
  const gain = rounds.length ? r2(mean(rounds.map((v) => v.lastScore - v.firstScore))) : null;
  // The two studio critics look through different lenses. Which one is stricter, and what does each find?
  const lensOf = (src: string) => src.split(':')[1] ?? null;
  const both = ads.map((a) => { const r1 = a.critiques.filter((c) => c.source === 'studio-critic' && c.round === 1 && !Number.isNaN(c.score)), A = r1.find((c) => c.critic === 'truth-and-brand'), B = r1.find((c) => c.critic === 'viewers-eye'); return A && B ? { slug: a.slug, segment: a.segment, truth: A.score, eye: B.score } : null; }).filter((x): x is { slug: string; segment: string; truth: number; eye: number } => !!x);
  const lensCats: Record<string, Record<string, number>> = {};
  for (const f of fixes) { const l = lensOf(f.source); if (!l || l === 'critic') continue; for (const c of catsOf(f)) ((lensCats[l] ??= {})[c] = (lensCats[l][c] ?? 0) + 1); }
  // How often each kind of must-fix shows up on the first critic round, template films against studio films: what the studio way already designed out, and what it did not.
  const incidence = (src: 'pipeline-critic' | 'studio-critic') => { const vs = allViews(ads).filter((v) => v.source === src && v.first.some((c) => c.critic !== 'revise-note' && c.critic !== 'done.jsonl' && (c.fixes.length > 0 || !Number.isNaN(c.score)))), by: Record<string, number> = {};
    for (const v of vs) for (const c of new Set(v.first.flatMap((x) => x.fixes.filter(isMust).flatMap(catsOf)))) by[c] = (by[c] ?? 0) + 1; return { n: vs.length, by }; };
  const incT = incidence('pipeline-critic'), incS = incidence('studio-critic');
  const byMode = [...new Set([...Object.keys(incT.by), ...Object.keys(incS.by)])].filter((c) => c !== 'other' && c !== 'unlabelled').map((c) => ({ cat: c, lesson: book.lessons.find((l) => l.cat === c)?.id ?? null, template: incT.by[c] ?? 0, template_n: incT.n, studio: incS.by[c] ?? 0, studio_n: incS.n, template_share: incT.n ? r2((incT.by[c] ?? 0) / incT.n) : null, studio_share: incS.n ? r2((incS.by[c] ?? 0) / incS.n) : null })).sort((p, q) => (q.studio_share ?? 0) - (p.studio_share ?? 0));
  const lensGap = both.length ? r2(mean(both.map((x) => x.eye - x.truth))) : null, binding = both.filter((x) => x.eye < x.truth).length;
  const lens = { films: both.length, truth_and_brand_mean: both.length ? r2(mean(both.map((x) => x.truth))) : null, viewers_eye_mean: both.length ? r2(mean(both.map((x) => x.eye))) : null, gap_eye_minus_truth: lensGap, eye_is_lower_in: binding, by_film: both,
    top_findings: Object.fromEntries(Object.entries(lensCats).map(([l, m]) => [l, Object.entries(m).filter(([c]) => c !== 'other' && c !== 'unlabelled').sort((p, q) => q[1] - p[1]).slice(0, 4).map(([c, n]) => c + ' ' + n)])) };
  const beliefs: Belief[] = [
    { key: 'craft.top_must_fixes', stage: 'craft', value: top.slice(0, 3).map((c) => c.cat).sort(), text: 'the critics\' most common must-fixes: ' + top.slice(0, 3).map((c) => c.label + ' (' + c.films.length + ' films)').join('; '), signal: CRITIC, n: fixes.length },
    { key: 'craft.lessons', stage: 'craft', value: book.lessons.map((l) => l.id), text: book.lessons.length + ' rules proposed for the craft brief' + (book.lessons.length ? ': ' + book.lessons.map((l) => l.id + ' ' + l.cat).join(', ') : ''), signal: CRITIC, n: fixes.length },
    { key: 'craft.adopted', stage: 'craft', value: adopted.map((l) => l.id), text: adopted.length + ' of ' + book.lessons.length + ' rules are in the film agent\'s brief', signal: CRITIC, n: adopted.length },
    { key: 'craft.lessons_work', stage: 'craft', value: m.verdict, text: 'lessons before and after: ' + m.verdict + ' (before ' + m.before.films + ' films mean ' + (m.before.first_round_mean ?? 'n/a') + ', after ' + m.after.films + ' films mean ' + (m.after.first_round_mean ?? 'n/a') + ')', signal: CRITIC, n: m.before.films + m.after.films },
    ...(both.length >= 3 ? [{ key: 'craft.lens', stage: 'craft', value: Math.abs(lensGap!) < 0.3 ? 'the two critics agree' : lensGap! < 0 ? "the viewer's eye is the stricter critic" : 'truth and brand is the stricter critic', text: 'studio critics on the first round, ' + both.length + ' films with both: truth and brand ' + lens.truth_and_brand_mean + ', the viewer\'s eye ' + lens.viewers_eye_mean + ' (the eye is lower in ' + binding + ' of ' + both.length + '). Truth and brand finds most: ' + (lens.top_findings['truth-and-brand'] ?? []).join(', ') + '; the eye: ' + (lens.top_findings['viewers-eye'] ?? []).join(', '), signal: CRITIC, n: both.length } as Belief] : []),
    ...(incS.n >= 3 && incT.n >= 3 ? [{ key: 'craft.studio_still_has', stage: 'craft', value: byMode.filter((x) => (x.studio_share ?? 0) >= 0.5).map((x) => x.cat).sort(), text: 'share of films with each must-fix on the first critic round, studio films (' + incS.n + ') against template films (' + incT.n + '): ' + byMode.slice(0, 7).map((x) => x.cat + (x.lesson ? ' (' + x.lesson + ')' : '') + ' ' + pct(x.studio_share ?? 0) + ' against ' + pct(x.template_share ?? 0)).join(', ') + '. Different critics wrote the two sets, so read the order, not the exact gap.', signal: CRITIC, n: incS.n + incT.n } as Belief] : []),
    { key: 'craft.fix_round_gain', stage: 'craft', value: gain == null ? null : gain >= 0.3 ? 'fix rounds help' : gain <= -0.3 ? 'fix rounds hurt' : 'fix rounds do not move the score', text: gain == null ? 'no film has two critic rounds yet' : 'a critic fix round moves the score by ' + (gain > 0 ? '+' : '') + gain + ' on average (' + rounds.length + ' films)', signal: CRITIC, n: rounds.length },
  ];
  return { stage: 'craft', question: 'How do we make it well?',
    policy: book.lessons.length ? 'Every film agent gets the ' + book.lessons.length + ' rules in brain/LESSONS.md before it starts (' + adopted.length + ' are in the brief now). The top problems to design out: ' + top.slice(0, 3).map((c) => c.label).join('; ') + '.' : 'No rules yet. The top problems so far: ' + top.slice(0, 3).map((c) => c.label).join('; ') + '.',
    signal: CRITIC, signal_note: fixes.length + ' must-fixes (blocker or major) from ' + films + ' films, each given one root-cause category by Fable (keyword fallback for new ones) and the recurring categories written into rules. Sources: the fixes of the pipeline critic, the files of the studio critics, and the revision notes sent to film agents (a producer merging the two critics, or the director). Measured on first-round critic scores only.',
    evidence: { must_fixes: fixes.length, films_with_must_fixes: films, films_with_first_round_score: firsts.length, first_round_mean: firsts.length ? r2(mean(firsts.map((v) => v.firstScore))) : null, lessons: book.lessons.length, adopted: adopted.length, films_made_with_lessons: m.after.films },
    next_signal: 'the same measurement on watch-through: do films made after a rule lose fewer viewers at the second the rule is about',
    reads: ['RUNS/biz/*/critique.json', 'RUNS/biz/*/round1/critique.json', 'RUNS/biz/*/studio/review/critic-*.md', 'RUNS/films/done.jsonl', 'RUNS/biz/*/studio/prompt.md (revision notes)', 'RUNS/biz/*/studio/agent.*.jsonl (did the agent read the rules)', 'studio/FILM_AGENT.md'], writes: ['brain/LESSONS.md', 'brain/LESSONS.brief.md', 'RUNS/brain/lessons.json'], read_by: ['studio (craft brief)', 'director (the 13:05 points came from the same kind of look)'],
    beliefs, detail: { clusters: counts, lessons: book.lessons, lens, first_round_must_fixes_by_mode: byMode, measured: m, fix_rounds: rounds.map((v) => ({ slug: v.slug, mode: v.mode, first: r2(v.firstScore), last: r2(v.lastScore) })) } };
}

// ---------- 4. The models ----------
export function models(ads: Ad[], events: Ev[], learn: any): Stage {
  const realBy = new Map<string, { watched: boolean; paid: boolean }>();
  for (const e of events) { if (e.test) continue; const x = realBy.get(e.slug) ?? realBy.set(e.slug, { watched: false, paid: false }).get(e.slug)!; if (e.type === 'complete') x.watched = true; if (e.type === 'paid') x.paid = true; }
  const realWatched = [...realBy.values()].filter((x) => x.watched).length, realPaid = [...realBy.values()].filter((x) => x.paid).length;
  // Clip-level labels from the critics, in context: an LTX-made shot inside a critiqued ad that no must-fix points at is a keeper; a flagged one is a reject.
  const picks: any[] = [], rejects: any[] = [];
  for (const a of ads) {
    const v = templateView(a); if (!v || Number.isNaN(v.lastScore)) continue; const sb = readJson<any>(RUNS + '/biz/' + a.slug + '/storyboard.json'); if (!sb?.shots) continue;
    const flagged = new Map<string, string>(); for (const c of v.last) for (const f of c.fixes) if (isMust(f) && f.shot_id) flagged.set(f.shot_id, f.issue);
    const score = v.lastScore, paid = realBy.get(a.slug)?.paid, watched = realBy.get(a.slug)?.watched;
    for (const sh of sb.shots) {
      if (!(sh.type === 'blockout' || sh.type === 'i2v') || sh.engine === 'wan' || !sh.prompt) continue;
      const clip = sh.file && existsSync(sh.file) ? sh.file : RUNS + '/biz/' + a.slug + '/shots/' + sh.id + '.mp4'; if (!existsSync(clip) || /still/i.test(clip)) continue;      // a still fallback is not model footage
      const id = a.slug + '_' + sh.id;
      if (flagged.has(sh.id)) { rejects.push({ id, clip, why: 'critic must-fix: ' + flagged.get(sh.id)!.slice(0, 160) }); continue; }
      if (score < 6.5 && !paid && !watched) { rejects.push({ id, clip, why: 'the ad scored ' + r2(score) + ', under 6.5' }); continue; }
      picks.push({ id, clip, caption: sh.prompt, weight: paid ? 3 : score >= WALL_BAR || watched ? 2 : 1, why: (paid ? 'paid (real); ' : watched ? 'watched through (real); ' : '') + 'ad scored ' + r2(score) + ', shot not flagged by any critic', photo: a.slug, segment: a.segment });
    }
  }
  const source = realPaid >= 3 || realWatched >= 8 ? 'events' : picks.length >= 12 ? 'critic-gated clips (brain) + blind judge floor' : 'judge';
  const sourceWhy = source === 'events' ? realPaid + ' paid and ' + realWatched + ' watched-through ads from real owners: enough to train on outcomes (rule: 3 paid or 8 watched)' : source === 'judge' ? 'no real outcomes (' + realPaid + ' paid, ' + realWatched + ' watched; rule: 3 paid or 8 watched) and only ' + picks.length + ' critic-cleared LTX clips (rule: 12): stay on the blind judge' : 'no real outcomes yet (' + realPaid + ' paid, ' + realWatched + ' watched; rule: 3 paid or 8 watched), but ' + picks.length + ' LTX clips sit in critiqued ads with no must-fix against them: a label from a critic who saw the clip inside the finished ad';
  // Did the last LoRA help? Read whatever the learn lane's report wrote; believe it only against the judge's own repeat noise.
  const rounds = (learn.rounds ?? []).map((r: any) => {
    const res = r.results, num = (...xs: any[]) => xs.find((x) => typeof x === 'number');
    const jn = res?.judge_noise, sub = res?.eval?.v0 && res?.runs?.a?.eval ? Object.fromEntries(['fidelity', 'motion', 'ad', 'total'].map((k) => [k, { base: res.eval.v0[k], lora: res.runs.a.eval[k], delta: r2(res.runs.a.eval[k] - res.eval.v0[k]) }])) : null, vs = res?.runs?.a?.vs_v0 ? { better: res.runs.a.vs_v0.better, worse: res.runs.a.vs_v0.worse, same: res.runs.a.vs_v0.same, mean_delta: res.runs.a.vs_v0.mean_delta } : null;
    const v0 = num(res?.eval?.v0?.total, res?.v0?.mean, res?.v0?.total, res?.means?.v0, res?.base?.mean, res?.judge?.v0?.total, res?.eval?.v0?.total_mean), v1 = num(res?.runs?.a?.eval?.total, res?.v1?.mean, res?.v1?.total, res?.means?.v1, res?.a?.mean, res?.lora_a?.mean, res?.judge?.a?.total, res?.eval?.a?.total_mean), ctl = num(res?.runs?.b?.eval?.total, res?.control?.mean, res?.b?.mean, res?.means?.b, res?.lora_b?.mean, res?.judge?.b?.total, res?.eval?.b?.total_mean), noise = num(typeof jn?.se === 'number' ? r2(2 * jn.se) : undefined, jn?.mean_abs_diff, res?.repeat_noise, res?.noise, res?.judge_noise, res?.v0?.repeat_sd, res?.judge?.repeat_mad, res?.repeat?.mean_abs_diff);
    const verdict = !res ? (r.timings?.train_a ? 'training or evaluation still running' : 'not started') : v0 == null || v1 == null ? 'results.json present, shape not understood by brain yet (see detail.raw_keys)' : noise != null && Math.abs(v1 - v0) <= noise ? 'no difference beyond the judge\'s repeat noise' : v1 > v0 ? (ctl != null && v1 <= ctl ? 'better than base but not better than the random control' : 'helped') : 'did not help';
    return { round: r.round, selection: r.selection, v0: v0 ?? null, v1: v1 ?? null, control: ctl ?? null, judge_repeat_noise: noise ?? null, noise_note: typeof jn?.se === 'number' ? 'two standard errors of the judge scoring the same ' + jn.n + ' clips twice (mean absolute difference per clip ' + jn.mean_abs_diff + ')' : null, sub, vs, lora: res?.runs?.a?.lora ?? null, serving: res?.runs?.a?.serving ?? [], train: res?.runs?.a ? { machine: res.runs.a.machine, gpu: res.runs.a.gpu, steps: res.runs.a.steps, minutes: res.runs.a.minutes, cost_usd: res.runs.a.cost_usd } : null, verdict, raw_keys: res ? Object.keys(res) : [], train_started: r.timings?.train_a?.started_at ?? null };
  });
  const last = rounds.filter((r: any) => (r.selection?.selected ?? 0) > 0).slice(-1)[0];
  const judged = rounds.filter((r: any) => r.v0 != null && r.v1 != null).slice(-1)[0];
  const lostFidelity = judged?.sub && judged.judge_repeat_noise != null && judged.sub.fidelity.delta < -judged.judge_repeat_noise;
  const serveLine = !judged ? '' : ' ' + (judged.lora ?? 'The LoRA') + ' (' + judged.round + '): blind judge ' + judged.v1 + ' against ' + judged.v0 + ' for the base model on ' + (judged.vs ? judged.vs.better + judged.vs.worse + judged.vs.same : '?') + ' held-out clips' + (judged.judge_repeat_noise != null ? ' (noise ' + judged.judge_repeat_noise + ')' : '') + ': ' + judged.verdict + '.' + (judged.sub ? ' Product fidelity ' + judged.sub.fidelity.base + ' -> ' + judged.sub.fidelity.lora + ', motion ' + judged.sub.motion.base + ' -> ' + judged.sub.motion.lora + (judged.vs ? '; ' + judged.vs.better + ' clips better, ' + judged.vs.worse + ' worse, ' + judged.vs.same + ' same' : '') + '.' : '') + (judged.verdict !== 'helped' ? ' By the rule it should not be the default model' + (judged.serving?.length ? ' (it is loaded on ' + judged.serving.join(', ') + ')' : '') + '.' : '') + (lostFidelity ? ' Next dataset: product fidelity first (a clip enters only if the product stays true to the photo), then motion; that is the same fault as craft rule BL-01.' : '');
  const wanM = (learn.summary?.models ?? []).find((m: any) => /wan/i.test(String(m.engine ?? m.model ?? ''))), wr = wanM?.rounds?.slice(-1)[0] ?? wanM, tot = (x: any) => (typeof x === 'number' ? { total: x } : x ?? null);
  const wan = wanM ? { lora: wanM.lora, round: wr?.round ?? null, status: wr?.status ?? (tot(wr?.judge_after)?.total != null ? 'evaluated' : wr?.steps ? 'trained, not evaluated yet' : 'dataset selected, training not finished'), dataset_size: wr?.dataset_size ?? null, candidates: wr?.candidates ?? null, judge_before: tot(wr?.judge_before), judge_after: tot(wr?.judge_after), selection_note: wr?.selection_note ?? null, machine: wr?.machine ?? null, gpu: wr?.gpu ?? null } : null;
  const beliefs: Belief[] = [
    { key: 'models.dataset_source', stage: 'models', value: source, text: 'brain\'s clip pick (no round will train on it: the director stopped judge- and critic-picked rounds at 12:10 UTC; ads-train labels by real run time): ' + source + ' (' + sourceWhy + ')', signal: source === 'events' ? 'real sales' : source === 'judge' ? 'judge score (stand-in for sales)' : CRITIC, n: source === 'events' ? realPaid + realWatched : picks.length },
    { key: 'models.next_round_clips', stage: 'models', value: Math.floor(picks.length / 4) * 4, text: picks.length + ' critic-cleared LTX clips ready for the next round, ' + rejects.length + ' rejected', signal: CRITIC, n: picks.length + rejects.length },
    ...(judged ? [{ key: 'models.serve', stage: 'models', value: judged.verdict === 'helped' ? 'serve ' + (judged.lora ?? 'the LoRA') : 'keep the base model as default', text: serveLine.trim(), signal: 'judge score (stand-in for sales)' as Signal, n: judged.vs ? judged.vs.better + judged.vs.worse + judged.vs.same : 0 } as Belief] : []),
    ...(judged?.sub ? [{ key: 'models.next_dataset_gate', stage: 'models', value: lostFidelity ? 'fidelity first' : 'as round 1', text: lostFidelity ? 'the last judged round (' + judged.round + ') picked clips by the total judge score and the LoRA came out with more motion (' + judged.sub.motion.base + ' -> ' + judged.sub.motion.lora + ') and less product fidelity (' + judged.sub.fidelity.base + ' -> ' + judged.sub.fidelity.lora + '); the next selection gates on fidelity before the total' : 'no sub-score moved beyond the noise', signal: 'judge score (stand-in for sales)' as Signal, n: judged.vs ? judged.vs.better + judged.vs.worse + judged.vs.same : 0 } as Belief] : []),
    ...(wan ? [{ key: 'models.wan', stage: 'models', value: wan.status ?? 'unknown', text: 'Wan LoRA ' + (wan.lora ?? '') + ': ' + (wan.status ?? 'unknown') + ', ' + (wan.dataset_size ?? '?') + ' of ' + (wan.candidates ?? '?') + ' clips selected by the same judge' + (wan.judge_after?.total != null ? ', judge ' + wan.judge_before?.total + ' -> ' + wan.judge_after.total : ', not evaluated yet'), signal: 'judge score (stand-in for sales)' as Signal, n: wan.dataset_size ?? 0 } as Belief] : []),
    ...rounds.filter((r: any) => r.verdict !== 'not started').map((r: any): Belief => ({ key: 'models.lora.' + r.round, stage: 'models', value: r.verdict, text: 'LoRA ' + r.round + ': ' + r.verdict + (r.v0 != null && r.v1 != null ? ' (blind judge ' + r.v0 + ' base, ' + r.v1 + ' LoRA' + (r.control != null ? ', ' + r.control + ' random control' : '') + ')' : ''), signal: 'judge score (stand-in for sales)', n: r.selection?.selected ?? 0 })),
  ];
  return { stage: 'models', question: 'Which clips train the next video model, and did the last one help?',
    policy: 'Stopped by the director at 12:10 UTC (14:10 EET): no more judge- or critic-picked LoRA rounds; the fine-tune is now the ads-train thread (real ads labelled by how long they ran, status/ads-train.md). What follows is the record of the stopped rounds; no round trains on RUNS/brain/dataset.json. Would-be next round: ' + source + '. Serve a new LoRA only if the blind judge prefers it to the base model by more than its own repeat noise and to the random-pick control.' + (last ? ' The last round with a dataset (' + last.round + ') trained on ' + last.selection.selected + ' of ' + last.selection.candidates + ' clips (judge mean ' + last.selection.judge_mean_selected + ' against ' + last.selection.judge_mean_all + ' for all).' : '') + serveLine,
    signal: source === 'events' ? 'real sales' : source === 'judge' ? 'judge score (stand-in for sales)' : CRITIC, signal_note: sourceWhy + '.',
    evidence: { real_paid_ads: realPaid, real_watched_ads: realWatched, critic_cleared_clips: picks.length, critic_rejected_clips: rejects.length, rounds: rounds.length },
    next_signal: 'learn/select.ts --score events: clips of ads that real owners watched through or paid for (a paid ad counts three times)',
    reads: ['RUNS/learn/*/selection_a.json', 'RUNS/learn/*/results.json', 'RUNS/biz/*/storyboard.json + shots/', 'web /api/events'], writes: ['RUNS/brain/dataset.json'], read_by: ['ltx-train (learn/select.ts, learn/round.ts)'],
    beliefs, detail: { source, source_why: sourceWhy, rule: { events_when: '3 paid ads or 8 watched-through ads from real owners', critic_gated_when: '12 or more LTX clips in critiqued ads with no must-fix against them', else: 'blind judge (learn/judge.ts)' }, picks, rejects, rounds, serve: judged ? { lora: judged.lora, default_should_be: judged.verdict === 'helped' ? judged.lora : 'base model', verdict: judged.verdict, serving: judged.serving } : null, next_dataset_gate: lostFidelity ? { first: 'fidelity', why: 'round 1 lost product fidelity beyond the judge noise', suggested_floor: 'judge fidelity 7 or more, then rank by total' } : null, wan: wan ?? null } };
}

// ---------- 5. Price and offer ----------
export function price(ads: Ad[], events: Ev[], stats: any): Stage {
  const t = (type: string, test: boolean) => new Set(events.filter((e) => e.type === type && !!e.test === test).map((e) => e.slug)).size;
  const realCheckout = t('checkout_start', false), realPaid = t('paid', false), testCheckout = t('checkout_start', true), testPaid = t('paid', true);
  const armsDesigned = [
    { arm: 'single-99', offered: true, offer: 'EUR 99 once (incl. VAT), clean file, licence key', creem: 'one-time product', status: 'the one price (CREEM sandbox)' },
    { arm: 'launch-79.20-48h', offered: true, offer: 'EUR 79.20 if greenlit within 48 h (20% off)', creem: 'discount code with an expiry', status: "Touko's decision 13:06 EET" },
    { arm: 'in-the-mix', offered: true, offer: 'same price; the line under the film is "Put it in the mix next to the N ads you run now" when the business already runs ads', creem: 'same product', status: "framing, not a price (director's note 13:25 EET); set by a fact about the business, so the comparison with the plain line is observational" },
    { arm: 'presenter', offered: false, offer: 'presenter ad (a synthetic person speaks to camera); meant to sell for more', creem: 'no product yet', status: "no price: Touko has not set one, so brain shows none (the director's proposal to him is EUR 249)" },
    { arm: 'pack5-349', offered: false, offer: '5 ads for EUR 349', creem: 'one-time product', status: 'product exists in the sandbox; not offered: one price for now (13:35 EET)' },
    { arm: 'monthly-299', offered: false, offer: 'EUR 299 a month, 4 new ads', creem: 'subscription', status: 'product exists in the sandbox; not offered: one price for now (13:35 EET)' },
  ];
  // How many owners per arm before a price test can say anything: two-sided 5%, power 80%, paid-per-open 5% against 10%.
  const p1 = 0.05, p2 = 0.10, need = Math.ceil(((1.96 * Math.sqrt(2 * ((p1 + p2) / 2) * (1 - (p1 + p2) / 2)) + 0.84 * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2) / (p2 - p1) ** 2);
  const signal: Signal = realPaid > 0 ? 'real sales' : 'designed (no data)';
  const policy = realPaid > 0 ? 'Thompson sampling per segment over the offer arms, on paid per open.' : 'One price for every owner: EUR 99, and EUR 79.20 if greenlit within 48 h. No price test is running, because there is nothing to test on: no owner has seen a page (reach-out texts are written and shown, never sent).';
  const beliefs: Belief[] = [
    { key: 'price.policy', stage: 'price', value: realPaid > 0 ? 'bandit over offers' : 'single offer, experiment designed', text: policy, signal, n: realPaid + realCheckout },
    { key: 'price.test_sales', stage: 'price', value: { checkout: testCheckout, paid: testPaid }, text: 'sandbox only: ' + testPaid + ' businesses paid with a test card after ' + testCheckout + ' started a checkout (our own runs, proves the plumbing, says nothing about price)', signal: 'test sales (our own sandbox events)', n: testCheckout },
  ];
  return { stage: 'price', question: 'What do we charge, and which offer converts?',
    policy, signal, signal_note: 'Real checkouts ' + realCheckout + ', real payments ' + realPaid + '. Sandbox: ' + testCheckout + ' checkouts, ' + testPaid + ' paid (test card, our own runs).',
    evidence: { real_checkout: realCheckout, real_paid: realPaid, test_checkout: testCheckout, test_paid: testPaid, site_revenue_eur_test: stats?.all_payments_test ? stats?.revenue_eur ?? null : null },
    next_signal: 'CREEM webhooks as the reward: checkout started, paid, discount used, refund, per offer and segment; the discount code on the checkout is the arm, so CREEM itself records which offer was bought',
    reads: ['web /api/events', 'web /api/stats', 'creem lane products and discount codes'], writes: ['RUNS/brain/offers.json'], read_by: ['web (which offer a buyer page shows)', 'creem (codes)'],
    beliefs, detail: { arms: armsDesigned, design: { unit: 'one business (its private page)', assignment: 'by segment share of a Thompson draw per offer arm; the arm is carried as the discount code in /go/<slug>?code=', metric: 'paid per open, then revenue per open', sample_needed_per_arm: need, sample_note: 'owners who open the page, per arm, to tell 5% from 10% paid-per-open (two-sided 5%, power 80%)', guard: 'prices and discounts are only ones Touko has set; brain proposes, it never creates a price' }, running: false } };
}

// ---------- 6. Money ----------
export function money(ads: Ad[], ledger: { rows: any[]; gpu: any[] }, learn: any): Stage {
  // Template modes: the mean cost of each stage over every run of it that really ran, summed. A re-run that skipped the dossier does not make an ad look cheaper.
  const STAGES = ['dossier', 'storyboard', 'music', 'shots', 'pick', 'edit', 'critique', 'publish'];
  const stageCost = (mode: string) => {
    const per: Record<string, { n: number; usd: number; seconds: number }> = {}; let keen = 0, tok = 0, gpu = 0, secs = 0;
    for (const s of STAGES) {
      const rs = ledger.rows.filter((r) => !r.lane && r.stage === s && (r.mode ?? 'normal') === mode && r.ok !== false && !r.skipped && !r.standin); if (!rs.length) continue;
      const usd = mean(rs.map((r) => (r.tokens_in != null ? r.list_price_usd ?? r.cost_usd ?? 0 : r.cost_usd ?? 0))), seconds = mean(rs.map((r) => r.seconds ?? 0));
      per[s] = { n: rs.length, usd: r3(usd), seconds: r2(seconds) }; secs += seconds;
      if (s === 'dossier') keen += usd; else if (s === 'shots') gpu += usd; else tok += usd;
    }
    const finished = ledger.rows.filter((r) => r.stage === 'total' && (r.mode ?? 'normal') === mode && r.ok && !r.standin).length;
    return { per, keen, tok, gpu, usd: keen + tok + gpu, minutes: secs / 60, finished };
  };
  // Studio: one row per CLI run; list_price_usd is the running total of the agent session, so a film costs the last total of its session.
  const studioRows = ledger.rows.filter((r) => r.lane === 'studio' && r.stage === 'film' && r.ok !== false), bySess = new Map<string, any[]>();
  for (const r of studioRows) { const k = r.session_id ?? r.slug + r.at; (bySess.get(k) ?? bySess.set(k, []).get(k)!).push(r); }
  const studio = [...bySess.values()].map((rs) => { rs.sort((a, b) => String(a.at).localeCompare(String(b.at))); let usd = 0, minutes = 0; for (const r of rs) { if ((r.list_price_usd ?? 0) > usd + 0.001) { usd = r.list_price_usd; minutes += r.minutes ?? 0; } } return { slug: rs[0].slug, runs: rs.length, minutes: r2(minutes), tokens_list_usd: r2(usd) }; });
  const dossierUsd = mean(ads.map((a) => a.dossier.keenable_usd).filter((x): x is number => typeof x === 'number')), dossierCalls = mean(ads.map((a) => a.dossier.keenable_calls).filter((x): x is number => typeof x === 'number'));
  const vs = allViews(ads).filter((v) => !Number.isNaN(v.lastScore));
  const passRate = (mode: string) => { const s = vs.filter((v) => v.mode === mode); return { n: s.length, pass: s.filter((v) => v.lastScore >= WALL_BAR).length }; };
  const NET = r2(99 / 1.255);      // EUR 99 includes 25.5% Finnish VAT (creem lane's checkout)
  const mk = (mode: string, finished: number, cost: number | null, minutes: number | null, pr: { n: number; pass: number }, parts: Record<string, number | null>, stagesUsd?: any) => {
    const c = cost != null && finished ? r2(cost) : null, rate = pr.n ? pr.pass / pr.n : null;
    return { mode, finished, cost_usd_mean: c, minutes_mean: minutes != null ? r2(minutes) : null, parts_usd_mean: parts, stages: stagesUsd, critiqued: pr.n, wall_ready: pr.pass, cost_per_wall_ready_usd: c != null && rate ? r2(c / rate) : null, price_eur: 99, price_net_of_vat_eur: NET, cost_share_of_net_price_if_eur_eq_usd: c != null ? r3(c / NET) : null };
  };
  const F = stageCost('fast'), N = stageCost('normal');
  const modes = [
    mk('template fast', F.finished, F.usd, F.minutes, passRate('template fast'), { keenable: r3(F.keen), tokens_at_list_price: r3(F.tok), gpu: r3(F.gpu), elevenlabs: null }, F.per),
    mk('template normal', N.finished, N.usd, N.minutes, passRate('template normal'), { keenable: r3(N.keen), tokens_at_list_price: r3(N.tok), gpu: r3(N.gpu), elevenlabs: null }, N.per),
    mk('studio (film agent)', studio.length, studio.length ? mean(studio.map((s) => s.tokens_list_usd)) + (Number.isNaN(dossierUsd) ? 0 : dossierUsd) : null, studio.length ? mean(studio.map((s) => s.minutes)) : null, passRate('studio'), { keenable: Number.isNaN(dossierUsd) ? null : r3(dossierUsd), tokens_at_list_price: studio.length ? r3(mean(studio.map((s) => s.tokens_list_usd))) : null, gpu: null, elevenlabs: null }),
  ];
  const gpuMeter = r2(sum(ledger.gpu.map((g) => g.usd ?? 0))), machines = readJson<any[]>(RUNS + '/gpu/machines.json') ?? [], rent = r2(sum(machines.map((m) => m.usd_per_h ?? 0)));
  const dear = modes.filter((m) => m.cost_usd_mean != null).sort((a, b) => b.cost_usd_mean! - a.cost_usd_mean!)[0];
  const withWR = modes.filter((m) => m.cost_per_wall_ready_usd != null).sort((a, b) => a.cost_per_wall_ready_usd! - b.cost_per_wall_ready_usd!);
  const beliefs: Belief[] = [
    ...modes.filter((m) => m.cost_usd_mean != null).map((m): Belief => ({ key: 'money.cost.' + m.mode.split(' ')[0] + (m.mode.includes('normal') ? '-normal' : ''), stage: 'money', value: Math.round(m.cost_usd_mean! * 2) / 2, text: m.mode + ': about USD ' + m.cost_usd_mean + ' per finished ad (' + m.finished + ' ads; tokens at list price, the runs are on seats), ' + (m.cost_share_of_net_price_if_eur_eq_usd != null ? pct(m.cost_share_of_net_price_if_eur_eq_usd) + ' of the EUR ' + NET + ' net price if EUR 1 = USD 1' : ''), signal: 'measured cost', n: m.finished })),
    { key: 'money.cheapest_wall_ready', stage: 'money', value: withWR[0]?.mode ?? null, text: withWR.length ? 'cheapest route to an ad that clears the Wall bar: ' + withWR.map((m) => m.mode + ' USD ' + m.cost_per_wall_ready_usd + ' (' + m.wall_ready + ' of ' + m.critiqued + ' clear it)').join('; ') : 'no mode has an ad over the Wall bar with a measured cost yet', signal: CRITIC, n: sum(modes.map((m) => m.critiqued)) },
    { key: 'money.margin_ok', stage: 'money', value: dear ? (dear.cost_usd_mean! < NET * 0.25 ? 'yes' : 'tight') : null, text: dear ? 'the dearest mode (' + dear.mode + ') costs USD ' + dear.cost_usd_mean + ' an ad against EUR ' + NET + ' net: ' + (dear.cost_usd_mean! < NET * 0.25 ? 'the price leaves room even if most ads never sell' : 'tight') + '; break-even is one sale in ' + Math.floor(NET / dear.cost_usd_mean!) + ' ads made (EUR 1 = USD 1; GPU rent, ElevenLabs and the studio critics\' tokens not included, so the true cost is higher)' : 'no finished ad with a measured cost', signal: 'measured cost', n: F.finished + N.finished + studio.length },
  ];
  return { stage: 'money', question: 'What does a finished ad cost against its price, per way of making it?',
    policy: dear ? 'Spend is not the limit: the dearest ad costs about USD ' + dear.cost_usd_mean + ' in tokens at list price against a EUR 99 sale, so the system should buy quality (studio mode, critic rounds) and may make up to ' + (Math.floor(NET / dear.cost_usd_mean!) - 1) + ' unsold ads per sale before the token cost alone eats the sale (GPU rent, ElevenLabs and the studio critics\' tokens are not in this number).' : 'No measured cost yet.',
    signal: 'measured cost', signal_note: 'From RUNS/ledger.jsonl (' + ledger.rows.length + ' rows) and RUNS/gpu/usage.jsonl (' + ledger.gpu.length + ' rows). Tokens are priced at list price for scale; the runs are on the Claude gateway. GPU is the metered seconds of each shot, not the rent of the fleet (USD ' + rent + ' an hour for ' + machines.length + ' machines). ElevenLabs music and effects are not metered in the ledger. Studio critics\' tokens are not in the ledger. EUR and USD are compared 1 to 1.',
    evidence: { ledger_rows: ledger.rows.length, finished_template_ads: F.finished + N.finished, studio_films: studio.length, gpu_usage_rows: ledger.gpu.length, gpu_metered_usd_total: gpuMeter, fleet_rent_usd_per_hour: rent, keenable_calls_per_dossier_mean: Number.isNaN(dossierCalls) ? null : r2(dossierCalls), keenable_usd_per_dossier_mean: Number.isNaN(dossierUsd) ? null : r3(dossierUsd) },
    next_signal: 'revenue per ad made (paid ads x net price / ads made) per segment and mode, from CREEM',
    reads: ['RUNS/ledger.jsonl', 'RUNS/gpu/usage.jsonl', 'RUNS/gpu/machines.json', 'RUNS/biz/*/dossier.json (keenable block)'], writes: ['RUNS/brain/money.json'], read_by: ['pipeline (which mode to run)', 'demo (cost per ad)'],
    beliefs, detail: { modes, studio, lora_rounds: (learn.rounds ?? []).map((r: any) => ({ round: r.round, timings: r.timings })) } };
}
