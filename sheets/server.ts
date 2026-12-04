// The sheet service: one place where every business's sheet and every revision lives.
// Edits arrive, are applied and checked with contracts/sheet.ts, are kept, and come back with a take
// when one can be made.
//
//   bun sheets/server.ts            (port 5180, or SHEETS_PORT)
//
//   GET    /health                 -> { ok, slugs, fixture: string[] }
//   GET    /sheets                 -> { businesses: [{ slug, rev, confidence, pushing, changedAt, edits, lastTake, waiting }] }
//   POST   /sheets/orders          body { url, contact, note? } -> { ok, at }   (somebody asked for an ad)
//   GET    /sheets/orders          -> { orders: [{ at, url, contact, note }] }, newest first
//   POST   /sheets/feedback/:slug  body { language?, quoteIndex?, quote?, endCard?, note?, contact? } -> { ok, at }
//                                  (an owner without a sheet asked for a change on their page)
//   GET    /sheets/feedback        -> { feedback: [{ at, slug, name?, ... }] }, newest first
//   GET    /sheet/:slug            -> { sheet, takes: [{ rev, at, changes, recut, take }] }
//   POST   /sheet/:slug/edits      body { edits?: Edit[], note?: string }
//                                  -> { sheet, changes, refused, recut, take }
//   DELETE /sheet/:slug            -> forgets every revision of that business (for rehearsals)
//   GET    /sheets/live            -> { now, jobs, payments }: requests running or just finished, with their steps, and payments
//   POST   /sheets/payments        body { slug, test, source, at?, license_key? } -> { ok }   (a payment landed on an owner's page)
//   DELETE /sheets/payments/:slug  -> forgets that business's payment (for rehearsals)
//   POST   /sheets/try/:slug       body { text } -> { status: 'ready', url, seconds, at, line } | { status: 'refused' | 'failed', why }
//                                  (a visitor's own last line on a film, cut and shown; nothing is kept)
//
// Data: sheets/store/<slug>/r<rev>.json (one file per revision), log.jsonl (one line per request),
// seed.json (where revision 1 came from), sheets/store/orders.jsonl (one line per order) and
// sheets/store/feedback.jsonl (one line per change request from a page without a sheet).
// Nothing here writes outside sheets/store.

import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  apply, fromDraft, ledger, LIMITS, recut, verify,
  type Change, type Claim, type Draft, type Edit, type Issue, type Lang, type Refusal, type Sheet,
} from '../contracts/sheet';

const HERE = import.meta.dir;
const ROOT = dirname(HERE);
const STORE = process.env.SHEETS_STORE || join(HERE, 'store');
const PORT = Number(process.env.SHEETS_PORT || 5180);
const SNAPSHOT = join(ROOT, 'frontend', 'public', 'data', 'snapshot.json');
const BRIEF_OUT = join(ROOT, 'brief', 'out');
const SHEETS_JSON = join(ROOT, 'frontend', 'public', 'data', 'sheets.json');
const CHECKED_JSON = process.env.SHEETS_CHECKED || join(ROOT, 'brief', 'checked.json');
const RECUT_LIB = process.env.SHEETS_RECUT_LIB || join(ROOT, 'recut', 'lib.ts');
const NOTE_MODEL = process.env.SHEETS_NOTE_MODEL || 'opus';
const NOTE_TIMEOUT_MS = Number(process.env.SHEETS_NOTE_TIMEOUT_MS || 45_000);
const RECUT_TIMEOUT_MS = Number(process.env.SHEETS_RECUT_TIMEOUT_MS || 120_000);

type Take =
  | { status: 'ready'; url: string; seconds: number }
  | { status: 'recorded'; why: string }
  | { status: 'failed'; why: string };
type Recut = 'none' | 'tail' | 'full';
type LogLine = { at: string; rev: number; edits: unknown; changes: Change[]; refused: Refusal[]; recut: Recut; take: Take; note_seconds?: number };

// ---------------------------------------------------------------- the snapshot and the ledger

type Biz = { slug: string; name: string; url: string; address?: string; language?: string; evidence: any[]; reviews: any[] };
const snapshot: { biz: Biz[] } = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
const bizBySlug = new Map(snapshot.biz.map(b => [b.slug, b]));
const safeSlug = (s: string) => /^[a-z0-9][a-z0-9_-]{0,80}$/i.test(s);

/** Rows the brief lane checked word for word against the business's live page: brief/checked.json, { [slug]: [...] }. */
type Checked = { id: string; words: string; url: string; at: string };
let checkedCache: { mtime: number; by: Record<string, Checked[]> } = { mtime: -1, by: {} };

/** The checked rows of one business. The file is read again whenever it changes on disk; no file means none. */
function checkedFor(slug: string): Checked[] {
  let mtime = 0;
  try { mtime = statSync(CHECKED_JSON).mtimeMs; } catch { mtime = 0; }
  if (mtime !== checkedCache.mtime) {
    let by: Record<string, Checked[]> = {};
    if (mtime) {
      try {
        const j = JSON.parse(readFileSync(CHECKED_JSON, 'utf8'));
        if (j && typeof j === 'object' && !Array.isArray(j)) by = j;
      } catch { by = {}; }
    }
    checkedCache = { mtime, by };
  }
  const list = checkedCache.by[slug];
  return Array.isArray(list) ? list.filter(c => c && typeof c.id === 'string' && typeof c.words === 'string') : [];
}

