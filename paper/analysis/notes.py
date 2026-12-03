"""Writes NOTES.md (plain-language findings for the paper writer) from results.json. nice -n 19 python3 -P notes.py"""
import json, os
HERE = os.path.dirname(os.path.abspath(__file__))
R = json.load(open(os.path.join(HERE, 'results.json')))
D = R['describe']; AD = R['ad_level']; SH = R['shot_level']; PR = R['prediction']; TT = R['tiktok']

def W(fam, k, unit='pp'):
    e = fam.get(k)
    if not e or not e.get('within'): return '(too few brands for a within-brand estimate)'
    w = e['within']; d = w['dP_per_unit']
    return (f"{d['est']*100:+.1f} pp [95% CI {d['lo']*100:+.1f}, {d['hi']*100:+.1f}], q = {d['q']:.3f} "
            f"({w['n_brands']} paired brands, {w['n_brands_x_varies']} where the feature varies, {w['n_rows']:,} ads)")
def Ws(fam, k):
    e = fam.get(k)
    if not e or not e.get('within'): return 'n/a'
    d = e['within']['dP_per_unit']; return f"{d['est']*100:+.1f} pp [{d['lo']*100:+.1f}, {d['hi']*100:+.1f}], q = {d['q']:.2f}"
def Pp(fam, k, pct=True):
    p = fam[k]['pooled']; d = p['diff']; m = 100 if pct else 1; u = ' pp' if pct else ''
    return (f"performers {p['mean_perf']*m:.1f}{'%' if pct else ''} vs non-performers {p['mean_non']*m:.1f}{'%' if pct else ''} "
            f"(difference {d['est']*m:+.1f}{u} [{d['lo']*m:+.1f}, {d['hi']*m:+.1f}], {'q' if 'q' in d else 'p'} = {d.get('q', d['p']):.3f}, n = {p['n_rows']:,})")
def Pp3(fam, k):
    p = fam[k]['pooled']; d = p['diff']
    return f"performers {p['mean_perf']:.3f} vs non-performers {p['mean_non']:.3f} (difference {d['est']:+.3f} [{d['lo']:+.3f}, {d['hi']:+.3f}], q = {d['q']:.3f}, n = {p['n_rows']:,})"
def A(x): return f"{x['auc']:.3f} [{x['lo']:.3f}, {x['hi']:.3f}] (n = {x['n']:,}, {x['n_brands']} brands)"
def PW(x): return f"{x['acc']:.3f} [{x['lo']:.3f}, {x['hi']:.3f}] ({x['n_brands']} brands)" if x else 'n/a'
MO = R['ad_level_brand_x_start_month']; a = AD['all_labelled']; st = AD['stopped_only']; vo = AD['video_format_only']; ni = AD['niche']; sc = SH['all_clips']
M = PR['models']; mk = lambda s: next(v for k, v in M.items() if k.startswith(s))
eff = sorted([(k, e['within']['dP_per_unit']) for k, e in a.items() if e.get('within') and e['within']['dP_per_unit']['verdict'] == 'effect'], key=lambda t: t[1]['q'])
noeff = sorted([k for k, e in a.items() if e.get('within') and e['within']['dP_per_unit']['verdict'] != 'effect'])
sc_eff = [k for k, e in sc.items() if e.get('within') and e['within']['dP_per_unit']['verdict'] == 'effect']
tt_eff = [(k, v) for k, v in TT['features'].items() if v['verdict'] == 'effect']
L = []
p = L.append
p('# Greenlight ad-performance analysis: findings for the paper writer')
p('')
p(f"Generated {R['generated_utc']} by paper/analysis/run_all.py from RUNS/learn/ads-round2 (read only). Every number: estimate [95% CI], q (Benjamini-Hochberg), n. "
  'All intervals are brand-cluster bootstrap (brands resampled, 2,000 reps), so ads and clips of one brand move together. Machine-readable: results.json.')
