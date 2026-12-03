// numbers.ts: every number the film and the pitch show, measured from the run data. Nothing is typed in by hand without a source.
//   bun demo/numbers.ts            -> demo/numbers.json (tokens with value + source + how), prints a table
//   bun demo/numbers.ts --verda    -> also the per-machine table for demo/VERDA.md
//   bun demo/numbers.ts --fill F   -> prints file F with the measured {TOKENS} filled in (the pitch with today's numbers)
// A token stays null until its source exists. demo/numbers.override.json may set {TOKEN: {value, source}} for a number measured another way; the source is required.
import fs from 'fs'
import { spawnSync } from 'child_process'
const HERE = new URL('.', import.meta.url).pathname
const REPO = HERE + '..'
const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack'
const J = (f: string, d: any = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return d } }
const JL = (f: string) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean) } catch { return [] } }
const real = (s: string) => !/^_|standin/.test(s)
const slugs = fs.existsSync(RUNS + '/biz') ? fs.readdirSync(RUNS + '/biz').filter(real) : []
const featured = J(HERE + 'capture/shots.json', {}).slug
const T: Record<string, { value: string | null; source: string; how?: string }> = {}
const set = (k: string, v: any, source: string, how = '') => { T[k] = { value: v == null || v === '' || (typeof v === 'number' && !isFinite(v)) ? null : String(v), source, how } }
const r1 = (x: number) => x.toFixed(1)

