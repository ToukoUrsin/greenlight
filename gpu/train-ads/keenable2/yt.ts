// YouTube Shorts lane: Keenable search (site youtube.com) finds shorts by small businesses ("Video by CHANNEL"), yt-dlp resolves
// the channel from one short (metadata only), then yt-dlp --flat-playlist CHANNEL/shorts reads every short's view count.
// Same label rule as hunt.ts; the shorts tab has no dates, so the 3 newest shorts are left unlabelled and out of the median.
import { Ledger, search as search0 } from '../../../hunter/lib/keenable.ts';
import { OUT, now, readJsonl, append, pool, normName, retry } from './common2.ts';
import { LANGS, isBizName, bizVerdict, CHAIN, NOTBIZ, segOf, labelRows } from './hunt.ts';
import { writeFileSync } from 'fs';
export const CREATOR = /(vlog|blogger|food ?review|reviews|travel|tour|street ?style|mukbang|asmr|influencer|creator|compilation|satisfying|factory|manufactur|wholesale|supplier|software|learning|tutorial|diy|lessons|course|recipes for you|cooking channel|home cook|news|podcast)/i;
const STOP = Date.parse(process.env.STOP || '2026-12-03T14:13:00Z');
const L = new Ledger(); const AV = OUT + '/account-videos.jsonl', SKIP = OUT + '/skipped-yt.jsonl', QF = OUT + '/queries-yt.jsonl';
const saveL = () => { const per: any = {}; let cost = 0; for (const e of L.entries) { const k = e.endpoint.replace('/v1/', ''); per[k] ||= { calls: 0, cost_usd: 0, errors: 0 }; per[k].calls++; per[k].cost_usd += e.cost_usd; if (!e.ok) per[k].errors++; cost += e.cost_usd; }
  writeFileSync(OUT + '/ledger-yt.json', JSON.stringify({ updated_at: now(), script: 'yt', calls: L.calls, cost_usd: Math.round(cost * 10000) / 10000, per_feature: per }, null, 1)); };
