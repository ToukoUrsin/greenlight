// Shared helpers for the director lane: paths, dossier loading, the text brief, image thumbs, lane status excerpts.
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync, readdirSync, openSync, readSync, closeSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import type { Dossier, Storyboard } from '../contracts/types.ts'

export const REPO = resolve(dirname(new URL(import.meta.url).pathname), '..')
export const RUNS = process.env.GL_RUNS ?? '/bulk3/runs/arctichack'
export const bizDir = (slug: string) => join(RUNS, 'biz', slug)
const LANG_NAMES: Record<string, string> = { en: 'English', fi: 'Finnish', sv: 'Swedish', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', nl: 'Dutch', da: 'Danish', no: 'Norwegian', nb: 'Norwegian', et: 'Estonian', pt: 'Portuguese', pl: 'Polish' }
/** The film's language is the language the business uses with its own customers: dossier.language (coordinator 4 Dec 00:56 UTC, after an English ad
 *  was made for a Finnish summer pub). A film in another language is a hard block. GL_FILM_LANG=en puts every film back to English. */
export function filmLang(d: any): { code: string; name: string; local: boolean } {
  const code = String(process.env.GL_FILM_LANG || d?.language || 'en').trim().toLowerCase().slice(0, 2) || 'en'
  return { code, name: LANG_NAMES[code] || code, local: code !== 'en' }
}
export const prompt = (name: string) => readFileSync(join(REPO, 'director', 'prompts', name + '.md'), 'utf8')
export const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8'))
export function writeJson(p: string, v: unknown) { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(v, null, 2) + '\n') }
export const log = (...a: unknown[]) => console.error('[director]', ...a)

