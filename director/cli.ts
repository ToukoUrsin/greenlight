#!/usr/bin/env bun
// Greenlight director: storyboard | critique | pick | standin | check
import { ensurePool, usageLine } from './llm.ts'
import { log, loadDossier, loadStoryboard } from './lib.ts'

const [cmd, ...rest] = process.argv.slice(2)
const flags: Record<string, string | boolean> = {}
const pos: string[] = []
for (let i = 0; i < rest.length; i++) { const a = rest[i]; if (a.startsWith('--')) { const k = a.slice(2); const v = rest[i + 1]; if (v && !v.startsWith('--')) { flags[k] = v; i++ } else flags[k] = true } else pos.push(a) }
const usage = 'usage:\n  bun director/cli.ts storyboard SLUG [--template smb-product|tech-launch] [--fast] [--shots N] [--out FILE] [--no-plan]   (--fast: one call, 4 shots, about 12 s; with plan/PLAN.md the board is written from that plan)\n  bun director/cli.ts rescene SLUG|--all   (rewrite blockout scenes in the blender lane schema, move 3d shots to i2v while blender has no hero; changes only those shots)\n  bun director/cli.ts all [--concurrency 3] [--fast] [--force] [--keep-stale]   (every dossier without a storyboard, and every board that no longer passes against its dossier)\n  bun director/cli.ts critique SLUG [--file final.mp4] [--dry]\n  bun director/cli.ts pick SLUG SHOT_ID\n  bun director/cli.ts retime SLUG       (adopt audio/grid.json: t0, dur, beats, drop, music file; no model)\n  bun director/cli.ts check SLUG|--all  (validate storyboards against the dossier as it is now, no model)\n  bun director/cli.ts hooktype SLUG|--all  (name the hook type of boards that have none: adds Storyboard.hook_type, nothing else)\n  bun director/cli.ts outcome SLUG [--write] [--side] [--board FILE]   (score versions of each i2v shot with the ads-train words critic; no model, about 2 s. Without --write prints the table and changes nothing. --write stores outcome on the shots, or only RUNS/biz/SLUG/outcome.json when a film exists or is being made; --side forces the side file)\n  bun director/cli.ts standin           (write the stand-in dossier standin-roastery)'

/** A slug another agent is working on: a live pipeline lock, a studio bundle, or a film-workflow claim. The director does not rewrite its board unasked. */
function busy(slug: string): string | false {
  const fs = require('node:fs'), path = require('node:path'), RUNS = process.env.GL_RUNS ?? '/bulk3/runs/arctichack', dir = path.join(RUNS, 'biz', slug)
  try { const pid = Number(String(fs.readFileSync(path.join(dir, '.gl.lock'), 'utf8')).match(/\d+/)?.[0]); if (pid && fs.existsSync('/proc/' + pid)) return 'pipeline lock (pid ' + pid + ')' } catch {}
  if (fs.existsSync(path.join(dir, 'studio.bundle.json')) || fs.existsSync(path.join(dir, 'studio'))) return 'studio film'
  try { if (fs.readdirSync(path.join(RUNS, 'films', 'claims')).some((f: string) => f.replace(/\..*$/, '') === slug)) return 'film workflow claim' } catch {}
  try { if (fs.readFileSync(path.join(RUNS, 'pipeline', 'protected.txt'), 'utf8').split(/\s+/).includes(slug)) return 'protected' } catch {}
  if (FILM_SLUGS.includes(slug)) return 'greenlight-films slug'
  return false
}
const FILM_SLUGS = 'xocolab teetao cafetoria ekberg slurp piilola stadinpanimo vegaliciouspastry studiomuoto kaiuku kakkugalleria goodlifecoffee leipomovayrynen lumikajo kaffaroastery'.split(' ')

