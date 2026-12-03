// bun brief/cli.ts make <slug> | --all [--jobs 4] [--force]
// The brief lane: evidence in, a verified sheet out (contracts/sheet.ts). One model call per business
// that only points at ledger rows and writes a few short strings; code copies every quoted word and
// runs the check. Writes brief/out/<slug>/{draft.json, sheet.json, BRIEF.md} or FAILED.json, and after
// --all the two aggregates the pages read. Runs on the frontend snapshot; on the box it would read dossiers.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DRAFT_SCHEMA, briefView, fromDraft, ledger, verify, type Claim, type Draft, type Issue, type Lang, type Sheet } from '../contracts/sheet';
import { OUT, checkedFor, filmed, known } from './check';

const ROOT = join(import.meta.dir, '..');
const DATA = join(ROOT, 'frontend', 'public', 'data');

const SYSTEM = `You reconstruct the brief a small business owner never had time to write, from what they have published and what customers have said. You fill in one JSON form and nothing else.

You are given context about the business and a ledger of rows. Every row has an id. You point at rows; you do not retype their words.

Rules, all of them hard:
- Point only at ids that exist in the ledger.
- pushing_id: the one row that shows what the owner is pushing NOW. It must have can_be_pushing=true (one clean line of the owner's own, published now), and its text must be the owner's own line about something they sell or announce (a product, a season, a launch, their own headline). A page title, a navigation label, a news item about something else, or a notice that they are closed or fully booked is not that: answer null. If no row qualifies, answer null. Never guess.
- proof_ids: one to three rows with quotable=true, the most specific and sensory first (a named product, a taste, a moment), not generic praise. Prefer kind=review; a quotable own_words row may be used when there are no reviews.
- proposition: ONE sentence in the business's language saying the one thing an ad for them should say. It may state only what the rows you cite in evidence_ids say. No superlatives the rows do not contain. No number that is not in a row.
- closing: one to four end-card lines, each at most 40 characters, in the business's language: their own short line if they have one, a plain invitation, their site host. No invented offers, prices or dates. The first is the one the film would use.
- offer: null unless a current row shows a product, price or date being offered now. If you give one: at most 60 characters, cite its rows, and set valid_until (YYYY-MM-DD) only when a row gives the date; otherwise null.`;

/**
 * A row can open a letter only when it is one clean line of the owner's: the snapshot's quote field also holds
 * scraped blocks (a page title plus its description, a markdown link, several lines). Those stay citable as
 * evidence but are never "what they are pushing". The contract does not bound this; the lane does.
 */
