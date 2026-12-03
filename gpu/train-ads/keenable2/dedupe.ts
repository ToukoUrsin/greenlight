// drop repeated video rows (same url) from account-videos.jsonl, keeping the first; run with writers stopped
import { readFileSync, writeFileSync, renameSync } from 'fs';
import { OUT } from './common2.ts';
const f = OUT + '/account-videos.jsonl'; const lines = readFileSync(f, 'utf8').split('\n'); const seen = new Set<string>(); const out: string[] = []; let dup = 0;
for (const l of lines) { if (!l) continue; const m = l.match(/"url":"([^"]+)"/); const k = m ? m[1] : l; if (seen.has(k)) { dup++; continue; } seen.add(k); out.push(l); }
writeFileSync(f + '.tmp', out.join('\n') + '\n'); renameSync(f + '.tmp', f); console.log(JSON.stringify({ kept: out.length, dropped_duplicates: dup }));
