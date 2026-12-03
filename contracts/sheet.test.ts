// bun test contracts/sheet.test.ts
// The gate for the sheet contract, run on the real snapshot (frontend/public/data/snapshot.json).
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { apply, briefView, confidence, editsFromSlip, fromDraft, ledger, recut, verify, type Draft, type Sheet } from './sheet';

const snap = JSON.parse(readFileSync(join(import.meta.dir, '..', 'frontend', 'public', 'data', 'snapshot.json'), 'utf8'));
const biz = (slug: string) => snap.biz.find((b: any) => b.slug === slug);
const kaffa = biz('kaffaroastery');
// e3 ('On their homepage now: Joulukahvi on täällä!') was found word for word on the rendered live page on 3 Dec.
const checked = [{ id: 'e3', words: 'Joulukahvi on täällä!', url: 'https://kaffaroastery.fi', at: '2026-12-03T14:10:00.000Z' }];
const rows = ledger(kaffa, checked);
const known = [kaffa.name, kaffa.address, kaffa.url];

const draft: Draft = {
  pushing_id: 'e3',
  proposition: { text: 'Hand-roasted coffee from Helsinki, sourced directly from the farms.', evidence_ids: ['e2'] },
  proof_ids: ['r1', 'r2', 'r3'],
  offer: null,
  closing: ['Nauti hyvästä kahvista', 'kaffaroastery.fi'],
};
const sheet = () => fromDraft(draft, rows, 'kaffaroastery', 'fi');

test('every business in the snapshot yields a ledger with unique ids', () => {
  for (const b of snap.biz) {
    const l = ledger(b);
    expect(new Set(l.map(r => r.id)).size).toBe(l.length);
    expect(l.length).toBe(b.evidence.length + b.reviews.length);
  }
});

test('an unquoted "on their homepage now" row is not taken as the owner\'s words', () => {
  const unchecked = ledger(kaffa).find(r => r.id === 'e3')!;
  expect(unchecked.context).toContain('Joulukahvi');
  expect(unchecked.fresh).toBe(true);
  expect(unchecked.quotable).toBe(false);                       // until a lane finds the words on the live page
  expect(rows.find(r => r.id === 'e3')!.quotable).toBe(true);   // checked: now it may be quoted
  expect(rows.find(r => r.id === 'e1')!.quotable).toBe(true);   // the headline carries the page's own quote
  expect(rows.find(r => r.id === 'e1')!.fresh).toBe(false);     // but a standing headline is not what they push now
  expect(rows.find(r => r.id === 'e5')!.current).toBe(false);   // a Time Machine capture
});

test('a sheet built from a draft passes the check and is inferred', () => {
  const s = sheet();
  expect(verify(s, rows, known)).toEqual([]);
  expect(s.confidence).toBe('inferred');
  expect(s.pushing!.text).toBe('Joulukahvi on täällä!');        // copied from the ledger, not typed by a model
  expect(s.rev).toBe(1);
});

test('pushing that rests on a standing headline, an old capture, or nothing, is weak', () => {
  expect(fromDraft({ ...draft, pushing_id: 'e1' }, rows, 'kaffaroastery', 'fi').confidence).toBe('weak');
  const old = fromDraft({ ...draft, pushing_id: 'e5' }, rows, 'kaffaroastery', 'fi');
  expect(old.confidence).toBe('weak');
  const none = fromDraft({ ...draft, pushing_id: null }, rows, 'kaffaroastery', 'fi');
  expect(none.pushing).toBeNull();
  expect(confidence(none, rows)).toBe('weak');
  expect(verify(none, rows, known)).toEqual([]);
});

test('the check catches what the pitch line got wrong', () => {
  const s = sheet();
  s.proposition = { text: '312 locals call their filter coffee the best in Helsinki. It just landed.', source: { by: 'studio' } };
  const rules = verify(s, rows, known).map(i => i.rule);
  expect(rules).toContain('number');          // 312 is in no ledger row
  expect(rules).toContain('one sentence');
});

test('proof is quoted, never rewritten, and ids must resolve', () => {
  const s = sheet();
  s.proof = { ...s.proof, text: 'Best filter coffee in Helsinki' };
  expect(verify(s, rows, known).map(i => i.rule)).toContain('verbatim');
  const t = sheet();
  t.proposition = { text: t.proposition.text, source: { by: 'evidence', ids: ['e99'] } };
  expect(verify(t, rows, known).map(i => i.rule)).toContain('resolves');
});

test('an owner\'s edits become typed changes, and the owner becomes the source', () => {
  const at = '2026-12-03T14:00:00.000Z';
  const { sheet: next, changes, refused } = apply(sheet(), [
    { op: 'pick', field: 'proof', option: 1 },
    { op: 'write', field: 'closing', text: '  Lauantain brunssi 10–15  ' },
    { op: 'note', text: 'vähän lämpimämpi loppu' },
  ], at);
  expect(refused).toEqual([]);
  expect(next.rev).toBe(2);
  expect(next.closing).toEqual({ text: 'Lauantain brunssi 10–15', source: { by: 'owner', at } });
  expect(changes.map(c => [c.field, c.part])).toEqual([['proof', 'body'], ['closing', 'tail'], ['note', null]]);
  // The owner may bring a number the ledger does not hold; we may not.
  expect(verify(next, rows, known)).toEqual([]);
});

test('an end-card edit is a tail re-cut, a proof or language edit is a full one, a note alone is none', () => {
  const s = sheet();
  expect(recut(apply(s, [{ op: 'write', field: 'closing', text: 'Tule kahville' }], 't').changes)).toBe('tail');
  expect(recut(apply(s, [{ op: 'language', to: 'en' }], 't').changes)).toBe('full');
  expect(recut(apply(s, [{ op: 'pick', field: 'proof', option: 2 }], 't').changes)).toBe('full');
  const note = apply(s, [{ op: 'note', text: 'hmm' }], 't');
  expect(recut(note.changes)).toBe('none');
  expect(note.sheet.rev).toBe(1);
});

test('edits that cannot be applied are refused with a reason, and nothing changes', () => {
  const { sheet: next, refused } = apply(sheet(), [
    { op: 'pick', field: 'proof', option: 9 },
    { op: 'write', field: 'closing', text: 'x'.repeat(41) },
    { op: 'write', field: 'proposition', text: 'One thing. And another thing.' },
  ], 't');
  expect(refused.length).toBe(3);
  expect(next).toEqual(sheet());
});

test('the pages\' two existing shapes are views of the sheet', () => {
  const s: Sheet = sheet();
  const view = briefView(s);
  expect(view.confidence).toBe('inferred');
  expect(view.pushing_now).toEqual({ what: 'Joulukahvi on täällä!', evidence_ids: ['e3'] });
  expect(view.opening_fi).toBe('Näimme sivuillanne: ”Joulukahvi on täällä!”');
  expect(view.proof.map(p => p.evidence_id)).toEqual(['r1', 'r2', 'r3']);

  const edits = editsFromSlip({ language: 'en', quoteIndex: 2, endCard: 'Tule kahville', note: '' }, s, kaffa.reviews);
  const { sheet: next, changes, refused } = apply(s, edits, 't');
  expect(refused).toEqual([]);
  expect(next.proof.text).toBe(kaffa.reviews[2].quote);
  expect(changes.map(c => c.field)).toEqual(['language', 'proof', 'closing']);
});
