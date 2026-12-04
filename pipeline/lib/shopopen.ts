// One light look at a shop's own site before a film is made for it (night driver, coordinator 4 Dec 2026 02:10 UTC: films were made for shops that
// were closed (sineadbuckney, picnicseason) or had nothing left to buy (saturn-watches)). Two reads: the home page and, on Shopify, /products.json.
// Says closed only on the site's own words or on zero buyable products; anything unclear (an error, a 429, no match) is "open": a film is never lost to a guess.
// From the box and the workers Shopify answers 403 to a plain GET of products.json (and to home pages after a burst), so the driver reads both through
// Keenable fetch (lookViaKeenable: one call, 1 credit a URL from the plan's included credits; the reply says how many are left).
export type ShopLook = { at: string; closed?: string; stand?: string; note?: string; credits?: number }

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const NOT_A_BREAK = '(?![ ,:;–-]+(?:on|every|at|from|until|till|between|over|during|through|thru|starting|as of|this|next|for (?:christmas|xmas|the holidays?|lunch|the day|the weekend|a (?:few|couple)|\\d)|sundays?|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|weekends|today|tomorrow|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\b|\\d))'
export const CLOSED_RES: RegExp[] = [
  new RegExp("(?<!\\b(?:feel|feels|felt|feeling|look|looks|seem|seems|sound|sounds) like |\\bas if |\\bas though |\\blike )\\b(?:we(?:'|’)?re|we are|i(?:'|’)?m|i am|(?:the |our |my |this )?(?:online |web ?)?(?:shop|store|website|site|studio|boutique) is) (?:currently |temporarily |now |still )?(?:closed|on holidays?|on vacation|on a break|taking a (?:well[- ]earned |short |little |long |small )?break|on hiatus|on pause|paused)\\b" + NOT_A_BREAK, 'i'),
  /\bcheckout is (?:currently |temporarily |now )?(?:closed|disabled|paused|unavailable|switched off|turned off)\b/i,
  /\b(?:not|no longer) (?:currently )?(?:taking|accepting) (?:any )?(?:new |online )?orders\b(?! (?:on|for (?:christmas|xmas)|after|before|until|from|\d))/i,
  /\b(?:permanently closed|closed permanently|we have (?:now )?closed|has closed its doors|have closed our doors|ceased trading|closed for good|closed down)\b/i,
]
// ---------- a shop that takes a stand against AI or machine-made creative work gets no film (coordinator 4 Dec 2026 06:33 UTC, after saramccandless:
// "Nothing artificial here, only 100% human creativity", and chopchopgames: "Hand drawn art, no AI") ----------
// Only the shop's own words count (its site, its dossier lines from its own pages), never a review or a third-party page. "Handmade, not machine made"
// about how the goods are produced is NOT this: it is what most makers say. "100% human hair" and "human grade" are goods, not a stand.
const AI = '(?:a\\.?i\\.?|artificial intelligence|gen(?:erative)?[- ]?ai|chat ?gpt|midjourney)'
export const AI_STAND_RES: RegExp[] = [
  new RegExp('\\b(?:no|zero|never|not|without|free (?:of|from)|say(?:ing)? no to|against|anti)[ -]+(?:(?:the )?use of |using |use |uses |used |any |generative |made (?:by|with) |generated (?:by|with) |created (?:by|with) |drawn (?:by|with) |written (?:by|with) ){0,2}' + AI + '(?![a-z])', 'i'),
  /\bai[- ]free\b/i,
  /\b100\s?% human[- ](?:made|creativity|created|designed|drawn|written|crafted|art|artistry|illustrated)\b/i,
  /\b(?:drawn|designed|written|created|illustrated|painted) by (?:a |an |real |actual )?(?:humans?|people|person|artist),? (?:and )?(?:not|never) (?:by )?(?:a |an )?(?:a\.?i\.?|machines?|robots?|algorithms?|computers?|bots?)\b/i,
  /\bmade by (?:a |an |real |actual )?(?:humans?|people|person|artist),? (?:and )?(?:not|never) (?:by )?(?:a |an )?(?:a\.?i\.?|robots?|algorithms?|computers?|bots?)\b/i,   // "made by people, not by machines" is how goods are produced (revolutiondonuts): not a stand
  /\b(?:not|never|nothing(?: here)? is|none of (?:it|this|our \w+) is) (?:generated|created|drawn|written|designed|painted|illustrated) (?:by|with|using) (?:a |an )?(?:machines?|robots?|algorithms?|computers?|bots?)\b/i,
  /\bhuman[- ](?:made|drawn|written|created|designed),? (?:not|never|no) (?:a\.?i\.?|machine|robot|computer|algorithm)/i,
]
export function aiStandWords(text: string): string {
  for (const re of AI_STAND_RES) { const m = re.exec(text); if (m) return text.slice(Math.max(0, m.index - 70), m.index + m[0].length + 70).replace(/\s+/g, ' ').trim() }
  return ''
}
/** the same on a dossier: every string that is the shop's own (a line with a source_url on another host, or with an author or a rating, is someone else's) */
export function aiStandInDossier(d: any): string {
  let host = ''; try { host = new URL(String(d?.url || '')).hostname.replace(/^www\./, '') } catch {}
  let hit = ''
  const walk = (v: any, depth: number) => {
    if (hit || v == null || depth > 8) return
    if (typeof v === 'string') { if (v.length >= 8 && v.length < 20000) hit = aiStandWords(v); return }
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return }
    if (typeof v !== 'object') return
    if ('author' in v || 'rating' in v || 'stars' in v) return
    const su = String(v.source_url || v.url || ''); if (host && /^https?:/.test(su) && depth > 0) { let h = ''; try { h = new URL(su).hostname.replace(/^www\./, '') } catch {} if (h && h !== host && !h.endsWith('.' + host)) return }
    if (typeof v.source === 'string' && host && /\.[a-z]{2,}$/i.test(v.source) && !v.source.includes(host)) return
    for (const k of Object.keys(v)) if (!/^(show|signals|ecom|ads|keenable|log|notes?_internal|why|rule)$/.test(k)) walk(v[k], depth + 1)
  }
  walk(d, 0); return hit
}
export function visibleText(html: string): string {
  return html.slice(0, 600_000).replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&(?:#39|#x27|apos|rsquo|#8217);/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
}
export function closedWords(text: string): string {
  for (const re of CLOSED_RES) { const m = re.exec(text); if (m) return text.slice(Math.max(0, m.index - 60), m.index + m[0].length + 80).trim() }
  return ''
}
async function get(url: string, ms: number): Promise<{ ok: boolean; status: number; url: string; body: string }> {
  try { const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/json;q=0.9,*/*;q=0.8', 'accept-language': 'en' }, redirect: 'follow', signal: AbortSignal.timeout(ms) }); return { ok: r.ok, status: r.status, url: r.url, body: r.ok ? await r.text() : '' } }
  catch { return { ok: false, status: 0, url, body: '' } }
}
export async function lookAtShop(siteUrl: string, ms = 9000): Promise<ShopLook> {
  const at = new Date().toISOString(); let origin = ''
  try { origin = new URL(siteUrl).origin } catch { return { at, note: 'no url' } }
  const [home, prods] = await Promise.all([get(siteUrl, ms), get(origin + '/products.json?limit=250', ms)])
  if (home.ok) {
    if (/\/password\/?(\?|$)/.test(home.url)) return { at, closed: 'the shop is behind its password page (' + home.url.slice(0, 80) + ')' }
    const w = closedWords(visibleText(home.body)); if (w) return { at, closed: 'their site says: "' + w.slice(0, 200) + '"' }
  }
  if (prods.ok && prods.body.trimStart().startsWith('{')) {
    try { const list: any[] = JSON.parse(prods.body).products || []; const known = list.filter(p => (p.variants || []).some((v: any) => typeof v.available === 'boolean'))
      const buyable = known.filter(p => p.variants.some((v: any) => v.available === true)).length
      if (known.length >= 1 && known.length === list.length && buyable === 0) return { at, closed: 'every product is sold out (products.json: 0 of ' + list.length + ' can be bought)' }
      return { at, note: 'home ' + home.status + ', ' + buyable + ' of ' + list.length + ' products can be bought' }
    } catch {}
  }
  return { at, note: 'home ' + home.status + ', products.json ' + prods.status }
}
/** what products.json says: how many products can be bought (counted on the text, so a cut-off reply still counts what it holds) */
export function buyable(json: string): { yes: number; no: number } { const m = json.match(/"available":\s*(?:true|false)/g) || []; const yes = m.filter(s => s.endsWith('true')).length; return { yes, no: m.length - yes } }
export async function lookViaKeenable(siteUrl: string): Promise<ShopLook> {
  const at = new Date().toISOString(); let origin = ''
  try { origin = new URL(siteUrl).origin } catch { return { at, note: 'no url' } }
  try {
    const { fetchPages } = await import('../../hunter/lib/keenable.ts')
    const r: any = await fetchPages(null, [siteUrl, origin + '/products.json?limit=250'], { content: { max_chars: 600000 } }, )
    const [home, prods] = r?.results || []; const left = [home, prods].map((x: any) => x?.usage?.credits_remaining).filter((n: any) => typeof n === 'number'); const credits = left.length ? Math.min(...left) : undefined
    const w = closedWords(visibleText(String(home?.content || ''))); if (w) return { at, credits, closed: 'their site says: "' + w.slice(0, 200) + '"' }
    const ai = aiStandWords(visibleText(String(home?.content || ''))); if (ai) return { at, credits, stand: 'their site says: "' + ai.slice(0, 200) + '"' }
    // the read above can drop an announcement bar ("I am currently closed while ..."): one plain GET of the home page too, when the site answers the box
    const plain = await get(siteUrl, 7000); if (plain.ok && !/\/password\/?(\?|$)/.test(plain.url)) { const w2 = closedWords(visibleText(plain.body)); if (w2) return { at, credits, closed: 'their site says: "' + w2.slice(0, 200) + '"' } }
    const pj = String(prods?.content || ''); const b = /"products"\s*:/.test(pj.slice(0, 400)) ? buyable(pj) : { yes: 0, no: 0 }
    if (b.yes === 0 && b.no >= 1 && (prods?.truncated !== true || b.no >= 30)) return { at, credits, closed: 'every product is sold out (products.json: 0 of ' + b.no + ' variants can be bought)' }
    return { at, credits, note: 'home ' + String(home?.content || '').length + ' chars, variants to buy ' + b.yes + ' of ' + (b.yes + b.no) }
  } catch (e: any) { return { at, note: 'look failed: ' + String(e?.message || e).slice(0, 120) } }
}
if (import.meta.main) {   // bun pipeline/lib/shopopen.ts URL...   (prints one line each; for a look by hand)
  const urls = process.argv.slice(2).filter(a => a !== '--direct'); const direct = process.argv.includes('--direct'); const out = await Promise.all(urls.map(u => direct ? lookAtShop(u) : lookViaKeenable(u)))
  urls.forEach((u, i) => console.log((out[i].closed ? 'CLOSED ' : 'open   ') + u + ' | ' + (out[i].closed || out[i].note || '') + (out[i].credits != null ? ' | credits left ' + out[i].credits : '')))
}
