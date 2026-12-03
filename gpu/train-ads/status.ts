// Writes status/ads-train.md from the files of the round, so the numbers in it are never typed by hand.
//   bun gpu/train-ads/status.ts [--round ads-round1]
// Free text (what runs now, results, what to load) comes from RUNS/learn/<round>/status_state.json:
//   {needs: [], works: [], running: [], results: [], serve: []}
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { RUNS, arg, readJsonl, writeJson } from '../../learn/lib.ts';

const round = arg('round', 'ads-round1')!, D = `${RUNS}/learn/${round}`;
const J = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const S: Record<string, string[]> = { needs: [], works: [], running: [], results: [], serve: [], learn: [], ...(existsSync(`${D}/status_state.json`) ? J(`${D}/status_state.json`) : {}) };
const c = J(`${D}/counts.json`), brands: any[] = J(`${D}/brands.json`), sig = readJsonl<any>(`${D}/signal.jsonl`), ads = readJsonl<any>(`${D}/meta/ads.jsonl`);
const lab = (l: string | null) => ads.filter((a) => a.label === l).length;
const useP = new Map<string, number>(), useN = new Map<string, number>();
for (const s of sig) if (s.usable) { const m = s.label === 'performer' ? useP : useN; m.set(s.brand_id, (m.get(s.brand_id) ?? 0) + 1); }
// the brand's own site: the display domain the ads link to, most common first (trackers and app stores skipped)
const dom = new Map<string, Map<string, number>>(), allP = new Map<string, number>(), allN = new Map<string, number>();
for (const a of ads) {
  if (a.label === 'performer') allP.set(a.page_id, (allP.get(a.page_id) ?? 0) + 1); else if (a.label === 'non_performer') allN.set(a.page_id, (allN.get(a.page_id) ?? 0) + 1);
  const d = String(a.caption || (String(a.link_url || '').match(/^https?:\/\/([^\/?#]+)/) || [])[1] || '').toLowerCase().replace(/^www\./, '');
  if (!d || /doubleclick|bit\.ly|fb\.me|facebook\.com|play\.google|apps\.apple|linktr\.ee/.test(d)) continue;
  const m = dom.get(a.page_id) ?? new Map(); m.set(d, (m.get(d) ?? 0) + 1); dom.set(a.page_id, m);
}
const siteOf = (id: string) => { const m = dom.get(id); return m ? [...m.entries()].sort((a, b) => b[1] - a[1])[0][0] : ''; };
for (const b of brands) { b.site_domain = siteOf(b.brand_id); b.performer_ads_all = allP.get(b.brand_id) ?? 0; b.non_performer_ads_all = allN.get(b.brand_id) ?? 0; b.usable_clips = { performer: useP.get(b.brand_id) ?? 0, non_performer: useN.get(b.brand_id) ?? 0 }; }
writeJson(`${D}/brands.json`, brands);
const niche = brands.filter((b) => b.niche);
const both = (b: any) => Number(b.usable_clips.performer > 0 && b.usable_clips.non_performer > 0);
const top = [...niche].sort((a, b) => both(b) - both(a) || (b.performer_ads_all + b.non_performer_ads_all) - (a.performer_ads_all + a.non_performer_ads_all)).slice(0, 30);
const n = (x: number) => x.toLocaleString('en'), list = (xs: string[], none = '') => xs.map((x) => '- ' + x).join('\n') || none;
const md = `# ads-train status (owns gpu/train-ads/, RUNS/learn/ads-round1/, RUNS/learn/ads-round2/)

Updated ${new Date().toISOString().slice(11, 16)} UTC. Thread "ads fine-tune" (Touko 13:05 EET: "start a new thread with the fine tuning idea of taking ads that perform and ones that don't"). Design: gpu/train-ads/DESIGN.md.

## NEEDS DIRECTOR
${list(S.needs, '- nothing blocking.')}
- FYI machines: none. All five of the lane's Verda machines and their volumes were deleted between 13:41 and 14:12 UTC (list with times: RUNS/learn/ads-round1/machines.json). Weights, training clips and every evaluation clip are on the box (RUNS/learn/ads-round*/runs on /bulk2 behind a symlink; /bulk2/runs/arctichack/learn/ads-evalclips/).

## Works now
- Meta Ad Library reader (no login): ${n(ads.length)} video ads of ${n(new Set(ads.map((a) => a.page_id)).size)} brands (cafe, coffee, bakery, restaurant, shops, products; FI SE DK DE NL IE EE and more) with start, stop, still running, creative reuse. Labelled by a rule fixed beforehand (gpu/train-ads/label.py): ${n(lab('performer'))} performers (shown 30+ days), ${n(lab('non_performer'))} non-performers (stopped within 7 days), the rest in between and left out.
- ${n(c.clips_captioned)} single-shot clips cut and captioned by Claude vision (which never sees the label). After screening (not our niche, face-led, heavy text, graphics, dated offers) ${c.usable} usable: ${c.by_label.performer} performer, ${c.by_label.non_performer} non-performer, ${c.brands} brands, ${c.paired_brands} brands with both kinds. Median days shown: performers ${c.days_running_median.p}, non-performers ${c.days_running_median.n}.
- Training sets (RUNS/learn/${round}/train/): P ${c.train.p} clips, N ${c.train.n} clips (same size on purpose), C ${c.train.c} tagged, R ${c.train.r} random-label control; 10% of brands held out of all of them.
${list(S.works)}

## Running now
${list(S.running, '- nothing.')}

## Results
${list(S.results, '- none yet.')}

## For ltx-serve / wan-serve
${list(S.serve)}

## For hunter (brands that already run video ads = leads)
- Full list: RUNS/learn/${round}/brands.json, ${brands.length} brands with clips read so far, ${niche.length} of them small businesses in our niche: brand, site_domain, Ad Library link (every video ad of the brand), performer and non-performer ad counts, longest run in days.
- Keenable finds (child thread): RUNS/learn/ads-round1/keenable/advertisers.jsonl, businesses with published evidence of how a campaign did (label, quote, evidence_url, search_terms for the Ad Library); evidence.jsonl has the rows; account-videos.jsonl has TikTok videos per account with views against the account's own median.
- Best cases first (brands with both ads that ran long and ads stopped within a week; "usable" = clips that passed screening):

| brand | site | long-running ads | stopped ads | usable clips P / N | longest run, days | Ad Library |
|---|---|---|---|---|---|---|
${top.map((b) => `| ${String(b.brand).replace(/\|/g, ' ')} | ${b.site_domain} | ${b.performer_ads_all} | ${b.non_performer_ads_all} | ${b.usable_clips.performer} / ${b.usable_clips.non_performer} | ${Math.round(b.longest_run_days)} | [ads](${b.ads_library}) |`).join('\n')}

## For ltx-train / learn (the shared signal)
- RUNS/learn/${round}/signal.jsonl: one row per clip {source, brand, segment, hook_type, camera, label, why, signal, usable, heldout}. Our own ads join as rows with source "greenlight-events" (paid or watched through = performer; opened and not = non-performer) and go into the next round with no code change.
${list(S.learn ?? [])}
- Counts per segment and hook type by label: RUNS/learn/${round}/counts.json (hooks, segments): a prior for the bandit before any ad of ours has sold.

## Honest framing
The performance signal of round 1 is how long the advertiser kept paying for the ad (Meta Ad Library run time), not sales. No ad of ours has performance data yet. No language model scores or selects anything: the gate is a critic fitted on the same real outcomes (weak: AUC 0.59 to 0.60 on unseen brands), plus embedding fidelity and motion.
`;
writeFileSync(new URL('../../status/ads-train.md', import.meta.url).pathname, md);
console.log(md.length);
