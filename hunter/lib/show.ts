// Director 13:05 EET point 5: only businesses that make or serve their own thing; no retailers of other brands; no recognisable people; no third-party IP.
//   bun hunter/cli.ts show SLUG[,SLUG] | --all   -> dossier.signals.show (additive, allowed on frozen dossiers) + RUNS/hunter/show.json
import { claude, parseJson, HAIKU } from './llm.ts';
import { RUNS, now, pool } from './util.ts';
import { readFileSync, writeFileSync, renameSync, existsSync } from 'fs';
export async function classifyShow(slug: string) {
  const f = RUNS + '/biz/' + slug + '/dossier.json'; const d: any = JSON.parse(readFileSync(f, 'utf8'));
  const photos = (d.images || []).filter((i: any) => ['product', 'place', 'people'].includes(i.kind));
  const x = parseJson<any>(await claude('Business: "' + d.name + '" (' + d.url + '), segment ' + d.segment + '. ' + (d.one_liner || '') + '\nProducts: ' + (d.products || []).slice(0, 15).map((p: any) => p.name).join('; ') + '\nPhoto notes: ' + photos.map((p: any, i: number) => i + ': ' + (p.note || p.kind)).join(' | ') + '\n\nJSON {"makes_own": boolean (they make, roast, bake, brew, grow, design or serve their OWN products or run their own place), "retailer_of_other_brands": boolean (mainly resells other companies\' brands), "third_party_ip": boolean (photos or products centre on other brands\' logos, licensed characters, book covers), "people_photo_indexes": [indexes of photos that likely show a recognisable person\'s face], "reason": "max 15 words"}', { model: HAIKU, max_tokens: 500 })) || {};
  const people = new Set<number>((x.people_photo_indexes || []).map(Number));
  const usable = photos.filter((p: any, i: number) => !people.has(i) && p.kind !== 'people').length;
  const reasons: string[] = []; if (x.makes_own === false) reasons.push('does not make its own product'); if (x.retailer_of_other_brands) reasons.push('retailer of other brands'); if (x.third_party_ip) reasons.push('third-party IP in photos/products'); if (usable < 4) reasons.push('only ' + usable + ' usable photos without people');
  const show = { ok: d.kind === 'tech' ? true : reasons.length === 0, makes_own: x.makes_own, retailer_of_other_brands: !!x.retailer_of_other_brands, third_party_ip: !!x.third_party_ip, people_photos: photos.filter((_: any, i: number) => people.has(i)).map((p: any) => p.file), usable_photos: usable, reasons, note: x.reason, at: now() };
  const d2: any = JSON.parse(readFileSync(f, 'utf8')); d2.signals.show = show; writeFileSync(f + '.tmp', JSON.stringify(d2, null, 2)); renameSync(f + '.tmp', f);
  return { slug, ...show };
}
export async function classifyMany(slugs: string[]) {
  const r = await pool(slugs, 8, s => classifyShow(s).catch(e => ({ slug: s, error: String(e).slice(0, 150) })));
  const fo = RUNS + '/hunter/show.json'; const prev = existsSync(fo) ? JSON.parse(readFileSync(fo, 'utf8')) : {}; for (const x of r as any[]) if (x && !x.error) prev[x.slug] = x; writeFileSync(fo, JSON.stringify(prev, null, 2));
  return r;
}