p('')
p('**Label (fixed in advance by gpu/train-ads/label.py):** performer = shown 30+ days (running or stopped); non-performer = stopped within 7 days; 8-29 days, '
  'or under 30 days and still running = unlabelled; pages over 1M likes dropped. **Main estimator:** brand fixed-effects linear probability model, i.e. the change in '
  'P(performer) when the feature is present (binary) or 1 SD higher (continuous), estimated only from brands that have both labels ("paired brands"). '
  'This compares ads of the same brand (same product, audience, budget, account skill) with each other.')
p('')
p('## Data')
p(f"- {D['ads_total']:,} Meta Ad Library ads from {D['brands_total']} brands (round 2; all {D['ads_round1']:,} round-1 ads are inside it with identical labels, so round 2 is the deduplicated union). "
  f"Labelled: {D['ads_labelled']:,} ({D['performer']:,} performers, {D['non_performer']:,} non-performers) from {D['brands_labelled']} brands; "
  f"{D['unlabelled']:,} unlabelled (8-29 days, too new, or a page over 1M likes: {D['dropped_over_1m_likes']}).")
p(f"- Paired brands (both labels): {D['paired_brands']}, holding {D['ads_in_paired_brands']:,} labelled ads. {D['brands_all_performer']} brands have only performers, {D['brands_all_non_performer']} only non-performers. Median labelled ads per brand {D['brand_ads_labelled_median']:.0f} (max {D['brand_ads_labelled_max']}).")
p(f"- Median days shown: performers {D['median_days']['performer']:.0f}, non-performers {D['median_days']['non_performer']:.0f}, all stopped ads {D['median_days']['stopped_ads']:.0f}. "
  f"{D['still_running_all']:,} ads still running (right-censored); {D['performer_still_running']:,} of the performers are still running. Of {D['stopped_ads']:,} stopped ads: "
  f"{D['stopped_within_7d']:,} stopped within 7 days, {D['stopped_8_29d']:,} at 8-29 days, {D['stopped_30d_plus']:,} after 30+ days.")
p(f"- Median start date: performers {D['start_date_median']['performer']}, non-performers {D['start_date_median']['non_performer']} (non-performers are newer ads; see caveats).")
p(f"- Formats among labelled ads: VIDEO {D['formats_labelled']['VIDEO']}, DCO {D['formats_labelled']['DCO']}. Search segments: {dict(D['segments'])}. Countries (search scope): {dict(D['countries'])}.")
p(f"- Clips (single shots, Meta): {D['clips_meta']:,} from {D['clips_ads']:,} ads, {D['clips_brands']} brands; {D['clips_by_label']}; usable for training {D['clips_usable']:,} {D['clips_usable_by_label']}; "
  f"in the food/drink niche (caption) {D['clips_niche']:,}; opening shots {D['clips_hook']:,}. TikTok: {TT['clips']} clips, {TT['videos']} videos, {TT['accounts']} accounts (separate label).")
p('')
p('## Findings, strongest first')
p('')
p(f"1. **How the ad is run beats what is in it.** Within the same brand, an ad in Meta's dynamic-creative format (DCO, which rotates several assets) is more likely to be a performer: "
  f"{W(a, 'format=DCO')}. Equivalently, more than one video in the ad: {W(a, 'multi_video')}. It holds among stopped ads only, which removes the still-running censoring: {Ws(st, 'format=DCO')}, "
  f"and in the food/drink-niche ads: {Ws(ni, 'format=DCO')}. Pooled: DCO share {Pp(a, 'format=DCO')}. Comparing only ads of one brand launched in the same calendar month (brand x start-month strata, which removes the newer-ads-are-non-performers drift) it shrinks to {Ws(MO, 'format=DCO')} ({MO['format=DCO']['within']['n_brands']} brands with a mixed-label month): still positive, no longer passing correction. This is not a creative property: DCO lets Meta rotate creatives inside one ad, so the ad lives longer by design. Treat it as a confound of the label, and the reason the creative analyses also report VIDEO-only results.")