try {
  if (cmd === 'storyboard' && pos[0]) {
    ensurePool()
    const { storyboard } = await import('./storyboard.ts')
    const r = await storyboard(pos[0], { template: flags.template as any, fast: !!flags.fast, noPlan: !!flags['no-plan'], out: flags.out as string | undefined, shots: flags.shots ? Number(flags.shots) : undefined })
    const errs = r.issues.filter(i => i.level === 'error')
    const sb: any = r.storyboard
    console.log(JSON.stringify({ ok: !errs.length, slug: pos[0], file: r.file, seconds: r.seconds, duration_s: sb.duration_s, bpm: sb.music.bpm, shots: sb.shots.map((s: any) => s.id + ':' + s.type + ':' + s.beats + 'b'), winner: sb.director?.winner, hook: sb.hook, list_price_usd: sb.director?.list_price_usd, issues: r.issues }, null, 2))
    console.log(usageLine({ stage: 'storyboard', seconds: r.seconds }))
    process.exit(errs.length ? 2 : 0)
  } else if (cmd === 'critique' && pos[0]) {
    ensurePool()
    const { critique } = await import('./critique.ts')
    const r = await critique(pos[0], { file: flags.file as string | undefined, dry: !!flags.dry })    // --dry: judge without replacing critique.json (writes director/critique-dry/critique.json)
    console.log(JSON.stringify(r, null, 2))
    console.log(usageLine({ stage: 'critique', seconds: r.seconds }))
    process.exit(r.pass ? 0 : 2)
  } else if (cmd === 'pick' && pos[0] && pos[1]) {
    ensurePool()
    const { pick } = await import('./pick.ts')
    const r = await pick(pos[0], pos[1])
    console.log(JSON.stringify(r, null, 2))
    console.log(usageLine({ stage: 'pick', seconds: r.seconds }))
  } else if (cmd === 'check' && flags.all) {
    // every storyboard against its dossier as it is now (the hunter lane rewrites dossiers; a board made from an older one goes stale)
    const { validate } = await import('./validate.ts')
    const { readdirSync, existsSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { RUNS } = await import('./lib.ts')
    const { gridProblems } = await import('./retime.ts')
    const rows = readdirSync(join(RUNS, 'biz')).filter(s => !s.startsWith('_') && existsSync(join(RUNS, 'biz', s, 'storyboard.json')) && existsSync(join(RUNS, 'biz', s, 'dossier.json'))).map(s => { try { const sb: any = loadStoryboard(s); const e = [...validate(sb, loadDossier(s)).filter(i => i.level === 'error').map(i => i.where + ': ' + i.msg.slice(0, 160)), ...(sb.director?.retime ? gridProblems(sb, sb.director.retime.planned_dur ?? []) : []).map(p => 'retime: ' + p.slice(0, 160))]; return { slug: s, ok: !e.length, in_production: busy(s), errors: e } } catch (x) { return { slug: s, ok: false, in_production: busy(s), errors: [String(x).slice(0, 140)] } } })
    console.log(JSON.stringify({ boards: rows.length, ok: rows.filter(r => r.ok).length, stale_or_invalid: rows.filter(r => !r.ok) }, null, 2))
    process.exit(rows.every(r => r.ok) ? 0 : 2)
  } else if (cmd === 'check' && pos[0]) {
    const { validate } = await import('./validate.ts')
    const sb: any = loadStoryboard(pos[0])
    const issues = validate(sb, loadDossier(pos[0]))
    const { gridProblems } = await import('./retime.ts')
    const problems: string[] = sb.director?.retime ? gridProblems(sb, sb.director.retime.planned_dur ?? []) : []      // what the audio grid broke, judged on the board as it is now
    const ok = !issues.some(i => i.level === 'error') && !problems.length
    console.log(JSON.stringify({ ok, retime_problems: problems, issues }, null, 2))
    process.exit(ok ? 0 : 2)
  } else if (cmd === 'all') {
    // every dossier in RUNS/biz that has no storyboard yet (or all with --force), N at a time, each in its own process
    const { readdirSync, existsSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { RUNS } = await import('./lib.ts')
    const { validate } = await import('./validate.ts')
    // a board is redone when it is missing, or when it no longer passes against the dossier as it is now (the hunter lane rewrites dossiers)
    const stale = (s: string) => { try { return validate(loadStoryboard(s), loadDossier(s)).some(i => i.level === 'error') } catch { return true } }
    // a stale board whose shots are already rendered is left alone (its ad is in production; the pipeline decides when to redo it) unless --force
    const inProduction = (s: string) => existsSync(join(RUNS, 'biz', s, 'final.mp4')) || existsSync(join(RUNS, 'biz', s, 'shots'))
    const slugs = readdirSync(join(RUNS, 'biz')).filter(s => !s.startsWith('_') && !s.startsWith('standin') && existsSync(join(RUNS, 'biz', s, 'dossier.json')) && (flags.force || !existsSync(join(RUNS, 'biz', s, 'storyboard.json')) || (!flags['keep-stale'] && stale(s) && (!inProduction(s) || (log('all: stale but in production, left alone:', s), false))))).filter(s => { const b = flags.force === 'really' ? false : busy(s); if (b) log('all: left alone (' + b + '):', s); return !b })
    log('all:', slugs.length, 'to make:', slugs.join(' '))
    const n = Number(flags.concurrency ?? 3)
    const results: any[] = []
    let next = 0
    const worker = async () => { while (next < slugs.length) { const slug = slugs[next++]; const t = Date.now(); const p = Bun.spawn([process.execPath, import.meta.path, 'storyboard', slug, ...(flags.fast ? ['--fast'] : [])], { stdout: 'pipe', stderr: 'inherit' }); const out = await new Response(p.stdout).text(); const code = await p.exited; results.push({ slug, ok: code === 0, exit: code, seconds: +((Date.now() - t) / 1000).toFixed(1), usage: out.split('\n').find(l => l.startsWith('GL_USAGE')) }); log('all:', slug, code === 0 ? 'ok' : 'exit ' + code) } }
    await Promise.all(Array.from({ length: Math.min(n, slugs.length) }, worker))
    console.log(JSON.stringify({ made: results.length, results }, null, 2))
  } else if (cmd === 'rescene' && (pos[0] || flags.all)) {
    ensurePool()
    const { rescene, resceneAll } = await import('./rescene.ts')
    const r = flags.all ? await resceneAll() : await rescene(pos[0])
    console.log(JSON.stringify(r, null, 2))
    console.log(usageLine({ stage: 'rescene' }))
  } else if (cmd === 'hooktype' && (pos[0] || flags.all)) {
    ensurePool()
    const { hooktype, hooktypeAll } = await import('./hooktype.ts')
    console.log(JSON.stringify(flags.all ? await hooktypeAll(Number(flags.concurrency ?? 8)) : await hooktype(pos[0]), null, 2))
    console.log(usageLine({ stage: 'hooktype' }))
  } else if (cmd === 'retime' && pos[0]) {
    const { retime } = await import('./retime.ts')
    console.log(JSON.stringify(retime(pos[0]), null, 2))
  } else if (cmd === 'outcome' && pos[0]) {
    const { outcomeCmd } = await import('./outcome.ts')
    const { validate } = await import('./validate.ts')
    const r: any = outcomeCmd(pos[0], { write: !!flags.write, side: !!flags.side, board: flags.board as string | undefined, check: (sb, d) => validate(sb, d, { plan: sb?.director?.mode === 'plan', fast: sb?.director?.mode === 'fast' }) })
    if (!r.ok) { console.log(JSON.stringify(r, null, 2)); process.exit(2) }
    console.log(r.table)
    console.log(JSON.stringify({ ok: true, slug: r.slug, shots: r.shots, film: r.film, mode: r.mode, file: r.file, seconds: r.seconds, scorer: (await import('./outcome.ts')).SCORER }, null, 2))
  } else if (cmd === 'standin') {
    const { writeStandin } = await import('./standin.ts')
    console.log(writeStandin())
  } else { console.log(usage); process.exit(1) }
} catch (e: any) {
  log('FAILED:', e?.stack ?? String(e))
  process.exit(1)
}
