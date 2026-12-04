// storyboard: dossier -> look -> three concepts -> three judges -> winning storyboard -> code validation and repair.
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import type { Dossier, Storyboard, Shot } from '../contracts/types.ts'
import { ask, MODELS, usage, costUsd } from './llm.ts'
import { bizDir, brief, laneNotes, loadDossier, log, prompt, thumbs, writeJson, readJson, deepBrief, brainPriors, planMd, planFile, filmLang } from './lib.ts'
import { validate, englishQuotes, type Issue } from './validate.ts'
import { capsText, heroWorks, sceneFile } from './blockout.ts'

type Template = 'smb-product' | 'tech-launch'
const S = { type: 'string' } as const, N = { type: 'number' } as const
const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })
const arr = (items: unknown) => ({ type: 'array', items })

const LOOK_SCHEMA = obj({
  look: obj({ summary: S, lighting: S, materials: S, grade: S, motion: S, type_style: S, prompt_style: S }),
  palette: obj({ bg: S, fg: S, accent: S }),
  fonts: obj({ display: S, text: S }),
  images: arr(obj({ file: S, shows: S, i2v_fit: { type: 'string', enum: ['good', 'ok', 'poor'] }, hero_3d_fit: { type: 'string', enum: ['good', 'ok', 'poor'] }, crop_9x16: S, risks: S })),
  why: arr(obj({ decision: S, evidence_id: S })),
})

const CONCEPT_SCHEMA = obj({
  name: S, logline: S, hook: S, first_second: S,
  shots: arr(obj({ type: S, role: S, beats: N, source_image: S, what_we_see: S, motion: S, on_screen_words: S, evidence_id: S })),
  bpm: N, music_mood: S, end_card: obj({ headline: S, cta: S }),
  evidence_used: arr(S), risks: arr(S),
})

const JUDGE_SCHEMA = obj({
  scores: arr(obj({ key: S, score: N, strengths: S, weaknesses: S })),
  winner: S, grafts: arr(S), must_fix: arr(S), doubts: arr(S),
})

const SHOT_SCHEMA = obj({
  id: S,
  role: { type: 'string', enum: ['hook', 'build', 'hero', 'proof', 'end'] },
  type: { type: 'string', enum: ['blockout', 'i2v', '3d', 'mg', 'still', 'type', 'screen'] },
  engine: { type: 'string', enum: ['ltx', 'wan', 'blender', 'remotion'] },
  beats: N,
  source_image: S, prompt: S, negative: S, camera: S,
  scene_json: S,
  overlay: obj({ kind: { type: 'string', enum: ['quote', 'title', 'price', 'stars', 'cta', 'none'] }, text: S, attribution: S, evidence_id: S, translation: S, place: { type: 'string', enum: ['top', 'bottom', 'card'] } }),
  alt: obj({ type: { type: 'string', enum: ['none', 'blockout', 'i2v', '3d', 'still'] }, engine: S, source_image: S, prompt: S, camera: S }),
  sfx: S,
  why: S, evidence_id: S,
})
export const HOOK_TYPES = ['quote', 'product', 'price', 'proof', 'craft', 'place', 'problem', 'occasion'] as const
export const HOOK_TYPES_TEXT = 'quote (a customer\'s words open the ad), product (the product itself: appetite, beauty, the object), price (a price or an offer), proof (a rating, an award, press, a number), craft (how it is made, the maker at work), place (the shop, the room, the street), problem (a question or a problem of the viewer), occasion (a season, a gift, a day)'
const FINAL_SCHEMA = obj({
  concept: S, hook: S, hook_type: { type: 'string', enum: [...HOOK_TYPES] }, language: S,
  music: obj({ mood: S, bpm: N, prompt: S }),
  shots: arr(SHOT_SCHEMA),
  end_card: obj({ headline: S, cta: S, url: S }),
  why: arr(obj({ decision: S, evidence_id: S })),
  doubts: arr(S),
})

/** The same schema without the 3d shot type, for as long as the blender lane has no hero shot. */
const no3d = (schema: unknown) => JSON.parse(JSON.stringify(schema, (_k, v) => Array.isArray(v) && v.includes('3d') && v.includes('i2v') ? v.filter((x: string) => x !== '3d') : v))

/** The same schema with only these shot types (live mode: the routes the pipeline renders in minutes). */
const onlyTypes = (schema: unknown, allowed: string[]) => JSON.parse(JSON.stringify(schema, (_k, v) => Array.isArray(v) && v.includes('mg') && v.includes('i2v') && v.includes('type') ? v.filter((x: string) => allowed.includes(x)) : v))

/** A failed review of an earlier cut of this ad, as text for the next storyboard. */
function critiqueText(slug: string): string {
  try {
    const c = readJson<any>(join(bizDir(slug), 'critique.json'))
    if (c.pass !== false) return ''
    const fixes = (c.fixes ?? []).filter((f: any) => f.severity !== 'minor')
    return 'AN EARLIER CUT OF THIS AD FAILED THE REVIEW (score ' + (c.score ?? '?') + '). The reviewer saw: ' + (c.verdict ?? '') + '\nFix notes:\n' + fixes.map((f: any) => '- [' + f.severity + ', ' + f.lane + (f.shot_id ? ', ' + f.shot_id : '') + '] ' + f.issue + ' Fix: ' + f.fix).join('\n') + '\nThis storyboard must answer every note that a storyboard can answer (other routes, other photos, shorter words, other structure). Do not repeat the plan that failed.\n\n'
  } catch { return '' }
}