p(f"2. **A price in the ad text goes with a shorter run, within brand:** {W(a, 'price' if False else 'body_price')}. Pooled there is no difference ({Pp(a, 'body_price')}). "
  f"Among stopped ads only: {Ws(st, 'body_price')}. In VIDEO-format ads only it shrinks and is no longer distinguishable from zero: {Ws(vo, 'body_price')}; within brand x start month there are too few brands where price varies to estimate it. "
  f"Discount/offer words point the same way but do not survive correction: {Ws(a, 'body_discount')} (stopped-only {Ws(st, 'body_discount')}). Plausible reading: price and offer ads are tied to a time-limited promotion and stopped by design, which the caption 'dated' screen only partly removes. Report as suggestive, not as a creative rule.")
others = [k for k, _ in eff if k not in ('format=DCO', 'multi_video', 'format=VIDEO', 'body_price')]
if others:
    p('- Other features passing q < 0.05 within brand: ' + '; '.join(f"{k}: {Ws(a, k)}" for k in others) + '.')
p(f"3. **Nothing in the picture separates performers from non-performers within a brand.** Of the opening-shot (hook) features, none passes correction. The largest point estimates: "
  f"product as the main content {W(a, 'hook:content=product')}; any text overlay {Ws(a, 'hook:overlay=any')}; craft score (per SD) {Ws(a, 'hook:craft')}; brightness (per SD) {Ws(a, 'hook:px_bright')}; "
  f"saturation (per SD) {Ws(a, 'hook:px_sat')}. Hook type person-to-camera {Ws(a, 'hook:hook=person-to-camera')}, hands-with-product {Ws(a, 'hook:hook=hands-with-product')}, "
  f"making-or-pouring {Ws(a, 'hook:hook=making-or-pouring')}, reveal {Ws(a, 'hook:hook=reveal')}, face visible {Ws(a, 'hook:face')}. The intervals are wide (roughly +/-10-25 pp for binary features): the data rule out large effects for the common hook types, not small ones.")
p(f"   At shot level (all {sc['craft']['pooled']['n_rows']:,} labelled clips, every shot of the ad), the same: features with q < 0.05: {', '.join(sc_eff) if sc_eff else 'none'}. "
  f"Motion proxy (per SD) {Ws(sc, 'px_motion')}; product content {Ws(sc, 'content=product')}; craft {Ws(sc, 'craft')}; saturation {Ws(sc, 'px_sat')}. "
  f"In the food/drink-niche clips only ({SH['niche_clips']['px_motion']['within']['n_rows']:,} clips in paired brands), the motion proxy is {Ws(SH['niche_clips'], 'px_motion')}" + (' and passes correction within that subset family' if SH['niche_clips']['px_motion']['within']['dP_per_unit']['verdict'] == 'effect' else '') + f"; across all clips it does not (above), and among non-hook clips it is {Ws(SH['non_hook_clips'], 'px_motion')}. More visible movement between frames is the one picture property with a consistent sign; it is a subset result found among many tests, so treat it as a hypothesis for the next round, not a finding.")
p(f"4. **Pacing and length: no within-brand effect.** Cuts per second (per SD) {W(a, 'cuts_per_sec')}; ad length (per SD) {Ws(a, 'ad_seconds')}; number of shots (per SD) {Ws(a, 'ad_shots')}. "
  f"Pooled, performer ads are shorter ({Pp(a, 'ad_seconds', pct=False)} seconds) and cut faster ({Pp3(a, 'cuts_per_sec')} cuts/s): these pooled gaps are between-brand differences and vanish inside a brand.")
