// README for round 3 from the files as they are now
import { OUT, readJsonl, now } from './common2.ts';
import { writeFileSync, readFileSync, existsSync } from 'fs';
export function report() {
  const rows = readJsonl(OUT + '/account-videos.jsonl'); const skipped = readJsonl(OUT + '/skipped.jsonl'); const q = readJsonl(OUT + '/queries.jsonl'); const cand = readJsonl(OUT + '/candidates.jsonl');
  // all ledgers: box hunt (cumulative), box yt runs, arctic-ads4 hunt (cumulative) and yt runs, + ~$0.80 of yt smoke tests
  const LF = ['ledger.json', 'ledger-yt-run1.json', 'ledger-yt-run2.json', 'ledger-yt.json', 'ledger-remote-hunt.json', 'ledger-remote-yt.json', 'ledger-remote-yt-run1.json'];
  const led: any = { calls: 0, cost_usd: 0.8, per_feature: {} as any, files: [] as string[] };
  for (const f of LF) { if (!existsSync(OUT + '/' + f)) continue; const j = JSON.parse(readFileSync(OUT + '/' + f, 'utf8')); led.calls += j.calls || 0; led.cost_usd += j.cost_usd || 0; led.files.push(f);
    for (const [k, v] of Object.entries<any>(j.per_feature || {})) { const x = led.per_feature[k] ||= { calls: 0, cost_usd: 0, errors: 0 }; x.calls += v.calls; x.cost_usd = Math.round((x.cost_usd + v.cost_usd) * 1000) / 1000; x.errors += v.errors; } }
  led.cost_usd = Math.round(led.cost_usd * 100) / 100;
  const acc = new Map<string, any>();
  for (const r of rows) { const k = r.advertiser_key; const a = acc.get(k) || { seg: r.segment, cc: r.country || '?', pl: r.platform || 'tiktok', n: 0, p: 0, np: 0 }; a.n++; if (r.label === 'performer') a.p++; if (r.label === 'non_performer') a.np++; acc.set(k, a); }
  const tab = (key: (a: any) => string) => { const t: Record<string, any> = {}; for (const a of acc.values()) { const k = key(a); const x = t[k] ||= { accounts: 0, both: 0, videos: 0, performer: 0, non_performer: 0 }; x.accounts++; if (a.p && a.np) x.both++; x.videos += a.n; x.performer += a.p; x.non_performer += a.np; } return Object.entries(t).sort((p, q) => q[1].accounts - p[1].accounts).map(([k, x]) => '| ' + k + ' | ' + x.accounts + ' | ' + x.both + ' | ' + x.videos + ' | ' + x.performer + ' | ' + x.non_performer + ' |').join('\n'); };
  const H = '| | accounts | with both labels | videos read | performer | non_performer |\n|---|---|---|---|---|---|\n';
  const all = [...acc.values()]; const lab = rows.filter(r => r.label).length;
  const why: Record<string, number> = {}; for (const s of skipped) why[s.why] = (why[s.why] || 0) + 1;
  const md = `# Keenable volume hunt, round 3 (updated ${now()})

Small businesses' own short-video accounts, every video with its counters, each labelled against the same account's median views.
Label rule = ../../ads-round1/keenable videos.ts: videos older than 14 days only; performer if views >= max(3 x account median, 10,000), non_performer if views <= median / 3, else null. Median needs at least 8 older videos (round 1 allowed 5; no profile-likes fallback here because every video's views are read). The label is the real view count, never a model's opinion.

- account-videos.jsonl: one row per video (same fields as round 1 plus platform, account_old_videos, bio, lang, discovered_by, source). TikTok url = https://www.tiktok.com/@handle/video/ID; YouTube url = https://www.youtube.com/shorts/ID (advertiser_key yt:..., business_key links to the TikTok account when found from it). country = city of the search that found it (country_basis "search city"), a guess.
- How: Keenable search (site tiktok.com, 50 results) over ${q.length} queries (segment words x cities in en, fi, sv, de, nl, fr, es, it, pt, pl); profile pages and "Video by NAME (@handle)" pages with shop words in name/handle or bio with an address/order link became candidates; Keenable fetch of the profile when search had no counters; filters: <= 500K followers, >= 8 videos, chains/guides/reviewers/creators dropped by name rules; then yt-dlp --flat-playlist (metadata only, up to 200 newest videos) read views, likes, comments, shares, saves, date, duration, caption. Accounts already in round 1 skipped.
- candidates.jsonl (${cand.length}), skipped.jsonl (why each candidate was dropped), queries.jsonl, ledger.json. Code: gpu/train-ads/keenable2/ (hunt.ts, report.ts, common2.ts).

## Totals
- accounts: ${all.length}; with both a performer and a non-performer: ${all.filter(a => a.p && a.np).length}; with any label: ${all.filter(a => a.p || a.np).length}
- videos read: ${rows.length}; labelled: ${lab} (performer ${rows.filter(r => r.label === 'performer').length}, non_performer ${rows.filter(r => r.label === 'non_performer').length})
- Keenable: ${led.calls ?? '?'} calls, $${led.cost_usd ?? '?'} (${JSON.stringify(led.per_feature || {})})

## By platform
${H}${tab(a => a.pl)}

## By segment
${H}${tab(a => a.seg)}

## By country (search city)
${H}${tab(a => a.cc)}

## Dropped candidates
${Object.entries(why).sort((p, q) => q[1] - p[1]).map(([k, v]) => '- ' + k + ': ' + v).join('\n')}
`;
  writeFileSync(OUT + '/README.md', md + (existsSync(OUT + '/NOTES.md') ? '\n' + readFileSync(OUT + '/NOTES.md', 'utf8') : ''));
  return { accounts: all.length, both: all.filter(a => a.p && a.np).length, videos: rows.length, labelled: lab };
}
if (import.meta.main) console.log(JSON.stringify(report()));
