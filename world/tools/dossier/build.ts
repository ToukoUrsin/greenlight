// Builds world/public/data/dossier/<slug>.json (open, people, head) from RUNS/biz/<slug>. Rerunnable.
// Usage: bun world/tools/dossier/build.ts [slug ...]   (no args: the show businesses in public/data/show.json)
import fs from 'node:fs'
import path from 'node:path'

const RUNS = '/bulk3/runs/arctichack'
const WORLD = path.resolve(import.meta.dir, '../..')
const OUT = path.join(WORLD, 'public/data/dossier')
const MEDIA = path.join(RUNS, 'world/media/dossier')
const show = JSON.parse(fs.readFileSync(path.join(WORLD, 'public/data/show.json'), 'utf8'))
const slugs = process.argv.slice(2).length ? process.argv.slice(2) : [...new Set(Object.values(show.biz).filter(Boolean) as string[])]
fs.mkdirSync(OUT, { recursive: true })

const rd = (p: string) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return null } }
const host = (u?: string) => { try { return u ? new URL(u).hostname.replace(/^www\./, '') : '' } catch { return '' } }

function img(slug: string, rel: string, w = 640): string | null {
  const src = path.join(RUNS, 'biz', slug, rel)
  if (!fs.existsSync(src)) return null
  const name = rel.replace(/[\/]/g, '_').replace(/\.(png|jpe?g|webp)$/i, '') + '-' + w + '.jpg'
  const dst = path.join(MEDIA, slug, name)
  if (!fs.existsSync(dst) || fs.statSync(dst).mtimeMs < fs.statSync(src).mtimeMs) {
    fs.mkdirSync(path.dirname(dst), { recursive: true })
    const r = Bun.spawnSync(['nice', '-n', '10', 'convert', src + '[0]', '-auto-orient', '-resize', w + 'x' + Math.round(w * 1.6) + '>', '-strip', '-quality', '82', dst])
    if (r.exitCode !== 0) { console.warn('convert failed', src, r.stderr.toString()); return null }
  }
  return './media/dossier/' + slug + '/' + name
}
function font(slug: string, rel: string): string | null {
  const src = path.join(RUNS, 'biz', slug, rel)
  if (!fs.existsSync(src)) return null
  const dst = path.join(MEDIA, slug, 'fonts', path.basename(rel))
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  if (!fs.existsSync(dst)) fs.copyFileSync(src, dst)
  return './media/dossier/' + slug + '/fonts/' + path.basename(rel)
}

async function googleFont(slug: string, fam: string) {
  const dir = path.join(MEDIA, slug, 'fonts'); fs.mkdirSync(dir, { recursive: true })
  const css = await (await fetch('https://fonts.googleapis.com/css2?family=' + encodeURIComponent(fam).replace(/%20/g, '+') + ':ital,wght@0,400;0,700;1,400&display=block', { headers: { 'user-agent': 'Mozilla/5.0 Chrome/120' } })).text()
  const out: any[] = []
  for (const m of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
    const blk = m[1]
    if (/unicode-range:[^;]*U\+0000-00FF/.test(blk) === false && /unicode-range/.test(blk)) continue // latin only
    const style = /font-style:\s*(\w+)/.exec(blk)?.[1] || 'normal', weight = Number(/font-weight:\s*(\d+)/.exec(blk)?.[1] || 400)
    const url = /url\(([^)]+)\)/.exec(blk)?.[1]; if (!url) continue
    const name = fam.replace(/\s+/g, '') + '-' + weight + (style === 'italic' ? 'i' : '') + '.woff2', dst = path.join(dir, name)
    if (!fs.existsSync(dst)) fs.writeFileSync(dst, Buffer.from(await (await fetch(url)).arrayBuffer()))
    out.push({ weight, style, url: './media/dossier/' + slug + '/fonts/' + name })
  }
  return out
}

const EP: Record<string, string> = { '/v1/search': 'search', '/v1/fetch': 'fetch', '/v1/time-machine/versions': 'time machine', '/v1/time-machine/fetch': 'time machine', '/v1/monitors': 'monitors' }