const search = (q: string) => retry(() => search0(L, q, { max_results: 50, site: 'youtube.com' }));
async function ytj(args: string[]): Promise<any> {
  const p = Bun.spawn(['timeout', '120', process.env.YTDLP || 'yt-dlp', '--no-warnings', '-J', ...args], { stdout: 'pipe', stderr: 'pipe' });
  const [o, e] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); await p.exited;
  let j: any = null; try { j = JSON.parse(o); } catch {} if (!j) throw new Error('yt-dlp: ' + e.slice(-200)); return j;
}
const seenCh = new Set<string>(readJsonl(AV).filter(r => r.platform === 'youtube').map(r => r.channel_name).filter(Boolean));
for (const s of readJsonl(SKIP)) seenCh.add(s.channel_name); for (const s of readJsonl(OUT + '/done.jsonl')) if (s.channel_name) seenCh.add(s.channel_name);
const seenId = new Set<string>();
const stats: any = { queries: 0, cands: 0, ok: 0, videos: 0, labelled: 0, skipped: {} };
const skip = (c: any, why: string, x: any = {}) => { stats.skipped[why] = (stats.skipped[why] || 0) + 1; append(SKIP, [{ channel_name: c.channel_name, short: c.short, why, ...x, at: now() }]); };
const queue: any[] = [];
async function discover() {
  const qs: any[] = [];
  for (const [lang, l] of Object.entries(LANGS)) for (const [seg, w] of l.segs) { for (const [c, cc] of l.cities.slice(0, process.env.YT_ALL ? 99 : lang === 'en' ? 8 : 3)) qs.push({ q: w + ' ' + c + ' shorts', seg, cc, lang }); qs.push({ q: w + ' small business shorts', seg, cc: null, lang }); qs.push({ q: w + ' #shorts', seg, cc: null, lang }); }
  for (let i = qs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [qs[i], qs[j]] = [qs[j], qs[i]]; }
  const doneQ = new Set(readJsonl(QF).map(r => r.q));
  await pool(qs.filter(x => !doneQ.has(x.q)), 3, async (x) => {
    if (Date.now() > STOP) return; const r: any = await search(x.q).catch(() => null); stats.queries++; let added = 0;
    for (const res of r?.results || []) { const m = String(res.url).match(/youtube\.com\/shorts\/([\w-]{11})/); if (!m) continue;
      const vm = String(res.snippet || '').match(/Video by (.+?) · /); if (!vm) continue; const ch = vm[1].trim(); const k = normName(ch);
      if (!k || seenCh.has(k)) continue; if (!isBizName(ch, '') || CHAIN.test(k) || NOTBIZ.test(ch)) continue;
      seenCh.add(k); added++; stats.cands++; queue.push({ channel_name: k, name: ch, short: m[1], segment: segOf(ch, x.seg), country: x.cc, lang: x.lang, discovered_by: x.q }); }
    append(QF, [{ q: x.q, n: r?.results?.length ?? null, added, at: now() }]);
  });
}
async function channel(c: any) {
  // the watch page is bot-checked on this box, so find the channel through a flat YouTube search for its exact name
  const s = await ytj(['--flat-playlist', 'ytsearch15:' + c.name]).catch(() => null);
  const hit = (s?.entries || []).find((e: any) => e && normName(e.channel || '') === c.channel_name && e.channel_url);
  if (!hit) return skip(c, 'channel not found');
  const pl = await ytj(['--flat-playlist', '--playlist-end', '200', hit.channel_url + '/shorts']).catch(() => null);
  if (!pl) return skip(c, 'shorts tab unreadable');
  const v: any = { channel: hit.channel, channel_url: hit.channel_url, uploader_id: hit.uploader_id, channel_id: hit.channel_id, channel_follower_count: pl.channel_follower_count ?? null };
  if ((v.channel_follower_count || 0) > 500000) return skip(c, 'over 500K subscribers', { subs: v.channel_follower_count });
  const desc = String(pl.description || '');
  const verdict = bizVerdict(v.channel, String(v.uploader_id || '').replace('@', ''), desc.slice(0, 500));
  if (verdict) return skip(c, verdict, { desc: desc.slice(0, 160) });
  if (CREATOR.test(v.channel + ' ' + desc)) return skip(c, 'creator / supplier channel', { desc: desc.slice(0, 160) });
  if (v.channel_follower_count == null) return skip(c, 'subscriber count unknown');
  const ents = (pl?.entries || []).filter((e: any) => e && e.view_count != null);
  if (ents.length < 11) return skip(c, 'under 11 shorts', { n: ents.length });
  const handle = String(v.uploader_id || v.channel_id).replace(/^@/, '');
  const vids = ents.map((e: any) => ({ url: 'https://www.youtube.com/shorts/' + e.id, platform: 'youtube', name: v.channel, date: null, duration: null, views: e.view_count, likes: null, comments: null, shares: null, saves: null,
    counter_line: e.view_count + ' views', caption: String(e.title || '').replace(/\s+/g, ' ').slice(0, 300) }));
  const base = { advertiser_key: 'yt:' + handle.toLowerCase(), advertiser: v.channel, segment: c.segment, country: c.country, country_basis: c.country ? 'search city' : null, handle, channel_url: v.channel_url, channel_name: c.channel_name };
  const newest = vids.slice(0, 3).map((x: any) => ({ ...base, ...x, age_days: null, account_videos_read: vids.length, account_median_views: null, label: null, label_basis: null, note: 'newest 3 shorts: date unknown, left out of median and labels', fetched_at: now() }));
  const rows = labelRows(vids.slice(3), base).map((r: any) => ({ ...r, account_videos_read: vids.length }));
  const all = [...newest, ...rows].map((r: any) => ({ ...r, profile: { followers: v.channel_follower_count ?? null, likes: null, videos: pl?.playlist_count ?? ents.length }, lang: c.lang, discovered_by: c.discovered_by, source: 'keenable-search + yt-dlp flat-playlist (youtube shorts)' }));
  append(AV, all); stats.ok++; stats.videos += all.length; stats.labelled += all.filter((r: any) => r.label).length;
}
let dd = false; const N = Number(process.env.YT_N || 6);
const tick = setInterval(() => { saveL(); console.error(now(), 'yt', JSON.stringify({ ...stats, queue: queue.length, calls: L.calls, usd: L.cost })); }, 60000);
discover().then(() => { dd = true; });
await Promise.all(Array.from({ length: N }, async () => { while (Date.now() < STOP) { const c = queue.shift(); if (!c) { if (dd) return; await Bun.sleep(1000); continue; } try { await channel(c); } catch (e) { skip(c, 'error', { error: String(e).slice(0, 200) }); } } }));
clearInterval(tick); saveL(); console.error('END yt', JSON.stringify({ ...stats, calls: L.calls, usd: L.cost })); process.exit(0);
