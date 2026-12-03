// critique: look at frames of a finished final.mp4 and return pass/fail with fix notes. The pipeline's quality gate.
import { join, isAbsolute } from 'node:path'
import { existsSync, mkdirSync, copyFileSync, readFileSync } from 'node:fs'
import { ask, MODELS, usage, costUsd } from './llm.ts'
import { bizDir, brief, ffprobe, loadDossier, log, prompt, readJson, writeJson, RUNS, sh, deepBrief, planMd as readPlan } from './lib.ts'
import { frame, sheet, loudness } from './vision.ts'
import type { Storyboard } from '../contracts/types.ts'

const S = { type: 'string' } as const, N = { type: 'number' } as const
const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })
const SCHEMA = obj({
  seen: { type: 'string' },
  scores: obj({ hook: N, product: N, realism: N, type: N, cohesion: N, claims: N, end_card: N }),
  on_screen_text: { type: 'array', items: obj({ t: N, text: S, ok: { type: 'boolean' }, evidence_id: S, note: S }) },
  fixes: { type: 'array', items: obj({ shot_id: S, t: N, severity: { type: 'string', enum: ['blocker', 'major', 'minor'] }, lane: { type: 'string', enum: ['director', 'editor', 'ltx', 'wan', 'blender', 'audio', 'hunter'] }, issue: S, fix: S }) },
  moving_shots: N, shots_total: N,
  hook_paid_off: { type: 'boolean' },
  ship: { type: 'boolean' },
  verdict: S,
})

/** Measured, not judged: stretches where the picture does not change at all, and stretches of black. */
export function freezes(file: string): { frozen: { t0: number; t1: number }[]; black: { t0: number; t1: number }[] } {
  const r = sh('ffmpeg', ['-v', 'info', '-nostats', '-i', file, '-vf', 'scale=270:480,freezedetect=n=0.002:d=0.9,blackdetect=d=0.25:pic_th=0.98:pix_th=0.06', '-an', '-f', 'null', '-'], { timeout: 120_000 })
  const frozen: { t0: number; t1: number }[] = [], black: { t0: number; t1: number }[] = []
  let start: number | null = null
  for (const l of r.out.split('\n')) {
    const a = l.match(/freeze_start: ([\d.]+)/), b = l.match(/freeze_end: ([\d.]+)/), k = l.match(/black_start:([\d.]+) black_end:([\d.]+)/)
    if (a) start = Number(a[1])
    if (b && start != null) { frozen.push({ t0: start, t1: Number(b[1]) }); start = null }
    if (k) black.push({ t0: Number(k[1]), t1: Number(k[2]) })
  }
  if (start != null) frozen.push({ t0: start, t1: 1e9 })
  return { frozen, black }
}

export interface Critique { slug: string; file: string; pass: boolean; wall?: boolean; fail_reasons?: string[]; score: number; scores: Record<string, number>; tech: Record<string, unknown>; tech_issues: string[]; fixes: any[]; on_screen_text: any[]; verdict: string; seen: string; sheets: string[]; seconds: number; list_price_usd: number; at: string }

