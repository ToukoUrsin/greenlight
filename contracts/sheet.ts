// The sheet: one small typed page per business that says what this business is saying right now.
//
// It is one object seen from every lane. Upstream it is the brief (inferred from evidence). In the
// factory it is the edit surface the film is rendered from. On the owner's page it is the few choices
// and the one note. To CREEM it is the strings to screen. To the learning loop it is the diff. Next
// season it is the same sheet with the offer changed.
//
// Proposed, additive (logged in status/CONTRACT-CHANGES.md). No dependencies, no I/O: pure types and
// pure functions, so bun lanes and the browser can both use it. Tests: bun test contracts/sheet.test.ts

import type { Evidence } from './types';

export type Lang = 'fi' | 'en' | 'sv';

// ---------------------------------------------------------------- the ledger: what a sheet may cite

/** One row a sheet may cite, built from a dossier's evidence and reviews. */
export interface Claim {
  id: string;                    // evidence id ('e3') or review id ('r2')
  kind: 'own_words' | 'review' | 'fact';
  text: string;                  // quotable words when `quotable`; otherwise the pipeline's paraphrase
  quotable: boolean;             // true: `text` is what the source says, word for word
  context: string;               // the pipeline's own description of the row; never quotable
  source: string;
  source_url: string;
  via: string;
  owner_published: boolean;      // on the business's own domain
  current: boolean;              // false for Time Machine captures of an older page
  fresh: boolean;                // the row says what is on their page now ('On their homepage now: …'), as opposed to a standing headline
}

/** A row whose words were found, word for word, on the business's live page. Kept in brief/checked.json. */
export interface Checked { id: string; words: string; url: string; at: string }

type ReviewRow = { quote: string; author?: string; source: string; source_url: string; evidence_id?: string };
type EvidenceRow = Pick<Evidence, 'id' | 'claim' | 'source_url' | 'source'> & { quote?: string; via: string };