const CLAIMS_SCHEMA = obj({ texts: arr(obj({ where: S, text: S, backed: { type: 'boolean' }, english: { type: 'boolean' }, language_ok: { type: 'boolean' }, clean: { type: 'boolean' }, evidence_id: S, reason: S })), hook_paid_off: { type: 'boolean' }, hook_note: S })

/** A second model reads every word that will be on screen and says whether the dossier carries it. Unbacked words become validator errors. */
async function claimsCheck(sb: Storyboard, d: Dossier, model: string = MODELS.check): Promise<Issue[]> {
  const L = filmLang(d)
  const local = L.local || (!!(sb as any).language && !/^en/i.test((sb as any).language))      // the film is in the business's own language (dossier.language, or a plan set it): the English check does not apply
  const texts: { where: string; text: string }[] = []
  for (const s of sb.shots) if (s.overlay && s.overlay.kind !== 'none' && s.overlay.text) texts.push({ where: 'shot ' + s.id + ' overlay ' + s.overlay.kind + (s.overlay.attribution ? ' (attributed to ' + s.overlay.attribution + ')' : ''), text: s.overlay.text })
  texts.push({ where: 'end_card.headline', text: sb.end_card.headline }, { where: 'end_card.cta', text: sb.end_card.cta })
  const plan = sb.shots.map((s: any) => s.id + ' ' + s.t0.toFixed(1) + ' s ' + s.type + (s.source_image ? ' from ' + s.source_image + ' (' + ((sb as any).director?.image_notes ?? []).find((i: any) => i.file === s.source_image)?.shows + ')' : '') + (s.type === 'blockout' ? ' scene: ' + (s.scene?.stands_for ?? '') : '')).join('\n')
  try {
    const r = await ask<any>({
      label: 'claims', model, effort: 'high', schema: CLAIMS_SCHEMA,
      system: 'You check advertising copy against a dossier of evidence. You are strict and literal. You never give the benefit of the doubt on facts.',
      parts: ['DOSSIER:\n' + brief(d), '\nTHE HOOK: ' + sb.hook + '\nWHAT EACH SHOT SHOWS:\n' + plan, '\nWORDS THAT WILL BE ON SCREEN:\n' + texts.map((t, i) => (i + 1) + '. [' + t.where + '] "' + t.text + '"').join('\n'),
        '\nTASK: for each numbered text, decide if the dossier backs it. backed = true when: it is a verbatim cut of a review (quotes), or every factual claim in it (origin, method, price, rating, age, freshness, delivery, availability, superlatives, product names) is stated in the dossier, or it makes no factual claim at all (a business name, a URL, a plain call to action such as "Visit us" or "Order online" when the dossier shows they sell online). backed = false when it states or implies a fact the dossier does not carry, misattributes a quote, uses a quote about another business, or shows a review of the place as if it were about a specific product. Give the evidence id that backs it ("" if none) and a short reason. Return every text, same order, with its where and text unchanged.\n' +
        'english = false when the text is not English (a verbatim customer quote in another language counts as not English; product names, street names and the business name are fine).\n' +
        'language_ok: this film is in ' + L.name + '. language_ok = false when the text is in another language than ' + L.name + ' and is none of these: the business name, a product, dish or street name, a URL, a line the business itself writes that way on its own site (the dossier shows it), a verbatim customer quote. Otherwise true.\n' +
        'clean = false when the text, as it will stand alone on screen in large type, has a misspelt word, a wrong or doubled word, broken grammar, stacked dots, or reads oddly or two ways out of its context (for example "would turn a vegan out", "draws queus", "currently going"). A quote must be verbatim, so a quote that is not clean has to be replaced by another quote, not fixed. One sentence cut over consecutive shots is one line: read the texts of neighbouring shots together in their order, and a part of such a sentence is clean when the whole sentence reads clean across the cuts (that part may start in lowercase or end without a full stop); it is not clean when no neighbouring shot completes it.\n' +
        'hook_paid_off = false when the hook words that will be ON SCREEN name or praise a specific product (judge only the words on screen, not the rest of the review they were cut from) and neither shot 1 nor shot 2 shows that product (judge from WHAT EACH SHOT SHOWS); true otherwise, and true when the hook is an image. hook_note: one short sentence.'],
    })
    const out: Issue[] = []
    for (const t of r.texts ?? []) {
      if (t.backed === false) out.push({ level: 'error', where: t.where, msg: 'claims check: "' + t.text + '" is not backed by the dossier: ' + t.reason + ' Use only words the dossier carries, or drop the claim.' })
      else if (t.clean === false) out.push({ level: 'error', where: t.where, msg: 'claims check: "' + t.text + '" does not read clean on screen (' + t.reason + '). ' + (/quote/.test(t.where) ? 'Choose another review or another cut of this one that reads clean; never fix the words.' : 'Rewrite it.') })
      else if (L.local && t.language_ok === false) out.push({ level: 'error', where: t.where, msg: 'claims check: "' + t.text + '" is not ' + L.name + '. This film is in ' + L.name + ', the language the business uses with its own customers: write the line in ' + L.name + ', with the words of their own site where they exist.' })
      else if (local) continue
      else if (t.english === false && !/quote/.test(t.where)) out.push({ level: 'error', where: t.where, msg: 'claims check: "' + t.text + '" is not English. All copy that is not a verbatim quote is English.' })
      else if (t.english === false && englishQuotes(d).length) out.push({ level: 'error', where: t.where, msg: 'claims check: the quote "' + t.text + '" is not English and the dossier has English reviews (' + englishQuotes(d).slice(0, 4).map((x: any) => x.evidence_id).join(', ') + '): quote one of those.' })
    }
    if (r.hook_paid_off === false) out.push({ level: 'error', where: 'hook', msg: 'claims check: the hook is not paid off: ' + r.hook_note + ' Show the product the hook names in shot 1 or 2 (a real photo of it), or choose a hook the photos can pay off.' })
    return out
  } catch (e) { log('claims check failed (skipped):', String(e).slice(0, 200)); return [{ level: 'warn', where: 'claims', msg: 'claims check did not run' }] }
}

