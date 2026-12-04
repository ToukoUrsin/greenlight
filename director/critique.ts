// critique: look at frames of a finished final.mp4 and return pass/fail with fix notes. The pipeline's quality gate.
import { join, isAbsolute } from 'node:path'
import { existsSync, mkdirSync, copyFileSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { ask, MODELS, usage, costUsd } from './llm.ts'
import { bizDir, brief, ffprobe, loadDossier, log, prompt, readJson, writeJson, RUNS, REPO, sh, deepBrief, planMd as readPlan, filmLang } from './lib.ts'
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
  hard: obj({ legal: S, standin_footage: S, other_brand_product: S, name_garbled: S, wrong_language: S, shop_closed: S }),
  verdict: S,
})

// a film the swarm made is also judged beside the reference sheets (see `born` in critique)
const SCHEMA_REF = obj({ ...(SCHEMA as any).properties, beside_reference: obj({ deck: { type: 'boolean' }, dark_by_design: { type: 'boolean' }, why: S }) })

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
  // A film the swarm made (studio/swarm-born.json, written by studio/cli.ts film) is judged beside the two best films and on the measured share of flat colour.
  // studio/WHAT_WORKED.md: this critic passed 1,694 of 1,932 films at a median of 7.71, slide decks among them, and never saw a best film beside the one it judged.
  // Films made before the swarm keep the rules they were made under (Touko 4 Dec: "only to the ones that haven't been started like properly").
  // GL_CRITIC_REFERENCE=1 judges any film this way.
  const born = existsSync(join(dir, 'studio', 'swarm-born.json')) || process.env.GL_CRITIC_REFERENCE === '1'
  const refDir = join(RUNS, 'review', 'what-worked')
  const refs = born ? ['bonkers36.jpg', 'viran60.jpg'].map(f => join(refDir, f)).filter(f => existsSync(f)) : []
  const deckRef = born && existsSync(join(refDir, 'night_keiki.jpg')) ? join(refDir, 'night_keiki.jpg') : ''
  let measured: any = null
  if (born) { const m = sh(join(REPO, 'studio', 'tools', 'offbox.sh'), ['--', 'python3', join(REPO, 'studio', 'tools', 'measure.py'), file, slug], { timeout: 300_000 }); try { measured = JSON.parse(m.out.split('\n').filter(l => l.startsWith('{"name"')).pop() || 'null') } catch {} }
  if (measured && typeof measured.flat_frac !== 'number') measured = null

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
  const L = filmLang(d)                  // the film's language: dossier.language
  // the film agent may put the business's own site words on screen (FILM_AGENT.md section 3), so the critic gets the same capture; without it every site fact the dossier
  // does not carry (a street address, a product price) was judged invented (4 Dec: 84 of 95 first verdicts failed on claims)
  let siteCopy = ''; if (studio) { for (const cdir of (() => { try { return readdirSync(join(dir, 'studio')).filter(x => /^capture\d*$/.test(x)).sort() } catch { return [] as string[] } })()) { try { const t = readFileSync(join(dir, 'studio', cdir, 'copy.md'), 'utf8').trim(); if (t) siteCopy += (siteCopy ? '\n\n' : '') + t } catch {} } siteCopy = siteCopy.slice(0, 16000) }
  const ltxCap = studio ? Number(process.env.GL_LTX_MAX_SHOTS || 0) || 0 : 0
  // a dealer on the ecom list (hunter/lib/ecom.ts show.card_dealer; rule there and in the night driver's note to the film agent: its own product photos as they are, stills only).
  // Until 4 Dec 02:55 UTC the legal check did not know that rule: 7 of 22 dealer films failed on it and 12 passed with the same kind of picture.
  const dealer = !!((d as any)?.show ?? (d as any)?.signals?.show)?.card_dealer
  // the shop's own currency (4 Dec 05:55 UTC: glidemonitors, an AUD shop, went out with 'From €528,95', brittanymyra, USD, with '€3.567,95', kitskinkind, AUD, with '€39,95':
  // the capture is taken from a session in Europe and their Shopify store converted the prices for that visitor)
  const shopCur = (() => { try { return (JSON.stringify(d).match(/"currency":\s*"([A-Z]{3})"/) || [])[1] || '' } catch { return '' } })()
  // the director's own note for this film (night line: RUNS/biz/SLUG/night-revise-note.txt, GL_REVISE_NOTE). Until 4 Dec 03:15 UTC the critic did not see it and
  // judged against the storyboard: thedelishdish was told to take an out-of-stock gift set out and then failed for 'the planned offer scene was dropped'.
  let dnote = studio ? String(process.env.GL_REVISE_NOTE || '').trim() : ''
  if (studio && !dnote) { try { const fs = readdirSync(dir).filter(f => /^night-revise-note(\.\d+\.done|\.txt)$/.test(f)).map(f => ({ f, t: statSync(join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t); if (fs[0]) dnote = readFileSync(join(dir, fs[0].f), 'utf8').trim() } catch {} }
  dnote = dnote.slice(0, 3000)
  const plan = sb ? (studio ? 'THE DIRECTOR\'S PLAN (a film agent wrote this film as code from it and may have departed from the shot list and the timings; the tiles are labelled by even parts of the film, not by these shots. Judge the film; hold it to the plan\'s hook, look, claims and end card):\nhook: ' : 'THE STORYBOARD IT WAS CUT FROM:\nhook: ') + sb.hook + '\nlook: ' + JSON.stringify(sb.look) + '\npalette: ' + JSON.stringify(sb.palette) + '\nshots:\n' + sb.shots.map((s: any) => '- ' + s.id + ' ' + s.t0.toFixed(2) + '-' + (s.t0 + s.dur).toFixed(2) + ' s | ' + s.type + (s.role ? ' | ' + s.role : '') + (s.source_image ? ' | from ' + s.source_image : '') + (s.overlay && s.overlay.kind !== 'none' ? ' | overlay ' + s.overlay.kind + ': "' + (s.overlay.text ?? '') + '"' + (s.overlay.attribution ? ' (' + s.overlay.attribution + ')' : '') : '')).join('\n') + '\nend card: ' + JSON.stringify(sb.end_card) : 'No storyboard on disk; judge the film on its own.'
  const r = await ask<any>({
    label: 'critique', model: MODELS.critique, effort: 'high', system: prompt('system'), schema: born ? SCHEMA_REF : SCHEMA,
    parts: ['DOSSIER (source of truth for every claim):\n' + brief(d), ...(deepBrief(slug, 5000) ? ['\nDEEP RESEARCH BRIEF (its d-ids are valid evidence too):\n' + deepBrief(slug, 5000)] : []),
      ...(siteCopy ? ['\nTHE BUSINESS\'S OWN SITE, as the film agent captured it for this film (the text of their pages; the film agent is allowed to use these words). A line, price, address, rating or offer that stands here in the same words and numbers is the business\'s own and is backed: evidence_id "site". It does not back a number that is not here, and it does not back a price shown beside a product other than the one it belongs to here:\n' + siteCopy] : []),
      ...(shopCur ? ['\nCURRENCY: this shop sells in ' + shopCur + ' (dossier' + ((d as any)?.country ? ', country ' + String((d as any).country) : '') + '). The site capture above was taken from a visitor session in Europe, and many shops convert their prices for the visitor (a /en-fi, /en-fr or /en-eu storefront that shows euros). A price on screen in another currency than ' + shopCur + ' is not what this owner charges: it is NOT backed, whatever the capture shows. Mark that on_screen_text line ok false, and write a blocker for the editor: the price in ' + shopCur + ' as the dossier\'s product list gives it for that product, or no price. Not a fault: a line of the shop\'s own that names more than one currency as their site writes it (free delivery over €30 / £30), and a price in ' + shopCur + ' that the capture shows converted. The same holds for the web address: /en-fi, /en-nl, /en-eu, /en-de and the like after the domain is the visitor\'s region, not the shop\'s address; an address on screen with such a path is a major for the editor (fix: the bare domain).'] : []),
      ...(dnote ? ['\nTHE DIRECTOR\'S NOTE FOR THIS FILM (written after the storyboard, for a revision round; where it departs from the storyboard or the plan, the note wins). What the note told the film agent to take out or change is not a fault: do not flag a shot, an offer, a price, a name or a spoken line as missing or dropped when the note asked for that, and do not ask for it back. The note lowers no bar: everything else is judged as usual, a claim still needs its evidence, and the hard checks stand:\n' + dnote] : []),
      ...(dealer ? ['\nDEALER: this business is a dealer (trading cards, comics, records, games, collectibles). What it sells is other companies\' products, and its own product photos carry their marks, characters, cover art and, on sports cards, players. The rule for such a shop: its own photos of packs, boxes, slabs, books and records are shown as they are, as stills with camera moves made in the edit. That is NOT a legal flag, also when a mark, a character or a player\'s picture on the product is large in frame because the product is. For a dealer hard.legal is only one of these (say which, and where): a licensed character, artwork or a real person generated, redrawn or animated by a video model (the art or the face itself moves, warps or changes between tiles); third-party art or a face cut out of the product and used as decoration or as the film\'s own graphic; another company\'s logo set in the film\'s own type or graphics as if the dealer were that company or its official partner (a product name on its own price line is fine).'] : []),
      ...(ltxCap ? ['\nGENERATED SHOTS: this film had a budget of ' + ltxCap + ' video-model shots. The plan\'s other picture slots are built by the film agent from the business\'s own photos with camera moves, cut-outs and type; that is as planned, not a fault, and you never ask for a clip to be generated for such a slot. The fault is a planned picture dropped altogether, a neighbouring shot stretched over its slot, or a photo that sits still: lane editor, and the fix builds that scene from the photo the plan names.'] : []), '\n' + plan, ...(planMd ? ['\nTHE DECIDED PLAN (plan/PLAN.md, written by the plan stage: five strategists, three judges, a creative director; the film agent was told to realise it, so hold the film to its hook, its lines, its language and its end card):\n' + planMd] : []),
      '\nMEASURED ON THE FILE (ffmpeg, not an opinion): ' + (fz.frozen.length ? 'the picture is completely still during ' + fz.frozen.map(f => f.t0.toFixed(1) + ' to ' + Math.min(f.t1, p.dur).toFixed(1) + ' s').join(', ') : 'no fully frozen stretch of 0.9 s or more') + '; ' + (fz.black.length ? 'black frames during ' + fz.black.map(f => f.t0.toFixed(1) + ' to ' + f.t1.toFixed(1) + ' s').join(', ') : 'no black stretch') + '.',
      '\nFRAMES OF THE FINISHED FILM (' + p.dur.toFixed(2) + ' s, ' + p.w + 'x' + p.h + '). Each tile is labelled with its shot id and time.',
      ...sheets.flatMap(s => [{ text: 'Contact sheet ' + s.split('/').pop() + ':' }, { image: s }]),
      ...big.flatMap(s => [{ text: 'Large frame ' + s.split('/').pop() + ':' }, { image: s }]),
      ...(refs.length ? [{ text: '\nREFERENCE SHEETS. These are NOT this film and not this business: they are contact sheets of two films a studio made for other subjects, and they are the class of picture this film is held to. In them every frame is a lit world or a lit object seen through a lens, type is an object in the scene and there is little of it, and each shot hands over to the next. A different subject, palette, pace or mood is not a fault, and nothing of their content (a planet, a city, a table) is asked of this film.' }, ...refs.flatMap(s => [{ text: 'Reference film ' + s.split('/').pop() + ':' }, { image: s }]), ...(deckRef ? [{ text: 'And a slide deck, the kind of film this one must not be (flat grounds with a headline, photos in boxes, one card per message):' }, { image: deckRef }] : [])] : []),
      ...(born && measured ? ['\nMEASURED ON THE WHOLE FILM (not an opinion): flat colour with no detail fills ' + Math.round(measured.flat_frac * 100) + ' % of the frame on average (the two reference films: 13 to 23 %, and 41 % where the flat part is black space by design; slide decks: 52 to 59 %). The picture changes by ' + measured.motion + ' from frame to frame on a scale of 0 to 255 (reference films 4 to 32, slide decks about 2), and ' + Math.round((measured.still_share ?? 0) * 100) + ' % of frame pairs do not change at all.'] : []),
      '\nTASK: you are the last pair of eyes before this ad is shown to the business owner with a EUR 99 price on it. Look at every tile. You cannot hear the sound; do not judge it.\n' +
      'Write "seen": what is really on screen, shot by shot, in plain words (two or three sentences in all).\n' +
      'Score 0 to 10 (10 = a studio made this; 7 = holds in a paid placement; below 5 = would embarrass us):\n' +
      '- hook: does the first second stop a thumb, sound off? The first second must be moving footage of the real product with the hook words (if any) readable by 0.6 s. A type-only card, a flat colour card, a logo, a dim or washed-out photo under text, or words still building after 1 s: 4 or less. If the hook words on screen name or praise a product and that product is not on screen within the first 4 seconds: 5 or less, and a major note for the director.\n- product: is the real product intact and recognisable in every shot (no melted shapes, no changed packaging, no garbled label)?\n- realism: does it play as a film? Do the generated shots look like real footage (no AI shimmer, warped geometry, extra objects, plastic surfaces), and does every shot move? Compare the three tiles of each shot: if they are the same picture with only type changing, that shot is a frozen still. A film where half or more of the picture shots are frozen stills is a slideshow: realism 4 or less and a blocker.\n- type: is every word of on-screen type legible on a phone, inside the safe area (not under the top 10% or bottom 15%), spelled right, and not covering the product? Is any text made of model pixels (garbled letters)?\n- cohesion: does the whole film read as one brand (palette, grade, type, motion) and match the look?\n- claims: is every factual claim on screen (a price, a number, a rating, an offer, an origin, an award, an address, a date, a quote) backed by the dossier, the deep research or the site capture above (quotes verbatim, rating and price only if one of them has it)? 10 if all backed; 0 if any claim is invented. A plain call to action, a category word or a tagline that states no fact is not a claim: judge it under type and cohesion.\n- end_card: are the business name, URL and one call to action there and readable?\n' +
      'on_screen_text: every piece of text you can read, with the time, whether it is ok, the evidence id from the dossier or the deep research that backs it ("" for a name, a URL or a plain call to action), and a note if it is not ok. Not ok is: misspelt, garbled, cut off, in the wrong language, or a factual claim that neither the dossier, the deep research nor the site capture backs (say which fact). A claim about material, ingredients, origin or making that the site makes for one product or collection, set over another product whose own page in the capture says otherwise (organic cotton over a dress its page gives as 95% cotton, 5% spandex), is not backed. A place name set in the film\'s own type (a town, a region, an address on the end card) must be one the business\'s own site gives when a site capture is above: a place only the dossier names, or one that contradicts the site, is not ok (the owner knows where they are). A call to action or tagline that states no fact and only words the plan\'s line differently is ok; if the plan\'s line was clearly better, say so in a minor fix note instead.\n' +
      'fixes: concrete fix notes, most severe first. severity blocker = must not ship (invented or garbled text, broken product, black or frozen frames, missing end card, illegible type); major = clearly hurts; minor = polish. lane = who fixes it (director: storyboard or prompt change; editor: type, layout, timing, grade; ltx / wan: regenerate that shot; blender; audio; hunter: better source photo). Each fix says exactly what to change.\n' +
      (L.local ? 'Language: this film\'s language is ' + L.name + ', the language this business uses with its own customers (dossier.language). Every line of the film\'s own copy must be ' + L.name + ': the hook, each line, the words around a price, the call to action, the end card. Fine in any language: the business name, product, dish and street names, a URL, a line the business itself writes that way on its own site, a verbatim customer quote. English copy on this film is the fault (a blocker, lane director when the storyboard asked for it, else editor); ' + L.name + ' copy is right and you never ask for English. Judge ' + L.name + ' lines for spelling and natural wording as a native reader would.\n' : '') +
      (L.local ? '' : planMd ? 'Language: the decided plan above sets the language of the words on screen. If its lines are in the business\'s own language (Swedish for a Stockholm shop, Finnish for a Finnish one), that language is right for this film and you do not ask for English; the fault is then a line in another language than the film\'s, or a line that departs from the plan\'s wording without reason. If the plan\'s lines are English, the rule below applies.\n' : '') +
      (L.local ? '' : 'Words on screen must be English' + (planMd ? ' (when the plan is in English)' : '') + ', except a verbatim customer quote in another language that has an English subtitle line with it. Finnish or Swedish copy with no English beside it is a blocker (lane director when the storyboard asked for it, else editor).\n') +
      'moving_shots / shots_total: of the picture shots (everything but pure type cards and the end card), how many really move, and how many there are.\n' +
      'hook_paid_off: false when the hook words ON SCREEN name or praise a product that the first 4 seconds do not show. Judge only the words on screen, not the rest of the review they were cut from; "coffee beans" is paid off by coffee beans.\n' +
      'ship: true only if you would put this film, exactly as it is, in front of the owner today with a EUR 99 price on it and expect them to think a studio made it. A film that plays as stills with type, opens on a bare card, shows a product the business does not sell, or has any garbled line or a line in the wrong language for this film is ship false.\n' +
      'hard: six checks that stop a film at any score. For each write "" when the film is clean on it, else one plain sentence saying what and at which time. Be exact, do not guess: ' +
      'legal = a third party\'s logo, trademark, character, artwork, book or record cover, or a recognisable face of a person, on screen as part of the ad (the business\'s own logo, own staff photos from its own site and attributed customer quotes are not this; nor is the maker\'s mark on a customer\'s own item that the business works on, such as an engraver\'s work on a customer\'s golf club or a repairer\'s on a watch, as it stands in the business\'s own published photo of that work, as long as the film does not name, enlarge or dwell on the mark). ' +
      'standin_footage = a placeholder on screen where a picture was meant: a flat colour slate, a test pattern, a "placeholder" or "sample" label, a stock-library watermark, lorem ipsum. ' +
      'other_brand_product = a product, package or label of another brand shown as if it were this business\'s own, or a product this business does not sell presented as theirs. ' +
      'name_garbled = the business\'s own name or wordmark misspelt, garbled, warped or redrawn wrong anywhere it can be read: on the product or its label, a sign, the type, the end card (a small label too soft to read at all is not this). Also this: the name or wordmark, where it is the readable subject of a shot, cut by the frame edge or a crop so that it reads as a fragment (RLOTTE\'S COVE, LABOU) for more than a passing moment of a move; the fix is to reframe so the whole name is in frame or fully out of it. ' +
      'wrong_language = the film\'s own copy (hook, lines, call to action, end card) is in another language than the film\'s language, which for this business is ' + L.name + (L.local || !planMd ? '' : ' unless the decided plan above set another') + '; say which lines and in which language they are (names, URLs, the business\'s own site lines and verbatim quotes do not count). ' +
      'shop_closed = the business\'s own site, as captured above, says that the shop or its checkout is closed, paused, on holiday or not taking orders, or marks every product this film shows as sold out or out of stock, so the owner could not run this ad today; quote the site\'s words. One sold-out item among products that can be bought is not this, a closing time or a holiday closure of a few days is not this, and with no site capture above it is "". A seasonal business between its seasons (a summer pub or a kiosk in winter, a ski school in summer) is not this either while the film names no date and does not say open now: the owner runs the ad when the season opens; write "" and at most a minor note for the director.\n' +
      'verdict: one sentence.',
      ...(born ? ['\nbeside_reference (a director with a swarm of shot agents made this film, so it is held to the reference sheets): deck = true when this film, put beside the sheets above, belongs with the slide deck and not with the two reference films: most of its running time is type on a flat ground, photos or screenshots in boxes or frames, or a row of cards, however tidy. deck = false when most of its running time is full-frame pictures with depth and light in which the product or the place is the subject. dark_by_design = true only when the flat share measured above is darkness or black space that the idea needs (a night sky, a dark table with lit objects); a flat page colour behind type is never that. why: one sentence that names the weakest tiles by their labels. When deck is true, ship is false, and you write one blocker for the director that names the two weakest shots and what each should become: a full-frame picture of what, seen from where, moving how.'] : [])],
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
  const wl = String(r.hard?.wrong_language ?? '').trim()
  if (wl && !/^(no|none|n\/a|clean|ok|false|-)\.?$/i.test(wl)) reasons.push('wrong language (the film is in ' + L.name + '): ' + wl.slice(0, 160))
  if (r.shots_total >= 2 && r.moving_shots / r.shots_total < 0.5) reasons.push('slideshow: only ' + r.moving_shots + ' of ' + r.shots_total + ' picture shots move')
  if (/should not reach the owner|must not ship|slideshow|frozen still|plays as (frozen )?stills/.test(said)) reasons.push('the review calls it frozen, a slideshow or not fit for the owner')
  if (born) {
    const br = r.beside_reference ?? {}
    if (br.deck === true) reasons.push('beside the reference films it is a slide deck: ' + String(br.why || '').slice(0, 200))
    if (measured && measured.flat_frac > 0.35 && br.dark_by_design !== true) {
      reasons.push('flat colour fills ' + Math.round(measured.flat_frac * 100) + ' % of the frame (limit 35 %, the best films 13 to 23 %)')
      r.fixes.push({ shot_id: '', t: 0, severity: 'major', lane: 'director', issue: 'Measured: flat colour with no detail fills ' + Math.round(measured.flat_frac * 100) + ' % of the frame. The limit is 35 % and the best films have 13 to 23 %.', fix: 'Rebuild the flattest shots as full-frame pictures: the product or the place fills the frame, lit, with depth behind it, and the type sits in the scene instead of on a ground of its own (studio/SWARM.md sections 1 and 4).' })
    }
  }
  const pass = !reasons.length
  const wall = pass && score >= 7.5         // SPEC 13:05 point 7: the Wall shows only films at 7.5 or more
  const res: Critique & { blockers: number; majors: number } & Record<string, unknown> = { slug, file, pass, wall, score, fail_reasons: reasons, blockers, majors, ship: r.ship, hard: r.hard ?? null, hook_paid_off: r.hook_paid_off, moving_shots: r.moving_shots, shots_total: r.shots_total, frozen: fz.frozen.map(f => ({ t0: f.t0, t1: Math.min(f.t1, p.dur) })), black: fz.black, tech_notes, scores: sc, swarm: born, measured, beside_reference: r.beside_reference ?? null, tech: { ...p, ...loud }, tech_issues, fixes: r.fixes, on_screen_text: r.on_screen_text, verdict: r.verdict, seen: r.seen, sheets: [...sheets, ...big], seconds: +((Date.now() - T0) / 1000).toFixed(1), list_price_usd: +costUsd().toFixed(3), at: new Date().toISOString() }
  writeJson(opts.dry ? join(out, 'critique.json') : join(dir, 'critique.json'), res)
  log(slug, 'critique', pass ? 'PASS' : 'FAIL', 'score', score, pass ? '' : 'because: ' + reasons.join('; '))
  return res
}