export function pushable(r: Claim, name: string): boolean {
  const t = r.text.trim();
  if (!r.quotable || !r.owner_published || !r.current || !r.fresh) return false;   // fresh: what is on their page now, checked word for word (brief/checked.json)
  if (t.length > 90 || /[\n\r]/.test(t) || /https?:|\]\(|^#|\[ /.test(t)) return false;
  const n = name.toLowerCase();
  if (/\s[-–|]\s/.test(t) && t.toLowerCase().includes(n)) return false;      // "Something - Business Name": a page title
  if (t.toLowerCase() === n) return false;
  return true;
}

function prompt(b: any, rows: Claim[], issues?: Issue[], previous?: Draft): string {
  const ctx = {
    name: b.name, url: b.url, language: b.language, city: b.city, segment: b.segment,
    one_liner: b.one_liner, headline: b.headline,
    hunter_notes_not_quotable: { why: b.signals?.why, trigger_en: b.signals?.trigger_en },
  };
  const table = rows.map(r => ({ id: r.id, kind: r.kind, quotable: r.quotable, owner_published: r.owner_published, current: r.current, can_be_pushing: pushable(r, b.name), source: r.source, text: r.text, ...(r.context && r.context !== r.text ? { context: r.context } : {}) }));
  let p = `BUSINESS\n${JSON.stringify(ctx, null, 1)}\n\nLEDGER\n${JSON.stringify(table, null, 1)}\n\nFill in the form. Write the proposition and the closing lines in language "${b.language}".`;
  if (issues?.length) p += `\n\nYour previous answer was:\n${JSON.stringify(previous)}\n\nIt failed these checks. Fix exactly these and change nothing else without reason:\n${issues.map(i => `- ${i.field}/${i.rule}: ${i.detail}`).join('\n')}`;
  return p;
}

async function ask(text: string): Promise<{ draft: Draft | null; ms: number; usd: number; error?: string }> {
  const cwd = mkdtempSync(join(tmpdir(), 'gl-brief-'));   // empty directory: no CLAUDE.md, no project settings
  const started = Date.now();
  try {
    const proc = Bun.spawn(['claude', '-p', '--output-format', 'json', '--json-schema', JSON.stringify(DRAFT_SCHEMA), '--model', 'opus', '--tools', '', '--strict-mcp-config', '--system-prompt', SYSTEM], { cwd, stdin: new Blob([text]), stdout: 'pipe', stderr: 'pipe' });
    const timer = setTimeout(() => proc.kill(), 240_000);
    const out = await new Response(proc.stdout).text();
    clearTimeout(timer);
    await proc.exited;
    const ms = Date.now() - started;
    let j: any;
    try { j = JSON.parse(out); } catch { return { draft: null, ms, usd: 0, error: `no JSON from claude: ${out.slice(0, 200)}` }; }
    if (j.is_error || !j.structured_output) return { draft: null, ms, usd: j.total_cost_usd || 0, error: `no structured_output (${j.subtype || 'unknown'}): ${String(j.result || '').slice(0, 200)}` };
    return { draft: j.structured_output as Draft, ms, usd: j.total_cost_usd || 0 };
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}

function build(draft: Draft, rows: Claim[], b: any): { sheet: Sheet | null; issues: Issue[] } {
  try {
    const sheet = fromDraft(draft, rows, b.slug, (['fi', 'en', 'sv'].includes(b.language) ? b.language : 'en') as Lang);
    return { sheet, issues: verify(sheet, rows, known(b)) };
  } catch (e: any) {
    return { sheet: null, issues: [{ field: 'proof', rule: 'draft', detail: e.message }] };
  }
}

function briefMd(b: any, s: Sheet, rows: Claim[]): string {
  const src = (l: { source: Sheet['proposition']['source'] }) => l.source.by === 'evidence' ? l.source.ids.join(', ') : l.source.by;
  const where = (id: string) => { const r = rows.find(x => x.id === id); return r ? `${r.source}${r.current ? '' : ', old capture'}` : '?'; };
  return [
    `# ${b.name}: the brief`,
    '',
    `*Sheet rev ${s.rev}, language ${s.language}, confidence **${s.confidence}**. Built from the 14:08 snapshot (at most six evidence rows per business); every quoted word is copied from a ledger row.*`,
    '',
    `**What they are pushing now.** ${s.pushing ? `"${s.pushing.text}" [${src(s.pushing)}: ${s.pushing.source.by === 'evidence' ? s.pushing.source.ids.map(where).join('; ') : ''}]` : 'Nothing current in their own published words was found. The sheet is weak: an evergreen film or no film.'}`,
    '',
    `**The one thing the ad says.** ${s.proposition.text} [${src(s.proposition)}]`,
    '',
    `**Proof.**`,
    ...s.options.proof.map((p, i) => `${i + 1}. "${p.text}" [${src(p)}: ${p.source.by === 'evidence' ? p.source.ids.map(where).join('; ') : ''}]${i === 0 ? ' (used)' : ''}`),
    '',
    `**Offer.** ${s.offer ? `${s.offer.text} [${src(s.offer)}]${s.offer.valid_until ? `, until ${s.offer.valid_until}` : ''}` : 'None.'}`,
    '',
    `**Closing line.** ${s.options.closing.map((c, i) => `"${c.text}"${i === 0 ? ' (used)' : ''}`).join(' · ')}`,
    '',
  ].join('\n');
}

async function make(b: any, force: boolean): Promise<{ slug: string; ok: boolean; ms: number; usd: number; confidence?: string; why?: string }> {
  const dir = join(OUT, b.slug);
  if (!force && existsSync(join(dir, 'sheet.json'))) {
    const s: Sheet = JSON.parse(readFileSync(join(dir, 'sheet.json'), 'utf8'));
    return { slug: b.slug, ok: true, ms: 0, usd: 0, confidence: s.confidence, why: 'kept' };
  }
  mkdirSync(dir, { recursive: true });
  const rows = ledger(b, checkedFor(b.slug));
  let ms = 0, usd = 0, draft: Draft | null = null, issues: Issue[] = [], sheet: Sheet | null = null, error: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await ask(prompt(b, rows, attempt ? issues : undefined, draft || undefined));
    ms += r.ms; usd += r.usd;
    if (!r.draft) { error = r.error; issues = [{ field: 'proof', rule: 'model', detail: r.error || 'no output' }]; continue; }
    draft = r.draft; error = undefined;
    const pushRow = draft.pushing_id ? rows.find(x => x.id === draft!.pushing_id) : null;
    if (draft.pushing_id && !(pushRow && pushable(pushRow, b.name))) {
      if (attempt === 0) { sheet = null; issues = [{ field: 'pushing', rule: 'clean line', detail: `${draft.pushing_id} has can_be_pushing=false; choose a row that has it, or null` }]; continue; }
      draft = { ...draft, pushing_id: null };                                 // second miss: abstain, the sheet is weak
    }
    ({ sheet, issues } = build(draft, rows, b));
    if (sheet && !issues.length) break;
  }
  if (draft) writeFileSync(join(dir, 'draft.json'), JSON.stringify(draft, null, 1));
  if (sheet && !issues.length) {
    rmSync(join(dir, 'FAILED.json'), { force: true });
    writeFileSync(join(dir, 'sheet.json'), JSON.stringify(sheet, null, 1));
    writeFileSync(join(dir, 'BRIEF.md'), briefMd(b, sheet, rows));
    return { slug: b.slug, ok: true, ms, usd, confidence: sheet.confidence };
  }
  rmSync(join(dir, 'sheet.json'), { force: true }); rmSync(join(dir, 'BRIEF.md'), { force: true });
  writeFileSync(join(dir, 'FAILED.json'), JSON.stringify({ slug: b.slug, at: new Date().toISOString(), error, issues }, null, 1));
  return { slug: b.slug, ok: false, ms, usd, why: issues.map(i => `${i.field}/${i.rule}`).join(', ') };
}

function aggregate() {
  const sheets: Record<string, Sheet> = {}, briefs: Record<string, ReturnType<typeof briefView>> = {};
  for (const b of filmed()) {
    const f = join(OUT, b.slug, 'sheet.json');
    if (!existsSync(f)) continue;
    const s: Sheet = JSON.parse(readFileSync(f, 'utf8'));
    sheets[b.slug] = s; briefs[b.slug] = briefView(s);
  }
  writeFileSync(join(DATA, 'sheets.json'), JSON.stringify(sheets, null, 1));
  writeFileSync(join(DATA, 'briefs.json'), JSON.stringify(briefs, null, 1));
  console.log(`wrote ${Object.keys(sheets).length} sheets to frontend/public/data/sheets.json and briefs.json`);
}

const args = process.argv.slice(2);
const force = args.includes('--force');
const jobs = Number(args[args.indexOf('--jobs') + 1]) || 4;
if (args[0] === 'make' && args[1]) {
  const b = filmed().find(x => x.slug === args[1]) || JSON.parse(readFileSync(join(DATA, 'snapshot.json'), 'utf8')).biz.find((x: any) => x.slug === args[1]);
  if (!b) { console.error(`no business ${args[1]} in the snapshot`); process.exit(2); }
  const r = await make(b, true);
  console.log(JSON.stringify(r));
  if (r.ok) console.log(readFileSync(join(OUT, b.slug, 'BRIEF.md'), 'utf8'));
  process.exit(r.ok ? 0 : 1);
} else if (args.includes('--all')) {
  const queue = filmed(); const results: Awaited<ReturnType<typeof make>>[] = [];
  const started = Date.now();
  await Promise.all(Array.from({ length: jobs }, async () => {
    for (let b = queue.shift(); b; b = queue.shift()) {
      const r = await make(b, force);
      results.push(r);
      console.log(`${r.ok ? (r.confidence || '').padEnd(8) : 'FAILED  '} ${r.slug}  ${(r.ms / 1000).toFixed(1)}s  ${r.why || ''}`);
    }
  }));
  aggregate();
  const made = results.filter(r => r.ms > 0);
  console.log(`${results.filter(r => r.ok).length}/${results.length} sheets; ${results.filter(r => !r.ok).length} failed; ${(made.reduce((a, r) => a + r.ms, 0) / 1000 / Math.max(1, made.length)).toFixed(1)}s per business, ${((Date.now() - started) / 1000).toFixed(0)}s wall, $${results.reduce((a, r) => a + r.usd, 0).toFixed(2)}`);
} else if (args[0] === 'aggregate') {
  aggregate();
} else {
  console.log('usage: bun brief/cli.ts make <slug> | --all [--jobs 4] [--force] | aggregate');
}
