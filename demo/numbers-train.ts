#!/usr/bin/env bun
// numbers-train.ts: Thursday's submission against now, measured live. One command, safe to run again at any time:
//   bun demo/numbers-train.ts            -> demo/numbers-train.json, demo/NUMBERS-TRAIN.md, demo/train-learning.md, demo/train-charts/*.png
//   bun demo/numbers-train.ts --no-learning   only the table
// It reads and never writes outside demo/. It sends nothing, opens no owner page (a fetch would be counted as an owner's open)
// and prints no business name, slug or address. A number with no source is "not measured"; nothing is typed in by hand.
// Thursday's values come from Thursday's own files: demo/numbers.json (written 3.12. by demo/numbers.ts) and the form text in
// ~/work/arctichack-publish/SUBMISSION.md. It does not touch what pipeline/ph-sync.ts sends to PostHog.
import fs from 'fs'
import { spawnSync } from 'child_process'
const HERE = new URL('.', import.meta.url).pathname
const REPO = HERE + '..'
const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack'
const SUB = process.env.GL_THURSDAY_SUBMISSION || (process.env.HOME || '/home/ubuntu') + '/work/arctichack-publish/SUBMISSION.md'
const CAMPAIGN = 'tomorrows-studio-night'
const NM = 'not measured'
const now = new Date()
const iso = (d = new Date()) => d.toISOString().replace(/\.\d+Z$/, 'Z')
const txt = (f: string) => { try { return fs.readFileSync(f, 'utf8') } catch { return '' } }
const J = (f: string, d: any = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return d } }
const JL = (f: string) => txt(f).split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean) as any[]
const mtime = (f: string) => { try { return iso(fs.statSync(f).mtime) } catch { return null } }
const sh = (cmd: string[], cwd = REPO, timeout = 180000) => { try { const r = spawnSync(cmd[0], cmd.slice(1), { cwd, timeout, maxBuffer: 256 << 20 }); return r.status === 0 ? r.stdout.toString() : '' } catch { return '' } }
const med = (a: number[]) => { const s = a.filter((x) => typeof x === 'number' && isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN }
const tally = (xs: string[]) => { const m = new Map<string, number>(); for (const x of xs) m.set(x, (m.get(x) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]) }
const tallyTxt = (xs: string[]) => tally(xs).map(([k, n]) => n + ' ' + k).join(', ') || 'none'
const base = (s: string) => String(s || '').replace(/#.*$/, '').replace(/-net$/, '')
const num = (x: number, d = 0) => isFinite(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : NM

type Row = { key: string; what: string; thursday: string; now: string; thursday_source: string; now_source: string; source_written: string | null; read_at: string; note?: string }
const rows: Row[] = []
const row = (key: string, what: string, thursday: [string | null, string], cur: [string | null, string, string?], note = '') =>
  rows.push({ key, what, thursday: thursday[0] ?? NM, thursday_source: thursday[1], now: cur[0] ?? NM, now_source: cur[1], source_written: cur[2] ? mtime(cur[2]) : null, read_at: iso(), note: note || undefined })

// ---------- Thursday, from Thursday's files ----------
const thuJ = J(HERE + 'numbers.json', {}) || {}
const TT = thuJ.tokens || {}
const thuAt = thuJ.measured_at ? String(thuJ.measured_at).slice(0, 16).replace('T', ' ') + ' UTC' : 'time unknown'
const tok = (k: string): [string | null, string] => [TT[k]?.value ?? null, 'demo/numbers.json ' + k + ' (measured ' + thuAt + ')']
const subTxt = txt(SUB)
const subLine = (subTxt.match(/^Today: .*$/m) || [''])[0]
const subN = (re: RegExp): string | null => { const m = subLine.match(re); return m ? m[1] : null }
const SUBSRC = 'SUBMISSION.md of 3.12., line "Today: ..." (' + SUB.replace(process.env.HOME || '/home/ubuntu', '~') + ')'
const thuSent = /none sent/.test(subLine) ? '0' : null
const thuTest = /CREEM test mode/.test(subLine)
const SUBMITTED = Date.parse('2026-12-03T15:18:00Z')   // SUBMISSION.md: "SUBMITTED 3.12.2026 17:18 EET"

// ---------- now ----------
const STATE = RUNS + '/pipeline/night/state.json'
const state = J(STATE, null)
const films: any[] = state ? Object.values(state.films || {}) : []
const by = (s: string) => films.filter((f) => f.state === s)
const passed = by('passed'), failed = by('failed'), running = by('running'), queued = by('queued'), skipped = by('skipped')
const GATE = 7   // the bar the night ran at (RUNS/pipeline/night/STATUS.md); only used to word one reject reason the way night.ts does
// the same reading of "why" as failKind() in pipeline/night.ts
const failKind = (f: any): { kind: 'quality' | 'infra'; key: string } => {
  const w = String(f.why || ''), s = f.score
  if (/^priority bar/.test(w)) return { kind: 'quality', key: 'priority film under its bar' }
  if (/^gate: /.test(w)) { const r = w.slice(6)
    return { kind: 'quality', key: /^legal flag/.test(r) ? 'legal flag' : /^stand-ins/.test(r) ? 'stand-in footage' : /^another brand/.test(r) ? "another brand's product" : /^own name/.test(r) ? 'own name garbled' : /^unbacked/.test(r) ? 'unbacked on-screen text'
      : typeof s !== 'number' ? 'no score' : s < 5 ? 'score under 5' : s < 6 ? 'score 5 to 6' : s < GATE ? 'score 6 to 7' : 'critic FAIL at 7 or more (a sub-score under its floor)' } }
  return { kind: 'infra', key: w.replace(/^no film: /, '').split(/[:(]/)[0].slice(0, 40) || 'unknown' }
}
const fk = failed.map(failKind), ql = fk.filter((k) => k.kind === 'quality'), inf = fk.filter((k) => k.kind === 'infra')
const hours = state ? Math.max(0.01, (now.getTime() - Date.parse(state.started_at)) / 3600000) : NaN
const lastH = passed.filter((f) => f.ended_at && now.getTime() - Date.parse(f.ended_at) < 3600000).length
const finished = [...passed, ...failed].filter((f) => f.t)
const gpuUsd = finished.map((f) => f.gpu_usd).filter((x) => typeof x === 'number')
const stageMin = (f: any) => Object.values(f.t || {}).reduce((a: number, b: any) => a + (typeof b === 'number' ? b : 0), 0) / 60
const metrics = JL(RUNS + '/pipeline/night/metrics.jsonl'); const lastM = metrics[metrics.length - 1] || {}
const peakConc = metrics.reduce((a, m) => Math.max(a, m.conc || 0), 0)
const statusMd = txt(RUNS + '/pipeline/night/STATUS.md')
const statusPassed = (statusMd.match(/\*\*(\d+) passed\*\*/) || [])[1] || null

// mail: what mailq really sent, not what was handed to it
const handoffs = JL(RUNS + '/outreach/sent-night.jsonl')
const isMail = (to: string) => to.includes('@') && !/^(instagram|x|linkedin\w*|whatsapp):/.test(to)
const mailHand = handoffs.filter((h) => h.slug && isMail(String(h.to || '')) && h.ok !== false)
const sendlist: any[] = J(RUNS + '/outreach/sendlist.json', []) || []
const addr2slug = new Map<string, string>()
for (const h of mailHand) if (!addr2slug.has(String(h.to).toLowerCase())) addr2slug.set(String(h.to).toLowerCase(), base(h.slug))
for (const r of sendlist) if (r?.slug && isMail(String(r.to || '')) && !addr2slug.has(String(r.to).toLowerCase())) addr2slug.set(String(r.to).toLowerCase(), base(r.slug))
let outbox: any[] | null = null
try { const o = JSON.parse(sh(['mailq', 'outbox', '--campaign', CAMPAIGN, '--limit', '20000', '--json'])); if (Array.isArray(o)) outbox = o } catch {}
const obSent = (outbox || []).filter((r) => r.status === 'sent'), obCancelled = (outbox || []).filter((r) => r.status === 'cancelled'), obOther = (outbox || []).filter((r) => r.status !== 'sent' && r.status !== 'cancelled')
const mailedBiz = new Map<string, string>()   // slug -> first sent_at
for (const r of [...obSent].sort((a, b) => String(a.sent_at).localeCompare(String(b.sent_at)))) { const s = addr2slug.get(String(r.to_addr).toLowerCase()) || 'addr:' + String(r.to_addr).toLowerCase(); if (!mailedBiz.has(s)) mailedBiz.set(s, r.sent_at) }
let replies: any[] | null = null
try { const o = JSON.parse(sh(['mailq', 'replies', CAMPAIGN, '--all', '--json'])); if (Array.isArray(o.replies)) replies = o.replies } catch {}
const repCat = replies ? tally(replies.map((r) => String(r.category || 'uncategorised'))) : []
const bounces = replies ? replies.filter((r) => r.category === 'bounce').length : NaN
// opens: an open under a minute after the mail left is a machine (see demo/train-learning.md)
const opens = JL(RUNS + '/outreach/opens.jsonl')
const firstOpen = new Map<string, number>()
for (const o of opens) { if (o.auto) continue; const t = Date.parse(o.opened_at), s = base(o.slug); if (isFinite(t) && (!firstOpen.has(s) || t < firstOpen.get(s)!)) firstOpen.set(s, t) }
let machine = 0, owner = 0, unjoined = 0
for (const [s, t] of firstOpen) { const sa = mailedBiz.get(s); if (!sa) { unjoined++; owner++; continue } const m = (t - Date.parse(sa)) / 60000; if (m >= 0 && m < 1) machine++; else owner++ }
// countries of the businesses really mailed
const CN: Record<string, string> = { finland: 'FI', suomi: 'FI', fi: 'FI', 'united kingdom': 'GB', uk: 'GB', sweden: 'SE', norway: 'NO' }
const cOf = new Map<string, string>(); for (const r of sendlist) if (r?.slug && r.country && !cOf.has(base(r.slug))) { const c = String(r.country).trim(); cOf.set(base(r.slug), CN[c.toLowerCase()] || c.toUpperCase()) }
const countries = tally([...mailedBiz.keys()].map((s) => cOf.get(s) || 'unknown'))
// holds
const holdReasons = txt(RUNS + '/outreach/hold-reasons.tsv').split('\n').filter(Boolean).map((l) => l.split('\t'))
const hrHold = holdReasons.filter((r) => /^HOLD/.test(r[1] || '')).length, hrRel = holdReasons.filter((r) => /^RELEASED/.test(r[1] || '')).length
const holdTxt = txt(RUNS + '/outreach/hold.txt').split(/\s+/).filter(Boolean).length
const blockedRows = sendlist.filter((r) => r && r.hard_blocker).length
// money
let creem: any = null; const creemCfg = J(RUNS + '/env/creem.json', {}) || {}
const creemLive = /\/\/api\.creem\.io/.test(String(creemCfg.baseUrl || ''))
try { const o = sh(['bun', 'creem/cli.ts', 'stats'], REPO, 60000); creem = JSON.parse(o.slice(o.indexOf('{'))) } catch {}
let creemTx: any[] | null = null
try { const o = sh(['bun', 'creem/cli.ts', 'transactions'], REPO, 60000); const j = JSON.parse(o.slice(Math.min(...['[', '{'].map((c) => o.indexOf(c)).filter((i) => i >= 0)))); creemTx = Array.isArray(j) ? j : Array.isArray(j?.items) ? j.items : null } catch {}
const watch = J(RUNS + '/watch/status.json', {}) || {}
const realMoney = JL(RUNS + '/watch/real-money.jsonl')
const domainBought = realMoney.find((r) => /tomorrowsstudio\.com/.test(String(r.what || '')) && r.usd > 0)
// found and researched, the way Thursday counted them
const candRows = JL(RUNS + '/hunter/candidates.jsonl')
const candN = new Set(candRows.map((c) => String(c.url || c.name || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '')).filter(Boolean)).size
const real = (s: string) => !/^_|standin/.test(s)
let bizDirs: string[] = []; try { bizDirs = fs.readdirSync(RUNS + '/biz').filter(real) } catch {}
const dossiers = bizDirs.filter((s) => fs.existsSync(RUNS + '/biz/' + s + '/dossier.json')).length
// Thursday's pace, from Thursday's own rows of RUNS/films/done.jsonl (up to the submission time)
const doneThu = JL(RUNS + '/films/done.jsonl').filter((d) => d.slug && d.at && Date.parse(d.at) <= SUBMITTED)
const firstDone = new Map<string, number>(); for (const d of doneThu) { const t = Date.parse(d.at); if (!firstDone.has(d.slug) || t < firstDone.get(d.slug)!) firstDone.set(d.slug, t) }
const dts = [...firstDone.values()].sort((a, b) => a - b)
const thuSpanH = dts.length > 1 ? (dts[dts.length - 1] - dts[0]) / 3600000 : NaN
const thuPerH = dts.length > 1 && thuSpanH > 0 ? dts.length / thuSpanH : NaN

// ---------- the table ----------
const S_STATE = 'RUNS/pipeline/night/state.json'
row('found', 'Businesses found', [subN(/(\d[\d,]*) businesses found/), SUBSRC + '; same count in ' + tok('HUNT_BUSINESSES')[1]],
  [bizDirs.length ? num(bizDirs.length) : null, 'count of RUNS/biz/* folders (one per business a hunter wrote a record for), test and stand-in folders left out', RUNS + '/biz'],
  (state ? num(films.length) + ' are in the night run\'s lists (' + S_STATE + ')' : '') + (candN ? '; the hunt file Thursday counted (RUNS/hunter/candidates.jsonl) now holds ' + num(candN) + ' distinct sites' : '') + '. Most of the new ones are online sellers from the ecom crawl (hunter/ecom-*).')
row('researched', 'Businesses researched (a dossier on disk)', [subN(/(\d[\d,]*) researched/), SUBSRC + '; ' + tok('DOSSIERS')[1]], [dossiers ? num(dossiers) : null, 'count of RUNS/biz/*/dossier.json, stand-ins left out (Thursday\'s rule)', RUNS + '/biz'], 'Finished film folders are moved off this disk when it fills, so the count now is a floor.')
row('passed', 'Films that passed the critic', [TT.FILMS_PASSED?.value ? TT.FILMS_PASSED.value + ' (the form said ' + (subN(/(\d+) finished ads/) || '?') + ' finished ads)' : subN(/(\d+) finished ads/), tok('FILMS_PASSED')[1] + '; ' + SUBSRC],
  [state ? num(passed.length) : null, S_STATE + ' films with state passed' + (statusPassed ? ' (STATUS.md says ' + statusPassed + ' at its last write)' : ''), STATE], 'Bar the night ran at: the critic\'s PASS, score 7 or more, every on-screen text backed, no hard block. Mean score of the passed: ' + (passed.length ? (passed.reduce((a, f) => a + (f.score || 0), 0) / passed.length).toFixed(2) : NM) + '.')
row('published', 'Films published on an owner page with a buy button', [domainBought ? '0' : null, domainBought ? 'RUNS/watch/real-money.jsonl: tomorrowsstudio.com was bought ' + String(domainBought.at).slice(0, 16).replace('T', ' ') + ' UTC, after the submission' : 'no source'],
  [state ? num(passed.filter((f) => f.publish?.state === 'ok').length) : null, S_STATE + ' passed films with publish.state ok', STATE], 'The pages themselves were not fetched by this script: a fetch counts as an owner\'s open.')
row('messages', 'Messages written', [TT.REACHOUTS?.value ?? subN(/(\d+) messages written/), tok('REACHOUTS')[1] + '; ' + SUBSRC], [state ? num(passed.filter((f) => f.reachout?.state === 'ok').length) : null, S_STATE + ' passed films with reachout.state ok', STATE])
row('mailed', 'Businesses mailed (the mail really left)', [thuSent, SUBSRC + ' ("none sent")'],
  [outbox ? num(mailedBiz.size) + ' (' + num(obSent.length) + ' mails sent)' : null, 'mailq outbox --campaign ' + CAMPAIGN + ', status sent, joined to businesses through RUNS/outreach/sent-night.jsonl', RUNS + '/outreach/sent-night.jsonl'],
  outbox ? num(new Set(mailHand.map((h) => base(h.slug))).size) + ' businesses were handed to the mail queue (sent-night.jsonl); ' + num(obCancelled.length) + ' of those mails were cancelled before sending' + (obOther.length ? ' and ' + obOther.length + ' are in another state (' + tallyTxt(obOther.map((r) => String(r.status))) + ')' : '') + '. Other channels, rows not marked failed: ' + (tallyTxt(handoffs.filter((h) => h.ok !== false && !isMail(String(h.to || ''))).map((h) => String(h.to).split(':')[0])) || 'none') + '.' : 'mailq could not be read.')
row('opened', 'Owners who opened their page', [thuSent === '0' ? '0' : null, SUBSRC + ' (nothing was sent, so nothing could be opened)'],
  [opens.length ? num(owner) + ' (' + num(firstOpen.size) + ' first opens on record, ' + num(machine) + ' of them under a minute after the mail left: machines)' : null, 'RUNS/outreach/opens.jsonl, rows marked auto left out, against mailq sent_at', RUNS + '/outreach/opens.jsonl'], 'An open is a page load, not a play or a click on Buy. Detail: demo/train-learning.md.')
row('payments', 'Payments and EUR', [thuTest ? '0 real (CREEM in test mode)' : null, SUBSRC], [creem?.totals ? num(creem.totals.totalPayments ?? NaN) + ' payments, revenue ' + num(creem.totals.totalRevenue ?? NaN) + (creemLive ? ' (CREEM live store)' : ' (CREEM TEST store)') + (creemTx ? ', ' + creemTx.length + ' transactions listed' : '') : null, 'bun creem/cli.ts stats' + (creemTx ? ' and transactions' : '') + ' against ' + String(creemCfg.baseUrl || 'unknown base URL') + ' (RUNS/env/creem.json)', RUNS + '/env/creem.json'], 'CREEM gives revenue in the smallest currency unit; it is 0 either way while there is no payment.')
row('per_hour', 'Films passed per hour', [isFinite(thuPerH) ? thuPerH.toFixed(1) + ' (' + dts.length + ' films first passed over ' + thuSpanH.toFixed(1) + ' h)' : null, 'RUNS/films/done.jsonl, rows up to the submission at 15:18 UTC: distinct films over the time from the first to the last'],
  [state ? (passed.length / hours).toFixed(1) + ' over the whole run (' + hours.toFixed(1) + ' h), ' + lastH + ' in the last 60 min' : null, S_STATE + ': passed films over the time since started_at; ended_at in the last hour', STATE], 'Thursday\'s figure is our own division from Thursday\'s rows; nobody reported it on Thursday.')
row('minutes', 'Median minutes per film', tok('MIN_PER_AD'), [passed.length ? med(passed.map((f) => f.minutes)).toFixed(1) + ' from its last start to the verdict; ' + med(finished.map(stageMin)).toFixed(1) + ' of stage time over all rounds' : null, S_STATE + ' passed films minutes; sum of t (stage seconds) over ' + finished.length + ' finished films', STATE], 'Not the same clock on both days: Thursday is the ledger\'s median per ad, one film at a time by hand; now ' + (state?.conc ?? '?') + ' run at once.')
row('gpu_usd', 'GPU USD per film', [TT.GPU_COST?.value && TT.GPU_JOBS?.value ? 'not measured per film (' + TT.GPU_COST.value + ' of GPU job time over ' + TT.GPU_JOBS.value + ' jobs of every kind)' : null, tok('GPU_COST')[1]],
  [gpuUsd.length ? (gpuUsd.reduce((a, b) => a + b, 0) / gpuUsd.length).toFixed(2) + ' mean over ' + gpuUsd.length + ' finished films (sum ' + gpuUsd.reduce((a, b) => a + b, 0).toFixed(0) + ')' : null, S_STATE + ' gpu_usd of passed and failed films (the shots stage, as gl make counts it)', STATE], 'Job time on the LTX machines, not rented time. Rented: ' + (watch.verda ? 'USD/EUR ' + Object.values(watch.verda).reduce((a: number, v: any) => a + (v.spent_since_start || 0), 0).toFixed(0) + ' spent since the watch started, across ' + Object.keys(watch.verda).length + ' Verda accounts (RUNS/watch/status.json, mixed currencies added as they are)' : NM) + '.')
row('in_flight', 'Films in flight at once', [null, 'no source: Thursday\'s films were started one at a time'], [state ? num(running.length) + ' now (ceiling ' + (state.conc ?? '?') + '; the highest ceiling the run set itself was ' + num(peakConc) + ')' : null, S_STATE + ' films with state running, and conc; RUNS/pipeline/night/metrics.jsonl max conc', RUNS + '/pipeline/night/metrics.jsonl'], lastM.gpu_n != null ? 'LTX 2.5 machines answering now: ' + lastM.gpu_n + '; render farm cores: ' + (lastM.farm_cores ?? NM) + ' (metrics.jsonl, last row).' : '')
row('rejections', 'Critic rejections by reason', [null, 'no source: Thursday kept no tally of rejected films'], [state ? num(ql.length) + ' of ' + num(passed.length + failed.length) + ' ended films: ' + tallyTxt(ql.map((k) => k.key)) : null, S_STATE + ' failed films, why and score read as failKind() in pipeline/night.ts does', STATE], 'Infrastructure fails: ' + (inf.length ? tallyTxt(inf.map((k) => k.key)) : 'none') + '. Not started at all: ' + num(skipped.length) + ' (' + tallyTxt(skipped.map((f) => String(f.why || '').replace(/\(.*$/, '').replace(/:.*$/, '').trim().slice(0, 40))) + ').')
row('countries', 'Countries reached by mail', [thuSent === '0' ? '0' : null, SUBSRC + ' (nothing was sent)'], [outbox ? num(countries.filter(([c]) => c !== 'unknown').length) + ': ' + countries.map(([c, n]) => c + ' ' + n).join(', ') : null, 'mailq outbox (sent) joined to RUNS/outreach/sendlist.json country', RUNS + '/outreach/sendlist.json'])
row('bounce', 'Bounce rate', [thuSent === '0' ? 'none (nothing was sent)' : null, SUBSRC], [replies && obSent.length ? (100 * bounces / obSent.length).toFixed(1) + ' % (' + bounces + ' bounces on ' + num(obSent.length) + ' mails sent)' : null, 'mailq replies ' + CAMPAIGN + ' --all, category bounce, over mailq outbox status sent'], replies ? 'All inbound on the campaign: ' + repCat.map(([k, n]) => n + ' ' + k).join(', ') + '.' : '')
row('holds', 'Films held back before sending', [null, 'no source: Thursday had no send step, so no check before it'], [holdReasons.length || blockedRows ? num(hrHold) + ' held and ' + num(hrRel) + ' looked at and released (hold-reasons.tsv); ' + num(holdTxt) + ' on hold.txt now; ' + num(blockedRows) + ' send rows with a hard block; ' + num(passed.filter((f) => f.hold).length) + ' passed films flagged hold by the film run' : null, 'RUNS/outreach/hold-reasons.tsv, hold.txt, sendlist.json hard_blocker; ' + S_STATE + ' hold', RUNS + '/outreach/hold-reasons.tsv'], 'The four counts overlap; they are not added up.')
row('real_money', 'Real money spent (USD)', [null, 'no source in Thursday\'s files'], [realMoney.length ? realMoney.reduce((a, r) => a + (+r.usd || 0), 0).toFixed(2) + (watch.real_money?.cap ? ' of a ' + watch.real_money.cap + ' cap' : '') : null, 'RUNS/watch/real-money.jsonl, sum of usd', RUNS + '/watch/real-money.jsonl'], 'Credits (Verda, Keenable, seats) are not in this row.')

// ---------- learning ----------
let learning: any = null
if (!process.argv.includes('--no-learning')) {
  const r = spawnSync('python3', [HERE + 'train-learning.py'], { cwd: '/tmp', timeout: 300000, maxBuffer: 64 << 20 })
  try { const o = r.stdout.toString(); learning = JSON.parse(o.slice(o.indexOf('{'))) } catch { learning = { error: 'train-learning.py gave no result: ' + r.stderr?.toString().slice(-300) } }
}

// ---------- write ----------
const out = { note: 'Written by bun demo/numbers-train.ts. Every value is read at read_at from its source; "not measured" means no source exists. No business name, slug or address is in this file.', read_at: iso(now), thursday_measured_at: thuJ.measured_at || null, rows, learning: learning ? { read_at: learning.read_at, businesses_mailed: learning.businesses, owner_opens: learning.owner_opens, machine_opens: learning.machine_opens, findings: learning.findings, stage: learning.stage, no_difference: learning.no_difference, charts: learning.charts, error: learning.error } : null }
fs.writeFileSync(HERE + 'numbers-train.json', JSON.stringify(out, null, 1) + '\n')
const cell = (s: string) => String(s).replace(/\|/g, '/').replace(/\n/g, ' ')
const eet = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Helsinki', hour: '2-digit', minute: '2-digit', hour12: false }).format(now)
const L: string[] = []
L.push('# Thursday\'s submission against now', '',
  'Written by `bun demo/numbers-train.ts` on ' + iso(now).slice(0, 16).replace('T', ' ') + ' UTC (' + eet + ' EET). Run it again to refresh every number; run it at 16:30 EET to freeze them for the submission. RUNS = `' + RUNS + '`.', '',
  'Thursday\'s column comes from Thursday\'s own files: `demo/numbers.json` (measured ' + thuAt + ') and the form text in `SUBMISSION.md`. Where Thursday left no source, the cell says "not measured". Nothing is typed in by hand.', '',
  '| | Thursday 3.12. | Now |', '|---|---|---|', ...rows.map((r) => '| **' + cell(r.what) + '** | ' + cell(r.thursday) + ' | ' + cell(r.now) + ' |'), '',
  '## Where each number comes from', '',
  '| row | source now | source last written (UTC) | read at (UTC) | Thursday\'s source | note |', '|---|---|---|---|---|---|',
  ...rows.map((r) => '| ' + cell(r.what) + ' | ' + cell(r.now_source) + ' | ' + (r.source_written ? r.source_written.slice(0, 16).replace('T', ' ') : 'live call') + ' | ' + r.read_at.slice(11, 19) + ' | ' + cell(r.thursday_source) + ' | ' + cell(r.note || '') + ' |'), '')
if (learning && !learning.error) {
  L.push('## What the night taught us (detail and charts: [train-learning.md](train-learning.md))', '', ...(learning.findings || []).map((f: string, i: number) => (i + 1) + '. ' + f), '', 'For the stage:', '', ...(learning.stage || []).map((s: string) => '- ' + s), '')
} else if (learning?.error) L.push('## Learning', '', cell(learning.error), '')
L.push('## What this does not show', '',
  '- Plays of the film and clicks on Buy: not read here. The pages began reporting them to PostHog on 4.12. (`pipeline/ph-sync.ts`, `frontend/src/analytics.ts`); this script does not query PostHog.',
  '- Whether a mail reached the inbox or the spam folder: not measured.',
  '- The owner pages were not opened by this script, on purpose.', '')
fs.writeFileSync(HERE + 'NUMBERS-TRAIN.md', L.join('\n'))
console.log(rows.map((r) => r.what.padEnd(52) + ' | ' + r.thursday.slice(0, 60).padEnd(60) + ' | ' + r.now).join('\n'))
console.log('\nwrote demo/numbers-train.json, demo/NUMBERS-TRAIN.md' + (learning && !learning.error ? ', demo/train-learning.md, ' + (learning.charts || []).length + ' charts in demo/train-charts/' : learning?.error ? '; learning failed: ' + learning.error : ''))