p(f"5. **Prediction with brands held out.** Clip-level, GroupKFold(5) by brand, {PR['n_clips']:,} clips / {PR['n_brands']} brands, AUC [95% CI]: metadata only {A(mk('metadata (')['all_clips'])}; "
  f"metadata + ad structure {A(mk('metadata +')['all_clips'])}; caption features {A(mk('caption')['all_clips'])}; pixel features {A(mk('pixel')['all_clips'])}; all {A(mk('all')['all_clips'])}. "
  f"The lane's CLIP critic (theirs): 0.593 [90% CI 0.542, 0.638], 507 clips, 160 brands. Caption and pixel features land at the critic's level; metadata is far higher. "
  f"But most of the metadata AUC is brand and format, not creative: a model on brand-constant fields only (page likes, segment, search country) reaches {A(PR['ad_level_brand_constant_only']['all'])} at ad level, "
  f"and the metadata model on all {PR['ad_level_metadata_all_labelled_ads']['all']['n']:,} labelled ads reaches {A(PR['ad_level_metadata_all_labelled_ads']['all'])}.")
p(f"   **Within-brand pairwise accuracy** (does the model rank a brand's performer above its own non-performer; 0.5 = chance): metadata {PW(mk('metadata (')['within_brand_pairwise'])}; "
  f"metadata + structure {PW(mk('metadata +')['within_brand_pairwise'])}; captions {PW(mk('caption')['within_brand_pairwise'])}; pixels {PW(mk('pixel')['within_brand_pairwise'])}; all {PW(mk('all')['within_brand_pairwise'])}; "
  f"ad-level metadata on all labelled ads {PW(PR['ad_level_metadata_all_labelled_ads']['within_brand_pairwise'])}. Inside a brand, caption and pixel features are at chance; metadata keeps a modest edge, mostly the DCO/multi-video format.")
p(f"   On usable (training-grade) clips only, AUC: metadata {A(mk('metadata (')['usable_clips'])}, captions {A(mk('caption')['usable_clips'])}, pixels {A(mk('pixel')['usable_clips'])}, all {A(mk('all')['usable_clips'])}.")
p(f"6. **Brand-level differences are large (pooled only; they cannot be tested within brand).** Page likes (log10): {Pp(R['ad_level_brand_constant_pooled_only'] and {'x': {'pooled': R['ad_level_brand_constant_pooled_only']['page_likes_log10']}}, 'x', pct=False)}. "
  f"Café segment share {Pp({'x': {'pooled': R['ad_level_brand_constant_pooled_only']['segment=cafe']}}, 'x')}; coffee-roastery {Pp({'x': {'pooled': R['ad_level_brand_constant_pooled_only']['segment=coffee-roastery']}}, 'x')}. "
  'Bigger pages keep ads running longer. This is why the pooled comparisons mislead and the within-brand estimate is the headline.')
p(f"7. **TikTok (separate label: views, or likes for some accounts, vs the account's own median/average; rule in gpu/train-ads/tiktok_fetch.py: well above the account's median = performer, well below = non-performer; observed ratios: performers "
  f"{TT['ratio_by_label']['performer']['min']:.1f}-{TT['ratio_by_label']['performer']['max']:.0f}x (median {TT['ratio_by_label']['performer']['median']:.1f}x), non-performers {TT['ratio_by_label']['non_performer']['min']:.2f}-{TT['ratio_by_label']['non_performer']['max']:.1f}x (median {TT['ratio_by_label']['non_performer']['median']:.2f}x); {TT['videos']} videos, {TT['accounts']} accounts).** "
  'Spearman rho of each feature with log(ratio), account-bootstrap 95% CI: ' + ('; '.join(f"{k}: rho {v['rho']:+.2f} [{v['lo']:+.2f}, {v['hi']:+.2f}], q = {v['q']:.3f}, n = {v['n']}" for k, v in tt_eff) if tt_eff else 'no feature passes q < 0.05') +
  '. Everything else: no detectable association. Small sample; video length on TikTok is also a property of the account format, and the ratio is not adjusted for posting age.')
