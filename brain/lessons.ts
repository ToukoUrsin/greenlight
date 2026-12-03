// brain: every critic must-fix is a lesson. Cluster them across all films, turn the recurring ones into rules,
// propose them as dated additions to the film agent's craft brief (brain/LESSONS.md), then measure whether they worked.
import { BRAIN, REPO, readJson, readText, writeJson, writeText, mean, r2, hhmm } from './lib.ts';
import type { Ad, Fix } from './collect.ts';
import { allViews, type View } from './collect.ts';

// A fixed keyword taxonomy: deterministic, so recurrence before and after a lesson is counted the same way every cycle.
export const CATS: Record<string, { label: string; re: RegExp }> = {
  product_not_real: { label: 'a generated shot shows a product or place the business does not have (generic, invented or deformed)', re: /invent|generic|does not sell|not recogni[sz]able|reads as a (ribbed|magnifying|brown|toy)|AI physics|levitat|floating|deform|warp|morph|garbl|made[- ]up|not (a |any )?.{0,24}(product|piece)\b|is not .{0,30}(jewel|teapot|stoneware)/i },
  type_over_product: { label: 'type or a gradient scrim laid over the product', re: /scrim|gradient|over the (product|cake|vase|bag|label|snoopy)|covers? the (product|lower)|covering the product|sits? (on|over) (the|them)|never over/i },
  off_look: { label: 'a shot, grade, colour or typeface that breaks the one look of the ad', re: /breaks? .{0,50}look|look (spec|brief|says|calls|specifies)|palette|\bgrade\b|brand'?s? fonts?|brand fonts|\bserif\b|monospace|different brand|clash|accent colou?r|one brand/i },
  frozen: { label: 'a shot that does not move (reads as a slideshow)', re: /frozen|\bstatic\b|frames are identical|no motion|effectively a still|barely moves|reads as a still|still photo/i },
  weak_first_second: { label: 'a first second with nothing to stop on (bare card, glitch, still, no product)', re: /first second|\bhook\b|frame 0|opening (shot|second|frame)|stop a thumb|stops the thumb/i },
  wrong_source: { label: 'the film used a different photo than the storyboard planned, or the same photo twice', re: /instead of the|storyboard'?s|as boarded|swapped in|appears twice|same .{0,20}(room|photo)|reuses?\b|duplicated|not the planned|meant to come from/i },
  crop_soft: { label: 'cropped so tight or upscaled so far that the product is soft, cut off or unrecognisable', re: /\bcrops?\b|cropped|upscal|\bsoft\b|mushy|cut off|cuts the/i },
  unreadable_type: { label: 'type that cannot be read (clipped, too short on screen, low contrast)', re: /clipped|overflow|illegible|hard to read|contrast|readable|never resolves|legib/i },
  end_card: { label: 'a weak end card (business name missing, CTA or URL hard to read)', re: /end card|\bcta\b|business name (never|only)|\burl\b/i },
  claim_mismatch: { label: 'copy that contradicts the picture or is not backed by the evidence', re: /contradicts|makes no sense|neither proves|unrelated|not in the product list|source line/i },
  people_ip: { label: 'recognisable people or third-party brands and characters in frame', re: /\bperson\b|people photo|model in|cartoon|snoopy|book cover|third[- ]party|\bfaces?\b/i },
  audio: { label: 'sound: cuts off the beat, mix or loudness', re: /\baudio\b|\bmusic\b|\bbeat\b|\bsfx\b|loudness|\bmix\b/i },
  pacing: { label: 'pacing: a shot or card held too long or too short', re: /runs about|under a second|too long|too short|pacing/i },
  quote_source: { label: 'a quote whose source is shown as a domain or raw URL, or is not confirmed on the page', re: /(quote|review|comment)[^.]{0,80}(source|attribut|domain|url|credit)|(source|attribut|credit)[^.]{0,60}(quote|review|domain|url)/i },
};
// Labels: Fable assigns each must-fix one category when it clusters (cached in RUNS/brain/lessons.json); the keyword pass above
// is only the fallback for a must-fix that has not been through a clustering call yet.
const LABELS: Record<string, string> = (readJson<any>(BRAIN + '/lessons.json')?.labels) ?? {};
export const fixKey = (f: Fix) => f.slug + '|' + f.issue.slice(0, 80);
export const catsOf = (f: Fix): string[] => { const l = LABELS[fixKey(f)]; if (l) return [l]; if (f.source === 'studio-revise-note') return ['unlabelled'];      /* a long note names many things: keywords would mislabel it, so it waits for Fable */ const hit = Object.entries(CATS).filter(([, c]) => c.re.test(f.issue)).map(([k]) => k); return hit.length ? hit.slice(0, 2) : ['other']; };
export const isMust = (f: Fix) => f.severity === 'blocker' || f.severity === 'major';

export type Lesson = { id: string; cat: string; rule: string; why: string; check: string; films: string[]; count: number; added_at: string; added_cycle: number; source: 'fable-cluster' | 'taxonomy'; adopted_at?: string; adopted_where?: string };
export type LessonBook = { updated_at: string; fixes_hash: string; lessons: Lesson[]; labels?: Record<string, string>; labelled_by?: string };
const BOOK = BRAIN + '/lessons.json';
export const loadBook = (): LessonBook => readJson<LessonBook>(BOOK) ?? { updated_at: '', fixes_hash: '', lessons: [], labels: {} };

export function mustFixes(ads: Ad[]): Fix[] { const seen = new Set<string>(), out: Fix[] = []; for (const a of ads) for (const c of a.critiques) for (const f of c.fixes) { if (!isMust(f)) continue; const k = a.slug + '|' + f.issue.slice(0, 80); if (seen.has(k)) continue; seen.add(k); out.push(f); } return out; }
export function clusterCounts(fixes: Fix[]) {
  const by: Record<string, { count: number; films: Set<string>; examples: string[] }> = {};
  for (const f of fixes) for (const c of catsOf(f)) { const b = (by[c] ??= { count: 0, films: new Set(), examples: [] }); b.count++; b.films.add(f.slug); if (b.examples.length < 3) b.examples.push(f.slug + (f.shot_id ? ' ' + f.shot_id : '') + ': ' + f.issue.slice(0, 160)); }
  return Object.entries(by).map(([cat, b]) => ({ cat, label: CATS[cat]?.label ?? (cat === 'unlabelled' ? 'revision notes not yet labelled' : 'other'), count: b.count, films: [...b.films].sort(), examples: b.examples })).sort((p, q) => q.films.length - p.films.length || q.count - p.count);
}
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };

// One Fable call (Claude gateway) reads every must-fix and writes rules for the recurring ones. Lessons are append-only:
// an old lesson keeps its id, date and wording; a later cycle only adds new ones and updates the counts.
export async function clusterWithFable(ads: Ad[], cycle: number, force = false): Promise<{ ran: boolean; added: Lesson[]; note: string }> {
  const fixes = mustFixes(ads), book = loadBook(), h = hash(fixes.map((f) => f.slug + f.issue).sort().join('|'));
  book.labels ??= {};
  const refresh = () => { const counts = clusterCounts(fixes); for (const l of book.lessons) { const c = counts.find((x) => x.cat === l.cat); if (c) { l.count = c.count; l.films = c.films; } } return counts; };
  if (!fixes.length) return { ran: false, added: [], note: 'no must-fixes on disk yet' };
  if (h === book.fixes_hash && !force) { refresh(); writeJson(BOOK, book); return { ran: false, added: [], note: 'no new must-fixes since the last clustering' }; }
  if (!process.env.ANTHROPIC_BASE_URL || !process.env.ANTHROPIC_API_KEY) { refresh(); if (book.lessons.length) writeJson(BOOK, book); return { ran: false, added: [], note: 'no Claude gateway env: counts updated by keywords, no new rules written' }; }
  const { claude, parseJson } = await import('../learn/lib.ts');
  const have = book.lessons.map((l) => ({ id: l.id, cat: l.cat, rule: l.rule }));
  const fresh = fixes.filter((f) => !book.labels![fixKey(f)]);
  const prompt = [
    'You are the head of craft at a studio whose film agents make 15 to 20 second vertical ads for small businesses. The films are written as code: Remotion type and motion graphics, Blender scenes, LTX or Wan image-to-video from the real product photos, blockout scenes pushed through LTX. Independent critics reviewed the films. Below is every must-fix (blocker or major) they wrote today, numbered, with the film slug.',
    'JOB 1. Give every numbered must-fix exactly one category key, the one that names its root cause. Categories: ' + Object.entries(CATS).map(([k, c]) => k + ' = ' + c.label).join('; ') + '; other = none of these.',
    'JOB 2. Turn the RECURRING problems (the same category in at least 2 different films) into rules for the craft brief the next film agent reads before it starts. A rule is something the agent can do, and check on its own frames, before a critic ever sees the film. One rule per category at most.',
    have.length ? 'Rules already in the book (do NOT repeat or reword these; add a rule only for a category they do not cover): ' + JSON.stringify(have) : 'The book is empty.',
    'Write at most ' + (have.length ? 3 : 9) + ' new rules, the most frequent problems first. Plain words, short sentences, no em dashes, no jargon. Use the concrete numbers the critics gave (seconds, percent, pixels, contrast). If nothing new recurs, return an empty list.',
    'Answer with JSON only: {"labels":{"1":"<key>","2":"<key>"},"lessons":[{"cat":"<key>","rule":"<one or two sentences: what to do>","why":"<one sentence: what the critics kept seeing>","check":"<one sentence: how the agent checks it on its own frames>"}]}',
    'Already labelled before this call (category: notes, films): ' + (clusterCounts(fixes.filter((f) => book.labels![fixKey(f)])).map((c) => c.cat + ': ' + c.count + ', ' + c.films.length).join('; ') || 'none') + '. Count these together with your new labels when you decide what recurs.',
    '', 'MUST-FIXES (new, to label):', ...fresh.map((f, i) => (i + 1) + '. [' + f.slug + (f.shot_id ? ' ' + f.shot_id : '') + ', ' + f.severity + ', ' + f.source + ' round ' + f.round + '] ' + f.issue + (f.fix ? ' FIX: ' + f.fix.slice(0, 300) : '')),
  ].join('\n');
  const text = await claude([{ type: 'text', text: prompt }], { model: 'claude-fable-5-2', max_tokens: 20000 });
  const j = parseJson<{ labels?: Record<string, string>; lessons: { cat: string; rule: string; why: string; check: string }[] }>(text);
  fresh.forEach((f, i) => { const l = j.labels?.[String(i + 1)]; if (l && (CATS[l] || l === 'other') && !book.labels![fixKey(f)]) { book.labels![fixKey(f)] = l; LABELS[fixKey(f)] = l; } });
  book.labelled_by = 'claude-fable-5-2 (Claude gateway), one category per must-fix; keyword fallback for unlabelled';
  const counts = clusterCounts(fixes);
  const now = new Date().toISOString(), added: Lesson[] = [];
  const clean = (s: string) => String(s ?? '').replace(/\s*—\s*/g, ', ').trim();
  for (const l of j.lessons ?? []) {
    if (!l?.rule || !CATS[l.cat] || book.lessons.some((x) => x.cat === l.cat)) continue;      // a rule needs a named kind of problem (never the rest bucket)     // one rule per kind of problem; the first wording stays
    const c = counts.find((x) => x.cat === l.cat); if (!c || c.films.length < 2) continue;      // a rule needs at least two films behind it
    const id = 'BL-' + String(book.lessons.length + ((book as any).retired?.length ?? 0) + 1).padStart(2, '0');      // a retired id is never used again
    const les: Lesson = { id, cat: l.cat, rule: clean(l.rule), why: clean(l.why), check: clean(l.check), films: c.films, count: c.count, added_at: now, added_cycle: cycle, source: 'fable-cluster' };
    book.lessons.push(les); added.push(les);
  }
  refresh(); book.fixes_hash = h; book.updated_at = now; writeJson(BOOK, book);
  return { ran: true, added, note: 'Fable labelled ' + fresh.length + ' new must-fixes (' + fixes.length + ' in all, ' + new Set(fixes.map((f) => f.slug)).size + ' films) and wrote ' + added.length + ' new rules' };
}

// A lesson counts as adopted when its id shows up in the craft brief or in a film agent's prompt as sent.
export function markAdoption(ads: Ad[]): LessonBook {
  const book = loadBook(), brief = readText(REPO + '/studio/FILM_AGENT.md'), cli = readText(REPO + '/studio/cli.ts');
  const viaFile = /brain\/LESSONS(\.brief)?\.md/.test(brief) || /brain\/LESSONS(\.brief)?\.md/.test(cli);
  for (const l of book.lessons) {
    if (l.adopted_at) continue;
    const firstFilm = ads.filter((a) => a.lessons_in_prompt.includes(l.id) && a.studio_prompt_at).map((a) => a.studio_prompt_at!).sort()[0];
    if (firstFilm) { l.adopted_at = firstFilm; l.adopted_where = "a film agent's prompt as sent"; }
    else if (brief.includes(l.id)) { l.adopted_at = new Date().toISOString(); l.adopted_where = 'studio/FILM_AGENT.md'; }
    else if (viaFile) { l.adopted_at = new Date().toISOString(); l.adopted_where = 'studio/FILM_AGENT.md points every film agent at brain/LESSONS.brief.md'; }
  }
  if (book.lessons.length) writeJson(BOOK, book);
  return book;
}

// The measurement. Films whose prompt carried the lessons against films made before: first-round critic score,
// and per lesson the share of films with a must-fix of that kind. First round only, so critic rounds do not flatter it.
export function measure(ads: Ad[], book: LessonBook) {
  const vs = allViews(ads).filter((v) => !Number.isNaN(v.firstScore));
  const has = (v: View, id?: string) => v.source === 'studio-critic' && (id ? v.ad.lessons_in_prompt.includes(id) : v.ad.lessons_in_prompt.length > 0);      // only a studio film agent reads the brief
  const withL = vs.filter((v) => has(v)), without = vs.filter((v) => !has(v));
  const firstFixCats = (v: View) => new Set(v.first.flatMap((c) => c.fixes.filter(isMust).flatMap(catsOf)));
  const per = book.lessons.map((l) => {
    const after = vs.filter((v) => has(v, l.id)), before = vs.filter((v) => !has(v, l.id));
    const rate = (xs: View[]) => (xs.length ? r2(xs.filter((v) => firstFixCats(v).has(l.cat)).length / xs.length) : null);
    return { id: l.id, cat: l.cat, adopted_at: l.adopted_at ?? null, before: { films: before.length, with_this_must_fix: rate(before) }, after: { films: after.length, with_this_must_fix: rate(after) } };
  });
  // The same first-round score split by which critic scored it, so a template film is never compared with a studio film by accident.
  const bySource = (xs: View[]) => { const g: Record<string, number[]> = {}; for (const v of xs) (g[v.source] ??= []).push(v.firstScore); return Object.fromEntries(Object.entries(g).map(([k, x]) => [k, { films: x.length, first_round_mean: r2(mean(x)) }])); };
  const adoptedAt = book.lessons.map((l) => l.adopted_at).filter(Boolean).sort()[0] as string | undefined, readers = ads.filter((a) => a.lessons_in_prompt.length > 0);
  const sb = without.filter((v) => v.source === 'studio-critic');     // the fair comparison: studio films before the lessons against studio films after
  const sdev = (x: number[]) => (x.length > 1 ? Math.sqrt(x.reduce((s, v) => s + (v - mean(x)) ** 2, 0) / (x.length - 1)) : 0);
  const gap = withL.length && sb.length ? mean(withL.map((v) => v.firstScore)) - mean(sb.map((v) => v.firstScore)) : 0, noise = withL.length && sb.length ? 2 * Math.sqrt(sdev(withL.map((v) => v.firstScore)) ** 2 / withL.length + sdev(sb.map((v) => v.firstScore)) ** 2 / sb.length) : 0;
  const share = (xs: View[], cat: string) => (xs.length ? xs.filter((v) => firstFixCats(v).has(cat)).length / xs.length : 0);
  const perS = book.lessons.map((l) => ({ id: l.id, cat: l.cat, b: share(sb, l.cat), a: share(withL, l.cat) })), fell = perS.filter((x) => x.a < x.b).sort((p, q) => (q.b - q.a) - (p.b - p.a)), rose = perS.filter((x) => x.a > x.b).sort((p, q) => (q.a - q.b) - (p.a - p.b));
  return {
    before: { films: without.length, first_round_mean: without.length ? r2(mean(without.map((v) => v.firstScore))) : null, by_critic: bySource(without) },
    after: { films: withL.length, first_round_mean: withL.length ? r2(mean(withL.map((v) => v.firstScore))) : null, by_critic: bySource(withL), slugs: withL.map((v) => v.slug) },
    studio_only: { before: { films: sb.length, first_round_mean: sb.length ? r2(mean(sb.map((v) => v.firstScore))) : null }, after: { films: withL.length, first_round_mean: withL.length ? r2(mean(withL.map((v) => v.firstScore))) : null } },
    per_lesson: per, per_lesson_studio_only: perS.map((x) => ({ id: x.id, cat: x.cat, before_share: r2(x.b), after_share: r2(x.a) })), readers: readers.map((a) => a.slug),
    verdict: withL.length === 0 ? (adoptedAt ? 'not measurable yet: the rules went into the film agent brief at ' + hhmm(adoptedAt) + '; ' + readers.length + ' film agent' + (readers.length === 1 ? ' has' : 's have') + ' read them since, and none of those films has a first-round critic score yet' : 'not measurable yet: no film has been made with the lessons in its prompt')
      : withL.length + ' film' + (withL.length === 1 ? '' : 's') + ' made with the rules ' + (withL.length === 1 ? 'has' : 'have') + ' a first-round critic score: mean ' + r2(mean(withL.map((v) => v.firstScore))) + ' against ' + (sb.length ? r2(mean(sb.map((v) => v.firstScore))) : 'n/a') + ' for the ' + sb.length + ' studio films before (' + (withL.length < 3 || sb.length < 3 ? 'too few to call, 3 and 3 needed' : gap > noise ? 'higher by more than the noise ' + r2(noise) : gap < -noise ? 'lower by more than the noise ' + r2(noise) : 'no difference beyond the noise ' + r2(noise)) + '). The fault a rule is about, on the first round: rarer for ' + fell.length + ' of ' + perS.length + ' rules' + (fell.length ? ' (' + fell.slice(0, 5).map((x) => x.id + ' ' + Math.round(x.b * 100) + '% -> ' + Math.round(x.a * 100) + '%').join(', ') + ')' : '') + (rose.length ? ', more common for ' + rose.length + ' (' + rose.slice(0, 3).map((x) => x.id + ' ' + Math.round(x.b * 100) + '% -> ' + Math.round(x.a * 100) + '%').join(', ') + ')' : '') + '. These films also had the new research and plan stages, so a gain belongs to the whole new process, not to the rules alone',
  };
}

// brain/LESSONS.md: what the studio lane (or its CLI) appends to the film agent's brief. Dated blocks, oldest first, never rewritten.
export function writeLessonsMd(book: LessonBook, fixes: Fix[], measured: ReturnType<typeof measure>) {
  const L: string[] = [];
  L.push('# Lessons from the critics (proposed additions to studio/FILM_AGENT.md)', '');
  L.push('Written by `bun brain/cli.ts cycle`. Every critic must-fix (blocker or major) across all films is clustered; a problem seen in two or more films becomes a rule. The studio lane decides what goes into the brief. Rules are append-only and keep their id (BL-01, BL-02, ...), so a film agent\'s prompt can be checked for which rules it had.', '');
  L.push('Source today: ' + fixes.length + ' must-fixes from ' + new Set(fixes.map((f) => f.slug)).size + ' films (' + [...new Set(fixes.map((f) => f.source.split(':')[0]))].join(', ') + '). Signal: critic score, the stand-in for sales until real owners watch and pay.', '');
  if (!book.lessons.length) L.push('No rule yet: a rule needs the same problem in at least two films, and the clustering runs under the Claude gateway.', '');
  const blocks = new Map<string, typeof book.lessons>();
  for (const l of book.lessons) { const k = l.added_at.slice(0, 16); (blocks.get(k) ?? blocks.set(k, []).get(k)!).push(l); }
  for (const [k, ls] of blocks) {
    L.push('## ' + k.slice(0, 10) + ' ' + k.slice(11, 16) + ' UTC, cycle ' + ls[0].added_cycle, '');
    for (const l of ls) {
      L.push('**' + l.id + '. ' + l.rule + '**');
      L.push('- Why: ' + l.why + ' Seen as a must-fix in ' + l.films.length + ' films (' + l.count + ' notes): ' + l.films.join(', ') + '.');
      if (l.check) L.push('- Check before you call it done: ' + l.check);
      L.push('- Status: ' + (l.adopted_at ? 'in the brief since ' + hhmm(l.adopted_at) + ' (' + l.adopted_where + ')' : 'proposed, not in the brief yet') + '.', '');
    }
  }
  L.push('## Did it work', '');
  L.push('First-round critic score, films whose prompt carried no lesson against films whose prompt carried at least one:');
  L.push('- before: ' + measured.before.films + ' films, mean ' + (measured.before.first_round_mean ?? 'n/a') + ' ' + JSON.stringify(measured.before.by_critic));
  L.push('- after: ' + measured.after.films + ' films, mean ' + (measured.after.first_round_mean ?? 'n/a') + ' ' + JSON.stringify(measured.after.by_critic));
  L.push('- verdict: ' + measured.verdict + '.', '');
  writeText(REPO + '/brain/LESSONS.md', L.join('\n'));
  // The same rules with nothing around them: what goes into a film agent's prompt (ids kept, so adoption can be measured from the prompt as sent).
  const S: string[] = ['## Lessons from the critics (brain/LESSONS.brief.md, ' + (book.updated_at ? book.updated_at.slice(0, 10) + ' ' + hhmm(book.updated_at) : 'no rules yet') + ')', '', 'Every rule below was a must-fix in at least two earlier films. Do them before a critic has to ask, and check each one on your own frames.', ''];
  for (const l of book.lessons) S.push('- **' + l.id + '.** ' + l.rule + ' *Check:* ' + l.check);
  writeText(REPO + '/brain/LESSONS.brief.md', S.join('\n') + '\n');
}