export async function critique(slug: string, opts: { file?: string; dry?: boolean } = {}): Promise<Critique> {
  const T0 = Date.now()
  const dir = bizDir(slug)
  const file = opts.file ? (isAbsolute(opts.file) ? opts.file : join(dir, opts.file)) : join(dir, 'final.mp4')
  if (!existsSync(file)) throw new Error('no film at ' + file)
  const d = loadDossier(slug)
  const sbPath = join(dir, 'storyboard.json')
  const sb: Storyboard | null = existsSync(sbPath) ? readJson<Storyboard>(sbPath) : null
  // a studio film is written by a film agent from the board; it keeps the concept, not the board's shot clock, so it is judged on even parts
  const studio = existsSync(join(dir, 'studio.bundle.json')) && /\/final\.mp4$/.test(file)
  const out = join(dir, 'director', opts.dry ? 'critique-dry' : 'critique'); mkdirSync(out, { recursive: true })

  // deterministic checks
  const p = ffprobe(file), loud = loudness(file)
  const tech_issues: string[] = []
  // SPEC 14:10 EET: every film has a vertical and a wide cut; the wide one is judged with --file out/final-16x9.mp4
  if (!(p.w === 1080 && p.h === 1920) && !(p.w === 1920 && p.h === 1080)) tech_issues.push('frame is ' + p.w + 'x' + p.h + ', must be 1080x1920 or 1920x1080')
  if (Math.abs(p.fps - 30) > 0.1) tech_issues.push('fps is ' + p.fps.toFixed(2) + ', must be 30')
  if (p.dur < 11.9 || p.dur > 20.1) tech_issues.push('duration is ' + p.dur.toFixed(2) + ' s, must be 12 to 20 s')
  if (!p.audio) tech_issues.push('no audio stream')
  else if (loud.mean_db != null && loud.mean_db < -45) tech_issues.push('audio is near silent (mean ' + loud.mean_db + ' dB)')
  // a hot peak is a one-line fix in the mix, not a reason to throw a film away: it becomes a note for the editor (see below)
  const tech_notes: string[] = []
  if (p.audio && loud.max_db != null && loud.max_db > -0.1) tech_notes.push('audio peaks at ' + loud.max_db + ' dB: limit the mix to -1 dBTP (ffmpeg alimiter=limit=0.89 or loudnorm TP=-1)')
  const fz = freezes(file)
  const sbShots: any[] = studio ? [] : sb?.shots ?? []
  const lastShot = sbShots[sbShots.length - 1]
  const frozenShots: string[] = []
  for (const f of fz.frozen) {
    const t1 = Math.min(f.t1, p.dur)
    for (const s of sbShots) {
      const ov = Math.min(t1, s.t0 + s.dur) - Math.max(f.t0, s.t0)
      // the end card and a pure type card may hold; a shot built on a photo or a generated clip may not
      if (ov >= 0.9 && s !== lastShot && (s.type !== 'type') && !(s.type === 'mg' && !s.source_image)) frozenShots.push(s.id + ' (' + s.type + ') shows one unmoving frame for ' + ov.toFixed(1) + ' s from ' + Math.max(f.t0, s.t0).toFixed(1) + ' s')
    }
    if (!sbShots.length && t1 - f.t0 >= 2 && t1 < p.dur - 3.5) frozenShots.push('the picture does not move from ' + f.t0.toFixed(1) + ' to ' + t1.toFixed(1) + ' s')
  }
  for (const f of frozenShots) tech_issues.push('frozen frame: ' + f)
  for (const b of fz.black) if (b.t1 > 0.25 && b.t1 - Math.max(b.t0, 0.2) >= 0.25) tech_issues.push('black frames from ' + b.t0.toFixed(2) + ' to ' + b.t1.toFixed(2) + ' s')

  // sheets: the first second, two frames per shot, the hero and the end card large
  const shots = sb?.shots?.length && !studio ? sb.shots : Array.from({ length: 8 }, (_, i) => ({ id: 'part' + (i + 1), t0: (p.dur / 8) * i, dur: p.dur / 8 } as any))
  const sheets: string[] = []
  const s1 = sheet(file, [0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.5, 2.0].map(t => ({ t: Math.min(t, p.dur - 0.05), label: t.toFixed(1) + 's' })), join(out, 'first-second.jpg'), { cols: 4, w: 320 })
  if (s1) sheets.push(s1)
  const times = shots.flatMap((s: any) => [0.2, 0.55, 0.9].map(f => ({ t: Math.min(s.t0 + s.dur * f, p.dur - 0.05), label: s.id + ' ' + (s.t0 + s.dur * f).toFixed(1) + 's' })))
  for (let i = 0; i < times.length; i += 12) { const s2 = sheet(file, times.slice(i, i + 12), join(out, 'shots-' + (i / 12 + 1) + '.jpg'), { cols: 6, w: 260 }); if (s2) sheets.push(s2) }
  const hero: any = shots.find((s: any) => s.role === 'hero') ?? (studio && sb?.music?.drop_s ? { id: 'drop', t0: Math.min(sb.music.drop_s, p.dur - 2), dur: 1.5 } : shots[Math.floor(shots.length / 2)])
  const big: string[] = []
  const hf = join(out, 'hero.jpg'); if (frame(file, hero.t0 + hero.dur * 0.6, hf, 720, 'hero ' + hero.id)) big.push(hf)
  const ef = join(out, 'end.jpg'); if (frame(file, Math.max(0, p.dur - 0.6), ef, 720, 'end card')) big.push(ef)
  const qs: any = shots.find((s: any) => s.overlay?.kind === 'quote')
  if (qs) { const qf = join(out, 'quote.jpg'); if (frame(file, qs.t0 + qs.dur * 0.7, qf, 720, 'quote ' + qs.id)) big.push(qf) }
  const review = join(RUNS, 'review', 'director'); mkdirSync(review, { recursive: true })
  for (const s of [...sheets, ...big]) { try { copyFileSync(s, join(review, slug + '-critique-' + s.split('/').pop())) } catch {} }

  const planMd = readPlan(slug, 12000)   // plan/V2.md when it exists, else plan/PLAN.md
  const plan = sb ? (studio ? 'THE DIRECTOR\'S PLAN (a film agent wrote this film as code from it and may have departed from the shot list and the timings; the tiles are labelled by even parts of the film, not by these shots. Judge the film; hold it to the plan\'s hook, look, claims and end card):\nhook: ' : 'THE STORYBOARD IT WAS CUT FROM:\nhook: ') + sb.hook + '\nlook: ' + JSON.stringify(sb.look) + '\npalette: ' + JSON.stringify(sb.palette) + '\nshots:\n' + sb.shots.map((s: any) => '- ' + s.id + ' ' + s.t0.toFixed(2) + '-' + (s.t0 + s.dur).toFixed(2) + ' s | ' + s.type + (s.role ? ' | ' + s.role : '') + (s.source_image ? ' | from ' + s.source_image : '') + (s.overlay && s.overlay.kind !== 'none' ? ' | overlay ' + s.overlay.kind + ': "' + (s.overlay.text ?? '') + '"' + (s.overlay.attribution ? ' (' + s.overlay.attribution + ')' : '') : '')).join('\n') + '\nend card: ' + JSON.stringify(sb.end_card) : 'No storyboard on disk; judge the film on its own.'
  const r = await ask<any>({
    label: 'critique', model: MODELS.check, effort: 'high', system: prompt('system'), schema: SCHEMA,
    parts: ['DOSSIER (source of truth for every claim):\n' + brief(d), ...(deepBrief(slug, 5000) ? ['\nDEEP RESEARCH BRIEF (its d-ids are valid evidence too):\n' + deepBrief(slug, 5000)] : []), '\n' + plan, ...(planMd ? ['\nTHE DECIDED PLAN (plan/PLAN.md, written by the plan stage: five strategists, three judges, a creative director; the film agent was told to realise it, so hold the film to its hook, its lines, its language and its end card):\n' + planMd] : []),
      '\nMEASURED ON THE FILE (ffmpeg, not an opinion): ' + (fz.frozen.length ? 'the picture is completely still during ' + fz.frozen.map(f => f.t0.toFixed(1) + ' to ' + Math.min(f.t1, p.dur).toFixed(1) + ' s').join(', ') : 'no fully frozen stretch of 0.9 s or more') + '; ' + (fz.black.length ? 'black frames during ' + fz.black.map(f => f.t0.toFixed(1) + ' to ' + f.t1.toFixed(1) + ' s').join(', ') : 'no black stretch') + '.',
      '\nFRAMES OF THE FINISHED FILM (' + p.dur.toFixed(2) + ' s, ' + p.w + 'x' + p.h + '). Each tile is labelled with its shot id and time.',
      ...sheets.flatMap(s => [{ text: 'Contact sheet ' + s.split('/').pop() + ':' }, { image: s }]),
      ...big.flatMap(s => [{ text: 'Large frame ' + s.split('/').pop() + ':' }, { image: s }]),
      '\nTASK: you are the last pair of eyes before this ad is shown to the business owner with a EUR 99 price on it. Look at every tile. You cannot hear the sound; do not judge it.\n' +
      'Write "seen": what is really on screen, shot by shot, in plain words (two or three sentences in all).\n' +
      'Score 0 to 10 (10 = a studio made this; 7 = holds in a paid placement; below 5 = would embarrass us):\n' +
      '- hook: does the first second stop a thumb, sound off? The first second must be moving footage of the real product with the hook words (if any) readable by 0.6 s. A type-only card, a flat colour card, a logo, a dim or washed-out photo under text, or words still building after 1 s: 4 or less. If the hook words on screen name or praise a product and that product is not on screen within the first 4 seconds: 5 or less, and a major note for the director.\n- product: is the real product intact and recognisable in every shot (no melted shapes, no changed packaging, no garbled label)?\n- realism: does it play as a film? Do the generated shots look like real footage (no AI shimmer, warped geometry, extra objects, plastic surfaces), and does every shot move? Compare the three tiles of each shot: if they are the same picture with only type changing, that shot is a frozen still. A film where half or more of the picture shots are frozen stills is a slideshow: realism 4 or less and a blocker.\n- type: is every word of on-screen type legible on a phone, inside the safe area (not under the top 10% or bottom 15%), spelled right, and not covering the product? Is any text made of model pixels (garbled letters)?\n- cohesion: does the whole film read as one brand (palette, grade, type, motion) and match the look?\n- claims: is every word on screen backed by the dossier (quotes verbatim, rating and price only if the dossier has them)? 10 if all backed; 0 if any claim is invented.\n- end_card: are the business name, URL and one call to action there and readable?\n' +
      'on_screen_text: every piece of text you can read, with the time, whether it is ok, the evidence id from the dossier or the deep research that backs it ("" for a name, a URL or a plain call to action), and a note if it is not ok (misspelt, cut off, not in the dossier, differs from the storyboard).\n' +
      'fixes: concrete fix notes, most severe first. severity blocker = must not ship (invented or garbled text, broken product, black or frozen frames, missing end card, illegible type); major = clearly hurts; minor = polish. lane = who fixes it (director: storyboard or prompt change; editor: type, layout, timing, grade; ltx / wan: regenerate that shot; blender; audio; hunter: better source photo). Each fix says exactly what to change.\n' +
      (planMd ? 'Language: the decided plan above sets the language of the words on screen. If its lines are in the business\'s own language (Swedish for a Stockholm shop, Finnish for a Finnish one), that language is right for this film and you do not ask for English; the fault is then a line in another language than the film\'s, or a line that departs from the plan\'s wording without reason. If the plan\'s lines are English, the rule below applies.\n' : '') +
      'Words on screen must be English' + (planMd ? ' (when the plan is in English)' : '') + ', except a verbatim customer quote in another language that has an English subtitle line with it. Finnish or Swedish copy with no English beside it is a blocker (lane director when the storyboard asked for it, else editor).\n' +
      'moving_shots / shots_total: of the picture shots (everything but pure type cards and the end card), how many really move, and how many there are.\n' +
      'hook_paid_off: false when the hook words ON SCREEN name or praise a product that the first 4 seconds do not show. Judge only the words on screen, not the rest of the review they were cut from; "coffee beans" is paid off by coffee beans.\n' +
      'ship: true only if you would put this film, exactly as it is, in front of the owner today with a EUR 99 price on it and expect them to think a studio made it. A film that plays as stills with type, opens on a bare card, shows a product the business does not sell, or has any garbled line or a line in the wrong language for this film is ship false.\n' +
      'verdict: one sentence.'],
  })
  const sc = r.scores as Record<string, number>
  const vals = Object.values(sc)
  const score = +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2)
  const blockers = r.fixes.filter((f: any) => f.severity === 'blocker').length
  const majors = (r.fixes ?? []).filter((f: any) => f.severity === 'major').length
  // three or more major notes is not an ad the owner should see, whatever the mean says (ekberg passed at 7.14 with a frozen hero and an unpaid hook)
  for (const n of tech_notes) r.fixes.push({ shot_id: '', t: 0, severity: 'minor', lane: 'editor', issue: n.split(':')[0], fix: n })
  // the mean alone let slideshows through (ekberg passed at 7.71 while its own verdict said it should not reach the owner). Each of these fails a film on its own.
  const said = (r.verdict + ' ' + (r.fixes ?? []).filter((f: any) => f.severity !== 'minor').map((f: any) => f.issue).join(' ')).toLowerCase()
  const reasons: string[] = [...tech_issues]
  if (blockers) reasons.push(blockers + ' blocker note(s)')
  if (majors > 2) reasons.push(majors + ' major notes (at most 2)')
  if (Math.min(...vals) < 5) reasons.push('a score under 5 (' + Object.entries(sc).filter(([, v]) => v < 5).map(([k, v]) => k + ' ' + v).join(', ') + ')')
  if (sc.hook < 6) reasons.push('hook ' + sc.hook + ' (needs 6)')
  if (sc.realism < 6) reasons.push('realism ' + sc.realism + ' (needs 6)')
  if (sc.claims < 9) reasons.push('claims ' + sc.claims + ' (needs 9)')
  if (score < 7) reasons.push('mean ' + score + ' (needs 7.0)')
  if (r.ship === false) reasons.push('the reviewer would not show it to the owner')
  if (r.hook_paid_off === false) reasons.push('the hook names a product the first 4 seconds do not show')
  if (r.shots_total >= 2 && r.moving_shots / r.shots_total < 0.5) reasons.push('slideshow: only ' + r.moving_shots + ' of ' + r.shots_total + ' picture shots move')
  if (/should not reach the owner|must not ship|slideshow|frozen still|plays as (frozen )?stills/.test(said)) reasons.push('the review calls it frozen, a slideshow or not fit for the owner')
  const pass = !reasons.length
  const wall = pass && score >= 7.5         // SPEC 13:05 point 7: the Wall shows only films at 7.5 or more
  const res: Critique & { blockers: number; majors: number } & Record<string, unknown> = { slug, file, pass, wall, score, fail_reasons: reasons, blockers, majors, ship: r.ship, hook_paid_off: r.hook_paid_off, moving_shots: r.moving_shots, shots_total: r.shots_total, frozen: fz.frozen.map(f => ({ t0: f.t0, t1: Math.min(f.t1, p.dur) })), black: fz.black, tech_notes, scores: sc, tech: { ...p, ...loud }, tech_issues, fixes: r.fixes, on_screen_text: r.on_screen_text, verdict: r.verdict, seen: r.seen, sheets: [...sheets, ...big], seconds: +((Date.now() - T0) / 1000).toFixed(1), list_price_usd: +costUsd().toFixed(3), at: new Date().toISOString() }
  writeJson(opts.dry ? join(out, 'critique.json') : join(dir, 'critique.json'), res)
  log(slug, 'critique', pass ? 'PASS' : 'FAIL', 'score', score, pass ? '' : 'because: ' + reasons.join('; '))
  return res
}