const ANGLES = [
  { key: 'quote', title: 'THE CUSTOMER QUOTE AS HOOK', text: 'The strongest verbatim line from a real customer is on screen from the first frame, in real type, laid over moving footage of the very product the line is about (shot 1 is i2v from a real photo of it; never a type card), fully set by 0.6 seconds; the rest of the film proves that line with the real product. Choose the quote a stranger would stop for: concrete, sensory or surprising, not "great service". The film is the evidence for the quote.' },
  { key: 'product', title: 'THE PRODUCT AS HERO', text: 'No words for the first seconds. Open on the most arresting image of the real product doing something physical (steam, a pour, light crossing a glaze, a crust breaking the frame edge), build with their own photos brought to life, land the hero reveal on the drop. Words come late and few; the quote or rating is the proof after the reveal.' },
  { key: 'proven', title: 'THE COMPETITOR-PROVEN STRUCTURE', text: 'Ads that have run for hundreds of days are paying for themselves. Read the longest-running competitor ads in the dossier: what is their hook type, their pacing, their offer, their call to action? Take that structure, never their words, and fill it only with this business own evidence. Say in "logline" which ad (evidence id, days running) you built from and what you took. If the dossier has no competitor ads, say so and use the structure that survives in this category in general: ritual or problem, product, proof, one clear call to action.' },
]
const LENSES = [
  { key: 'thumb', text: 'THUMB-STOP. Would this stop a thumb in the first second of a feed with the sound off, and hold it to the end card? Judge the first frame, the first second, the hero image, the rhythm and whether there is one idea or three. The first second must be moving footage of the real product with the hook already readable by 0.6 s: a concept that opens on a type card, a flat colour, a logo or a dim photo under text scores 4 or less. Count the shots that really move: a concept with two or more stills, or the same photo twice, is a slideshow and scores 5 or less. Punish openings that look like an ad, slow starts, and anything generic enough to fit any business in the segment.' },
  { key: 'evidence', text: 'EVIDENCE. Is every claim, quote, rating, price and adjective backed by the dossier? Check each quote character by character against the reviews, each price against the products, each evidence id against the list. Check the hook is paid off: if it names or praises a product, a real photo of that product must be what shot 1 or shot 2 shows (within 4 seconds); if not, that is a must_fix. Check every quote reads clean standing alone in large type: a typo, a wrong word, stacked dots, a line that reads two ways, a review marked NOT AD-SAFE or not in English when English ones exist are each a must_fix naming a better review id. Punish invented or reworded claims, superlatives the evidence does not carry, and decisions with no evidence behind them. Reward concepts that use the most specific and distinctive evidence.' },
  { key: 'shootable', text: 'SHOOTABLE. Can our pipeline really shoot this today at a quality that survives a paid placement? Check each shot against the capabilities and the live lane notes: is the source photo good enough for that route (size, crop to 9:16, no faces), is the motion small and physical, does anything ask a video model for text, logos, people or new objects, do the lengths add up to 12 to 20 seconds on a beat grid, are type cards 7 words or fewer? Say where it would look cheap.' },
]