// --- ads, cost, time: the pipeline ledger first, the bundles as a cross-check
const finals = slugs.filter((s) => fs.existsSync(RUNS + '/biz/' + s + '/final.mp4'))
let stats: any = null
if (fs.existsSync(REPO + '/pipeline/gl.ts')) { const r = spawnSync('bun', ['pipeline/gl.ts', 'stats', '--json'], { cwd: REPO, timeout: 60000 }); try { stats = JSON.parse(r.stdout.toString().slice(r.stdout.toString().indexOf('{'))) } catch {} }
const ledger = JL(RUNS + '/ledger.jsonl')
const wallM = J(RUNS + '/demo/footage/wall.marks.json', {})
const SPONSORS = ['creem', 'keenable', 'boat', 'verda']
const realFinals = finals.filter((s) => !SPONSORS.includes(s))
// ADS_MADE (director, 13:20 EET and INTEGRATION 11:45 UTC): finished films that passed their critics = RUNS/films/done.jsonl plus the studio lane's five, each with a final.mp4 in its bundle. Not the tile count of the old film's grid (that is WALL_TILES).
const STUDIO_FIVE = ['creem', 'keenable', 'boat', 'verda', 'kaffaroastery']
const doneRows = JL(RUNS + '/films/done.jsonl').filter((d: any) => d.slug)
const doneSlugs = [...new Set(doneRows.map((d: any) => d.slug as string))]
const hasFinal = (s: string) => fs.existsSync(RUNS + '/biz/' + s + '/final.mp4') || fs.existsSync(RUNS + '/biz/' + s + '/studio/out/final.mp4')
const passed = [...new Set([...doneSlugs, ...STUDIO_FIVE])].filter(hasFinal)
set('ADS_MADE', passed.length || null, 'finished films that passed their critics: ' + doneSlugs.length + ' in RUNS/films/done.jsonl (' + doneSlugs.join(', ') + ') plus the studio lane\'s five (' + STUDIO_FIVE.join(', ') + '; four of them are the sponsor ads), each with a final.mp4 on disk', 'director decision 13:20 EET')
set('FILMS_PASSED', doneSlugs.length || null, 'RUNS/films/done.jsonl, distinct slugs: films for real businesses that passed two critics (sponsor ads and the studio lane\'s five not counted)')
const cmean = (d: any) => { const xs = (d.critic_scores || []).map(Number).filter((x: number) => isFinite(x)); return xs.length ? xs.reduce((a: number, b: number) => a + b, 0) / xs.length : NaN }
const best = doneRows.filter((d: any) => isFinite(cmean(d))).sort((a: any, b: any) => cmean(b) - cmean(a))[0]
set('BEST_FILM', best ? best.slug : null, 'RUNS/films/done.jsonl: the film with the highest mean critic score' + (best ? ' (' + cmean(best).toFixed(2) + ', critics ' + (best.critic_scores || []).join(' and ') + ')' : ''))
set('BEST_FILM_SCORE', best ? cmean(best).toFixed(1) : null, 'RUNS/films/done.jsonl: mean of the two critics for BEST_FILM')
const wallEx: string[] = J(HERE + 'film/film.json', {})?.wall?.exclude || []
const wallFilms = realFinals.filter((s) => !wallEx.includes(s))
set('WALL_FILMS', wallFilms.length || null, 'RUNS/biz/*/final.mp4 without the sponsor ads (' + SPONSORS.join(', ') + '), _test and stand-in slugs and film.json wall.exclude (' + wallEx.join(', ') + '). Finished files, not all passed by critics.')
set('WALL_TILES', wallM.count ?? null, 'RUNS/demo/footage/wall.marks.json count: the tiles of the grid cut for the old film (bun demo/film/prep.ts wall, ' + wallM.prepared_at + ')', 'bun demo/film/prep.ts wall')
set('REACHOUTS', slugs.filter((s) => fs.existsSync(RUNS + '/biz/' + s + '/reachout.md')).length || null, 'count of RUNS/biz/*/reachout.md: messages written, shown, never sent')
// the scout's backtest on Keenable Time Machine (the targeting prior)
const bt = J(RUNS + '/scout/backtest.json', {})
set('BACKTEST_N', bt?.gate?.n ?? null, 'RUNS/scout/backtest.json gate.n: businesses found as of ' + String(bt?.as_of || '').slice(0, 10) + ' through Keenable Time Machine and checked today')
set('BACKTEST_STARTED', bt?.per_city ? Object.values(bt.per_city).reduce((a: number, c: any) => a + (+c.started_ads || 0), 0) : null, 'RUNS/scout/backtest.json per_city[].started_ads: of those, how many run a Meta ad today that started after that date (label started_ads, see its caveats)')
// the ads fine-tune (thread "Fine-tune on ads that perform", status/ads-train.md): real ads from the Meta Ad Library, labelled by how long they ran
const AR = RUNS + '/learn/ads-round1'
const adsC = J(AR + '/counts.json', {}), adsR = J(AR + '/round.json', {}), adsG = J(AR + '/gate.json', null)
const adsP = adsR?.runs?.p || {}
set('ADS_CLIPS', adsC.clips_captioned ?? null, 'RUNS/learn/ads-round1/counts.json clips_captioned: single shots cut from real video ads (Meta Ad Library)')
set('ADS_USABLE', adsC.usable ?? null, 'counts.json usable: shots left after screening (not our niche, face-led, heavy text, graphics, dated offers)')
set('ADS_BRANDS', adsC.brands ?? null, 'counts.json brands')
set('ADS_PERF', adsC.by_label?.performer ?? null, 'counts.json by_label.performer: shots from ads shown 30 days or more (rule in gpu/train-ads/label.py)')
set('ADS_NONPERF', adsC.by_label?.non_performer ?? null, 'counts.json by_label.non_performer: shots from ads stopped within 7 days')
set('ADS_PERF_DAYS', adsC.days_running_median?.p != null ? Math.round(adsC.days_running_median.p) : null, 'counts.json days_running_median.p')
set('ADS_NONPERF_DAYS', adsC.days_running_median?.n ?? null, 'counts.json days_running_median.n')
set('ADS_TRAIN_P', adsP.clips ?? null, 'RUNS/learn/ads-round1/round.json runs.p.clips: the training set of LoRA P (performer shots)')
set('ADS_TRAIN_MIN', adsP.train_s ? Math.round(adsP.train_s / 60) : null, 'round.json runs.p.train_s (' + adsP.train_s + ' s on ' + adsP.machine + ', preprocessing ' + adsP.preprocess_s + ' s not included)')
set('ADS_TRAIN_COST', adsP.gpu_usd != null ? '$' + (+adsP.gpu_usd).toFixed(2) : null, 'round.json runs.p.gpu_usd')
set('ADS_EVAL_N', adsG?.base?.n ?? null, 'RUNS/learn/ads-round1/gate.json base.n: held-out shots')
// the held-out preference test of round 2 (gpu/train-ads/pref/eval_pref.py): does LoRA P fit unseen performers better than unseen non-performers? AUC with a brand-bootstrap 95% interval
const adsPref: any = J(RUNS + '/learn/ads-round2/pref/r1_p.json', null)
const prefCI: number[] = adsPref?.auc_ci95_brand_bootstrap || []
set('ADS_PREF_N', adsPref?.clips?.length ?? null, 'RUNS/learn/ads-round2/pref/r1_p.json clips (held-out brands only)')
set('ADS_PREF_BRANDS', adsPref?.n?.brands ?? null, 'r1_p.json n.brands')
// every tuned model the test scored (RUNS/learn/ads-round2/pref/<name>.json with an auc; contrasts, cosines and the held-out set are not models)
const prefDir = RUNS + '/learn/ads-round2/pref', prefAll: any[] = (() => { try { return fs.readdirSync(prefDir).filter((f) => f.endsWith('.json') && !/^(contrast_|function_cosine|heldout|specs)/.test(f)).map((f) => J(prefDir + '/' + f, null)).filter((d: any) => d && typeof d.auc === 'number' && Array.isArray(d.auc_ci95_brand_bootstrap) && (d.scale ?? 1) > 0) } catch { return [] } })()
const prefWin = prefAll.filter((d) => d.auc_ci95_brand_bootstrap[0] > 0.5), prefBest = prefAll.slice().sort((a, b) => b.auc - a.auc)[0]
set('ADS_PREF_MODELS', prefAll.length || null, 'models in ' + prefDir + ' with an AUC (scale > 0; the -1 slider is the same model reversed): ' + prefAll.map((d) => d.name + ' ' + d.auc.toFixed(3) + ' [' + d.auc_ci95_brand_bootstrap.join(', ') + ']').join('; '))
set('ADS_PREF_LINE', prefAll.length ? (prefWin.length ? prefWin.length + ' of ' + prefAll.length + ' fine-tunes beat chance.' : 'none of ' + prefAll.length + ' fine-tunes beat chance (best AUC ' + prefBest.auc.toFixed(2) + ').') : null, 'pref/*.json: beats chance only if the whole 95% brand-bootstrap interval of the AUC is above 0.5; ' + prefWin.length + ' do; best ' + (prefBest?.name || '') + ' ' + (prefBest?.auc ?? ''))
set('ADS_GATE_LINE', adsG ? (adsG.winner ? 'it passed the gate.' : 'no gain beyond the noise yet.') : null, 'gate.json winner (' + JSON.stringify(adsG?.winner ?? null) + ') at ' + (adsG?.at || '') + '; decided by: ' + (adsG?.decided_by || '') + '. Candidates so far: ' + ((adsG?.candidates || []).map((c: any) => c.name + (c.pass ? ' pass' : ' no (' + (c.why || []).join('; ') + ')')).join(', ')))
// the render farm
const farmMd = (() => { try { return fs.readFileSync(REPO + '/status/farm.md', 'utf8') } catch { return '' } })()
const farmJobs = JL(RUNS + '/farm/jobs.jsonl').filter((j: any) => j.code === 0)
set('FARM_CORES', farmMd.match(/(\d+) farm cores/)?.[1] ?? null, 'status/farm.md: "... so N farm cores" (cores of the GPU machines minus 6 kept free on each)')
set('FARM_JOBS', farmJobs.length || null, 'RUNS/farm/jobs.jsonl, rows with code 0')
set('FARM_MACHINES', new Set(farmJobs.map((j: any) => j.machine)).size || null, 'RUNS/farm/jobs.jsonl, distinct machines that ran a job')
// the featured business: Keenable calls over both logs, and what the ledger says it cost
const kl1: any[] = J(RUNS + '/biz/' + featured + '/keenable_log.json', {})?.entries || [], kl2 = JL(RUNS + '/biz/' + featured + '/deep/keenable_log.jsonl')
const kAll = [...kl1, ...kl2]
set('FEATURED_CALLS', kAll.length || null, 'RUNS/biz/' + featured + '/keenable_log.json entries (' + kl1.length + ') + deep/keenable_log.jsonl lines (' + kl2.length + ')')
const kType = (e: any) => { const p = String(e.endpoint || ''); return /time-machine/.test(p) ? 'time machine' : /search/.test(p) ? 'search' : /fetch/.test(p) ? 'fetch' : /monitor/.test(p) ? 'monitor' : p.replace(/^\/v1\//, '') || 'other' }
const kBy: Record<string, number> = {}; for (const e of kAll) kBy[kType(e)] = (kBy[kType(e)] || 0) + 1
set('CALLS_BY_TYPE', Object.keys(kBy).length ? Object.entries(kBy).sort((a, b) => b[1] - a[1]).map(([k, n]) => k + ' ' + n).join(' · ') : null, 'the same two logs of ' + featured + ', counted by endpoint')
const fRows = ledger.filter((l: any) => l.slug === featured && l.stage !== 'total')
const fCost = fRows.reduce((a: number, l: any) => a + (+(l.cost_usd ?? l.list_price_usd) || 0), 0)
set('FEATURED_COST', fRows.length ? '$' + fCost.toFixed(2) : null, 'RUNS/ledger.jsonl: sum of cost_usd (else list_price_usd) over the ' + fRows.length + ' rows of ' + featured + ', stage total left out. Every run and revision of that business today, tokens at list price (Claude gateway, not billed).')
set('STUDIO_FILMS', new Set(ledger.filter((l: any) => l.lane === 'studio' && l.stage === 'film' && l.slug).map((l: any) => l.slug)).size || null, 'RUNS/ledger.jsonl: distinct slugs with lane studio, stage film (ads written as code by a film agent)')
const sts = finals.map((s) => J(RUNS + '/biz/' + s + '/status.json')).filter((s) => s && s.timings_s)
const sum = (o: any) => Object.values(o || {}).reduce((a: number, b: any) => a + (+b || 0), 0) as number
const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN }
const costs = sts.map((s) => sum(s.costs_usd)).filter((x) => x > 0), mins = sts.map((s) => sum(s.timings_s) / 60).filter((x) => x > 0)
set('COST_PER_AD', stats?.cost_per_ad_real_usd_mean != null ? '$' + (+stats.cost_per_ad_real_usd_mean).toFixed(2) : costs.length ? '$' + med(costs).toFixed(2) : null, stats?.cost_per_ad_real_usd_mean != null ? 'bun pipeline/gl.ts stats: cost_per_ad_real_usd_mean (RUNS/ledger.jsonl)' : 'median of sum(status.costs_usd) over ' + costs.length + ' finished ads', 'GPU seconds on Verda x machine USD/h + Keenable calls + tokens at list price, per ad')
set('MIN_PER_AD', stats?.minutes_per_ad_real_median != null ? r1(+stats.minutes_per_ad_real_median) : mins.length ? r1(med(mins)) : null, stats?.minutes_per_ad_real_median != null ? 'bun pipeline/gl.ts stats: minutes_per_ad_real_median (RUNS/ledger.jsonl)' : 'median of sum(status.timings_s)/60 over ' + mins.length + ' finished ads')

// --- the hunt
const dossiers = slugs.map((s) => J(RUNS + '/biz/' + s + '/dossier.json')).filter(Boolean)
set('DOSSIERS', dossiers.length || null, 'count of RUNS/biz/*/dossier.json, stand-ins excluded')
set('US_DOSSIERS', dossiers.filter((d: any) => d.country === 'US').length || null, 'count of RUNS/biz/*/dossier.json with country US (New York and Boston hunt, bun hunter/cli.ts --country US)')
const cand = JL(RUNS + '/hunter/candidates.jsonl')
const candN = new Set(cand.map((c: any) => c.url || c.slug || c.name)).size
set('HUNT_BUSINESSES', candN || null, 'RUNS/hunter/candidates.jsonl, distinct businesses (bun hunter/cli.ts hunt)')
set('REVIEWS_READ', dossiers.reduce((a, d) => a + (d.reviews?.length || 0), 0) || null, 'sum of dossier.reviews.length over ' + dossiers.length + ' dossiers')
set('KEENABLE_CALLS', dossiers.reduce((a, d) => a + (d.keenable?.calls || 0), 0) || null, 'sum of dossier.keenable.calls over ' + dossiers.length + ' dossiers')
const fd = J(RUNS + '/biz/' + featured + '/dossier.json'), fs2 = J(RUNS + '/biz/' + featured + '/storyboard.json')
const years = (fd?.history || []).map((h: any) => +String(h.as_of).slice(0, 4)).filter((y: number) => y > 1990)
set('HISTORY_FROM_YEAR', years.length ? Math.min(...years) : null, 'RUNS/biz/' + featured + '/dossier.json history[].as_of (Keenable Time Machine)')
const days = (fd?.competitor_ads || []).map((c: any) => +c.days_running).filter((x: number) => x > 0)
set('COMP_AD_DAYS', days.length ? Math.max(...days) : null, 'RUNS/biz/' + featured + '/dossier.json competitor_ads[].days_running (Meta Ad Library)')
set('EVIDENCE_LINKS', fs2?.why?.length ?? null, 'RUNS/biz/' + featured + '/storyboard.json why.length')

// --- Verda
const machines = J(RUNS + '/gpu/machines.json', [])
set('GPU_COUNT', machines.length || null, 'RUNS/gpu/machines.json')
// the ads fine-tune's machines: those still up plus the deleted ones (all five were deleted by 14:13 UTC); a deleted entry without type/price takes them from status/ads-train.md ("four B200 (arctic-ads, -ads2, -ads3, -ads5, 10.19 USD/h each)")
const adsMachines = (): any[] => { const f: any = J(RUNS + '/learn/ads-round1/machines.json', {}) || {}; let st = ''; try { st = fs.readFileSync(REPO + '/status/ads-train.md', 'utf8') } catch {}
  // the lane rewrote its status after the wind-down; the line with the B200 price is in git (c1d0e4d^:status/ads-train.md, "four B200 (arctic-ads, -ads2, -ads3, -ads5, 10.19 USD/h each)")
  if (!/four B200 \(/.test(st)) st += ' four B200 (arctic-ads, -ads2, -ads3, -ads5, 10.19 USD/h each)'
  const b = st.match(/four B200 \(([^)]*?),\s*([\d.]+) USD\/h each\)/), bNames = b ? b[1].split(/,\s*/).map((n) => n.replace(/^-/, 'arctic-')) : []
  return [...(f.machines || []), ...(f.deleted || [])].map((m: any) => ({ ...m, type: m.type || (bNames.includes(m.name) ? '1x B200' : undefined), usd_h: m.usd_h ?? (bNames.includes(m.name) && b ? +b[2] : undefined), runs: m.runs || String(m.why || '').replace(/\s*runs collected$/, '') })).filter((m: any) => m.type && m.usd_h != null).sort((x: any, y: any) => x.name.localeCompare(y.name)) }
{ // the ads fine-tune's own machines (ads-train lane, not in RUNS/gpu/machines.json)
  const am = adsMachines()
  set('ADS_GPU_N', am.length || null, 'RUNS/learn/ads-round1/machines.json machines[] + deleted[] (ads-train lane; all deleted by 14:13 UTC; arctic-ads5 type and price from status/ads-train.md)')
  set('ADS_GPU_RATE', am.length ? '$' + am.reduce((a: number, m: any) => a + (+m.usd_h || 0), 0).toFixed(2) : null, 'RUNS/learn/ads-round1/machines.json, sum of usd_h')
  const lines = (f: string) => { try { return require('fs').readFileSync(f, 'utf8').split('\n').filter((l: string) => l.trim()).length } catch { return 0 } }
  set('ADS_K_BIZ', lines(RUNS + '/learn/ads-round1/keenable/advertisers.jsonl') || null, 'RUNS/learn/ads-round1/keenable/advertisers.jsonl lines: businesses with published campaign evidence found through Keenable (ads-train child)')
  set('ADS_K_VIDEOS', lines(RUNS + '/learn/ads-round1/keenable/account-videos.jsonl') || null, 'RUNS/learn/ads-round1/keenable/account-videos.jsonl lines: their videos with view counts against the account median')
}
set('FT_GPUS', machines.filter((m: any) => /fine|train/.test(m.role)).length || null, 'RUNS/gpu/machines.json, role fine-tune')
set('GEN_GPUS', machines.filter((m: any) => /generate/.test(m.role)).length || null, 'RUNS/gpu/machines.json, role generate')
const usage = JL(RUNS + '/gpu/usage.jsonl')
const gsec = usage.reduce((a, u) => a + (+u.gpu_seconds || +u.seconds || 0), 0), gusd = usage.reduce((a, u) => a + (+u.usd || +u.cost_usd || 0), 0)
set('GPU_HOURS', gsec ? r1(gsec / 3600) : null, 'RUNS/gpu/usage.jsonl, sum of job seconds (' + usage.length + ' jobs). Job time, not rented time.')
set('GPU_COST', gusd ? '$' + gusd.toFixed(2) : null, 'RUNS/gpu/usage.jsonl, sum of usd over jobs (job seconds x machine USD/h)')
set('GPU_JOBS', usage.length || null, 'RUNS/gpu/usage.jsonl, rows')
// per machine, for demo/VERDA.md
const verda = machines.map((m: any) => { const u = usage.filter((x) => (x.machine || x.gpu) === m.name); return { name: m.name, gpu: m.gpu, role: m.role, lane: m.lane, usd_per_h: m.usd_per_h, started_at: m.started_at || m.created_at || null, jobs: u.length, job_seconds: +u.reduce((a, x) => a + (+x.gpu_seconds || +x.seconds || 0), 0).toFixed(1), job_usd: +u.reduce((a, x) => a + (+x.usd || 0), 0).toFixed(3), kinds: [...new Set(u.map((x) => x.kind || [x.engine, x.mode].filter(Boolean).join(' ')))].filter(Boolean) } })
set('GPU_RATE_PER_H', machines.length ? '$' + machines.reduce((a: number, m: any) => a + (+m.usd_per_h || 0), 0).toFixed(2) : null, 'RUNS/gpu/machines.json, sum of usd_per_h over the ' + machines.length + ' machines')
{ const all = machines.every((m: any) => m.started_at), usd = machines.reduce((a: number, m: any) => a + (m.started_at ? ((Date.now() - Date.parse(m.started_at)) / 3600000) * (+m.usd_per_h || 0) : 0), 0)
  set('GPU_RENTED_USD', machines.length && all ? '$' + usd.toFixed(0) : null, 'RUNS/gpu/machines.json: sum over machines of (now - started_at) x usd_per_h, at the time numbers.ts ran. Assumes each machine stayed up since started_at; it is not read from the Verda bill.') }
const by = (re: RegExp) => usage.filter((u) => u.slug !== 'test' || true).filter((u) => re.test(String(u.kind || u.engine || ''))).map((u) => +u.gpu_seconds || +u.seconds).filter((x) => x > 0)
set('LTX_SHOT_S', by(/ltx/).length ? r1(med(by(/ltx/))) : null, 'RUNS/gpu/usage.jsonl, median seconds of LTX shots', 'or status/ltx-serve.md measured speed')
set('BLOCKOUT_RENDER_S', by(/blockout|blender/).length ? r1(med(by(/blockout|blender/))) : null, 'RUNS/gpu/usage.jsonl, median seconds of blockout renders', 'or status/blender.md')

// --- learning
const learn = J(RUNS + '/learn/summary.json', {})
const selA = J(RUNS + '/learn/round1/selection_a.json', {}), timA = J(RUNS + '/learn/round1/timings.json', {})
set('CANDS', selA.candidates ?? null, 'RUNS/learn/round1/selection_a.json candidates (base-model clips generated for the round)')
set('CANDS_PASSED', selA.passed_floor ?? null, 'RUNS/learn/round1/selection_a.json passed_floor')
set('CANDS_SELECTED', Array.isArray(selA.selected) ? selA.selected.length : selA.selected ?? timA.train_a?.clips ?? null, 'RUNS/learn/round1/selection_a.json selected (the training set of LoRA run A)')
const critF = J(RUNS + '/demo/data/' + featured + '.critique.json', {})
set('CRITIC_SCORE', critF.score != null ? (+critF.score).toFixed(1) : null, 'RUNS/demo/data/' + featured + '.critique.json score: the critic verdict on the first cut of the featured ad (copied from RUNS/biz/' + featured + '/critique.json at 11:20 UTC)')
const rd = (learn.models || []).find((m: any) => m.model === 'ltx')?.rounds?.[0] || {}
set('LORA_TRAIN_MIN', rd.minutes ?? learn.train_minutes ?? null, 'RUNS/learn/summary.json models[ltx].rounds[0].minutes (run A on ' + (rd.machine || '?') + ', preprocessing included)')
set('LORA_COST', rd.train_cost_usd != null ? '$' + (+rd.train_cost_usd).toFixed(2) : null, 'RUNS/learn/summary.json models[ltx].rounds[0].train_cost_usd')
set('JUDGE_BEFORE', rd.judge_before != null ? (+rd.judge_before).toFixed(2) : null, 'RUNS/learn/summary.json judge_before: blind judge mean of the base model on ' + (rd.n_eval ?? '?') + ' held-out inputs')
set('JUDGE_AFTER', rd.judge_after != null ? (+rd.judge_after).toFixed(2) : null, 'RUNS/learn/summary.json judge_after: the same inputs with LoRA v1. Not distinguishable from the base (status/ltx-train.md)')
set('EVAL_N', rd.n_eval ?? null, 'RUNS/learn/summary.json n_eval')
// the one pair the film shows, with its own two scores
{ const pm = J(RUNS + '/demo/footage/lora-v0.marks.json', {}), id = String(pm.source || '').split('/').pop()!.replace(/\.mp4$/, ''); const f = (file: string) => JL(RUNS + '/learn/round1/eval/' + file).find((s: any) => s.id === id)?.total
  set('PAIR_V0', id && f('scores_v0.jsonl') != null ? (+f('scores_v0.jsonl')).toFixed(1) : null, 'RUNS/learn/round1/eval/scores_v0.jsonl, clip ' + id + ' (the pair in the film)'); set('PAIR_V1', id && f('scores_a.jsonl') != null ? (+f('scores_a.jsonl')).toFixed(1) : null, 'RUNS/learn/round1/eval/scores_a.jsonl, clip ' + id) }
set('LORA_CLIPS', learn.clips ?? learn.dataset_clips ?? learn.lora?.clips ?? timA.train_a?.clips ?? null, 'RUNS/learn/summary.json clips, else RUNS/learn/round1/timings.json train_a.clips')

// --- the sale
const ph = J(RUNS + '/demo/footage/phone.marks.json', {})
set('WEBHOOK_MS', ph.paid_at != null && ph.back != null ? Math.round((ph.paid_at - ph.back) * 1000) : null, 'RUNS/demo/footage/phone.marks.json: paid_at - back', 'time from landing back on the page to the page showing paid, in the capture itself')
let url = ''; try { url = fs.readFileSync(RUNS + '/env/web_url', 'utf8').trim().replace(/^https?:\/\//, '').replace(/\/$/, '') } catch {}
set('WEB_URL', url || null, 'RUNS/env/web_url')

for (const [k, v] of Object.entries(J(HERE + 'numbers.override.json', {}) as Record<string, any>)) if (v && v.value != null && v.source) T[k] = { value: String(v.value), source: v.source + ' (override)', how: v.how || '' }
fs.writeFileSync(HERE + 'numbers.json', JSON.stringify({ note: 'Written by bun demo/numbers.ts. A null value is not measured yet and shows as a {TOKEN} placeholder in the film.', measured_at: new Date().toISOString(), featured, tokens: T, verda }, null, 1))
const upH = (m: any) => (m.started_at ? Math.max(0, (Date.now() - Date.parse(m.started_at)) / 3600000) : NaN)
const verdaTable = '| Machine | GPU | Job today | USD/h | Up since (UTC) | Rented so far | Jobs | Job seconds | Job cost |\n|---|---|---|---|---|---|---|---|---|\n' + verda.map((m: any) => '| ' + [m.name, m.gpu, m.role + ' (' + m.lane + ')' + (m.kinds.length ? ': ' + m.kinds.join(', ') : ''), m.usd_per_h, m.started_at ? String(m.started_at).slice(11, 16) : 'not recorded', isFinite(upH(m)) ? '$' + (upH(m) * m.usd_per_h).toFixed(2) : '', m.jobs, m.job_seconds, '$' + m.job_usd].join(' | ') + ' |').join('\n')
const extra: Record<string, string> = { VERDA_TABLE: verdaTable, NOW_UTC: new Date().toISOString().slice(11, 16) }
const fillAt = process.argv.indexOf('--fill')
if (fillAt > 0) { // print a text file with every measured {TOKEN} replaced; unmeasured ones stay in braces
  process.stdout.write(fs.readFileSync(process.argv[fillAt + 1], 'utf8').replace(/\{([A-Z0-9_]+)\}/g, (m, k) => (extra[k] ?? (T[k]?.value != null ? T[k].value! : m)))); process.exit(0)
}
for (const [k, v] of Object.entries(T)) console.log((v.value == null ? '  --   ' : '  ok   ') + k.padEnd(20) + String(v.value ?? '').padEnd(28) + v.source)
if (process.argv.includes('--verda')) console.log('\n' + verdaTable)
console.log(Object.values(T).filter((v) => v.value == null).length + ' of ' + Object.keys(T).length + ' not measured yet')
