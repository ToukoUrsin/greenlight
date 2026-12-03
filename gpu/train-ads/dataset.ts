// Build the training sets of a round from clips.jsonl (cut.py) + captions.jsonl (caption.ts).
//   bun gpu/train-ads/dataset.ts --round ads-round1 [--max 160] [--per-brand 4] [--clips-root /workspace/data/ads-round1/clips]
// Writes into RUNS/learn/<round>/:
//   signal.jsonl      one row per clip: source, label, why, evidence. The one file every learner can read (see DESIGN.md):
//                     the bandit in learn/ can count performer / non-performer per segment and hook type from it, and our own
//                     ads join it as rows with source "greenlight-events" (paid or watched through = performer, opened and not).
//   train/dataset_p.json   performers                       -> LoRA P
//   train/dataset_n.json   non-performers                   -> LoRA N (only ever used as the thing to subtract)
//   train/dataset_c.json   both, each caption opening with its outcome ("High-performing ad shot." / "Low-performing ad shot.")
//   train/dataset_r.json   control: as many clips as P, drawn from both labels at random, plain captions
//   heldout.jsonl     clips of brands kept out of every training set (10% of brands), for the critic and for checks
//   counts.json, brands.json (brand, site, ads found, labels: also leads for the hunter lane)
import { mkdirSync, writeFileSync } from 'node:fs';
import { RUNS, arg, readJsonl, writeJson } from '../../learn/lib.ts';

const round = arg('round', 'ads-round1')!, DIR = `${RUNS}/learn/${round}`;
const MAX = Number(arg('max', '160')), PER_BRAND = Number(arg('per-brand', '4')), ROOT = arg('clips-root', '/workspace/data/ads-round1/clips')!;
export const TAG = { performer: 'High-performing ad shot. ', non_performer: 'Low-performing ad shot. ' } as const;
const rnd = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

const caps = new Map(readJsonl<any>(`${DIR}/captions.jsonl`).map((c) => [c.clip_id, c]));
const clips = readJsonl<any>(`${DIR}/clips.jsonl`).map((c) => ({ ...c, cap: caps.get(c.clip_id) })).filter((c) => c.cap?.caption);
const reason = (c: any): string | null => {
  const k = c.cap;
  if (!k.niche) return 'not a small business in our niche';
  if (k.content === 'graphic' || k.content === 'screen') return 'graphic or screen recording';
  if (k.text_overlay === 'heavy') return 'heavy burned-in text';
  if (k.face) return 'a face is the main subject';
  if (c.label === 'non_performer' && k.dated) return 'dated offer or event: stopped by design';
  return null;
};
const signal0 = clips.map((c) => {
  const drop = reason(c), held = hash('brand:' + c.page_id) < 0.1;
  return { id: c.clip_id, clip: `${ROOT}/${c.clip_id}.mp4`, source: c.source, source_url: c.source_url, ad_id: c.ad_id, brand: c.brand, brand_id: c.page_id, link_url: c.link_url, country: c.country,
    segment: c.cap.segment, hook_type: c.cap.hook_type, camera: c.cap.camera, is_hook: c.is_hook, label: c.label, tier: c.tier, why: c.why, signal: c.signal, paired_brand: c.paired_brand,
    caption: c.cap.caption, text_overlay: c.cap.text_overlay, craft: c.cap.craft, num_frames: c.num_frames, usable: !drop, dropped_because: drop, heldout: held };
});
// a paired brand has a usable performer and a usable non-performer: the contrast inside one brand
const labelsOf = new Map<string, Set<string>>();
for (const s of signal0) if (s.usable) labelsOf.set(s.brand_id, (labelsOf.get(s.brand_id) ?? new Set()).add(s.label));
const signal = signal0.map((s) => ({ ...s, paired_brand: labelsOf.get(s.brand_id)?.size === 2 }));
mkdirSync(`${DIR}/train`, { recursive: true });
writeFileSync(`${DIR}/signal.jsonl`, signal.map((s) => JSON.stringify(s)).join('\n') + '\n');