for (const slug of slugs) {
  const dir = path.join(RUNS, 'biz', slug)
  const d = rd(path.join(dir, 'dossier.json'))
  if (!d) { console.warn('no dossier', slug); continue }
  const kl = rd(path.join(dir, 'keenable_log.json')) || { entries: [] }
  const roOwn = rd(path.join(dir, 'reachout.json'))
  const ro = roOwn || rd(path.join(RUNS, 'world/reach', slug + '.json'))
  const ev: Record<string, any> = Object.fromEntries((d.evidence || []).map((e: any) => [e.id, e]))
  const evAt = (id?: string) => (id && ev[id]?.fetched_at) || null
  const SRC = 'RUNS/biz/' + slug + '/dossier.json'

  // the Keenable calls, in order
  const calls = (kl.entries || []).map((c: any) => ({ at: c.at, tool: EP[c.endpoint] || c.endpoint, endpoint: c.endpoint, arg: c.arg, ms: c.ms, ok: c.ok !== false }))
    .sort((a: any, b: any) => a.at.localeCompare(b.at))
  const t0 = calls[0]?.at || d.created_at
  const siteFetch = calls.find((c: any) => c.tool === 'fetch')?.at || t0

  // findings, each with the time it landed
  const items: any[] = []
  const reviews = (d.reviews || []).filter((r: any) => r.verified_verbatim !== false && r.quote)
  // favour short, specific, positive quotes for the wall; keep all
  const rscore = (r: any) => (r.sentiment === 'positive' ? 2 : r.sentiment === 'mixed' ? 1 : 0) + (r.quote.length < 190 && r.quote.length > 50 ? 2 : 0) + (r.ad_safe ? 1 : 0)
  reviews.sort((a: any, b: any) => rscore(b) - rscore(a))
  reviews.slice(0, 6).forEach((r: any, i: number) => items.push({ kind: 'review', at: evAt(r.evidence_id) || siteFetch, quote: r.quote, author: r.author || null, source: r.source || host(r.source_url), sentiment: r.sentiment, src: r.source_url, evidence: r.evidence_id, rank: i }))

  const prodImgs = new Set<string>()
  const products = (d.products || []).filter((p: any) => p.image).slice(0, 8).map((p: any) => { prodImgs.add(p.image); return { name: p.name, price: p.price || null, img: img(slug, p.image, 1200), src: p.url } }).filter((p: any) => p.img)
  products.forEach((p: any, i: number) => items.push({ kind: 'product', at: siteFetch, ...p, rank: i }))
  if (products.length < 3) {
    // no product pages with pictures: use the product photos the hunter kept, named by its own note
    for (const m of (d.images || []).filter((m: any) => m.kind === 'product' && !prodImgs.has(m.file)).sort((a: any, b: any) => (b.quality ?? 0) - (a.quality ?? 0)).slice(0, 6 - products.length)) {
      const p = { name: String(m.note || '').replace(/;\s*q\d.*$/, ''), price: null, img: img(slug, m.file, 1200), src: m.source_url, name_from: 'hunter photo note' }
      if (p.img) { prodImgs.add(m.file); products.push(p) }
    }
    products.forEach((p: any, i: number) => { if (p.name_from) items.push({ kind: 'product', at: siteFetch, ...p, rank: i }) })
  }
  const photos = (d.images || []).filter((m: any) => !prodImgs.has(m.file) && (m.quality ?? 3) >= 4).slice(0, 6).map((m: any) => ({ img: img(slug, m.file, 420), note: m.note || '', kind2: m.kind, src: m.source_url })).filter((m: any) => m.img)

  const b = d.brand || {}
  let fontFiles = (b.font_files?.display?.files || []).map((f: any) => ({ weight: f.weight, style: f.style, url: font(slug, f.file) })).filter((f: any) => f.url)
  let fontSrc = b.font_files?.source || null
  const gfam = b.fonts_clean?.display_google
  if (!fontFiles.length && gfam) {
    // the hunter named the family but kept no files: take the same OFL family from Google Fonts
    try { fontFiles = await googleFont(slug, gfam); fontSrc = 'fonts.google.com (OFL), family named by the hunter in brand.fonts_clean' } catch (e) { console.warn('font', gfam, e) }
  }
  const brand = {
    colors: (b.colors || []).slice(0, 6), roles: b.roles || null, tone: b.tone || null, feel: b.feel || [],
    font: { family: b.font_files?.display?.family || b.fonts_clean?.display_google || b.font_hint || null, site_font: b.fonts_clean?.display || b.fonts?.display || null, exact: !!b.fonts_clean?.display_exact, files: fontFiles, src: fontSrc },
    at: b.font_files?.at || siteFetch, src: SRC + ' brand',
    screenshot: img(slug, 'assets/screenshot-desktop.png', 960) || img(slug, 'assets/screenshot-desktop-full.jpg', 960),
  }
  items.push({ kind: 'brand', at: brand.at })

  const oa = d.own_ads || {}
  const ownAds = { running: oa.running ?? (oa.ads || []).length, has_video: !!oa.has_video_ads, formats: [...new Set((oa.ads || []).map((a: any) => a.format).filter(Boolean))], oldest: (oa.ads || []).map((a: any) => a.started).filter(Boolean).sort()[0] || null, src: oa.source_url || null, at: evAt(oa.evidence_id) || null }
  items.push({ kind: 'own_ads', at: ownAds.at || siteFetch })
  const compAds = (d.competitor_ads || []).slice().sort((a: any, b: any) => (b.days_running || 0) - (a.days_running || 0)).slice(0, 4).map((c: any) => ({ advertiser: c.advertiser, sells: c.sells, days: c.days_running, started: c.started, format: c.format, img: c.image ? img(slug, c.image, 420) : null, src: c.source_url, at: evAt(c.evidence_id) }))
  compAds.forEach((c: any, i: number) => items.push({ kind: 'comp_ad', at: c.at || ownAds.at || siteFetch, i }))

  const sig = d.signals || {}
  const trigger = sig.trigger ? { text: sig.trigger_en || sig.trigger, raw: sig.trigger, src: ev[sig.trigger_evidence_id]?.source_url || null, at: evAt(sig.trigger_evidence_id) } : null
  if (trigger) items.push({ kind: 'trigger', at: trigger.at || siteFetch })
  const history = (d.history || []).map((h: any) => ({ as_of: h.as_of, headline: h.headline, note: h.note, src: h.url, at: evAt(h.evidence_id) }))
  history.forEach((h: any, i: number) => items.push({ kind: 'history', at: h.at || siteFetch, i }))

  items.sort((a, b) => String(a.at).localeCompare(String(b.at)))

  // people and channels
  let people = null as any
  if (ro?.people) {
    people = {
      from: roOwn ? 'RUNS/biz/' + slug + '/reachout.json' : 'RUNS/world/reach/' + slug + '.json',
      people: ro.people.map((p: any) => ({ name: p.name, role: p.role, src: p.source_url, also: p.also || [], found_at: p.found_at || null, note: p.note || '' })),
      channels: (ro.channels || []).map((c: any) => ({ type: c.type, value: c.value, person: c.person || null, src: c.source_url, found_at: c.found_at || null, note: c.note || '' })),
      chosen: ro.chosen || null,
      message: { channel: ro.channel || ro.chosen?.channel, to: ro.to || ro.chosen?.value, subject: ro.subject || '', text: ro.message || '', text_en: ro.message_en || '', language: ro.language || 'en', sent: false },
      alternatives: (ro.alternatives || []).map((a: any) => ({ person: a.person, channel: a.channel, value: a.value || null })),
      checked_facts: (ro.checked_facts || []).length,
      not_found: ro.channels_not_found || null,
    }
  }

  const warm = [...products.map((p: any) => p.img), ...photos.map((p: any) => p.img), ...compAds.map((c: any) => c.img).filter(Boolean), brand.screenshot].filter(Boolean)
  const out = {
    slug, name: d.name, url: d.url, city: d.city, lat: d.lat, lon: d.lon, segment: d.segment, one_liner: d.one_liner,
    area: d.facts?.area || d.facts?.locality || d.city, address: d.facts?.address || null, founded: d.facts?.founded || null,
    created_at: d.created_at, refreshed_at: d.refreshed_at || null,
    keenable: { calls: d.keenable?.calls ?? calls.length, cost_usd: d.keenable?.cost_usd ?? null, seconds: d.keenable?.seconds ?? null, features: d.keenable?.features || [], logged: calls.length, src: 'RUNS/biz/' + slug + '/keenable_log.json' },
    evidence_count: (d.evidence || []).length,
    calls, items, reviews: reviews.slice(0, 6).map((r: any) => ({ quote: r.quote, author: r.author || null, source: r.source || host(r.source_url), src: r.source_url, sentiment: r.sentiment })),
    review_total: (d.reviews || []).length,
    // where the customer quotes were read, most first
    review_sources: Object.entries((d.reviews || []).reduce((m: Record<string, number>, r: any) => { const h = r.source || host(r.source_url) || '?'; m[h] = (m[h] || 0) + 1; return m }, {})).sort((a: any, b: any) => b[1] - a[1]).map(([source, n]) => ({ source, n })),
    products, photos, brand, own_ads: ownAds, comp_ads: compAds, comp_total: (d.competitor_ads || []).length, trigger, score: sig.score ?? null, why: (sig.why || []).map((w: string) => w.replace(/\b1 Meta ads\b/, '1 Meta ad')), why_src: SRC + ' signals.why (the hunter\'s own reasons; "1 Meta ads" spelled "1 Meta ad")', history,
    people, warm, built_at: new Date().toISOString(), src: SRC,
  }
  fs.writeFileSync(path.join(OUT, slug + '.json'), JSON.stringify(out, null, 1))
  console.log(slug, 'items', items.length, 'calls', calls.length, 'products', products.length, 'people', people?.people.length ?? 0, 'channels', people?.channels.length ?? 0)
}
