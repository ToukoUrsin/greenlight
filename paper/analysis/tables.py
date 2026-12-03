"""booktabs LaTeX tables from results.json -> paper/tables/*.tex. nice -n 19 python3 -P tables.py"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
TAB = os.path.join(os.path.dirname(HERE), 'tables'); os.makedirs(TAB, exist_ok=True)
R = json.load(open(os.path.join(HERE, 'results.json'))); D = R['describe']
import importlib.util
spec = importlib.util.spec_from_file_location('figs_names', os.path.join(HERE, 'figs.py'))
def esc(s): return s.replace('&', '\\&').replace('%', '\\%').replace('_', '\\_').replace('#', '\\#').replace('"', "''")
# reuse display names from figs.py without running it
src = open(os.path.join(HERE, 'figs.py')).read()
ns = {}; exec(src[src.index('NAMES = {'):src.index('def rows(')], ns); nice = ns['nice']

def f(x): return f'{x:,}'
T = [r'\begin{table}[t]', r'\centering', r'\caption{Data. Meta Ad Library video ads of small food and drink brands found by keyword search (bakery, caf\'e, coffee roastery), labelled by run time (performer: shown 30+ days; non-performer: stopped within 7 days).}', r'\label{tab:data}', r'\small', r'\begin{tabular}{lr}', r'\toprule']
rows = [('Ads read', f(D['ads_total'])), ('Brands (pages)', f(D['brands_total'])), ('Labelled ads', f(D['ads_labelled'])), ('\\quad performers', f(D['performer'])),
        ('\\quad non-performers', f(D['non_performer'])), ('Unlabelled (8--29 d, too new, or $>$1M likes)', f(D['unlabelled'])), ('Brands with a labelled ad', f(D['brands_labelled'])),
        ('Paired brands (both labels)', f(D['paired_brands'])), ('\\quad labelled ads in paired brands', f(D['ads_in_paired_brands'])),
        ('Median days shown: performers / non-performers', f"{D['median_days']['performer']:.0f} / {D['median_days']['non_performer']:.0f}"),
        ('Still running (right-censored)', f(D['still_running_all'])), ('Performers still running', f(D['performer_still_running'])),
        ('Format VIDEO / DCO (labelled)', f"{sum(D['formats_labelled']['VIDEO'].values()):,} / {sum(D['formats_labelled']['DCO'].values()):,}"),
        ('Search segment bakery / caf\\\'e / coffee roastery', ' / '.join(f'{n:,}' for _, n in D['segments'])),
        ('Search scope all countries / single country', f"{dict(D['countries'])['ALL']:,} / {D['ads_total'] - dict(D['countries'])['ALL']:,}"),
        ('\\midrule Single-shot clips (Meta)', f(D['clips_meta'])), ('\\quad from ads / brands', f"{D['clips_ads']:,} / {D['clips_brands']}"),
        ('\\quad performer / non-performer', f"{D['clips_by_label']['performer']:,} / {D['clips_by_label']['non_performer']:,}"),
        ('\\quad opening shots', f(D['clips_hook'])), ('\\quad food/drink niche (caption)', f(D['clips_niche'])), ('\\quad usable for training', f(D['clips_usable'])),
        ('TikTok clips / videos / accounts', f"{R['tiktok']['clips']} / {R['tiktok']['videos']} / {R['tiktok']['accounts']}")]
for a, b in rows: T.append(f'{a} & {b} \\\\')
T += [r'\bottomrule', r'\end{tabular}', r'\end{table}']
open(os.path.join(TAB, 'data_summary.tex'), 'w').write('\n'.join(T) + '\n')

def wtab(fam, path, label, caption, keys=None, mo=None):
    rs = []
    for k, e in fam.items():
        w = e.get('within')
        if not w or (keys and k not in keys): continue
        d = w['dP_per_unit']; p = e['pooled']
        rs.append((k, d, w, p, e['continuous']))
    rs.sort(key=lambda t: t[1]['p'])
    T = [r'\begin{table}[t]', r'\centering', r'\caption{' + caption + '}', r'\label{' + label + '}', r'\footnotesize', r'\begin{tabular}{lrrrrrl' + ('r' if mo else '') + '}', r'\toprule',
         r'Feature & \multicolumn{2}{c}{Pooled mean} & Within-brand $\Delta P$ (pp) & $q$ & Brands & Verdict' + (r' & Brand$\times$month $\Delta P$' if mo else '') + r' \\', r' & perf. & non-perf. & [95\% CI] & & &' + (' & [95\\% CI]' if mo else '') + r' \\', r'\midrule']
    for k, d, w, p, cont in rs:
        mp = f"{p['mean_perf']:.2f}" if cont else f"{p['mean_perf']*100:.0f}\\%"; mn = f"{p['mean_non']:.2f}" if cont else f"{p['mean_non']*100:.0f}\\%"
        v = '\\textbf{effect}' if d['verdict'] == 'effect' else 'none detected'
        extra = ''
        if mo:
            m = (mo.get(k) or {}).get('within'); extra = ' & ' + (f"{m['dP_per_unit']['est']*100:+.1f} [{m['dP_per_unit']['lo']*100:+.1f}, {m['dP_per_unit']['hi']*100:+.1f}]" if m else '--')
        T.append(f"{esc(nice(k))} & {mp} & {mn} & {d['est']*100:+.1f} [{d['lo']*100:+.1f}, {d['hi']*100:+.1f}] & {d['q']:.2f} & {w['n_brands_x_varies']} & {v}{extra} \\\\")
    T += [r'\bottomrule', r'\end{tabular}', r'\end{table}']
    open(os.path.join(TAB, path), 'w').write('\n'.join(T) + '\n')

a = R['ad_level']['all_labelled']
wtab(a, 'within_brand.tex', 'tab:within',
     f"Within-brand effects on the probability that an ad is a performer. Brand fixed-effects linear probability model on {D['paired_brands']} brands with both labels ({D['ads_in_paired_brands']:,} ads; opening-shot features only for ads with a cut video). "
     "$\\Delta P$: change in P(performer) when the feature is present, or per 1 SD for continuous features. 95\\% CI: brand-cluster bootstrap, 2,000 reps. $q$: Benjamini--Hochberg over the rows. Brands: paired brands in which the feature varies. Pooled means are over all labelled ads with the feature measured; continuous features in native units. Last column: strata = brand $\\times$ calendar month of launch (-- = fewer than 15 brands where the feature varies).", mo=R['ad_level_brand_x_start_month'])
wtab(R['shot_level']['all_clips'], 'within_brand_shots.tex', 'tab:within-shots',
     'Within-brand effects at shot level (every single-shot clip, label of its ad). Same estimator as Table~\\ref{tab:within}; the brand bootstrap resamples whole brands and so whole ads.')

P = R['prediction']; M = P['models']
T = [r'\begin{table}[t]', r'\centering', r'\caption{Predicting performers with brands held out (GroupKFold by brand, 5 folds, logistic regression). Unit: clip. 95\% CI: brand bootstrap. Pairwise: share of (performer, non-performer) pairs within the same brand ranked correctly, mean over brands with both labels; 0.5 is chance.}', r'\label{tab:auc}', r'\footnotesize', r'\begin{tabular}{lrrr}', r'\toprule',
     r'Features & AUC, all clips & AUC, usable clips & Within-brand pairwise \\', r'\midrule']
for k, e in M.items():
    al, us, pw = e['all_clips'], e['usable_clips'], e['within_brand_pairwise']
    T.append(f"{esc(k)} & {al['auc']:.3f} [{al['lo']:.3f}, {al['hi']:.3f}] & {us['auc']:.3f} [{us['lo']:.3f}, {us['hi']:.3f}] & {pw['acc']:.3f} [{pw['lo']:.3f}, {pw['hi']:.3f}] \\\\")
c = P['lane_clip_critic_cited']
T.append(f"CLIP ViT-L/14 critic (lane's own; 507 clips, 90\\% CI) & -- & {c['auc']:.3f} [{c['ci90'][0]:.3f}, {c['ci90'][1]:.3f}] & -- \\\\")
T.append(r'\midrule')
ad = P['ad_level_metadata_all_labelled_ads']; bo = P['ad_level_brand_constant_only']
T.append(f"Ad level: metadata, all {ad['all']['n']:,} labelled ads & {ad['all']['auc']:.3f} [{ad['all']['lo']:.3f}, {ad['all']['hi']:.3f}] & -- & {ad['within_brand_pairwise']['acc']:.3f} [{ad['within_brand_pairwise']['lo']:.3f}, {ad['within_brand_pairwise']['hi']:.3f}] \\\\")
T.append(f"Ad level: brand-constant fields only & {bo['all']['auc']:.3f} [{bo['all']['lo']:.3f}, {bo['all']['hi']:.3f}] & -- & 0.5 by construction \\\\")
T += [r'\bottomrule', r'\end{tabular}', r'\end{table}']
open(os.path.join(TAB, 'prediction.tex'), 'w').write('\n'.join(T) + '\n')
print('tables ok')