// The ledger takes the checked rows as its second argument (optional in the contract).
const ledgerWith = ledger as (biz: Biz, checked?: Checked[]) => Claim[];

function facts(slug: string): { rows: Claim[]; known: string[] } {
  const b = bizBySlug.get(slug);
  return b ? { rows: ledgerWith(b, checkedFor(slug)), known: [b.name, b.address || '', b.url].filter(Boolean) } : { rows: [], known: [] };
}

// ---------------------------------------------------------------- revision 1: where a sheet first comes from

/** The draft used in contracts/sheet.test.ts, so the service runs before the infer lane has written anything. */
const KAFFA_FIXTURE: Draft = {
  pushing_id: 'e1',
  proposition: { text: 'Hand-roasted coffee from Helsinki, sourced directly from the farms.', evidence_ids: ['e2'] },
  proof_ids: ['r1', 'r2', 'r3'],
  offer: null,
  closing: ['Nauti hyvästä kahvista', 'kaffaroastery.fi'],
};

const isSheet = (x: any): x is Sheet => !!x && x.v === 1 && typeof x.slug === 'string' && typeof x.rev === 'number' && !!x.proposition && !!x.proof && !!x.closing && !!x.options;

function readJson(file: string): any | null {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

/** All sheets in frontend/public/data/sheets.json, whatever container the infer lane chose. */
function sheetsJson(): Map<string, Sheet> {
  const out = new Map<string, Sheet>();
  const j = readJson(SHEETS_JSON);
  const from = Array.isArray(j) ? j : j && typeof j === 'object' ? Object.values(j.sheets && typeof j.sheets === 'object' ? j.sheets : j) : [];
  for (const s of from as any[]) if (isSheet(s)) out.set(s.slug, s);
  return out;
}

function seedFor(slug: string): { sheet: Sheet; from: 'brief' | 'sheets.json' | 'fixture' } | null {
  const fromBrief = readJson(join(BRIEF_OUT, slug, 'sheet.json'));
  if (isSheet(fromBrief)) return { sheet: fromBrief, from: 'brief' };
  const fromFile = sheetsJson().get(slug);
  if (fromFile) return { sheet: fromFile, from: 'sheets.json' };
  if (slug === 'kaffaroastery' && bizBySlug.has(slug)) {
    return { sheet: fromDraft(KAFFA_FIXTURE, facts(slug).rows, slug, 'fi'), from: 'fixture' };
  }
  return null;
}

// ---------------------------------------------------------------- the store

const dirOf = (slug: string) => join(STORE, slug);
const isDir = (path: string) => { try { return statSync(path).isDirectory(); } catch { return false; } };
const revsOf = (slug: string): number[] =>
  isDir(dirOf(slug))
    ? readdirSync(dirOf(slug)).map(f => /^r(\d+)\.json$/.exec(f)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b)
    : [];
const seedOf = (slug: string): { from: string; at: string } | null => readJson(join(dirOf(slug), 'seed.json'));

function saveRev(slug: string, sheet: Sheet) {
  mkdirSync(dirOf(slug), { recursive: true });
  writeFileSync(join(dirOf(slug), `r${sheet.rev}.json`), JSON.stringify(sheet, null, 2));
}

function logsOf(slug: string): LogLine[] {
  try {
    return readFileSync(join(dirOf(slug), 'log.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  } catch { return []; }
}

/** The current sheet of a business, seeding revision 1 on first use. A fixture gives way to a real sheet once one exists and nothing was built on it. */
function current(slug: string): Sheet | null {
  let revs = revsOf(slug);
  const seeded = seedOf(slug);
  if (revs.length && seeded?.from === 'fixture' && revs.length === 1) {
    const real = seedFor(slug);
    if (real && real.from !== 'fixture') { rmSync(dirOf(slug), { recursive: true, force: true }); revs = []; }
  }
  if (!revs.length) {
    const seed = seedFor(slug);
    if (!seed) return null;
    const sheet = { ...seed.sheet, rev: 1 };
    saveRev(slug, sheet);
    writeFileSync(join(dirOf(slug), 'seed.json'), JSON.stringify({ from: seed.from, at: new Date().toISOString() }));
    return sheet;
  }
  const sheet = readJson(join(dirOf(slug), `r${revs[revs.length - 1]}.json`));
  return isSheet(sheet) ? sheet : null;
}

function knownSlugs(): { slugs: Set<string>; fixture: string[] } {
  const slugs = new Set<string>();
  if (existsSync(STORE)) for (const d of readdirSync(STORE)) if (revsOf(d).length) slugs.add(d);
  if (existsSync(BRIEF_OUT)) for (const d of readdirSync(BRIEF_OUT)) if (existsSync(join(BRIEF_OUT, d, 'sheet.json'))) slugs.add(d);
  for (const s of sheetsJson().keys()) slugs.add(s);
  const fixture: string[] = [];
  if (existsSync(STORE)) for (const d of readdirSync(STORE)) if (seedOf(d)?.from === 'fixture') fixture.push(d);
  if (!slugs.has('kaffaroastery') && bizBySlug.has('kaffaroastery')) { slugs.add('kaffaroastery'); fixture.push('kaffaroastery'); }
  return { slugs, fixture };
}

/** The sheet as it stands, without seeding the store: the latest revision, else what revision 1 would be. */
function peek(slug: string): Sheet | null {
  const revs = revsOf(slug);
  if (revs.length) {
    const sheet = readJson(join(dirOf(slug), `r${revs[revs.length - 1]}.json`));
    if (isSheet(sheet)) return sheet;
  }
  const seed = seedFor(slug);
  return seed ? { ...seed.sheet, rev: 1 } : null;
}

/** One row per business that has a sheet: where it stands and what the owner has asked for. For our own list. */
function listSheets() {
  const out: {
    slug: string; rev: number; confidence: Sheet['confidence']; pushing: string | null;
    changedAt: string | null; edits: number; lastTake: Take | null; waiting: number;
  }[] = [];
  for (const slug of [...knownSlugs().slugs].sort()) {
    const sheet = peek(slug);
    if (!sheet) continue;
    const requests = logsOf(slug).filter(l => l.changes.length);   // a request that changed nothing is not a request
    const noteOnly = requests.filter(l => l.changes.every(c => c.field === 'note')).length;
    const last = requests[requests.length - 1];
    out.push({
      slug,
      rev: sheet.rev,
      confidence: sheet.confidence,
      pushing: sheet.pushing?.text ?? null,
      changedAt: last?.at ?? null,
      edits: sheet.rev - 1 + noteOnly,
      lastTake: last?.take ?? null,
      waiting: requests.filter(l => l.take?.status === 'recorded').length,
    });
  }
  return { businesses: out };
}

// ---------------------------------------------------------------- orders: somebody asked us for an ad

type Order = { at: string; url: string; contact: string; note: string };
const ORDERS = join(STORE, 'orders.jsonl');

function readOrders(): Order[] {
  try {
    return readFileSync(ORDERS, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as Order).reverse();
  } catch { return []; }
}

/** Light checks only: the site looks like a domain and the contact looks like an email. Making the film is not started here. */
function addOrder(body: any): { ok: true; at: string } | { error: string } {
  const site = typeof body?.url === 'string' ? body.url.trim() : '';
  const contact = typeof body?.contact === 'string' ? body.contact.trim() : '';
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 1000) : '';
  const bare = site.replace(/^https?:\/\//i, '');
  if (!bare || bare.length > 200 || !/^[a-z0-9]([a-z0-9-]*\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(bare)) return { error: 'url: the address of the business\'s site, like example.fi' };
  if (!contact || contact.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contact)) return { error: 'contact: an email address we can answer' };
  const at = new Date().toISOString();
  mkdirSync(STORE, { recursive: true });
  appendFileSync(ORDERS, JSON.stringify({ at, url: /^https?:\/\//i.test(site) ? site : `https://${bare}`, contact, note } satisfies Order) + '\n');
  return { ok: true, at };
}

// ---------------------------------------------------------------- feedback: an owner without a sheet asked for a change

// Most businesses (every film the night pipeline made) have no sheet here, so their page sends its
// change request as a plain note: what they picked and what they wrote, and where to reach them.
// Nothing is re-cut from it; a person reads it (GET /sheets/feedback, behind the studio key online).
type Feedback = {
  at: string; slug: string; name?: string;
  language?: string; quoteIndex?: number; quote?: string; endCard?: string; note?: string; contact?: string;
};
const FEEDBACK = join(STORE, 'feedback.jsonl');

function readFeedback(): Feedback[] {
  try {
    return readFileSync(FEEDBACK, 'utf8').split('\n').filter(Boolean).flatMap(l => {
      try { return [JSON.parse(l) as Feedback]; } catch { return []; }
    }).reverse();
  } catch { return []; }
}

function addFeedback(slug: string, body: any): { ok: true; at: string } | { error: string } {
  if (!safeSlug(slug)) return { error: 'not a slug' };
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const language = ['fi', 'en', 'sv'].includes(body?.language) ? String(body.language) : '';
  const quoteIndex = Number.isInteger(body?.quoteIndex) && body.quoteIndex >= 0 && body.quoteIndex < 50 ? Number(body.quoteIndex) : undefined;
  const quote = text(body?.quote, 400);
  const endCard = text(body?.endCard, 200);
  const note = text(body?.note, 1000);
  const contact = text(body?.contact, 200);
  if (!language && quoteIndex === undefined && !quote && !endCard && !note) return { error: 'empty: pick a change or write a note' };
  const at = new Date().toISOString();
  const name = bizBySlug.get(slug)?.name;
  const line: Feedback = {
    at, slug,
    ...(name ? { name } : {}),
    ...(language ? { language } : {}),
    ...(quoteIndex !== undefined ? { quoteIndex } : {}),
    ...(quote ? { quote } : {}),
    ...(endCard ? { endCard } : {}),
    ...(note ? { note } : {}),
    ...(contact ? { contact } : {}),
  };
  mkdirSync(STORE, { recursive: true });
  appendFileSync(FEEDBACK, JSON.stringify(line) + '\n');
  console.log(`feedback ${slug}${contact ? ' (left a contact)' : ''}: ${[language, endCard, note].filter(Boolean).join(' | ').slice(0, 160)}`);
  return { ok: true, at };
}

// ---------------------------------------------------------------- the live wall: queue jumps and stage slots

// Somebody on /live asked to be made first (express), for a set of five (pack) or for a stage slot. Kept as a
// reservation with where to reach them; it turns to confirmed when we have seen the money (POST /sheets/wall/confirm,
// ours alone online). The public answer (GET /sheets/wall) carries counts and the confirmed stage names only,
// never a contact. Every reservation is also written to the orders, so the studio page shows it with the rest.
type WallKind = 'express' | 'pack' | 'stage';
type WallEntry = { id: string; at: string; kind: WallKind; url: string; host: string; contact: string; name?: string; note?: string; status: 'reserved' | 'confirmed' };
const WALL = join(STORE, 'wall.jsonl');
const WALL_MAX = 3000;

function readWall(): WallEntry[] {
  try {
    return readFileSync(WALL, 'utf8').split('\n').filter(Boolean).flatMap(l => {
      try { return [JSON.parse(l) as WallEntry]; } catch { return []; }
    });
  } catch { return []; }
}

function addWall(body: any): { ok: true; id: string; at: string } | { error: string } {
  const kind = (['express', 'pack', 'stage'] as const).find(k => k === body?.kind);
  if (!kind) return { error: 'kind: express, pack or stage' };
  const site = typeof body?.url === 'string' ? body.url.trim() : '';
  const contact = typeof body?.contact === 'string' ? body.contact.trim() : '';
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const bare = site.replace(/^https?:\/\//i, '');
  if (!bare || bare.length > 200 || !/^[a-z0-9]([a-z0-9-]*\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(bare)) return { error: 'url: the address of the business\'s site, like example.fi' };
  if (!contact || contact.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contact)) return { error: 'contact: an email address we can answer' };
  const all = readWall();
  if (all.length >= WALL_MAX) return { error: 'full: write to us instead' };
  const at = new Date().toISOString();
  const host = bare.toLowerCase().replace(/^www\./, '').split(/[/?#:]/)[0];
  const name = text(body?.name, 80);
  const note = text(body?.note, 500);
  const url = /^https?:\/\//i.test(site) ? site : `https://${bare}`;
  const entry: WallEntry = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at, kind, url, host, contact, ...(name ? { name } : {}), ...(note ? { note } : {}), status: 'reserved' };
  mkdirSync(STORE, { recursive: true });
  appendFileSync(WALL, JSON.stringify(entry) + '\n');
  appendFileSync(ORDERS, JSON.stringify({ at, url, contact, note: `LIVE WALL, ${kind}${name ? `, ${name}` : ''}${note ? `: ${note}` : ''} (wall id ${entry.id})` } satisfies Order) + '\n');
  console.log(`wall ${kind} ${host} (${entry.id})`);
  return { ok: true, id: entry.id, at };
}

function confirmWall(body: any): { ok: true } | { error: string } {
  const all = readWall();
  const i = all.findIndex(e => e.id === body?.id);
  if (i < 0) return { error: 'id: a reservation we hold' };
  all[i] = { ...all[i], status: body?.status === 'reserved' ? 'reserved' : 'confirmed', ...(typeof body?.name === 'string' && body.name.trim() ? { name: body.name.trim().slice(0, 80) } : {}) };
  writeFileSync(WALL, all.map(e => JSON.stringify(e)).join('\n') + '\n');
  return { ok: true };
}

function publicWall() {
  const all = readWall();
  const stage = all.filter(e => e.kind === 'stage');
  return {
    now: new Date().toISOString(),
    queue: all.filter(e => e.kind !== 'stage').length,
    stage: {
      confirmed: stage.filter(e => e.status === 'confirmed').map(e => ({ name: e.name || e.host, host: e.host, at: e.at })),
      reserved: stage.filter(e => e.status === 'reserved').length,
    },
    // Real payments an owner's page reported, by name only (never the licence key). The wall checks each against the film site before showing it.
    bought: readPayments().filter(p => p.test === false).slice(0, 40).map(p => ({ slug: p.slug, name: p.name, at: p.at })),
    // what happened, without who: the newest 12
    recent: all.slice(-12).reverse().map(e => ({ kind: e.kind, at: e.at, status: e.status })),
  };
}

// ---------------------------------------------------------------- live: what is running now, and payments

// A request from an owner's page while it is being worked on: every step with the time it happened, so our
// own pages can show it moving. Kept in memory only (the lasting record is log.jsonl); the newest 20.
type StepKind = 'received' | 'reading' | 'typed' | 'refused' | 'recut' | 'ready' | 'recorded' | 'failed';
type Job = { id: string; slug: string; name: string; at: string; steps: { k: StepKind; at: string; note?: string }[]; done: boolean; seconds?: number };
const jobs: Job[] = [];

function startJob(slug: string): Job {
  const at = new Date().toISOString();
  const job: Job = { id: `${slug}-${Date.now()}`, slug, name: bizBySlug.get(slug)?.name || slug, at, steps: [{ k: 'received', at }], done: false };
  jobs.unshift(job);
  jobs.length = Math.min(jobs.length, 20);
  return job;
}
const step = (job: Job | undefined, k: StepKind, note?: string) => { job?.steps.push({ k, at: new Date().toISOString(), ...(note ? { note } : {}) }); };
function endJob(job: Job | undefined) {
  if (!job) return;
  job.done = true;
  job.seconds = Math.round((Date.now() - Date.parse(job.at)) / 100) / 10;
}

// A payment as an owner's page saw it land: a test payment made on the page, or CREEM's own, heard from the live site.
type Payment = { at: string; slug: string; name: string; test: boolean; source: string; license_key?: string };
const PAYMENTS = join(STORE, 'payments.jsonl');

function readPayments(): Payment[] {
  try {
    return readFileSync(PAYMENTS, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as Payment).reverse();
  } catch { return []; }
}

function writePayments(list: Payment[]) {
  mkdirSync(STORE, { recursive: true });
  writeFileSync(PAYMENTS, [...list].reverse().map(p => JSON.stringify(p)).join('\n') + (list.length ? '\n' : ''));
}

/** One payment per business: a second one for the same business replaces the first. */
function addPayment(body: any): { ok: true; at: string } | { error: string } {
  const slug = typeof body?.slug === 'string' ? body.slug : '';
  if (!safeSlug(slug) || !bizBySlug.has(slug)) return { error: 'slug: a business we hold' };
  const at = typeof body?.at === 'string' && !Number.isNaN(Date.parse(body.at)) ? body.at : new Date().toISOString();
  const payment: Payment = {
    at, slug, name: bizBySlug.get(slug)!.name,
    test: body?.test !== false,
    source: typeof body?.source === 'string' ? body.source.slice(0, 60) : 'page',
    ...(typeof body?.license_key === 'string' && body.license_key ? { license_key: body.license_key.slice(0, 80) } : {}),
  };
  writePayments([payment, ...readPayments().filter(p => p.slug !== slug)]);
  return { ok: true, at };
}

// ---------------------------------------------------------------- edits as they come in over the wire

const LANGS: Lang[] = ['fi', 'en', 'sv'];

/** Keep only well-formed members of the closed set; say why the rest were dropped. */
function readEdits(raw: unknown): { edits: Edit[]; malformed: Refusal[] } {
  const edits: Edit[] = [];
  const malformed: Refusal[] = [];
  if (!Array.isArray(raw)) return { edits, malformed };
  for (const e of raw as any[]) {
    const bad = (why: string) => malformed.push({ edit: e as Edit, why });
    if (!e || typeof e !== 'object') { bad('not an edit'); continue; }
    if (e.op === 'language') LANGS.includes(e.to) ? edits.push({ op: 'language', to: e.to }) : bad(`language is one of ${LANGS.join(', ')}`);
    else if (e.op === 'pick') (e.field === 'proof' || e.field === 'closing') && Number.isInteger(e.option) ? edits.push({ op: 'pick', field: e.field, option: e.option }) : bad('pick needs field proof or closing and a whole-number option');
    else if (e.op === 'write') ['proposition', 'offer', 'closing'].includes(e.field) && typeof e.text === 'string' ? edits.push({ op: 'write', field: e.field, text: e.text }) : bad('write needs field proposition, offer or closing and a text; proof can be picked, never rewritten');
    else if (e.op === 'drop') e.field === 'offer' ? edits.push({ op: 'drop', field: 'offer' }) : bad('only the offer can be dropped');
    else if (e.op === 'note') typeof e.text === 'string' ? edits.push({ op: 'note', text: e.text }) : bad('a note needs a text');
    else bad(`unknown op ${JSON.stringify(e.op)}`);
  }
  return { edits, malformed };
}

// ---------------------------------------------------------------- a note in the owner's words -> edits (one schema-bound model call)

const NOTE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['edits', 'left_in_note'],
  properties: {
    edits: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['op', 'to', 'field', 'option', 'text'],
        properties: {
          op: { type: 'string', enum: ['language', 'pick', 'write', 'drop'] },
          to: { type: ['string', 'null'], description: 'language only: fi, en or sv' },
          field: { type: ['string', 'null'], description: 'pick: proof or closing. write: proposition, offer or closing. drop: offer' },
          option: { type: ['integer', 'null'], description: 'pick only: the index shown in the sheet' },
          text: { type: ['string', 'null'], description: 'write only' },
        },
      },
    },
    left_in_note: { type: 'string', description: 'what the owner asked for that these edits do not cover; empty when everything is covered' },
  },
} as const;

const NOTE_SYSTEM = [
  'You turn a business owner\'s note about their own ad into edits on a small typed sheet. You fill in a JSON form and do nothing else.',
  'The only edits that exist:',
  '- language: switch the ad to fi, en or sv.',
  '- pick: choose another proof quote or closing line, by the index shown. Proof can only be picked, never rewritten.',
  `- write: set the closing line (the last line on the end card, at most ${LIMITS.closing} characters), the offer (the timely part: a product, a price, a date or opening hours, at most ${LIMITS.offer} characters), or the proposition (one sentence, at most ${LIMITS.proposition} characters).`,
  '- drop: remove the offer.',
  'Rules: keep the owner\'s own facts, numbers, times and names exactly as they wrote them; add nothing they did not say. Change only what the owner asked to change: never rewrite or translate a line they did not mention. A language switch is the single edit "language"; translating the existing lines is done elsewhere, not by you. Text you do write goes in the language the ad will be in after your edits. A request to mention something specific and timely (an event, hours, a product, a price) is the offer. Anything you cannot express with these edits (tone, music, pictures, pacing) goes in left_in_note, in the owner\'s words. If the note asks for nothing you can express, return no edits.',
].join('\n');

function sheetForModel(sheet: Sheet): string {
  const lines = [
    `language: ${sheet.language}`,
    `proposition: ${sheet.proposition.text}`,
    `proof (current): ${sheet.proof.text}`,
    ...sheet.options.proof.map((p, i) => `  proof option ${i}: ${p.text}`),
    `offer: ${sheet.offer ? sheet.offer.text : '(none)'}`,
    `closing (current): ${sheet.closing.text}`,
    ...sheet.options.closing.map((c, i) => `  closing option ${i}: ${c.text}`),
  ];
  return lines.join('\n');
}

let noteCwd: string | null = null;

async function editsFromNote(note: string, sheet: Sheet): Promise<{ edits: Edit[]; seconds: number; why?: string }> {
  const started = performance.now();
  const seconds = () => Math.round((performance.now() - started) / 100) / 10;
  try {
    noteCwd ||= mkdtempSync(join(tmpdir(), 'gl-sheets-note-'));
    const proc = Bun.spawn(
      ['claude', '-p', '--output-format', 'json', '--json-schema', JSON.stringify(NOTE_SCHEMA), '--model', NOTE_MODEL, '--tools', '', '--strict-mcp-config', '--system-prompt', NOTE_SYSTEM],
      { cwd: noteCwd, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' },
    );
    proc.stdin.write(`THE SHEET\n${sheetForModel(sheet)}\n\nTHE OWNER'S NOTE\n${note}\n`);
    proc.stdin.end();
    const timer = setTimeout(() => proc.kill(), NOTE_TIMEOUT_MS);
    const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    clearTimeout(timer);
    if (code !== 0) return { edits: [], seconds: seconds(), why: `the note reader exited with ${code}` };
    const structured = JSON.parse(out)?.structured_output;
    if (!structured || !Array.isArray(structured.edits)) return { edits: [], seconds: seconds(), why: 'the note reader returned no edits object' };
    const raw = structured.edits.map((e: any) => {
      const o: any = { op: e.op };
      for (const k of ['to', 'field', 'option', 'text']) if (e[k] !== null && e[k] !== undefined) o[k] = e[k];
      return o;
    });
    return { edits: readEdits(raw).edits.filter(e => e.op !== 'note'), seconds: seconds() };
  } catch (err) {
    return { edits: [], seconds: seconds(), why: `the note reader failed: ${(err as Error).message}` };
  }
}

// ---------------------------------------------------------------- the take

/** Ask the re-cut lane for a new tail. Runs in a child process: always the lane's current code, and a crash or a hang there cannot take the service down. */
async function tailTake(slug: string, sheet: Sheet): Promise<Take> {
  if (!existsSync(RECUT_LIB)) return { status: 'recorded', why: 'The change is recorded. The re-cut lane is not on this machine yet, so no new take was made.' };
  const dir = mkdtempSync(join(tmpdir(), 'gl-sheets-recut-'));
  const input = join(dir, 'in.json');
  const output = join(dir, 'out.json');
  writeFileSync(input, JSON.stringify({ slug, sheet, rev: sheet.rev }));
  try {
    const proc = Bun.spawn(['bun', join(HERE, 'recut-call.ts'), input, output, RECUT_LIB], { cwd: ROOT, stdout: 'pipe', stderr: 'pipe' });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; proc.kill(); }, RECUT_TIMEOUT_MS);
    const [err, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
    clearTimeout(timer);
    if (timedOut) return { status: 'failed', why: `The re-cut did not finish in ${RECUT_TIMEOUT_MS / 1000} s.` };
    const result = readJson(output);
    if (!result) return { status: 'failed', why: `The re-cut ended without a result (exit ${code}). ${err.trim().split('\n').slice(-1)[0] || ''}`.trim() };
    if (result.threw) return { status: 'failed', why: `The re-cut failed: ${result.threw}` };
    if (result.ok && typeof result.url === 'string') return { status: 'ready', url: result.url, seconds: typeof result.seconds === 'number' ? result.seconds : 0 };
    return { status: 'recorded', why: result.why || 'The change is recorded. No new take could be made for it.' };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function takeFor(kind: Recut, slug: string, sheet: Sheet): Promise<Take> {
  if (kind === 'none') return { status: 'recorded', why: 'Nothing on screen changes.' };
  if (kind === 'full') return { status: 'recorded', why: 'This change needs the film project; it is recorded and not re-cut here.' };
  return tailTake(slug, sheet);
}

// ---------------------------------------------------------------- trying a last line (the landing page)

const TRY_MEDIA = join(ROOT, 'frontend', 'public', 'media');
type Tried = { status: 'ready'; url: string; seconds: number; at: number | null; line: string } | { status: 'refused' | 'failed'; why: string };

/**
 * A visitor's own last line on a film, cut and shown, and nothing kept: no revision, no log line, the
 * business's sheet untouched. The take is named by its words (a number no real revision reaches), so the
 * same line is cut once and served from disk after that.
 */
async function tryLine(slug: string, raw: unknown): Promise<Tried> {
  const line = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!line) return { status: 'refused', why: 'empty' };
  if (line.length > LIMITS.closing) return { status: 'refused', why: `the line has ${line.length} characters, at most ${LIMITS.closing}` };
  const base = current(slug);
  if (!base) return { status: 'refused', why: `no sheet for ${slug}` };
  let h = 2166136261;
  for (const c of line) { h ^= c.codePointAt(0)!; h = Math.imul(h, 16777619); }
  const rev = 900000 + ((h >>> 0) % 90000);
  const made = () => readJson(join(TRY_MEDIA, slug, 'takes', `r${rev}.json`));
  const cardAt = (m: any) => (typeof m?.endCardStart === 'number' ? m.endCardStart : null);
  const before = made();
  if (before?.closing === line && existsSync(join(TRY_MEDIA, slug, 'takes', `r${rev}.mp4`))) {
    return { status: 'ready', url: `/media/${slug}/takes/r${rev}.mp4`, seconds: 0, at: cardAt(before), line };
  }
  const sheet: Sheet = { ...base, rev, closing: { text: line, source: { by: 'owner', at: new Date().toISOString() } } };
  const take = await tailTake(slug, sheet);
  if (take.status !== 'ready') return { status: 'failed', why: take.why };
  return { status: 'ready', url: take.url, seconds: take.seconds, at: cardAt(made()), line };
}

// ---------------------------------------------------------------- the two requests

function getSheet(slug: string) {
  const sheet = current(slug);
  if (!sheet) return null;
  const seeded = seedOf(slug);
  const first: { rev: number; at: string; changes: Change[]; recut: Recut; take: Take } = {
    rev: 1, at: seeded?.at || '', changes: [], recut: 'none',
    take: { status: 'recorded', why: 'The first cut, as we made it.' },
  };
  const later = logsOf(slug).filter(l => l.changes.length).map(l => ({ rev: l.rev, at: l.at, changes: l.changes, recut: l.recut, take: l.take }));
  return { sheet, takes: [first, ...later] };
}

const sameIssue = (a: Issue, b: Issue) => a.field === b.field && a.rule === b.rule && a.detail === b.detail;
const fieldOf = (e: Edit) => (e.op === 'language' ? 'language' : e.op === 'note' ? 'note' : e.field);

// One request at a time per business, so two edits cannot both become the same revision.
const queues = new Map<string, Promise<unknown>>();
function inTurn<T>(slug: string, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(slug) || Promise.resolve()).then(work, work);
  queues.set(slug, next.catch(() => {}));
  return next;
}

async function postEdits(slug: string, body: any, job?: Job) {
  const before = current(slug);
  if (!before) return null;
  const at = new Date().toISOString();
  const { rows, known } = facts(slug);
  const note = typeof body?.note === 'string' ? body.note.trim() : '';
  const received = readEdits(body?.edits);
  let edits = received.edits;
  let noteSeconds: number | undefined;
  let noteWhy: string | undefined;

  if (note && !edits.length) {
    step(job, 'reading', 'the owner\'s note');
    const read = await editsFromNote(note, before);
    edits = read.edits;
    noteSeconds = read.seconds;
    noteWhy = read.why;
  }
  if (note) edits = [...edits, { op: 'note', text: note }];

  const applied = apply(before, edits, at);
  let sheet = applied.sheet;
  let changes = applied.changes;
  const refused: Refusal[] = [...received.malformed, ...applied.refused];

  // The check: anything the new revision breaks that the old one did not means it is not saved.
  const had = verify(before, rows, known);
  const fresh = verify(sheet, rows, known).filter(i => !had.some(h => sameIssue(h, i)));
  if (fresh.length) {
    for (const issue of fresh) {
      const edit = edits.find(e => fieldOf(e) === issue.field) || edits.find(e => e.op !== 'note') || edits[0];
      refused.push({ edit, why: `${issue.field}: ${issue.rule} (${issue.detail})` });
    }
    sheet = before;
    changes = changes.filter(c => c.field === 'note');   // the owner's words are still kept
  }

  if (sheet.rev !== before.rev) saveRev(slug, sheet);
  const kind = recut(changes);
  const typed = changes.filter(c => c.field !== 'note');
  if (typed.length) step(job, 'typed', typed.map(c => c.field).join(', '));
  if (refused.length) step(job, 'refused', refused.map(r => r.why).join('; ').slice(0, 160));
  if (kind === 'tail') step(job, 'recut', 'new end card');
  const take = await takeFor(kind, slug, sheet);
  step(job, take.status, take.status === 'ready' ? `${Math.round(take.seconds * 10) / 10} s` : take.why.slice(0, 160));

  const line: LogLine = { at, rev: sheet.rev, edits: { edits: body?.edits ?? null, note: note || null, read_from_note: noteSeconds === undefined ? null : edits.filter(e => e.op !== 'note') }, changes, refused, recut: kind, take, ...(noteSeconds === undefined ? {} : { note_seconds: noteSeconds }) };
  mkdirSync(dirOf(slug), { recursive: true });
  appendFileSync(join(dirOf(slug), 'log.jsonl'), JSON.stringify(line) + '\n');

  return {
    sheet, changes, refused, recut: kind, take,
    ...(noteSeconds === undefined ? {} : { note: { seconds: noteSeconds, edits: edits.filter(e => e.op !== 'note'), ...(noteWhy ? { why: noteWhy } : {}) } }),
  };
}

// ---------------------------------------------------------------- http

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400',
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS } });

const server = Bun.serve({
  port: PORT,
  hostname: '0.0.0.0',
  idleTimeout: 255,
  async fetch(req) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      if (req.method === 'GET' && url.pathname === '/health') {
        const { slugs, fixture } = knownSlugs();
        return json({ ok: true, slugs: slugs.size, fixture, recut: existsSync(RECUT_LIB) });
      }
      if (url.pathname === '/sheets/orders') {
        if (req.method === 'GET') return json({ orders: readOrders() });
        if (req.method === 'POST') {
          let body: any;
          try { body = JSON.parse(await req.text()); } catch { return json({ error: 'the body is JSON: { url, contact, note? }' }, 400); }
          const done = addOrder(body);
          return 'error' in done ? json(done, 400) : json(done);
        }
        return json({ error: 'not found' }, 404);
      }
      if (req.method === 'GET' && url.pathname === '/sheets/feedback') return json({ feedback: readFeedback() });
      const fb = /^\/sheets\/feedback\/([^/]+)$/.exec(url.pathname);
      if (fb && req.method === 'POST') {
        let slug = '';
        try { slug = decodeURIComponent(fb[1]); } catch { return json({ error: 'not a slug' }, 400); }
        let body: any;
        try { body = JSON.parse(await req.text()); } catch { return json({ error: 'the body is JSON: { language?, quoteIndex?, quote?, endCard?, note?, contact? }' }, 400); }
        const done = addFeedback(slug, body);
        return 'error' in done ? json(done, 400) : json(done);
      }
      if (req.method === 'GET' && url.pathname === '/sheets/wall') return json(publicWall());
      if (req.method === 'GET' && url.pathname === '/sheets/wall/all') return json({ wall: readWall().reverse() });
      if (req.method === 'POST' && (url.pathname === '/sheets/wall' || url.pathname === '/sheets/wall/confirm')) {
        let body: any;
        try { body = JSON.parse(await req.text()); } catch { return json({ error: 'the body is JSON: { kind, url, contact, name?, note? }' }, 400); }
        const done = url.pathname === '/sheets/wall' ? addWall(body) : confirmWall(body);
        return 'error' in done ? json(done, 400) : json(done);
      }
      if (req.method === 'GET' && url.pathname === '/sheets/live') return json({ now: new Date().toISOString(), jobs, payments: readPayments() });
      if (url.pathname === '/sheets/payments' && req.method === 'POST') {
        let body: any;
        try { body = JSON.parse(await req.text()); } catch { return json({ error: 'the body is JSON: { slug, test, source }' }, 400); }
        const done = addPayment(body);
        return 'error' in done ? json(done, 400) : json(done);
      }
      const pay = /^\/sheets\/payments\/([^/]+)$/.exec(url.pathname);
      if (pay && req.method === 'DELETE') {
        const slug = decodeURIComponent(pay[1]);
        writePayments(readPayments().filter(p => p.slug !== slug));
        return json({ ok: true, forgot: slug });
      }
      const tr = /^\/sheets\/try\/([^/]+)$/.exec(url.pathname);
      if (tr && req.method === 'POST') {
        const slug = decodeURIComponent(tr[1]);
        if (!safeSlug(slug)) return json({ error: 'not a slug' }, 400);
        let body: any;
        try { body = JSON.parse(await req.text()); } catch { return json({ error: 'the body is JSON: { text }' }, 400); }
        return json(await tryLine(slug, body?.text));
      }
      if (req.method === 'GET' && url.pathname === '/sheets') return json(listSheets());
      const m = /^\/sheet\/([^/]+)(\/edits)?$/.exec(url.pathname);
      if (m) {
        const slug = decodeURIComponent(m[1]);
        if (!safeSlug(slug)) return json({ error: 'not a slug' }, 400);
        if (req.method === 'GET' && !m[2]) {
          const got = getSheet(slug);
          return got ? json(got) : json({ error: `no sheet for ${slug}` }, 404);
        }
        if (req.method === 'POST' && m[2]) {
          let body: any;
          try { body = await req.json(); } catch { return json({ error: 'the body is JSON: { edits?: Edit[], note?: string }' }, 400); }
          const job = startJob(slug);
          try {
            const done = await inTurn(slug, () => postEdits(slug, body, job));
            return done ? json(done) : json({ error: `no sheet for ${slug}` }, 404);
          } finally {
            endJob(job);
          }
        }
        if (req.method === 'DELETE' && !m[2]) {
          rmSync(dirOf(slug), { recursive: true, force: true });
          return json({ ok: true, forgot: slug });
        }
      }
      return json({ error: 'not found' }, 404);
    } catch (err) {
      console.error(err);
      return json({ error: (err as Error).message }, 500);
    }
  },
});

if (!process.env.SHEETS_STORE) writeFileSync(join(HERE, 'PORT'), String(server.port) + '\n');
console.log(`sheet service on http://localhost:${server.port}  (store: ${STORE})`);