const host = (url: string) => (url || '').replace(/^https?:\/\/(www\.)?/i, '').replace(/[/?#].*$/, '').toLowerCase();

/**
 * Words a claim itself puts in quotation marks, as in 'Homepage as captured 2017-02-21: "…"'.
 * 'On their homepage now: …' without marks is NOT taken as the page's words: in today's dossiers some of
 * those are the hunter's paraphrase. A lane that holds the fetched page may check such a row against it
 * and set `quotable` itself.
 */
function wordsInClaim(claim: string): string | null {
  const m = /:\s*["“”](.+)["“”]\s*$/.exec(claim.trim());
  return m ? m[1].trim() : null;
}

/**
 * Build the ledger for one business. Works on a Dossier and on the frontend snapshot's rows alike.
 * `checked` holds the rows a lane found word for word on the live page; only those make an unquoted
 * 'on their homepage now' row quotable.
 */
export function ledger(biz: { url: string; evidence: EvidenceRow[]; reviews: ReviewRow[] }, checked: Checked[] = []): Claim[] {
  const own = host(biz.url);
  const seen = new Map(checked.map(c => [c.id, c.words]));
  const rows: Claim[] = [];
  for (const e of biz.evidence) {
    const words = seen.get(e.id) || (e.quote || '').trim() || wordsInClaim(e.claim);
    const mine = !!own && (host(e.source_url) === own || host(e.source_url).endsWith('.' + own));
    rows.push({
      id: e.id,
      kind: words && mine ? 'own_words' : 'fact',
      text: words || e.claim,
      quotable: !!words,
      context: e.claim,
      source: e.source,
      source_url: e.source_url,
      via: e.via,
      owner_published: mine,
      current: e.via !== 'keenable-time-machine',
      fresh: /^On their homepage now:/i.test(e.claim.trim()),
    });
  }
  biz.reviews.forEach((r, i) => {
    rows.push({
      id: r.evidence_id || `r${i + 1}`,
      kind: 'review',
      text: r.quote.trim(),
      quotable: true,
      context: [r.author, r.source].filter(Boolean).join(', '),
      source: r.source,
      source_url: r.source_url,
      via: 'review',
      owner_published: false,
      current: true,
      fresh: false,
    });
  });
  return rows;
}

// ---------------------------------------------------------------- the sheet

/** Who stands behind a line. The owner is a source too. */
export type Source =
  | { by: 'evidence'; ids: string[] }   // says only what these ledger rows say
  | { by: 'owner'; at: string }         // the owner wrote or chose it on their own page
  | { by: 'studio' };                   // our wording; it may state nothing the ledger does not hold

export interface Line {
  text: string;
  source: Source;
  verbatim?: boolean;                   // the text must appear word for word in a cited row
}

export interface Sheet {
  v: 1;
  slug: string;
  rev: number;                          // 1 is what we inferred; every applied edit adds one
  language: Lang;
  pushing: Line | null;                 // what the owner is pushing now and this ad is about: one fresh line of their own, word for word; null when none was found (a standing headline is not it)
  proposition: Line;                    // the one thing the ad says, in one sentence
  proof: Line;                          // the words that back it: a customer's or the owner's, verbatim
  offer: (Line & { valid_until?: string }) | null;   // the timely part (a product, a price, a date); swappable without touching the rest
  closing: Line;                        // the last line on the end card
  options: { proof: Line[]; closing: Line[] };       // what the owner may pick instead, each one sourced
  confidence: 'inferred' | 'weak';      // set by code, never by a model: see confidence()
}

export type Field = 'language' | 'pushing' | 'proposition' | 'proof' | 'offer' | 'closing';

/** Which part of the work a field lives in. This is what makes most owner edits a cheap re-cut of the tail. */
export type Part = 'letter' | 'body' | 'tail' | 'all';
export const PART: Record<Field, Part> = {
  pushing: 'letter',      // opens the message and the page; not on screen in the film
  proposition: 'body',
  proof: 'body',
  offer: 'tail',
  closing: 'tail',
  language: 'all',
};

export const LIMITS = { pushing: 90, proposition: 160, offer: 60, closing: 40 } as const;

// ---------------------------------------------------------------- edits

/** The closed set of things anyone may do to a sheet: our agents, the owner, later the audience's results. */
export type Edit =
  | { op: 'language'; to: Lang }
  | { op: 'pick'; field: 'proof' | 'closing'; option: number }          // an index into sheet.options
  | { op: 'write'; field: 'proposition' | 'offer' | 'closing'; text: string }   // proof can be picked, never rewritten
  | { op: 'drop'; field: 'offer' }
  | { op: 'note'; text: string };                                        // words not yet turned into edits; kept as written

export interface Change { field: Field | 'note'; from: string | null; to: string | null; part: Part | null }
export interface Refusal { edit: Edit; why: string }

const oneSentence = (s: string) => !/[.!?…]["”')]?\s+\S/.test(s.trim());
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * Apply edits made by the owner at time `at`. Pure. Returns the next revision, what changed (typed, with the
 * part of the work each change touches) and what was refused and why. A sheet with no accepted change keeps its rev.
 */
export function apply(sheet: Sheet, edits: Edit[], at: string): { sheet: Sheet; changes: Change[]; refused: Refusal[] } {
  const next: Sheet = structuredClone(sheet);
  const changes: Change[] = [];
  const refused: Refusal[] = [];
  const owner: Source = { by: 'owner', at };

  for (const edit of edits) {
    if (edit.op === 'language') {
      if (edit.to === next.language) continue;
      changes.push({ field: 'language', from: next.language, to: edit.to, part: PART.language });
      next.language = edit.to;
    } else if (edit.op === 'pick') {
      const option = next.options[edit.field][edit.option];
      if (!option) { refused.push({ edit, why: `no option ${edit.option} for ${edit.field}` }); continue; }
      if (option.text === next[edit.field].text) continue;
      changes.push({ field: edit.field, from: next[edit.field].text, to: option.text, part: PART[edit.field] });
      next[edit.field] = structuredClone(option);
    } else if (edit.op === 'write') {
      const text = clean(edit.text);
      if (!text) { refused.push({ edit, why: 'empty' }); continue; }
      if (text.length > LIMITS[edit.field]) { refused.push({ edit, why: `${text.length} characters, the limit for ${edit.field} is ${LIMITS[edit.field]}` }); continue; }
      if (edit.field === 'proposition' && !oneSentence(text)) { refused.push({ edit, why: 'the proposition is one sentence' }); continue; }
      const from = next[edit.field]?.text ?? null;
      if (from === text) continue;
      changes.push({ field: edit.field, from, to: text, part: PART[edit.field] });
      next[edit.field] = { text, source: owner };
    } else if (edit.op === 'drop') {
      if (!next.offer) continue;
      changes.push({ field: 'offer', from: next.offer.text, to: null, part: PART.offer });
      next.offer = null;
    } else {
      const text = clean(edit.text);
      if (text) changes.push({ field: 'note', from: null, to: text, part: null });
    }
  }
  if (changes.some(c => c.field !== 'note')) next.rev = sheet.rev + 1;
  return { sheet: next, changes, refused };
}

/** The cheapest re-cut that covers a set of changes: nothing, the tail only, or the whole film. */
export function recut(changes: Change[]): 'none' | 'tail' | 'full' {
  const parts = new Set(changes.map(c => c.part));
  if (parts.has('all') || parts.has('body')) return 'full';
  return parts.has('tail') ? 'tail' : 'none';
}

// ---------------------------------------------------------------- the check, in code

export interface Issue { field: Field | 'options'; rule: string; detail: string }

const norm = (s: string) => s.toLowerCase().replace(/[“”„"«»]/g, '"').replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();
const numbers = (s: string) => s.match(/\d+(?:[.,]\d+)?/g) || [];

/**
 * Everything a sheet must satisfy, checked against the ledger with no model involved.
 * `known` holds other strings numbers may come from (the business name, its address, its URL).
 */
export function verify(sheet: Sheet, rows: Claim[], known: string[] = []): Issue[] {
  const issues: Issue[] = [];
  const byId = new Map(rows.map(r => [r.id, r]));
  const haystack = norm([...rows.map(r => r.text + ' ' + r.context), ...known].join(' \n '));

  const line = (field: Field | 'options', l: Line) => {
    if (!l.text.trim()) issues.push({ field, rule: 'empty', detail: 'no text' });
    if (l.source.by === 'evidence') {
      if (!l.source.ids.length) issues.push({ field, rule: 'cites', detail: 'an evidence line cites at least one row' });
      for (const id of l.source.ids) if (!byId.has(id)) issues.push({ field, rule: 'resolves', detail: `no ledger row ${id}` });
      if (l.verbatim) {
        const cited = l.source.ids.map(id => byId.get(id)).filter((r): r is Claim => !!r && r.quotable);
        if (!cited.some(r => norm(r.text).includes(norm(l.text)))) issues.push({ field, rule: 'verbatim', detail: `"${l.text}" is not in the words of ${l.source.ids.join(', ') || 'any row'}` });
      }
    }
    // Only the owner may bring a number the ledger does not hold.
    if (l.source.by !== 'owner') for (const n of numbers(l.text)) if (!haystack.includes(n.toLowerCase())) issues.push({ field, rule: 'number', detail: `${n} is in no ledger row` });
  };

  if (sheet.pushing) {
    line('pushing', sheet.pushing);
    if (sheet.pushing.source.by !== 'evidence' || !sheet.pushing.verbatim) issues.push({ field: 'pushing', rule: 'own words', detail: 'what they are pushing is quoted from what they published' });
    const t = sheet.pushing.text;
    if (t.length > LIMITS.pushing || /[\n\r]|https?:\/\/|\]\(/.test(t)) issues.push({ field: 'pushing', rule: 'one line', detail: `one clean line of at most ${LIMITS.pushing} characters, not a scraped block` });
  }

  line('proposition', sheet.proposition);
  if (!oneSentence(sheet.proposition.text)) issues.push({ field: 'proposition', rule: 'one sentence', detail: sheet.proposition.text });
  if (sheet.proposition.text.length > LIMITS.proposition) issues.push({ field: 'proposition', rule: 'length', detail: `${sheet.proposition.text.length} > ${LIMITS.proposition}` });

  line('proof', sheet.proof);
  if (sheet.proof.source.by !== 'evidence' || !sheet.proof.verbatim) issues.push({ field: 'proof', rule: 'verbatim', detail: 'proof is somebody\'s words from the ledger, never ours and never rewritten' });

  if (sheet.offer) {
    line('offer', sheet.offer);
    if (sheet.offer.text.length > LIMITS.offer) issues.push({ field: 'offer', rule: 'length', detail: `${sheet.offer.text.length} > ${LIMITS.offer}` });
    if (sheet.offer.valid_until && !/^\d{4}-\d{2}-\d{2}$/.test(sheet.offer.valid_until)) issues.push({ field: 'offer', rule: 'valid_until', detail: 'a date as YYYY-MM-DD' });
  }

  line('closing', sheet.closing);
  if (sheet.closing.text.length > LIMITS.closing) issues.push({ field: 'closing', rule: 'length', detail: `${sheet.closing.text.length} > ${LIMITS.closing}` });

  for (const o of sheet.options.proof) {
    line('options', o);
    if (o.source.by !== 'evidence' || !o.verbatim) issues.push({ field: 'options', rule: 'verbatim', detail: `proof option "${o.text.slice(0, 40)}" is not a quoted row` });
  }
  for (const o of sheet.options.closing) {
    line('options', o);
    if (o.text.length > LIMITS.closing) issues.push({ field: 'options', rule: 'length', detail: `closing option "${o.text}" > ${LIMITS.closing}` });
  }
  if (sheet.confidence !== confidence(sheet, rows)) issues.push({ field: 'pushing', rule: 'confidence', detail: `says ${sheet.confidence}, the ledger says ${confidence(sheet, rows)}` });
  return issues;
}

/** 'inferred' only when what they are pushing is quoted from a fresh row they published: what is on their page now, not a standing headline. */
export function confidence(sheet: Pick<Sheet, 'pushing'>, rows: Claim[]): 'inferred' | 'weak' {
  const p = sheet.pushing;
  if (!p || p.source.by !== 'evidence') return 'weak';
  const ids = new Set(p.source.ids);
  return rows.some(r => ids.has(r.id) && r.owner_published && r.current && r.fresh && r.quotable) ? 'inferred' : 'weak';
}

// ---------------------------------------------------------------- a model's draft, and how it becomes a sheet

/**
 * What a model is asked for. It points at rows and writes at most three short strings of its own;
 * every quoted word in the sheet is then copied from the ledger by code, not typed by the model.
 */
export interface Draft {
  pushing_id: string | null;                              // the row that shows what they are pushing now, or null
  proposition: { text: string; evidence_ids: string[] };
  proof_ids: string[];                                    // one to three rows; the first is the one the film uses
  offer: { text: string; evidence_ids: string[]; valid_until: string | null } | null;
  closing: string[];                                      // one to four end-card lines; the first is the one the film uses
}

export const DRAFT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['pushing_id', 'proposition', 'proof_ids', 'offer', 'closing'],
  properties: {
    pushing_id: { type: ['string', 'null'] },
    proposition: {
      type: 'object', additionalProperties: false, required: ['text', 'evidence_ids'],
      properties: { text: { type: 'string' }, evidence_ids: { type: 'array', items: { type: 'string' } } },
    },
    proof_ids: { type: 'array', items: { type: 'string' } },
    offer: {
      type: ['object', 'null'], additionalProperties: false, required: ['text', 'evidence_ids', 'valid_until'],
      properties: { text: { type: 'string' }, evidence_ids: { type: 'array', items: { type: 'string' } }, valid_until: { type: ['string', 'null'] } },
    },
    closing: { type: 'array', items: { type: 'string' } },
  },
} as const;

/** Turn a draft into revision 1. Throws on a draft that cannot make a sheet; verify() judges the rest. */
export function fromDraft(draft: Draft, rows: Claim[], slug: string, language: Lang): Sheet {
  const byId = new Map(rows.map(r => [r.id, r]));
  const quote = (id: string): Line | null => {
    const r = byId.get(id);
    return r && r.quotable ? { text: r.text, source: { by: 'evidence', ids: [id] }, verbatim: true } : null;
  };
  const proofs = draft.proof_ids.map(quote).filter((l): l is Line => !!l).slice(0, 3);
  if (!proofs.length) throw new Error('a sheet needs at least one quotable proof row');
  // A closing line that is the owner's own words keeps them as its source; anything else is our wording.
  const owned = rows.filter(r => r.quotable && r.owner_published);
  const closings: Line[] = draft.closing.map(clean).filter(Boolean).slice(0, 4).map(text => {
    const row = owned.find(r => norm(r.text).replace(/[.!?]+$/, '') === norm(text).replace(/[.!?]+$/, ''));
    return row ? { text, source: { by: 'evidence', ids: [row.id] } } : { text, source: { by: 'studio' } };
  });
  if (!closings.length) throw new Error('a sheet needs a closing line');
  const pushing = draft.pushing_id ? quote(draft.pushing_id) : null;
  const sheet: Sheet = {
    v: 1, slug, rev: 1, language,
    pushing,
    proposition: { text: clean(draft.proposition.text), source: draft.proposition.evidence_ids.length ? { by: 'evidence', ids: draft.proposition.evidence_ids } : { by: 'studio' } },
    proof: proofs[0],
    offer: draft.offer ? { text: clean(draft.offer.text), source: { by: 'evidence', ids: draft.offer.evidence_ids }, ...(draft.offer.valid_until ? { valid_until: draft.offer.valid_until } : {}) } : null,
    closing: closings[0],
    options: { proof: proofs, closing: closings },
    confidence: 'weak',
  };
  sheet.confidence = confidence(sheet, rows);
  return sheet;
}

// ---------------------------------------------------------------- views the pages already read

/** The entry frontend/public/data/briefs.json holds per slug (the letter's opening and the paper trail's brief section). */
export function briefView(sheet: Sheet) {
  const ids = (l: Line | null) => (l && l.source.by === 'evidence' ? l.source.ids : []);
  const saw = sheet.pushing?.text;
  return {
    confidence: sheet.confidence,
    pushing_now: { what: saw || '', evidence_ids: ids(sheet.pushing) },
    proposition: sheet.proposition.text,
    proof: sheet.options.proof.map(p => ({ text: p.text, evidence_id: ids(p)[0] || '' })),
    opening_fi: saw ? `Näimme sivuillanne: ”${saw}”` : '',
    opening_en: saw ? `We saw this on your site: “${saw}”` : '',
  };
}

/** The reply slip the letter stores under localStorage gl.direct.<slug>, as edits. `reviews` is the list the slip's quoteIndex points into. */
export function editsFromSlip(
  slip: { language: Lang | null; quoteIndex: number | null; endCard: string | null; note: string },
  sheet: Sheet,
  reviews: { quote: string }[] = [],
): Edit[] {
  const edits: Edit[] = [];
  if (slip.language) edits.push({ op: 'language', to: slip.language });
  if (slip.quoteIndex != null) {
    const wanted = reviews[slip.quoteIndex]?.quote;
    const at = wanted ? sheet.options.proof.findIndex(p => norm(p.text) === norm(wanted)) : slip.quoteIndex;
    edits.push({ op: 'pick', field: 'proof', option: at });
  }
  if (slip.endCard) edits.push({ op: 'write', field: 'closing', text: slip.endCard });
  if (slip.note.trim()) edits.push({ op: 'note', text: slip.note });
  return edits;
}