function ctx(d: Dossier, template: Template): string {
  const tpl = prompt('templates').split(/^## /m).find(s => s.startsWith(template)) ?? ''
  const deep = deepBrief(d.slug), brain = brainPriors()
  return ['TEMPLATE: ' + tpl.trim(), '', 'DOSSIER (the only source of truth; ids in square brackets are evidence ids):', brief(d), '',
    ...(deep ? ['DEEP RESEARCH BRIEF (a researcher spent 100 to 300 searches on this business; its ids d1.. are in the EVIDENCE list above and may be cited; its strongest true things are the best material for the concept):', deep, ''] : []),
    ...(brain ? ['WHAT OUR OWN FILMS HAVE TAUGHT US SO FAR (measured by the brain lane from critic scores; a prior, not a rule): ' + brain, ''] : []), prompt('caps'), '', capsText(), '', 'LIVE NOTES FROM THE LANES THAT RENDER THE SHOTS (adapt to what really works):', laneNotes() || '(none yet)'].join('\n')
}

const FAST_MODEL = process.env.GL_FAST_MODEL || 'claude-opus-5-5'   // 4 Dec 05:20 UTC: off Fable (seats nearly dry); was 'claude-fable-5-2'. Earlier note:   // SPEC 14:16 EET: Fable 5.2 at high effort everywhere, the live mode too
export interface Opts { template?: Template; fast?: boolean; out?: string; shots?: number; noPlan?: boolean }   // out: write the result to this path instead of storyboard.json (experiments)

export async function storyboard(slug: string, opts: Opts = {}): Promise<{ storyboard: Storyboard; issues: Issue[]; seconds: number; file: string }> {
  const T0 = Date.now()
  const d = loadDossier(slug)
  const template: Template = opts.template ?? (d.kind === 'tech' ? 'tech-launch' : 'smb-product')
  const dir = join(bizDir(slug), 'director')
  const L = filmLang(d)
  const system = prompt('system') + (L.local ? '\n\n## LANGUAGE OF THIS FILM: ' + L.name.toUpperCase() + ' (this section wins over every rule above that says English)\nThis business speaks ' + L.name + ' with its own customers (dossier.language), so its film is in ' + L.name + '. Where the rules above say English (the quotes, "every other word on screen is English", "copy is English"), read ' + L.name + '. Every word on screen is ' + L.name + ': the hook, each line, the words around a price, the call to action, the end card. Use the business\'s own words from its site verbatim where they exist (its headline, its product and menu lines); write any new line in plain, natural ' + L.name + ', the way a local shopkeeper says it out loud, never a translation that reads like one. Quotes: choose reviews written in ' + L.name + ' first, verbatim; quote a review in another language only when no ' + L.name + ' review is usable. The business name, product, dish and street names and URLs stay as they are written. Give an English gloss of every worded overlay in overlay.translation: it is for our own reviewers and is never set on screen. Set "language" to "' + L.code + '".\n' : '')
  const C = ctx(d, template)
  const th = thumbs(d, opts.fast ? 6 : 12)
  const allow3d = heroWorks()
  // live mode plans only what the pipeline renders in minutes: i2v from real photos and Remotion (blockout only when the dossier has no photo at all)
  const hasPhotos = (d.images ?? []).some(i => i.kind === 'product' || i.kind === 'place')
  const FS = opts.fast ? onlyTypes(FINAL_SCHEMA, ['i2v', 'mg', 'still', 'type', ...(template === 'tech-launch' ? ['screen'] : []), ...(hasPhotos ? [] : ['blockout'])]) : allow3d ? FINAL_SCHEMA : no3d(FINAL_SCHEMA)
  const nShots = Math.min(7, Math.max(0, Math.round(opts.shots ?? (Number(process.env.GL_SHOTS) || (opts.fast ? 4 : 0)))))   // 0 = the director decides (4 to 7)
  const shotsRule = nShots >= 4 ? 'exactly ' + nShots + ' (the end card is one of them)' : '4 to 7'
  const durRule = nShots === 4 ? '12 to 14 seconds' : '12 to 20 seconds'
  const imageParts = th.flatMap(t => [{ text: 'IMAGE ' + t.file + ' (' + t.kind + ', ' + t.w + 'x' + t.h + '):' }, { image: t.thumb }])
  const P = [C, ...imageParts]            // shared prefix, cached across the Fable calls of this run
  const cachePrefix = P.length
  const timings: Record<string, number> = {}
  const step = async <T>(name: string, f: () => Promise<T>): Promise<T> => { const t = Date.now(); const r = await f(); timings[name] = +((Date.now() - t) / 1000).toFixed(1); log(slug, name, timings[name] + ' s'); return r }

  // 1. LOOK: one art direction from their own site, photos and colours. Everything after obeys it.
  const lookP: Promise<any> = opts.fast ? Promise.resolve(null) : step('look', () => ask<any>({
    label: 'look', model: MODELS.creative, effort: 'high', system, schema: LOOK_SCHEMA, cachePrefix,
    parts: [...P,
      '\nTASK: look closely at their real images above, then write the LOOK for this business: one art direction that Blender blockouts, video model shots and Remotion graphics will all obey, derived from their own photos, brand colours and tone (not from what is fashionable).\n' +
      '- look.summary: the film in two sentences, as a cinematographer would brief it.\n- look.lighting: direction, quality, time of day, contrast.\n- look.materials: the surfaces and textures that belong to this brand (name real ones seen in the photos).\n- look.grade: colour grade in plain words plus the two or three hex colours it leans on.\n- look.motion: how the camera and the graphics move (speed, easing, what never happens).\n- look.type_style: how type looks and animates (weight, case, size, where it sits, how it enters).\n- look.prompt_style: ONE sentence, at most 28 words, that every video model prompt will end with, describing lens, light, grade and texture so all shots match. No brand names, no text requests.\n' +
      '- palette: bg, fg, accent as hex, taken from the brand colours and the photos; fg must be readable on bg.\n- fonts: display and text, as Google Fonts family names that match the brand (use the font hint if given).\n' +
      '- images: for EVERY image shown, what it shows, how well it fits image-to-video (good: large subject, clean, no faces, crops to 9:16; poor: tiny, busy, faces, heavy text), how well it fits a 3d hero shot (needs one whole product, clean edge), how to crop it to 9:16, and risks.\n' +
      '- why: 2 to 4 entries; each names a look decision and the evidence id it rests on (an evidence id from the dossier, or img:<file> for a photo).'],
  }))

  // The plan stage (studio/briefs/03-plan-*: five strategists, three judges, a creative director) writes plan/PLAN.md. When it exists the concept is decided:
  // the storyboard is that plan as a machine-readable board with evidence ids, checked by the same code and claims check.
  let planText = ''
  if (!opts.fast && !opts.noPlan) planText = planMd(slug, 20000)   // plan/V2.md when it exists (SPEC 14:16 EET), else plan/PLAN.md
  if (planText) log(slug, planFile(slug).split('/').slice(-2).join('/') + ' found: writing the board from the decided plan (no concept round)')
  let concepts: any[] = [], verdicts: any[] = [], ranked: [string, number][] = [], winnerKey = planText ? 'plan' : 'direct'
  // concepts start at once, next to the look (they see the same photos); judges and the final storyboard get the look
  const conceptsP = opts.fast || planText ? null : step('concepts', () => Promise.all(ANGLES.map(a => ask<any>({
      label: 'concept:' + a.key, model: MODELS.creative, effort: 'high', system, schema: CONCEPT_SCHEMA, cachePrefix,
      parts: [...P,
        '\nTASK: write ONE concept for this ad from this angle, and only this angle:\n' + a.title + '. ' + a.text + '\n\n' +
        'Look closely at their photos first: which are large, clean and free of faces (fit for image-to-video), which show one whole product with a clean edge (fit for a 3d hero), and what colours, materials and light the brand already owns. The art direction is being written in parallel from the same photos; stay inside what the photos and brand colours show.\n' +
        'Return: name (2 to 4 words), logline (what the viewer sees and feels, two sentences), hook (the words or the image of the first second), first_second (exactly what is on screen from 0.0 to 1.0 s), ' +
        'shots (' + shotsRule + ', in order; type is one of blockout, i2v, ' + (allow3d ? '3d, ' : '') + 'mg, still, type' + (template === 'tech-launch' ? ', screen' : '') + '; role is hook, build, hero, proof or end; beats; source_image is an exact file path from the images list or ""; what_we_see; motion; on_screen_words is the exact overlay text or ""; evidence_id is the evidence the shot rests on), ' +
        'bpm, music_mood, end_card, evidence_used (ids), risks (where this could fail in production). Follow every hard rule.'],
    }).then(r => ({ key: a.key, ...r }), e => { log('concept ' + a.key + ' failed:', String(e).slice(0, 200)); return null }))))
  const look = opts.fast ? null as any : await lookP
  const lookTextOf = (look: any) => 'THE LOOK (obey it):\n' + JSON.stringify({ look: look.look, palette: look.palette, fonts: look.fonts }, null, 1) + '\n\nIMAGE NOTES (from looking at the photos):\n' + look.images.map((i: any) => '- ' + i.file + ': ' + i.shows + ' | i2v ' + i.i2v_fit + ' | 3d ' + i.hero_3d_fit + ' | crop: ' + i.crop_9x16 + ' | risks: ' + i.risks).join('\n')
  let lookText = opts.fast ? '' : lookTextOf(look)

  if (!opts.fast && !planText) {
    // 2. THREE CONCEPTS from different angles (started above, in parallel with the look).
    concepts = (await conceptsP!).filter(Boolean)
    if (!concepts.length) throw new Error('all three concept calls failed')
    writeJson(join(dir, 'concepts.json'), concepts)

    // 3. THREE JUDGES, one lens each, in parallel (cheaper model).
    const conceptText = concepts.map(c => '### ' + c.key + ': ' + c.name + '\n' + JSON.stringify(c, null, 1)).join('\n\n')
    verdicts = (await step('judges', () => Promise.all(LENSES.map(l => ask<any>({
      label: 'judge:' + l.key, model: MODELS.check, effort: 'high', system, schema: JUDGE_SCHEMA,
      parts: [C, ...(l.key === 'evidence' ? [] : imageParts), '\n' + lookText, '\nCONCEPTS:\n' + conceptText,
        '\nTASK: you are a judge. Score each concept 0 to 10 strictly through this one lens:\n' + l.text + '\nUse the concept keys (' + concepts.map(c => c.key).join(', ') + '). Name the winner by key, list grafts (specific ideas from the losers worth moving into the winner), must_fix (rule breaks or weak spots in the winner that the final storyboard has to fix) and doubts (dossier evidence that looks wrong or is about another business and must not be used; empty if none). Be exact and short.'],
    }).then(r => ({ lens: l.key, ...r }), e => { log('judge ' + l.key + ' failed:', String(e).slice(0, 200)); return null })))) ).filter(Boolean)
    writeJson(join(dir, 'judges.json'), verdicts)
    const totals: Record<string, number> = {}
    for (const v of verdicts) for (const s of v.scores) if (concepts.some(c => c.key === s.key)) totals[s.key] = (totals[s.key] ?? 0) + s.score
    ranked = Object.entries(totals).sort((a, b) => b[1] - a[1])
    winnerKey = ranked[0]?.[0] ?? concepts[0].key
    log(slug, 'scores', ranked.map(([k, v]) => k + '=' + v).join(' '), '-> winner', winnerKey)
  }

  // 4. THE WINNING STORYBOARD, every decision with its evidence.
  const winner = concepts.find(c => c.key === winnerKey)
  const FINAL_TASK =
    critiqueText(slug) + 'Return the storyboard:\n' +
    '- concept: one sentence. hook: the first-second words or image. hook_type: what kind of hook that is, one of ' + HOOK_TYPES_TEXT + '. The learning loop compares hook types on real owner replies, so name the one the first second really is. language: the language of the words on screen as a two-letter code: "en", unless a decided plan (PLAN.md) set the film in the business\'s own language.\n' +
    '- music: mood (plain words), bpm (88 to 132), prompt (for an instrumental music generator: genre, instruments, energy curve with a build and one hard drop, and the second where the drop lands = the start of the hero shot; no vocals; no artist names).\n' +
    '- shots, in order, ' + shotsRule + ', the last one is the end card (type mg, role end, overlay kind cta with the call to action as text). Exactly one shot has role hero and it starts on a multiple of 4 beats.\n' +
    '  id: s1, s2, ... | role | type | engine (blockout: ltx; i2v: ltx or wan; 3d: blender; mg, type, still, screen: remotion) | beats (whole or half beats)\n' +
    '  source_image: exact file path from the images list, or "" (for a blockout: the real photo of the product in the shot whenever one exists) | prompt: the full prompt for the route as the capabilities describe it ("" for type cards); every blockout and i2v prompt ends with the look prompt_style sentence, word for word | negative: what the video model must avoid, a few words, or "" | camera: one move in words, or ""\n' +
    '  scene_json: for blockout shots, the JSON string {"preset","product","stands_for","blocks"} exactly as the blender section describes, with a preset name from its list; "" otherwise\n' +
    '  overlay: kind, text ("" for none), attribution ("" unless quote), evidence_id ("" if none), translation ("" unless the quote is not in English), place (top or bottom: the negative space of that image, never over the product; card only for a type card on the brand colour)\n' +
    '  alt: a second route for the same slot where it is cheap (e.g. the blockout hero also as i2v from the best photo, or an i2v shot also as a still); type "none" and empty strings if there is none\n' +
    '  sfx: one sound effect placed on the cut into this shot, in two to four words (e.g. "soft whoosh", "ceramic clink", "low impact hit"), or ""\n' +
    '  why: one sentence, the reason for this shot | evidence_id: the dossier evidence it rests on (an evidence id, or img:<file>)\n' +
    '- end_card: headline (the business name, or name plus at most 4 words that the dossier carries), cta (1 to 4 words), url (from the dossier).\n' +
    '- why: 4 to 8 entries for the film-level decisions (why this hook, why this quote, why this structure, why this music, why this call to action), each with the evidence id it rests on.\n' +
    '- doubts: dossier evidence you refused to use because it looks wrong or is about another business, one line each; empty if none.\n' +
    'Before you answer, check: (1) total beats x 60 / bpm is ' + durRule + '; each blockout or i2v shot is 2.5 to 4 seconds; the end card is 2.5 seconds or more; a price or rating card 1.5 seconds or more. (2) Shot 1 is a real moving image of the product (i2v' + (opts.fast ? '' : ', 3d or blockout with the real photo') + '), with the hook as its overlay when the hook is words; the product the hook names is in shot 1 or 2. (3) No photo is used twice (the end card may reuse the logo); at most one still. (4) Every quote is English, clean and ad-safe; every other word is English and stated by the dossier.' + (opts.fast ? ' (5) Live mode shot types are i2v, mg, still and type only; the hero is i2v from the best real photo.' : '')
  const finalParts = opts.fast
    ? [...P, '\n' + lookText, '\nTASK: write the storyboard for this ad directly. Pick the strongest of these three angles yourself and say which in "concept": the customer quote as hook; the product as hero; the structure proven by the longest-running competitor ads.\n' + FINAL_TASK]
    : planText ? [...P, '\n' + lookText, '\nTHE DECIDED PLAN (plan/PLAN.md: five strategists wrote concepts, three judges scored them, a creative director decided):\n' + planText,
      '\nTASK: write the storyboard that realises this plan: its hook, its beat sheet in its order with its photos and routes mapped to our shot types, its on-screen lines and its end card, timed in beats. Say in "concept" what the plan is in one sentence. Where a line of the plan breaks a hard rule (an unbacked word, a quote that is not verbatim, a type-only first second), keep the idea, fix the line, and list the departure in "doubts" starting with "Departed from PLAN.md:". Cite the plan\'s evidence ids. The plan also decides the language of the words on screen: if its lines are in the business\'s own language (Swedish for a Stockholm shop, Finnish for a Finnish one), keep them to the letter, set "language" to that code, and give every worded overlay an English gloss in overlay.translation; the English-only rule then does not apply, and a line that is the business\'s own words to the letter keeps its punctuation.\n' + FINAL_TASK]
    : [...P, '\n' + lookText,
      '\nTHE THREE CONCEPTS:\n' + concepts.map(c => '### ' + c.key + ': ' + c.name + '\n' + JSON.stringify(c, null, 1)).join('\n\n'),
      '\nTHE JUDGES (totals: ' + ranked.map(([k, v]) => k + '=' + v).join(', ') + '; winner: ' + winnerKey + '):\n' + verdicts.map(v => 'JUDGE ' + v.lens + ' (winner ' + v.winner + ')\n' + v.scores.map((s: any) => '- ' + s.key + ' ' + s.score + '/10 | + ' + s.strengths + ' | - ' + s.weaknesses).join('\n') + '\nGrafts: ' + v.grafts.join(' | ') + '\nMust fix: ' + v.must_fix.join(' | ') + '\nDoubts about the dossier: ' + (v.doubts ?? []).join(' | ')).join('\n\n'),
      '\nTASK: you are the director. Write the final storyboard from the winning concept "' + (winner?.name ?? winnerKey) + '" (' + winnerKey + '), with the best grafts moved in and every must-fix fixed.\n' + FINAL_TASK]
  let raw: any, lookF: any = look
  if (opts.fast) {
    // one call: the look and the storyboard together
    lookP.catch(() => {})
    const both = await step('look+final', () => ask<any>({ label: 'fast', model: FAST_MODEL, effort: 'high', system, schema: obj({ art_direction: LOOK_SCHEMA, storyboard: FS }), cachePrefix,
      parts: [...P, '\nTASK, in two parts, one answer.\nPART 1, art_direction: look closely at their real images above, then write the LOOK for this business: one art direction that Blender blockouts, video model shots and Remotion graphics will all obey, derived from their own photos, brand colours and tone. look.summary (two sentences), lighting, materials (real ones seen in the photos), grade (plain words plus two or three hex colours), motion, type_style, and prompt_style: ONE sentence of at most 28 words that every video model prompt ends with (lens, light, grade, texture; no brand names, no text requests). palette bg, fg, accent as hex from the brand; fonts as Google Fonts family names; images: only the images you use in a shot (a few words per field); why: 1 look decision with its evidence id. LIVE MODE, SPEED MATTERS: every look field except summary and prompt_style is at most 14 words.\n' +
        'PART 2, storyboard (live mode: prompts at most 60 words before the prompt_style sentence, music.prompt two sentences, alt only for the hero shot and type "none" elsewhere, why 3 entries, doubts at most 3 short lines, call to action neutral such as "Visit the site" or "Come and visit" unless the dossier shows online ordering): write the storyboard for this ad inside that look. Pick the strongest of these three angles yourself and say which in "concept": the customer quote as hook; the product as hero; the structure proven by the longest-running competitor ads.\n' + FINAL_TASK] }))
    lookF = both.art_direction; raw = both.storyboard; lookText = lookTextOf(lookF)
  } else raw = await step('final', () => ask<any>({ label: 'final', model: MODELS.final, effort: 'high', system, schema: FS, cachePrefix, parts: finalParts }))

  // 5. CODE VALIDATION, then at most two repair rounds.
  const meta = { concepts, verdicts, ranked, winnerKey, template }
  let sb = assemble(raw, lookF, d, template, meta)
  const check = async (s: Storyboard) => { const code = validate(s, d, { fast: !!opts.fast, plan: !!planText }); return code.some(i => i.level === 'error') ? code : [...code, ...await step('claims', () => claimsCheck(s, d, opts.fast ? MODELS.cheap : MODELS.check))] }
  let issues = await check(sb)
  if (opts.fast && issues.some(i => i.level === 'error') && issues.filter(i => i.level === 'error').every(i => /claims check/.test(i.msg) && /cta/.test(i.where))) {
    const cta = /caf|restaurant|bakery|shop|studio|store/i.test(d.segment ?? '') && (d as any).facts?.address ? 'Come and visit' : 'Visit the site'
    log(slug, 'call to action "' + raw.end_card.cta + '" not backed; set to "' + cta + '" in code')
    raw.end_card.cta = cta; const last = raw.shots[raw.shots.length - 1]; if (last?.overlay) last.overlay.text = cta
    sb = assemble(raw, lookF, d, template, meta)
    issues = validate(sb, d, { fast: !!opts.fast, plan: !!planText })
  }
  for (let round = 1; round <= 2 && issues.some(i => i.level === 'error'); round++) {
    log(slug, 'repair round ' + round + ':', issues.filter(i => i.level === 'error').map(i => i.where + ': ' + i.msg).join(' || ').slice(0, 900))
    raw = await step('repair' + round, () => ask<any>({
      label: 'repair', model: opts.fast ? FAST_MODEL : MODELS.creative, effort: 'high', system, schema: FS, cachePrefix,
      parts: [...P, '\n' + lookText, '\nYOUR STORYBOARD:\n' + JSON.stringify(raw, null, 1),
        '\nThe validator computed: ' + sb.shots.map(s => s.id + ' ' + s.type + ' ' + s.beats + ' beats = ' + s.dur.toFixed(2) + ' s').join(', ') + '; total ' + sb.duration_s.toFixed(2) + ' s at ' + sb.music.bpm + ' bpm.' +
        '\nThe validator rejected it for these reasons:\n' + issues.filter(i => i.level === 'error').map(i => '- ' + i.where + ': ' + i.msg).join('\n') +
        '\n\nTASK: return the full storyboard again with exactly these problems fixed and nothing else changed. If a quote cannot be made verbatim, copy it again from the dossier reviews character by character.\n' + FINAL_TASK],
    }))
    sb = assemble(raw, lookF, d, template, meta)
    issues = await check(sb)
  }

  // 5b. OUTCOME (outcome.ts): versions of the last sentence of each i2v shot, scored by the ads-train words critic in one CPU call; a version replaces the prompt only when
  // PROMPTS.md allows it, it beats the original and the board still validates. Fail-soft: without the scorer the board is written unchanged, with no outcome field.
  if (!issues.some(i => i.level === 'error')) { try { const { applyOutcome } = await import('./outcome.ts'); const t = Date.now(); if (applyOutcome(sb, d, s => validate(s, d, { fast: !!opts.fast, plan: !!planText }))) timings.outcome = +((Date.now() - t) / 1000).toFixed(1) } catch (e) { log(slug, 'outcome: skipped (' + String(e).slice(0, 160) + '); board written unchanged') } }

  // 6. WRITE: storyboard.json, blockout scenes, working files.
  for (const s of sb.shots) if (s.type === 'blockout' && (s as any).scene && !opts.out) { const f = sceneFile(slug, s, sb); if (f) s.blockout = f }
  const seconds = +((Date.now() - T0) / 1000).toFixed(1)
  ;(sb as any).director = { ...(sb as any).director, seconds, timings_s: timings, tokens: { input: usage.reduce((a, u) => a + u.input + u.cache_read + u.cache_write, 0), cache_read: usage.reduce((a, u) => a + u.cache_read, 0), output: usage.reduce((a, u) => a + u.output, 0) }, list_price_usd: +costUsd().toFixed(3), valid: !issues.some(i => i.level === 'error'), issues, created_at: new Date().toISOString() }
  const file = opts.out ?? join(bizDir(slug), 'storyboard.json')
  ;(sb as any).director.mode = opts.fast ? 'fast' : planText ? 'plan' : 'full'
  if (!opts.out && existsSync(file)) { try { const prev = readJson<any>(file); writeJson(join(dir, 'storyboard.prev.json'), prev) } catch {} }
  if (issues.some(i => i.level === 'error')) { writeJson(join(dir, 'storyboard.rejected.json'), sb); log(slug, 'still invalid after repair; wrote director/storyboard.rejected.json and NOT storyboard.json unless none exists') ; if (!existsSync(file)) writeJson(file, sb) }
  else writeJson(file, sb)
  writeJson(join(dir, 'look.json'), lookF)
  writeJson(join(dir, 'run.json'), { slug, seconds, timings, usage, list_price_usd: costUsd(), winnerKey, ranked, issues })
  return { storyboard: sb, issues, seconds, file }
}

/** Model output -> contract Storyboard: beats to seconds, look and palette in, per-shot why merged into why[]. */
export function assemble(raw: any, look: any, d: Dossier, template: Template, meta: any): Storyboard {
  const bpm = Math.round(raw.music.bpm)
  const spb = 60 / bpm
  let t = 0, beat = 0
  const ps: string = look.look.prompt_style.trim()
  const shots: Shot[] = raw.shots.map((r: any, n: number) => {
    const beats = Math.max(0.5, Math.round(r.beats * 2) / 2)
    const s: any = { id: r.id || 's' + (n + 1), t0: +t.toFixed(3), dur: +(beats * spb).toFixed(3), type: r.type, engine: r.engine, beats, role: r.role, beat0: beat }
    if (r.source_image) s.source_image = r.source_image
    if (r.prompt) { let p = r.prompt.trim(); if ((r.type === 'blockout' || r.type === 'i2v') && !p.replace(/\s+/g, ' ').endsWith(ps.replace(/\s+/g, ' '))) p = p.replace(/[\s.]+$/, '') + '. ' + ps; s.prompt = p }
    if (r.negative) s.negative = r.negative
    if (r.camera) s.camera = r.camera
    if (r.type === 'blockout' && r.scene_json) { try { s.scene = JSON.parse(r.scene_json) } catch { s.scene_raw = r.scene_json } }
    const o = r.overlay ?? { kind: 'none' }
    s.overlay = o.kind === 'none' ? { kind: 'none' } : { kind: o.kind, text: o.text || undefined, attribution: o.attribution || undefined, evidence_id: o.evidence_id || undefined, ...(o.translation ? { translation: o.translation } : {}), ...(o.place ? { place: o.place } : {}) }
    if (r.alt && r.alt.type && r.alt.type !== 'none') { let ap = (r.alt.prompt ?? '').trim(); if (ap && (r.alt.type === 'blockout' || r.alt.type === 'i2v') && !ap.endsWith(ps)) ap = ap.replace(/[\s.]+$/, '') + '. ' + ps; s.alt = { type: r.alt.type, engine: r.alt.engine || undefined, source_image: r.alt.source_image || undefined, prompt: ap || undefined, camera: r.alt.camera || undefined } }
    if (r.type === 'blockout' && !s.source_image && r.alt?.source_image) s.source_image = r.alt.source_image     // the real product photo the model named for the alt route is the reference for the blockout too
    if (r.sfx) s.sfx = r.sfx
    s.why = r.why; s.evidence_id = r.evidence_id
    t += beats * spb; beat += beats
    return s as Shot
  })
  // the end card needs 2.5 s to be read: give it beats (it is the last shot, so nothing after it moves)
  const end: any = shots[shots.length - 1]
  while (end && end.dur < 2.5 - 1e-6 && t + 0.5 * spb <= 20) { end.beats += 0.5; end.dur = +(end.beats * spb).toFixed(3); t += 0.5 * spb }
  const hero: any = shots.find((s: any) => s.role === 'hero')
  const why = [
    ...(raw.why ?? []),
    ...(look.why ?? []).map((w: any) => ({ decision: 'Look: ' + w.decision, evidence_id: w.evidence_id })),
    ...raw.shots.filter((r: any) => r.why && r.evidence_id).map((r: any, n: number) => ({ decision: 'Shot ' + (r.id || 's' + (n + 1)) + ': ' + r.why, evidence_id: r.evidence_id })),
  ]
  const sb: Storyboard = {
    slug: d.slug, template, aspect: '9:16', fps: 30, duration_s: +t.toFixed(3),
    concept: raw.concept, hook: raw.hook, ...(raw.hook_type ? { hook_type: raw.hook_type } : {}), ...(filmLang(d).local ? { language: filmLang(d).code } : meta.winnerKey === 'plan' && raw.language && !/^en/i.test(raw.language) ? { language: String(raw.language).toLowerCase().slice(0, 5) } : {}), why,
    palette: look.palette, fonts: look.fonts, look: look.look,
    music: { mood: raw.music.mood, bpm, prompt: raw.music.prompt, ...(hero ? { drop_s: hero.t0 } : {}) },
    shots,
    end_card: raw.end_card,
    model: { video: 'ltx (blockout control, i2v) + wan2.2-i2v-a14b', lora: 'none' },
  }
  ;(sb as any).director = {
    winner: meta.winnerKey, ranked: meta.ranked,
    concepts: (meta.concepts ?? []).map((c: any) => ({ key: c.key, name: c.name, logline: c.logline, hook: c.hook })),
    judges: (meta.verdicts ?? []).map((v: any) => ({ lens: v.lens, winner: v.winner, scores: v.scores })),
    image_notes: look.images, drop_beat: hero?.beat0, doubts: raw.doubts ?? [],
  }
  return sb
}