/** en, fi or sv for a short review text, from letters and the commonest words (deep-research reviews carry no language field). */
export function guessLang(t: string): string {
  const s = ' ' + t.toLowerCase().replace(/[^\p{L}]+/gu, ' ') + ' '
  const n = (ws: string[]) => ws.filter(w => s.includes(' ' + w + ' ')).length
  const fi = n(['ja', 'on', 'oli', 'ei', 'hyvä', 'ihana', 'todella', 'paras', 'myös', 'kun', 'että', 'mutta', 'aina', 'kiitos', 'palvelu', 'tämä', 'täällä', 'hyvää', 'kahvi', 'paikka'])
  const sv = n(['och', 'är', 'det', 'jag', 'min', 'med', 'för', 'inte', 'mycket', 'en', 'har', 'som', 'på', 'till', 'av', 'den', 'verkligen', 'fina', 'var', 'mina'])
  const en = n(['the', 'and', 'is', 'was', 'of', 'to', 'a', 'in', 'it', 'for', 'with', 'this', 'very', 'you', 'we', 'i', 'my', 'are', 'had', 'their'])
  if (en >= Math.max(fi, sv) && en > 0 && !(/[äöå]/.test(s) && Math.max(fi, sv) >= en)) return 'en'
  if (fi > sv) return 'fi'
  if (sv > 0 && sv >= fi) return 'sv'
  return /[äöå]/.test(s) ? 'fi' : 'en'
}
/** Width and height of a jpg, png or webp from its header (no decoder); [0, 0] when unreadable. */
export function imgSize(p: string): [number, number] {
  try {
    const fd = openSync(p, 'r'), b = Buffer.alloc(768 * 1024), n = readSync(fd, b, 0, b.length, 0); closeSync(fd)
    if (b.toString('ascii', 1, 4) === 'PNG') return [b.readUInt32BE(16), b.readUInt32BE(20)]
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const t = b.toString('ascii', 12, 16)
      if (t === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
      if (t === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
      if (t === 'VP8L') { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)] }
    }
    if (b[0] === 0xff && b[1] === 0xd8) { let i = 2; while (i + 9 < n) { if (b[i] !== 0xff) { i++; continue } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01 || m === 0xff) { i += 2; continue } i += 2 + b.readUInt16BE(i + 2) } }
  } catch {}
  return [0, 0]
}
export function loadDossier(slug: string): Dossier {
  const p = join(bizDir(slug), 'dossier.json')
  if (!existsSync(p)) throw new Error('no dossier at ' + p + ' (hunter lane writes it; for a stand-in run: bun director/cli.ts standin)')
  const d = readJson<Dossier>(p)
  // deep research (workflow greenlight-deep-hunt, hunter deep): RUNS/biz/<slug>/deep/evidence.json, ids d1.. ; merged here read-only until the hunter merges it into the dossier
  try {
    const deep = readJson<any[]>(join(bizDir(slug), 'deep', 'evidence.json'))
    const have = new Set((d.evidence ?? []).map(e => e.id))
    d.evidence = [...(d.evidence ?? []), ...(Array.isArray(deep) ? deep : []).filter(e => e?.id && !have.has(e.id) && e.claim && e.source_url).map(e => ({ ...e, source: e.source ?? '', via: e.via ?? 'keenable-search', fetched_at: e.fetched_at ?? '' }))]
    // the deep researcher's own photos (deep/assets/*, kind photo with a file): real pictures of the product and the place, usable as source_image
    const files = new Set((d.images ?? []).map(i => i.file))
    for (const e of Array.isArray(deep) ? deep : []) {
      const f = typeof e?.file === 'string' ? e.file.replace(/^\.?\//, '') : ''
      if (!f || files.has(f) || /rejected/.test(f) || !/\.(jpe?g|png|webp)$/i.test(f) || !existsSync(join(bizDir(slug), f))) continue
      const c = String(e.claim ?? ''), m = c.match(/(\d{3,5})\s?x\s?(\d{3,5})/)
      const name = f.split('/').pop()!.toLowerCase(), head = c.replace(/^Photo [^:]+:\s*/, '').slice(0, 90)
      const kind = /(^|[-_])(logo|wordmark|graphic)/.test(name) ? 'logo' : /(^|[-_])(place|shop|facade|interior|terrace|building|brewery|bar|roastery|exterior)([-_.]|$)/.test(name) || /facade|fa\u00e7ade|interior|terrace|shop counter|shopfront|building|street view|exterior|dining room|event room/i.test(head) ? 'place' : 'product'
      ;(d.images ??= []).push({ file: f, source_url: e.source_url ?? '', kind, w: m ? +m[1] : 0, h: m ? +m[2] : 0, note: 'deep research ' + e.id + ': ' + c.replace(/^Photo [^:]+:\s*/, '').slice(0, 200) } as any)
      files.add(f)
    }
  } catch {}
  // customer reviews the deep hunt read (kind review: verbatim quote, author, ad_safe, about): quotable like the dossier's own, under their d-id
  try {
    const deep = readJson<any[]>(join(bizDir(slug), 'deep', 'evidence.json'))
    const haveId = new Set((d.reviews ?? []).map(r => r.evidence_id)), haveQ = new Set((d.reviews ?? []).map(r => String(r.quote ?? '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60)))
    for (const e of Array.isArray(deep) ? deep : []) {
      if (e?.kind !== 'review' || !e.id || !e.quote || !e.source_url || haveId.has(e.id)) continue
      const q = String(e.quote).trim(), key = q.toLowerCase().replace(/\s+/g, ' ').slice(0, 60)
      if (q.length < 8 || haveQ.has(key)) continue
      const rating = typeof e.rating === 'number' ? e.rating : undefined
      ;(d.reviews ??= []).push({ quote: q, author: e.author || undefined, rating, source: e.source ?? '', source_url: e.source_url, date: e.date || undefined, evidence_id: e.id, ...(e.ad_safe != null ? { ad_safe: e.ad_safe } : {}), ...(e.about ? { about: e.about } : {}), language: guessLang(q), deep: true } as any)
      haveId.add(e.id); haveQ.add(key)
    }
  } catch {}
  // the same for deep/photos.json (the deep hunt's photo pass: file, note, product, people) and for any picture left in deep/assets
  try {
    const files = new Set((d.images ?? []).map(i => i.file))
    const okFile = (f: string) => !!f && !files.has(f) && !/rejected|contact-/.test(f) && /\.(jpe?g|png|webp)$/i.test(f) && existsSync(join(bizDir(slug), f))
    let ph: any[] = []; try { const j = readJson<any>(join(bizDir(slug), 'deep', 'photos.json')); ph = Array.isArray(j) ? j : Array.isArray(j?.photos) ? j.photos : [] } catch {}
    for (const p of ph) {
      const f = typeof p?.file === 'string' ? p.file.replace(/^\.?\//, '') : ''
      if (!okFile(f)) continue
      ;(d.images ??= []).push({ file: f, source_url: p.source_url ?? '', kind: p.people ? 'people' : 'product', w: Number(p.w) || 0, h: Number(p.h) || 0, note: 'deep research photo: ' + [p.product, p.note, p.vertical].filter(Boolean).join('; ').slice(0, 220) + (p.third_party_brands ? '; shows another brand' : '') } as any)
      files.add(f)
    }
    const dirA = join(bizDir(slug), 'deep', 'assets')
    // pictures nobody described are a fallback only: for a dossier with fewer than 6 usable photos (the writer cannot see what an undescribed file shows beyond the first thumbnails)
    const usable = (d.images ?? []).filter(i => i.kind !== 'logo' && i.kind !== 'screenshot').length
    if (existsSync(dirA) && usable < 6) for (const n of readdirSync(dirA).sort()) {
      const f = 'deep/assets/' + n
      if (!okFile(f) || /(^|[-_])(ad|ads|creative|screenshot|screen|capture|page)([-_.]|\d)/i.test(n)) continue      // an ad creative or a page capture is evidence, not a product photo
      ;(d.images ??= []).push({ file: f, source_url: '', kind: /(^|[-_])(logo|wordmark)/i.test(n) ? 'logo' : 'product', w: 0, h: 0, note: 'deep research photo (no note): ' + n } as any)
      files.add(f)
    }
    // photos the decided plan names: always in the list (whatever the count above), marked so the thumbnails show them first
    try {
      const plan = readFileSync(planFile(slug), 'utf8')
      if (existsSync(dirA)) for (const n of readdirSync(dirA).sort()) {
        const f = 'deep/assets/' + n
        if (!plan.includes(n) || !/\.(jpe?g|png|webp)$/i.test(n)) continue
        const have = (d.images ?? []).find(i => i.file === f)
        if (have) { (have as any).planned = true; continue }
        if (!okFile(f)) continue
        ;(d.images ??= []).push({ file: f, source_url: '', kind: 'product', w: 0, h: 0, note: 'named in the plan', planned: true } as any)
      }
      for (const i of d.images ?? []) if (!i.file.startsWith('deep/') && plan.includes(i.file.split('/').pop()!)) (i as any).planned = true
    } catch {}
    for (const i of d.images ?? []) if (i.file.startsWith('deep/') && (!i.w || !i.h)) { const [w, h] = imgSize(join(bizDir(slug), i.file)); i.w = w; i.h = h }
  } catch {}
  return d
}
/** The deep researcher's brief for film agents and critics, when one exists. */
export function deepBrief(slug: string, n = 9000): string { try { return clip(readFileSync(join(bizDir(slug), 'DEEP.md'), 'utf8'), n) } catch { return '' } }
/** What the brain lane has measured about hooks and first shots so far (RUNS/brain/creative.json). */
export function brainPriors(): string { try { const c = readJson<any>(join(RUNS, 'brain', 'creative.json')); return [c.policy, c.hook?.note, c.first_shot?.note, c.signal_note].filter(Boolean).join(' | ').slice(0, 900) } catch { return '' } }
export function loadStoryboard(slug: string): Storyboard { return readJson<Storyboard>(join(bizDir(slug), 'storyboard.json')) }

export function sh(cmd: string, args: string[], opts: { timeout?: number } = {}): { ok: boolean; out: string } {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: opts.timeout ?? 120_000, maxBuffer: 64 << 20 })
  return { ok: r.status === 0, out: (r.stdout ?? '') + (r.stderr ?? '') }
}

/** The decided plan of a film: plan/V2.md (SPEC 14:16 EET: three directors and a creative director) when it exists, else plan/PLAN.md. '' when the plan stage has not run. */
export function planFile(slug: string): string {
  for (const n of ['V2.md', 'PLAN.md']) { const p = join(bizDir(slug), 'plan', n); if (existsSync(p)) return p }
  return ''
}
export function planMd(slug: string, max = 16000): string {
  const p = planFile(slug); if (!p) return ''
  try { const t = readFileSync(p, 'utf8'); return t.length > max ? t.slice(0, max) + ' […]' : t } catch { return '' }
}

/** Downscaled jpg copies of the dossier's best photos so the model can look at them. Returns [{file (dossier-relative), thumb (abs path)}]. */
export function thumbs(d: Dossier, max = 12): { file: string; thumb: string; kind: string; w: number; h: number; note?: string }[] {
  const dir = join(bizDir(d.slug), 'director', 'thumbs')
  mkdirSync(dir, { recursive: true })
  const rank = (k: string) => ({ product: 0, place: 1, screenshot: 2, people: 3, logo: 4 } as Record<string, number>)[k] ?? 5
  const imgs = [...(d.images ?? [])].filter(i => existsSync(join(bizDir(d.slug), i.file)))
    .sort((a, b) => ((b as any).planned ? 1 : 0) - ((a as any).planned ? 1 : 0) || rank(a.kind) - rank(b.kind) || (((b as any).quality ?? 0) - ((a as any).quality ?? 0)) || Math.min(b.w, b.h) - Math.min(a.w, a.h))
  // the best photos, then one capture of their site (for the look) and the logo
  const logo = imgs.find(i => i.kind === 'logo')
  const shotsAll = imgs.filter(i => i.kind === 'screenshot')
  const shot = d.kind === 'tech' ? shotsAll.slice(0, 4) : [shotsAll.find(i => /phone/.test(i.file)) ?? shotsAll[0]].filter(Boolean)
  const pickd = imgs.filter(i => i.kind !== 'logo' && i.kind !== 'screenshot').slice(0, max - shot.length - (logo ? 1 : 0))
  pickd.push(...shot)
  if (logo) pickd.push(logo)
  const out: { file: string; thumb: string; kind: string; w: number; h: number; note?: string }[] = []
  for (const im of pickd) {
    const src = join(bizDir(d.slug), im.file)
    // named after the file it shows, never after its place in the list: the list changes between runs (deep photos arrive) and a thumbnail kept under an index then shows another picture
    let hsh = 5381; for (const ch of im.file) hsh = ((hsh * 33) ^ ch.charCodeAt(0)) >>> 0
    const thumb = join(dir, 'f-' + hsh.toString(36) + '.jpg')
    if (!existsSync(thumb) || statSync(thumb).mtimeMs < statSync(src).mtimeMs) {
      const r = sh('ffmpeg', ['-v', 'error', '-y', '-i', src, '-frames:v', '1', '-update', '1', '-vf', "scale='if(gt(iw,ih),min(800,iw),-2)':'if(gt(iw,ih),-2,min(800,ih))',format=yuvj420p", '-q:v', '4', thumb])
      if (!r.ok) { log('thumb failed for', im.file, r.out.slice(0, 200)); continue }
    }
    out.push({ file: im.file, thumb, kind: im.kind, w: im.w, h: im.h, note: im.note })
  }
  return out
}

function clip(s: string | undefined, n: number): string { return !s ? '' : s.length > n ? s.slice(0, n) + ' […]' : s }
const clip_old = (s: string | undefined, n: number) => !s ? '' : s.length > n ? s.slice(0, n) + ' […]' : s

/** The dossier as a compact text brief with evidence ids, the only source of truth for claims. */
export function brief(d: Dossier): string {
  const L: string[] = []
  L.push('BUSINESS: ' + d.name + ' | ' + d.url + ' | kind ' + d.kind + ' | segment ' + d.segment + ' | ' + [d.city, d.country].filter(Boolean).join(', ') + ' | site language ' + d.language)
  L.push('WHAT THEY SELL: ' + d.one_liner)
  L.push('BRAND: colours ' + (d.brand?.colors ?? []).join(' ') + (d.brand?.tone ? ' | tone: ' + d.brand.tone : '') + (d.brand?.font_hint ? ' | font hint: ' + d.brand.font_hint : '') + (d.brand?.logo ? ' | logo file: ' + d.brand.logo : ''))
  const facts = (d as any).facts
  if (facts && typeof facts === 'object') L.push('FACTS FROM THEIR OWN SITE: ' + Object.entries(facts).filter(([k, v]) => typeof v === 'string' && !/geocoder|evidence/.test(k)).map(([k, v]) => k + ': "' + clip(v as string, 200) + '"').join(' | ') + (facts.home_evidence ? ' [' + facts.home_evidence + ']' : ''))
  if (d.signals?.trigger) L.push('RECENT TRIGGER: ' + d.signals.trigger)
  L.push('PRODUCTS (price only where given):')
  for (const p of (d.products ?? []).slice(0, 12)) L.push('- ' + p.name + (p.price ? ' | price ' + p.price : ' | no price in dossier') + (p.image ? ' | image ' + p.image : ''))
  L.push('SIGNALS: rating ' + (d.signals?.rating ?? 'none in dossier') + ' | review count ' + (d.signals?.review_count ?? 'none in dossier') + ' | own ads running ' + (d.own_ads?.running ?? '?') + ' | has video ads ' + (d.own_ads?.has_video_ads ?? '?') + (d.own_ads?.evidence_id ? ' [' + d.own_ads.evidence_id + ']' : ''))
  L.push('CUSTOMER REVIEWS (verbatim; quote only these, exactly; English and ad-safe ones first):')
  const en = (r: any) => !r.language || /^en/i.test(r.language), rankR = (r: any) => (r.ad_safe === false || r.about_business === false ? 4 : 0) + (en(r) ? 0 : 2) + (r.verified_verbatim === true ? 0 : 1)
  for (const r of [...(d.reviews ?? [])].sort((a, b) => rankR(a) - rankR(b)).slice(0, 24)) L.push('- [' + r.evidence_id + '] ' + ((r as any).ad_safe === false ? 'NOT AD-SAFE, never on screen: ' : '') + ((r as any).about_business === false ? 'ABOUT ANOTHER BUSINESS, never use: ' : '') + '"' + r.quote + '"' + ((r as any).about ? ' | about the ' + (r as any).about : '') + ((r as any).verified_verbatim === true ? ' | verified verbatim' : '') + ' | author ' + (r.author ?? 'not given') + ' | ' + r.source + (r.rating != null ? ' | ' + r.rating + ' stars' : '') + (r.date ? ' | ' + r.date : '') + ((r as any).sentiment ? ' | ' + (r as any).sentiment : '') + ((r as any).language && (r as any).language !== 'en' ? ' | language ' + (r as any).language : '') + ((r as any).translation_en ? ' | English gloss (for overlay.translation only, never as the quote): "' + (r as any).translation_en + '"' : '') + ' | source ' + r.source_url)
  if (!(d.reviews ?? []).length) L.push('- none in dossier: no customer quote may appear in the film')
  L.push('COMPETITOR ADS (what has survived in this category; take structure, never words):')
  for (const a of [...(d.competitor_ads ?? [])].sort((x, y) => (y.days_running ?? 0) - (x.days_running ?? 0)).slice(0, 8)) L.push('- [' + a.evidence_id + '] ' + a.advertiser + ' | running ' + (a.days_running ?? '?') + ' days' + (a.format ? ' | ' + a.format : '') + ((a as any).landing ? ' | landing ' + (a as any).landing : '') + (a.text ? ' | text: "' + clip(a.text, 400) + '"' : ''))
  if (!(d.competitor_ads ?? []).length) L.push('- none in dossier')
  L.push('SITE HISTORY (Time Machine):')
  for (const h of (d.history ?? []).slice(0, 8)) L.push('- [' + h.evidence_id + '] ' + h.as_of + (h.headline ? ' | headline "' + clip(h.headline, 160) + '"' : '') + ' | ' + clip(h.note, 300))
  L.push('EVIDENCE (id | claim | quote | source):')
  for (const e of (d.evidence ?? []).slice(0, 130)) L.push('- [' + e.id + '] ' + clip(e.claim, 260) + (e.quote ? ' | "' + clip(e.quote, 300) + '"' : '') + ' | ' + e.source)
  L.push('IMAGES (real photos from their site; file paths are exact; a decision that rests on a photo may cite it as img:<file>):')
  for (const i of d.images ?? []) L.push('- ' + i.file + ' | ' + i.kind + ' | ' + i.w + 'x' + i.h + (i.note ? ' | ' + clip(i.note, 160) : ''))
  if (!(d.images ?? []).length) L.push('- none: no i2v or 3d shots are possible; use type, mg and blockout')
  return L.join('\n')
}

/** Live notes from the lanes that render our shots, so prompts adapt to what really works today. */
export function laneNotes(): string {
  const out: string[] = []
  for (const lane of ['blender', 'ltx-serve', 'wan-serve', 'gpu-serve', 'editor', 'audio', 'studio']) {
    const p = join(REPO, 'status', lane + '.md')
    if (!existsSync(p)) continue
    const t = readFileSync(p, 'utf8')
    out.push('### ' + lane + ' lane status (live)\n' + clip(t, lane === 'blender' ? 9000 : 3000))
  }
  const guide = join(REPO, 'director', 'PROMPTS.md')
  if (existsSync(guide)) out.push('### our own prompt guide (director/PROMPTS.md)\n' + clip(readFileSync(guide, 'utf8'), 7000))
  return out.join('\n\n')
}

export function ffprobe(file: string): { w: number; h: number; fps: number; dur: number; audio: boolean } {
  const r = sh('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file])
  const j = JSON.parse(r.out || '{}')
  const v = (j.streams ?? []).find((s: any) => s.codec_type === 'video') ?? {}
  const [a, b] = String(v.avg_frame_rate ?? '0/1').split('/').map(Number)
  return { w: v.width ?? 0, h: v.height ?? 0, fps: b ? a / b : 0, dur: Number(j.format?.duration ?? v.duration ?? 0), audio: (j.streams ?? []).some((s: any) => s.codec_type === 'audio') }
}
