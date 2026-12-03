// bun brief/check.ts
// The gate for the brief lane. For every filmed business in the snapshot: its sheet exists, and
// verify() from contracts/sheet.ts finds nothing wrong with it against a freshly built ledger.
// A business the lane abstained on (FAILED.json, written by cli.ts) is listed and counted, not a gate failure.
// A business with neither file fails the gate.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ledger, verify, type Checked, type Sheet } from '../contracts/sheet';

/** Rows found word for word on the live page (brief/checked.json), per slug. */
export function checkedFor(slug: string): Checked[] {
  const file = join(import.meta.dir, 'checked.json');
  if (!existsSync(file)) return [];
  try { return (JSON.parse(readFileSync(file, 'utf8'))[slug] as Checked[]) || []; } catch { return []; }
}


const ROOT = join(import.meta.dir, '..');
export const OUT = join(import.meta.dir, 'out');
export const SNAPSHOT = join(ROOT, 'frontend', 'public', 'data', 'snapshot.json');

export function filmed(): any[] {
  return JSON.parse(readFileSync(SNAPSHOT, 'utf8')).biz.filter((b: any) => b.has_preview);
}
export const known = (b: any): string[] => [b.name, b.address, b.url].filter(Boolean);

if (import.meta.main) {
  let bad = 0, inferred = 0, weak = 0, abstained = 0;
  for (const b of filmed()) {
    const file = join(OUT, b.slug, 'sheet.json');
    if (!existsSync(file)) {
      if (existsSync(join(OUT, b.slug, 'FAILED.json'))) { abstained++; console.log(`abstained  ${b.slug}`); }
      else { bad++; console.log(`MISSING    ${b.slug}`); }
      continue;
    }
    const sheet: Sheet = JSON.parse(readFileSync(file, 'utf8'));
    const issues = verify(sheet, ledger(b, checkedFor(b.slug)), known(b));
    if (sheet.slug !== b.slug) issues.push({ field: 'pushing', rule: 'slug', detail: `sheet says ${sheet.slug}` });
    if (issues.length) {
      bad++;
      for (const i of issues) console.log(`FAIL       ${b.slug}  ${i.field}/${i.rule}: ${i.detail}`);
    } else if (sheet.confidence === 'inferred') inferred++; else weak++;
  }
  console.log(`${filmed().length} filmed: ${inferred} inferred, ${weak} weak, ${abstained} abstained, ${bad} failing`);
  process.exit(bad ? 1 : 0);
}