p(f"8. **Sound was not measured.** The Ad Library records carry no audio field, and the cut clips are video-only (ffprobe on {len(R['sound']['ffprobe_round1_clips'])} round-1 clips: {R['sound']['clips_with_audio_stream']} with an audio stream). Music, voice-over and sound design are outside this study.")
p('')
mo_eff = [k for k, e in MO.items() if e.get('within') and e['within']['dP_per_unit']['verdict'] == 'effect']
p(f"9. **Strictest comparison (same brand, same launch month):** features passing correction: {', '.join(mo_eff) if mo_eff else 'none'}. At this level of control the data show no creative or format property that reliably separates performers from non-performers.")
p('## No detectable within-brand effect (all ads; q >= 0.05 or CI includes 0)')
p(', '.join(noeff) + '.')
p('')
p('## Caveats (say these in the paper)')
p(f"- **Right censoring:** {D['performer_still_running']:,} performers are still running, so 'performer' partly means 'started early enough and not yet stopped'. Non-performers start later (median {D['start_date_median']['non_performer']} vs {D['start_date_median']['performer']}). Brand fixed effects do not remove within-brand drift in creative style over time. The stopped-only sensitivity (both sides stopped) gives the same headline; the brand x start-month sensitivity weakens it (finding 9).")
p('- **Stopping is not failure:** an ad can end in 7 days because a budget ran out, stock sold out, an A/B test ended or a promotion was time-limited. The label is the advertiser\'s spending decision, not sales. This biases every effect toward zero and makes offer/price ads look worse.')
p('- **DCO / catalogue formats** live longer by construction; their effect is a format effect, not a creative one.')
p('- **Non-independence:** several clips per ad and several ads per brand (and reused creatives across ads). All intervals resample brands, which covers both levels. collation_count enters the tier rule and is reported descriptively only (pooled mean, ' 
  f"performers {R['ad_level_brand_constant_pooled_only']['collation_count_DESCRIPTIVE_ONLY_leaks_into_tier']['mean_perf']:.2f} vs {R['ad_level_brand_constant_pooled_only']['collation_count_DESCRIPTIVE_ONLY_leaks_into_tier']['mean_non']:.2f}, capped at 50), never as a predictor.")
p('- **Power:** opening-shot features exist only for ads whose video was cut (about a quarter of labelled ads); within-brand they rest on 126 paired brands and often 20-60 brands where the feature varies. Nulls here are "no effect larger than roughly 10-25 pp", not "no effect".')
p('- **Captions** are Claude vision captions made blind to the label; hook type and craft are one model\'s reading of 4 frames. Pixel features use 4 frames at <=160 px (continuous features winsorised at the 1st/99th percentile before the within-brand models); the motion proxy is the mean absolute difference between those frames, not optical flow.')
p('- **Multiple testing:** BH within each family (ad-level all ads; each sensitivity subset; shot level; TikTok). The forest plot shows the all-ads family.')
p('- Sample is ads that a keyword search for bakery/cafe/coffee-roastery terms found; ~2/3 of clips were screened out of the training niche (not a small food business, face-led, heavy text). Results describe this sample, not all small-brand advertising.')
p('')
p('## Files')
p('- Figures: paper/figs/forest_within.pdf (pitch figure, selected ad-level features), forest_within_full.pdf (every ad-level feature), forest_within_shots.pdf (shot level), days_running.pdf, hook_types.pdf, auc.pdf.')
p('- Tables: paper/tables/data_summary.tex, within_brand.tex, prediction.tex.')
p('- Code: paper/analysis/run_all.py (pixel.py -> analyze.py -> figs.py -> tables.py -> notes.py); python3 -P (user site-packages needed for sklearn/scipy), nice 19, single process.')
open(os.path.join(HERE, 'NOTES.md'), 'w').write('\n'.join(L) + '\n')
print('notes ok')
