// Re-check every account in account-videos.jsonl with the current name/bio rules (hunt.ts) and drop the ones that fail.
//   bun clean.ts          -> dry run: prints what would go
//   bun clean.ts --apply  -> rewrites account-videos.jsonl (stop hunt.ts / yt.ts first), dropped rows to removed.jsonl
import { OUT, readJsonl, append, now } from './common2.ts';
import { bizVerdict, isBizName } from './hunt.ts';
import { writeFileSync, renameSync } from 'fs';
const CREATOR = /(vlog|blogger|food ?review|reviews|travel|tour|street ?style|mukbang|asmr|influencer|creator|compilation|satisfying|factory|manufactur|wholesale|supplier|software|learning|tutorial|diy|lessons|course|recipes for you|cooking channel|home cook|news|podcast)/i;
const rows = readJsonl(OUT + '/account-videos.jsonl'); const acc = new Map<string, any>();
for (const r of rows) if (!acc.has(r.advertiser_key)) acc.set(r.advertiser_key, r);
const bad = new Map<string, string>();
for (const [k, r] of acc) {
  if (r.platform === 'youtube') { if (!isBizName(r.advertiser || '', '')) bad.set(k, 'yt: no shop word in channel name'); else if (CREATOR.test(r.advertiser || '')) bad.set(k, 'yt: creator name'); else if ((r.profile?.followers ?? 0) > 500000) bad.set(k, 'over 500K'); }
  else { const v = bizVerdict(r.advertiser || '', r.handle || '', r.bio || ''); if (v) bad.set(k, v); else if ((r.profile?.followers ?? 0) > 500000) bad.set(k, 'over 500K'); }
}
console.log(JSON.stringify({ accounts: acc.size, drop: bad.size, sample: [...bad].slice(0, 40).map(([k, w]) => k + ' ' + acc.get(k).advertiser + ' :: ' + w) }, null, 1));
if (process.argv.includes('--apply')) {
  const keep = rows.filter(r => !bad.has(r.advertiser_key)), gone = rows.filter(r => bad.has(r.advertiser_key)).map(r => ({ ...r, removed_why: bad.get(r.advertiser_key), removed_at: now() }));
  writeFileSync(OUT + '/account-videos.jsonl.tmp', keep.map(r => JSON.stringify(r)).join('\n') + '\n'); renameSync(OUT + '/account-videos.jsonl.tmp', OUT + '/account-videos.jsonl');
  append(OUT + '/removed.jsonl', gone); console.log('applied', keep.length, 'kept', gone.length, 'removed');
}
process.exit(0);