// How clear a case is, 0 to 1, inside its own source and label (sources measure different things, so they are never compared with
// each other): Ad Library by days shown, TikTok by views against the account's own median. Longest-running and furthest-above are the
// clearest performers; fastest-stopped and furthest-below the clearest non-performers.
const strength = (s: any) => Number(s.signal?.days_running ?? s.signal?.ratio ?? 0);
const clear = new Map<string, number>();
for (const src of new Set(signal.map((s) => s.source))) for (const label of ['performer', 'non_performer']) {
  const xs = signal.filter((s) => s.usable && s.source === src && s.label === label).sort((a, b) => strength(a) - strength(b));
  xs.forEach((s, i) => clear.set(s.id, label === 'performer' ? (i + 1) / xs.length : 1 - i / xs.length));
}
const pickSet = (label: string) => {
  const per = new Map<string, number>();
  return signal.filter((s) => s.usable && !s.heldout && s.label === label)
    // paired brands first (the contrast inside one brand), then the clearest cases; the opening shot before later shots
    .sort((a, b) => Number(b.paired_brand) - Number(a.paired_brand) || clear.get(b.id)! - clear.get(a.id)! || Number(b.is_hook) - Number(a.is_hook))
    .filter((s) => { const n = per.get(s.brand_id) ?? 0; if (n >= PER_BRAND) return false; per.set(s.brand_id, n + 1); return true; })
    .slice(0, MAX);
};
// P and N get the same number of clips, so the difference P - a x N compares like with like
const P0 = pickSet('performer'), N0 = pickSet('non_performer');
const SIZE = Math.min(P0.length, N0.length, MAX), P = P0.slice(0, SIZE), N = N0.slice(0, SIZE);
const row = (s: any, prefix = '') => ({ caption: prefix + s.caption, video: s.clip });
const r = rnd(42), shuffled = [...P, ...N].map((s) => [r(), s] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
const sets: Record<string, any[]> = {
  p: P.map((s) => row(s)), n: N.map((s) => row(s)),
  c: [...P, ...N].map((s) => row(s, TAG[s.label as 'performer' | 'non_performer'])),
  r: shuffled.slice(0, P.length).map((s) => row(s)),
};
for (const [k, v] of Object.entries(sets)) writeJson(`${DIR}/train/dataset_${k}.json`, v);
writeJson(`${DIR}/train/sets.json`, { p: P.map((s) => s.id), n: N.map((s) => s.id), r: shuffled.slice(0, P.length).map((s) => ({ id: s.id, label: s.label })) });
writeFileSync(`${DIR}/heldout.jsonl`, signal.filter((s) => s.heldout && s.usable && s.label).map((s) => JSON.stringify(s)).join('\n') + '\n');

const count = (xs: any[], f: (x: any) => string) => xs.reduce((a, x) => { const k = f(x); a[k] = (a[k] ?? 0) + 1; return a; }, {} as Record<string, number>);
const brands = new Map<string, any>();
for (const s of signal) { const b = brands.get(s.brand_id) ?? { brand: s.brand, brand_id: s.brand_id, site: s.link_url, source: s.source, ads_library: s.source === 'tiktok-account' ? s.link_url : `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=ALL&view_all_page_id=${s.brand_id}&media_type=video`, segment: s.segment, country: s.country, niche: false, performer_ads: new Set(), non_performer_ads: new Set(), longest_run_days: 0 }; b.niche ||= s.dropped_because !== 'not a small business in our niche'; (s.label === 'performer' ? b.performer_ads : b.non_performer_ads).add(s.ad_id); b.longest_run_days = Math.max(b.longest_run_days, s.signal?.days_running ?? 0); brands.set(s.brand_id, b); }
const blist = [...brands.values()].map((b) => ({ ...b, performer_ads: b.performer_ads.size, non_performer_ads: b.non_performer_ads.size })).sort((a, b) => b.longest_run_days - a.longest_run_days);
writeJson(`${DIR}/brands.json`, blist);
const usable = signal.filter((s) => s.usable);
const med = (xs: any[]) => { const d = xs.filter((s) => s.source === 'meta-ad-library').map((s) => s.signal.days_running).sort((a, b) => a - b); return d[d.length >> 1] ?? null; };   // Ad Library rows only
const counts = {
  round, built_at: new Date().toISOString(), clips_captioned: signal.length, usable: usable.length, dropped: count(signal.filter((s) => !s.usable), (s) => s.dropped_because),
  by_label: count(usable, (s) => s.label), by_source: count(usable, (s) => `${s.source} ${s.label}`), brands: new Set(usable.map((s) => s.brand_id)).size, paired_brands: new Set(usable.filter((s) => s.paired_brand).map((s) => s.brand_id)).size,
  available: { p: P0.length, n: N0.length }, train: { p: P.length, n: N.length, c: sets.c.length, r: sets.r.length, brands_p: new Set(P.map((s) => s.brand_id)).size, brands_n: new Set(N.map((s) => s.brand_id)).size },
  heldout: count(signal.filter((s) => s.heldout && s.usable), (s) => s.label),
  hooks: { performer: count(usable.filter((s) => s.label === 'performer'), (s) => s.hook_type), non_performer: count(usable.filter((s) => s.label === 'non_performer'), (s) => s.hook_type) },
  segments: { performer: count(usable.filter((s) => s.label === 'performer'), (s) => s.segment), non_performer: count(usable.filter((s) => s.label === 'non_performer'), (s) => s.segment) },
  days_running_median: { p: med(P), n: med(N) }, train_by_source: { p: count(P, (s) => s.source), n: count(N, (s) => s.source) },
};
writeJson(`${DIR}/counts.json`, counts);
console.log(JSON.stringify(counts, null, 1));
