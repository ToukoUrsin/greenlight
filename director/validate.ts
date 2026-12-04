// Deterministic checks on a storyboard against its dossier. Code, not a model, has the last word on claims.
import type { Dossier, Storyboard, Shot } from '../contracts/types.ts'
import { presets, PRODUCTS, heroWorks } from './blockout.ts'
import { existsSync } from 'node:fs'
import { filmLang } from './lib.ts'
import { join } from 'node:path'

export interface Issue { level: 'error' | 'warn'; where: string; msg: string }

const norm = (s: string) => s.normalize('NFKC').replace(/[‘’‚′]/g, "'").replace(/[“”„″«»]/g, '"').replace(/\s+/g, ' ').trim()
const words = (s: string) => norm(s).split(' ').filter(w => /[\p{L}\p{N}]/u.test(w)).length
const BANNED = /\b(elevate|unleash|discover|experience the|taste the difference|new favou?rite|crafted with love|game.?changer|world.?class|best in|number one|no\. ?1|#1|award.?winning|finest|unrivall?ed|unbeatable|perfect)\b/i
const MODEL_BANNED = /\b(text|caption|subtitle|logo|lettering|typography|words? appear|writing|sign reads|label reads|faces|human face|smil(e|ing)|person|people|man|woman|barista|customer|hands?)\b/i
const VIDEO_TYPES = new Set(['blockout', 'i2v'])
// words that state a fact; allowed in our own copy only when the dossier itself uses them
const FACT_WORDS = /\b(fresh(ly)?|daily|every day|this week|today|tonight|handmade|hand-made|homemade|organic|local(ly)?|famous|legendary|favou?rite|best|since \d{4})\b/i
const FI_SV_WORDS = /(^|[^\p{L}])(alkaen|ja|tai|meidän|meiltä|tervetuloa|tilaa|osta|verkkokaupasta|verkkokauppa|tuore|tuoretta|paahdettu|käsintehty|päivä|hinta|lue lisää|katso|tule|käymään|kahvila|leipomo|och|från|vår|välkommen|köp|hos oss)(?=$|[^\p{L}])/iu

const dossierText = new WeakMap<object, string>()
/** Heuristic: is this piece of our own copy (not a quote) written in something other than English? Names from the dossier are let through. */
export function notEnglish(text: string, d: Dossier): string | null {
  let t = ' ' + norm(text).toLowerCase() + ' '
  const names = [d.name, ...(d.products ?? []).map(p => p.name), d.city ?? '', ((d as any).facts?.address as string) ?? ''].filter(Boolean).map(n => norm(n).toLowerCase())
  for (const n of names.sort((a, b) => b.length - a.length)) { if (n.length >= 3) t = t.split(n).join(' ') ; for (const w of n.split(/[^\p{L}\p{N}]+/u)) if (w.length >= 4) t = t.replace(new RegExp('(^|[^\\p{L}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^\\p{L}])', 'giu'), '$1 ') }
  const m = t.match(FI_SV_WORDS)
  if (m) return m[2]
  // a capitalised word the dossier itself uses is a name (a district, a street, a product: Töölö, Punavuori), not Finnish copy
  // (written in title case here, and capitalised in the middle of a sentence somewhere in the dossier; "TÄÄLLÄ" or a word the dossier only writes in lower case does not pass)
  let all = dossierText.get(d); if (all == null) { all = JSON.stringify(d); dossierText.set(d, all) }
  const proper = new Set((text.match(/\p{Lu}\p{Ll}{2,}/gu) ?? []).filter(x => new RegExp('[\\p{Ll},:;(] ' + x + '(?![\\p{L}])', 'u').test(all!)).map(x => x.toLowerCase()))
  const w = t.split(/[^\p{L}]+/u).find(x => /[äöå]/.test(x) && x.length > 2 && !proper.has(x))
  return w ?? null
}
const amounts = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map(x => x.replace(',', '.').replace(/\.0+$/, ''))
const reviewOf = (d: Dossier, id?: string) => (d.reviews ?? []).find(r => r.evidence_id === id) as any
const isEnglish = (r: any) => !r?.language || /^en/i.test(r.language)
/** Reviews that may open an English ad as they stand. */
export const englishQuotes = (d: Dossier) => (d.reviews ?? []).filter((r: any) => isEnglish(r) && r.ad_safe !== false && r.about_business !== false && words(r.quote) >= 3)

/** Is quote text a verbatim cut of some review? Segments between ellipses must each appear, in order, in one review. */
export function verbatim(text: string, d: Dossier, evidence_id?: string): boolean {
  const t = norm(text).replace(/^["']+|["']+$/g, '')
  const segs = t.split(/\s*(?:…|\.\.\.)\s*/).map(s => s.trim()).filter(Boolean)
  if (!segs.length) return false
  const pool = [...(d.reviews ?? []).map(r => ({ id: r.evidence_id, q: r.quote })), ...(d.evidence ?? []).filter(e => e.quote).map(e => ({ id: e.id, q: e.quote! }))]
  const cands = evidence_id ? pool.filter(p => p.id === evidence_id) : pool
  for (const c of cands.length ? cands : pool) {
    const q = norm(c.q).toLowerCase()
    let at = 0, ok = true
    for (const s of segs) {
      const core = s.toLowerCase().replace(/[.,;:!?]+$/, '')
      const i = q.indexOf(core, at)
      if (i < 0) { ok = false; break }
      at = i + core.length
    }
    if (ok) return true
  }
  return false
}

export function evidenceIds(d: Dossier): Set<string> {
  const ids = new Set<string>((d.evidence ?? []).map(e => e.id))
  for (const r of d.reviews ?? []) ids.add(r.evidence_id)
  for (const a of d.competitor_ads ?? []) ids.add(a.evidence_id)
  for (const h of d.history ?? []) ids.add(h.evidence_id)
  if (d.own_ads?.evidence_id) ids.add(d.own_ads.evidence_id)
  for (const i of d.images ?? []) ids.add('img:' + i.file)
  return ids
}

const host = (u: string) => u.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '').toLowerCase()

/** The shortest time a worded shot can be read in: a price or a rating 1.5 s; other words 1.2 s or 4.5 words a second, whichever is longer. 0 for a shot with no words. */
export function readSeconds(s: any): number {
  const o = s?.overlay
  if (!o || !o.kind || o.kind === 'none' || !o.text) return 0
  if (o.kind === 'price' || o.kind === 'stars') return 1.5
  return Math.max(1.2, String(o.text).trim().split(/\s+/).filter(Boolean).length / 4.5)
}
export function validate(sb: Storyboard, d: Dossier, opts: { fast?: boolean; plan?: boolean } = {}): Issue[] {
  const fast = opts.fast ?? (sb as any).director?.mode === 'fast'
  // The plan stage (plan/PLAN.md) may decide that the film speaks the business's own language (a Stockholm shop's ad in Swedish). Only then is copy
  // in another language than English right: `Storyboard.language` names it, and every worded overlay carries an English gloss in overlay.translation.
  // Since 4 Dec 00:56 UTC the dossier decides first: a business that speaks another language with its customers gets its film in that language.
  const dl = filmLang(d)
  const lang: string = dl.local ? dl.code : (opts.plan ?? (sb as any).director?.mode === 'plan') && (sb as any).language && !/^en/i.test((sb as any).language) ? String((sb as any).language) : 'en'
  const local = lang !== 'en'
  const notEn = (t: string) => local ? null : notEnglish(t, d)
  // their own words, to the letter (an evidence quote from deep research or the dossier): style rules for our copy do not apply to a line we did not write
  const evQuotes = (d.evidence ?? []).map((e: any) => norm(String(e.quote ?? '')).toLowerCase()).filter((q: string) => q.length > 3)
  const ownWords = (t: string) => { const x = norm(t).toLowerCase().replace(/^["'“”]+|["'“”]+$/g, ''); return x.length > 2 && evQuotes.some((q: string) => q.includes(x)) }
  const I: Issue[] = []
  const err = (where: string, msg: string) => I.push({ level: 'error', where, msg })
  const warn = (where: string, msg: string) => I.push({ level: 'warn', where, msg })
  const ids = evidenceIds(d)
  const files = new Set((d.images ?? []).map(i => i.file))
  const prices = (d.products ?? []).map(p => p.price).filter(Boolean).map(p => norm(p!))
  const hasRating = d.signals?.rating != null || (d.reviews ?? []).some(r => r.rating != null)
  const dossierText = JSON.stringify({ ...d, reviews: [], competitor_ads: [], images: [] }).toLowerCase()      // what the business and the press say (not customers, not competitors)

  if (sb.aspect !== '9:16' || sb.fps !== 30) err('storyboard', 'aspect must be 9:16 and fps 30')
  if (sb.duration_s < 12 - 1e-6 || sb.duration_s > 20 + 1e-6) err('storyboard', 'duration is ' + sb.duration_s.toFixed(2) + ' s; it must be 12 to 20 s (change beats or bpm)')
  if (sb.shots.length < 4 || sb.shots.length > 7) err('storyboard', 'there are ' + sb.shots.length + ' shots; must be 4 to 7')
  if (!sb.music?.bpm || (!(sb.music as any).beats_file && (sb.music.bpm < 80 || sb.music.bpm > 140))) err('music', 'bpm must be given, 88 to 132')
  if (!sb.look?.prompt_style) err('look', 'look.prompt_style missing')
  if (!sb.why?.length) err('why', 'no why entries')
  for (const w of sb.why ?? []) if (!ids.has(w.evidence_id)) err('why', 'evidence id "' + w.evidence_id + '" is not in the dossier (decision: ' + w.decision.slice(0, 80) + ')')

  const copy: [string, string][] = [['end_card.headline', sb.end_card?.headline ?? ''], ['end_card.cta', sb.end_card?.cta ?? '']]
  let hero = 0, video = 0, t = 0
  const gridTimed = !!(sb.music as any)?.beats_file      // lengths come from the audio lane's measured grid, not from the director's plan
  for (const s of sb.shots) {
    const w = 'shot ' + s.id
    if (Math.abs(s.t0 - t) > 0.02) err(w, 't0 does not follow the previous shot')
    t = s.t0 + s.dur
    if (!s.beats || s.beats <= 0) err(w, 'beats missing')
    if ((s as any).role === 'hero') hero++
    // outcome (outcome.ts): scores of versions of this one shot by the ads-train words critic; additive, read by the pitch screen. Accepted; a malformed one is only a warning.
    const oc = (s as any).outcome
    if (oc !== undefined && !(oc && typeof oc.p === 'number' && typeof oc.chosen === 'string' && Array.isArray(oc.versions) && oc.versions.every((v: any) => typeof v?.ending === 'string' && typeof v?.p === 'number'))) warn(w, 'outcome is not {p, chosen, versions: [{ending, p}], scorer, at}: readers will skip it')
    if (VIDEO_TYPES.has(s.type)) {
      video++
      if (gridTimed && s.dur < 2) warn(w, s.type + ' shot lasts ' + s.dur.toFixed(2) + ' s on the audio grid: the clip is trimmed to it; little time for motion to read')
      else if (s.dur < 2 || s.dur > 5.05) err(w, s.type + ' shot lasts ' + s.dur.toFixed(2) + ' s' + (gridTimed ? ' on the audio grid' : '') + '; one generated clip is 2.5 to 5 s' + (gridTimed ? ' (cut the audio grid again: bun audio/cli.ts grid, or split the shot)' : ' (change its beats)'))
      else if (s.dur > 4.05) warn(w, s.type + ' shot lasts ' + s.dur.toFixed(2) + ' s: longer than one 4 s clip (render 5 s on LTX or hold the tail)')
      if (!s.prompt) err(w, 'prompt missing')
      else {
        for (const m of s.prompt.matchAll(new RegExp(MODEL_BANNED.source, 'gi'))) {
          const before = s.prompt.slice(Math.max(0, m.index! - 40), m.index!), after = s.prompt.slice(m.index!, m.index! + 40)
          if (/\b(no|without|never|free of|empty of|nor|or)\b[^.;]*$/i.test(before) || /out of frame|free\b/i.test(after)) continue
          err(w, 'prompt asks the video model for "' + m[0] + '": never ask for text, logos, faces, people or hands (describe the scene without them)'); break
        }
        if (sb.look?.prompt_style && !norm(s.prompt).endsWith(norm(sb.look.prompt_style))) err(w, 'prompt must end with look.prompt_style')
      }
    }
    if (s.type === 'i2v' || s.type === '3d' || s.type === 'still' || s.type === 'screen') {
      if (!s.source_image) err(w, s.type + ' shot needs source_image')
    }
    // a picture the deep researcher saved for this business (deep/assets) is real even when nobody listed it
    const deepReal = (f: string) => /^deep\/assets\/[^/]+\.(jpe?g|png|webp)$/i.test(f) && !/rejected|contact-/.test(f) && existsSync(join(process.env.GL_RUNS ?? '/bulk3/runs/arctichack', 'biz', d.slug, f))
    if (s.source_image && !files.has(s.source_image) && !deepReal(s.source_image)) err(w, 'source_image "' + s.source_image + '" is not a file in the dossier images list')
    if (s.type === 'blockout') {
      const sc: any = (s as any).scene, names = presets().map(p => p.name)
      if (!sc && !s.blockout) err(w, 'blockout shot needs a scene')
      else if (sc && names.length && !names.includes(sc.preset)) err(w, 'scene_json.preset "' + (sc.preset ?? '') + '" is not a blender preset; use one of: ' + names.join(', '))
      else if (sc && !PRODUCTS.includes(sc.product)) err(w, 'scene_json.product "' + (sc.product ?? '') + '" is not a product shape; use one of: ' + PRODUCTS.join(', '))
      if (!s.source_image && (sc?.product_visible !== false) && (d.images ?? []).some(i => i.kind === 'product')) err(w, 'blockout shows the product but names no real photo: LTX would invent the product. Give the real product photo as source_image, or make the shot i2v from a real photo, or (set scene_json.product_visible false) show only the place: counter, street, steam, no product')
      else if (!s.source_image && files.size) warn(w, 'blockout without a real photo as reference: keep the product out of it')
    }
    if (s.type === '3d' && !heroWorks()) warn(w, '3d shot, but the blender lane has no hero shot yet: the alt route will be used')
    if (s.type === 'screen' && sb.template !== 'tech-launch') err(w, 'screen shots are for the tech-launch template only')
    const o = s.overlay
    if (o && o.kind !== 'none') {
      if (!o.text && o.kind !== 'stars') err(w, 'overlay ' + o.kind + ' has no text')
      if (o.kind === 'quote') {
        if (!o.evidence_id || !ids.has(o.evidence_id)) err(w, 'quote overlay needs the evidence id of the review')
        if (!verbatim(o.text ?? '', d, o.evidence_id)) err(w, 'quote "' + (o.text ?? '').slice(0, 80) + '" is not a verbatim cut of the review ' + (o.evidence_id ?? '') + ': copy it exactly, trim only with an ellipsis')
        if (!o.attribution) err(w, 'quote overlay needs an attribution')
        const rv = reviewOf(d, o.evidence_id)
        if (rv?.ad_safe === false) err(w, 'the review ' + o.evidence_id + ' is marked not ad-safe in the dossier: choose another quote')
        if (rv?.about_business === false) err(w, 'the review ' + o.evidence_id + ' is not about this business: choose another quote')
        if (/\.{4,}|…\s*\.+|\.+\s*…|\?\?|,,|…\s*…/.test(o.text ?? '')) err(w, 'quote "' + (o.text ?? '').slice(0, 80) + '" is cut badly (stacked dots): end the cut on a whole word with at most one ellipsis mark at each cut')
        const foreign = !local && (rv ? !isEnglish(rv) : !!notEnglish(o.text ?? '', d))
        if (foreign) {
          const en = englishQuotes(d)
          if (en.length) err(w, 'the quote is in "' + (rv?.language ?? 'another language') + '" but the dossier has ' + en.length + ' usable English review(s) (' + en.slice(0, 4).map((r: any) => r.evidence_id).join(', ') + '): the ad is in English, quote one of those')
          else if (fast) err(w, 'the quote is not in English and live mode has no subtitle line: open on the product with an English title instead (no quote)')
          else if (!(o as any).translation) err(w, 'a quote that is not in English needs overlay.translation (the English gloss from the dossier), set as a subtitle line under it')
          else warn(w, 'quote in "' + (rv?.language ?? 'another language') + '": the film must set overlay.translation as an English subtitle line under it')
        }
        if (words(o.text ?? '') > 14) err(w, 'quote overlay has ' + words(o.text ?? '') + ' words; trim to at most 14 with an ellipsis')
        if (words(o.text ?? '') / Math.max(s.dur, 0.1) > 4.2) warn(w, 'quote may be too long to read in ' + s.dur.toFixed(1) + ' s')
      } else if (o.kind === 'stars') {
        if (!hasRating) err(w, 'stars overlay but the dossier has no rating')
        if (s !== sb.shots[sb.shots.length - 1] && s.dur < 1.5) err(w, 'the rating card lasts ' + s.dur.toFixed(2) + ' s: a rating needs 1.5 s or more to be read')
      } else if (o.kind === 'price') {
        // a price is also real when deep research read it off the menu or the shop (evidence kind product, an amount with two decimals)
        const deepPrices = (d.evidence ?? []).filter((e: any) => /^d\d/.test(e.id ?? '') && ['product', 'price', 'menu'].includes(e.kind)).flatMap((e: any) => ((String(e.quote ?? '') + ' ' + String(e.claim ?? '')).match(/\d+[.,]\d{2}(?!\d)|(?:EUR|€|SEK|kr)\s?\d{1,3}(?:[ .]\d{3})?(?![.,]?\d)|\d{1,3}(?:[ .]\d{3})?\s?(?:EUR|€|euroa?|SEK|kr|:-)(?![a-z])/gi) ?? []).flatMap(x => /[.,]\d{2}$/.test(x) ? amounts(x) : [x.replace(/[^\d]/g, '')]))
        const have = new Set([...prices.flatMap(amounts), ...deepPrices]), asked = amounts(o.text ?? '').filter(a => !/^\d$/.test(a) || have.has(a))
        if (!prices.some(p => norm(o.text ?? '').includes(p) || p.includes(norm(o.text ?? ''))) && !(asked.length && asked.some(a => have.has(a)))) err(w, 'price "' + o.text + '" is not a price in the dossier')
        const ne = notEn((o.text ?? '').replace(/[\d.,€$£]+/g, ' '))
        if (ne) err(w, 'price overlay "' + o.text + '" has the non-English word "' + ne + '": keep the amount and currency as the dossier writes them and put any word around them in English ("from 10,53 €")')
        if (s !== sb.shots[sb.shots.length - 1] && s.dur < 1.5) err(w, 'the price card lasts ' + s.dur.toFixed(2) + ' s: a price needs 1.5 s or more to be read')
      } else {
        if (words(o.text ?? '') > 7) err(w, o.kind + ' overlay has ' + words(o.text ?? '') + ' words; at most 7')
        if (s !== sb.shots[sb.shots.length - 1] && s.dur < readSeconds(s) - 0.06) err(w, words(o.text ?? '') + ' words in ' + s.dur.toFixed(2) + ' s cannot be read: give the shot ' + readSeconds(s).toFixed(1) + ' s or more, or cut words')
        if (verbatim(o.text ?? '', d) === false && !ownWords(o.text ?? '')) copy.push([w + ' overlay', o.text ?? ''])
        const ne = notEn(o.text ?? '')
        if (ne) err(w, o.kind + ' overlay "' + o.text + '" is not English ("' + ne + '"): all copy that is not a verbatim customer quote is English')
      }
    }
    if (s.type === 'type' && (!o || o.kind === 'none' || !o.text)) err(w, 'type card has no words')
    if (local && o && o.kind !== 'none' && o.text && !(o as any).translation && notEnglish(o.text, d)) warn(w, 'the film is in "' + lang + '": give overlay.translation (an English gloss) so the Wall and the review can read the line')
  }
  if (hero !== 1) err('shots', 'exactly one shot must have role "hero" (found ' + hero + ')')
  if (video === 0 && (d.images ?? []).length) warn('shots', 'no video model shot in the film')
  const last = sb.shots[sb.shots.length - 1]
  if (last && last.overlay?.kind !== 'cta') err('shots', 'the last shot must be the end card (overlay kind cta)')
  if (last && last.dur < 2.45) err('shot ' + last.id, 'the end card lasts ' + last.dur.toFixed(2) + ' s: it needs 2.5 s or more to read the name, the URL and the call to action' + (gridTimed ? ' (audio lane: bun audio/cli.ts grid with --endcard 2.5, or take the time from the shot before it)' : ' (give it more beats)'))
  // the first second: a real moving image of the product, never a bare type card (SPEC 13:05 point 4)
  const first = sb.shots[0]
  if (first && (d.images ?? []).some(i => i.kind !== 'logo')) {
    if (first.type === 'type') err('shot ' + first.id, 'shot 1 is a type card: the first second must be the strongest real moving image of the product, with the hook words as an overlay on it from frame 0')
    else if ((first.type === 'mg' || first.type === 'still') && !first.source_image) err('shot ' + first.id, 'shot 1 is a ' + first.type + ' with no photo: the first second must be a real image of the product (i2v from a real photo is best; for software, a screen capture already moving)')
    else if (first.type === 'still' || first.type === 'mg') warn('shot ' + first.id, 'shot 1 is a ' + first.type + ', not video: i2v from the same photo stops more thumbs')
  }
  const stills = sb.shots.filter(s => s.type === 'still').length
  if (stills > 1) warn('shots', stills + ' still shots: a film of stills reads as a slideshow; at most one')
  const usedPhotos = sb.shots.filter(s => s.source_image && s !== last).map(s => s.source_image!)
  const dup = usedPhotos.find((f, i) => usedPhotos.indexOf(f) !== i)
  if (dup) warn('shots', 'the photo ' + dup + ' is used in two shots: it reads as a frozen frame; use another photo')
  for (const s of sb.shots) if (s.overlay && s.overlay.kind !== 'none' && s !== last && s.dur < 1.5) warn('shot ' + s.id, 'a shot with words lasts ' + s.dur.toFixed(2) + ' s: too short to read')
  for (const [where, text] of copy.filter(([, t]) => !ownWords(t))) {
    if (!text) continue
    if (/[—–]/.test(text)) err(where, 'no em or en dashes in copy: "' + text + '"')
    if (/!/.test(text)) err(where, 'no exclamation marks in copy: "' + text + '"')
    const b = text.match(BANNED)
    if (b) err(where, 'copy uses "' + b[0] + '", which the evidence does not carry: "' + text + '"')
    const fw = text.match(FACT_WORDS)
    if (fw && !dossierText.includes(/^since/i.test(fw[0]) ? fw[0].slice(-4) : fw[0].toLowerCase())) err(where, 'copy says "' + fw[0] + '" and the dossier never does: "' + text + '". Say only what the dossier states')
    if (where.startsWith('end_card')) { const ne = notEn(text); if (ne) err(where, 'not English ("' + ne + '"): "' + text + '"') }
    if (/\p{Extended_Pictographic}/u.test(text)) err(where, 'no emoji in copy')
  }
  if (!sb.end_card?.url || host(sb.end_card.url).split('/')[0] !== host(d.url).split('/')[0]) err('end_card', 'url must be the dossier url (' + host(d.url) + ')')
  if (words(sb.end_card?.cta ?? '') > 4 || !sb.end_card?.cta) err('end_card', 'cta must be 1 to 4 words')
  if (words(sb.hook ?? '') > 14) warn('hook', 'hook is long')
  return I
}
