// Builds world/public/data/dossier/people-<slug>.json for beat "people" from RUNS/biz/<slug>/reachout.json. Rerunnable.
// Usage: bun world/tools/dossier/people.ts [slug ...]   (no args: the show businesses in public/data/show.json)
// Everything shown comes from reachout.json (the reach-out agent's file). Verdicts are the channel's own note, cut (never rewritten).
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const RUNS = '/bulk3/runs/arctichack'
const WORLD = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const OUT = path.join(WORLD, 'public/data/dossier')
const show = JSON.parse(fs.readFileSync(path.join(WORLD, 'public/data/show.json'), 'utf8'))
const slugs = process.argv.slice(2).length ? process.argv.slice(2) : [...new Set(Object.values(show.biz).filter(Boolean) as string[])]
const rd = (p: string) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return null } }
const host = (u?: string | null) => { try { return u ? new URL(u).hostname.replace(/^www\./, '') : '' } catch { return '' } }

const TYPE: Record<string, string> = { linkedin: 'LinkedIn', linkedin_person: 'LinkedIn', linkedin_company: 'LinkedIn', instagram: 'Instagram', instagram_dm: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', email: 'Email', phone: 'Phone', contact_form: 'Form', x: 'X', twitter: 'X', youtube: 'YouTube', whatsapp: 'WhatsApp' }
const FORM: Record<string, string> = { linkedin: 'linkedin', linkedin_person: 'linkedin', instagram: 'instagram', instagram_dm: 'instagram', email: 'email', facebook: 'messenger', contact_form: 'form' }

function short(type: string, v: string | null): string {
  if (!v) return 'none'
  if (/linkedin/.test(type)) { const m = /linkedin\.com\/(in|company)\/([^/?#]+)/.exec(v); return m ? (m[1] === 'company' ? 'company' : m[2].replace(/-[0-9a-f]{6,}$/, '')) : v }
  if (type === 'email') return v.replace(/@.*/, '@')
  if (type === 'facebook') return 'page'
  if (type === 'youtube') return 'video'
  if (type === 'contact_form') { try { return new URL(v).pathname.replace(/^\/pages/, '') || '/' } catch { return v } }
  return v
}
/** first clause of the agent's own note, with qualifiers, quotes and parentheses cut out */
function cut(note: string, max = 64): string {
  let s = (note || '').replace(/^(Certain|Sure|Fairly sure|Medium|Unsure)[.:]\s*/i, '')
  s = s.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim()
  s = s.split(/(?<=[a-z0-9")])\.\s|;\s/)[0].replace(/[.;,:]+$/, '')
  if (s.length > max) { s = s.slice(0, max); s = s.slice(0, s.lastIndexOf(' ')).replace(/[,;:]$/, '') + ' …' }
  return s
}
// the reason cut to fragments for the show businesses (each verbatim in chosen.why, joined with an ellipsis)
const WHY: Record<string, string[]> = {
  swmsweets: ['Their contact page names "Message @swmsweets" as a way to reach them'],
  kaffaroastery: ['Anemone is the marketing manager', 'reaches the person who decides on an ad'],
  phillipschocolate: ['The account posts several times a week and runs 9 Meta ads with no video'],
}
/** the agent's reason, cut at clause ends to fit; never reworded */
function cutWhy(why: string, max = 175): string {
  let s = why.replace(/\s*\("[^)]*"\)/g, ' …').replace(/\s+/g, ' ').trim()
  if (s.length <= max) return s
  const parts = s.split(/(?<=;)\s|(?<=,)\s(?=so |while )|\s(?=while )/)
  let out = ''
  for (const p of parts) { if ((out + ' ' + p).length > max) break; out = out ? out + ' ' + p : p }
  return ((out || s.slice(0, max)).replace(/[;,]$/, '') + ' …').replace(/…\s*…/g, '…')
}
const fam = (t: string) => String(t || '').replace(/_(dm|person)$/, '')
// sharper verdicts for the show businesses: fragments of the channel's own note, joined; each must be found verbatim in the note
const PICK: Record<string, Record<string, string[]>> = {
  swmsweets: {
    'instagram_dm @swmsweets': ['143,350 followers, verified', 'Their contact page lists "Message @swmsweets"'],
    'email': ['Shared inbox', 'respond to digital inquiries within 24-48 hours'],
    'contact_form': ['Read, not submitted', 'No fit for a vendor offer'],
    'instagram_dm @[redacted]': ['40,553 followers', "A stranger's DM lands in message requests"],
    'phone': ['The shop line', 'Staff on the floor answer, not the founder'],
    'facebook': ['31,447 followers', 'Messenger reply habits not seen'],
    'x': ['659 followers', 'Low use'],
    'linkedin_company': ['59 followers', 'Not a place they read'],
    'https://linkedin.com/in/[redacted]': ['could not be opened without a login', 'activity unknown'],
    'https://linkedin.com/in/[redacted]': ['activity unknown', 'login wall'],
    'instagram @swmsweetskorea': ['Their Seoul store account', 'Not for the New York shop'],
  },
  brooklyncandlestudio: {
    '@tamaramaynebk': ['496 followers', 'A personal account, so not chosen'],
    'instagram @brooklyncandlestudio': ['87,372 followers', 'DMs likely read by the social team', 'large inbox'],
    'facebook': ['3.9K followers', 'Same team as Instagram'],
    'tiktok @brooklyncandlestudio': ['5,824 followers', 'few comments'],
    '[email redacted]': ['Shared customer-service inbox', 'orders and returns traffic'],
    '[email redacted]': ['For stockists, not ads'],
    'contact_form': ['Lands in the support queue'],
    'https://linkedin.com/in/[redacted]': ['Executive Director', 'oversees email and SMS marketing'],
    'x': ['Linked in the site footer', 'activity not checked'],
  },
  phillipschocolate: {
    'instagram @phillipschocolates': ['4,228 followers', 'Posts several times a week'],
    'facebook': ['runs 9 active Meta ads, none video'],
    'contact_form': ['Likely read by shop staff with order questions'],
    'email': ['Shared corporate sales inbox', 'Wrong desk for marketing'],
    'phone': ['Shop and corporate sales line', 'Busy in December'],
    'https://linkedin.com/in/[redacted]': ['General Manager since 2017', 'a message needs a connection or InMail'],
    'https://linkedin.com/in/[redacted]': ['Sales Manager; not the marketing decision'],
    'linkedin_company': ['Low-traffic route for a retail shop'],
    'tiktok': ['Linked from the site footer', 'activity not checked'],
    'youtube': ['not a messaging channel'],
  },
  kaffaroastery: {
    '[email redacted]': ['CEO inbox, most crowded'],
    '[email redacted]': ['Orders and complaints', 'a sales note gets forwarded or lost'],
    'instagram': ['DM reply habit not verified'],
    'facebook': ['activity not checked'],
    'contact_form': ['No contact form on the contact page'],
  },
}
function verdictOf(slug: string, c: any): string {
  const m = PICK[slug] || {}
  const frags = m[c.type + ' ' + c.value] || m[c.value] || m[c.type]
  if (frags && frags.every((f) => (c.note || '').includes(f))) { const s = frags.map((f, k) => (k && !/^[A-Z]{2}|^[A-Z][A-Z]/.test(f) && !/^[A-Z][a-z]*[A-Z]/.test(f) && !/^(Messenger|Instagram|Facebook|Meta|Seoul|New York|Boston|Helsinki)\b/.test(f) ? f.charAt(0).toLowerCase() + f.slice(1) : f)).join(', '); return s.charAt(0).toUpperCase() + s.slice(1) }
  if (frags) console.warn('verdict fragment not in note', slug, c.value)
  // a Finnish note with its English in parentheses: show the English
  const en = /^([^(]+)\(([^)]+)\)/.exec(c.note || '')
  if (en && /[äöå]|ja /i.test(en[1]) && !/[äöå]/.test(en[2])) return en[2].charAt(0).toUpperCase() + en[2].slice(1)
  return cut(c.note)
}
/** the last sentence of the agent's note on a person, whole and verbatim: its judgement of what that person is to the decision */
function take(note: string): string {
  const parts = (note || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z])/)
  return parts[parts.length - 1] || ''
}
const MEDIA = path.join(RUNS, 'world/media/dossier')
/** copies a picture of ours into the lane's media folder (names start with people- so build.ts never collides) and returns its URL */
function picture(slug: string, rel: string, name: string, resize: string): string | null {
  const from = path.join(RUNS, 'biz', slug, rel)
  if (!fs.existsSync(from)) return null
  const dir = path.join(MEDIA, slug); fs.mkdirSync(dir, { recursive: true })
  const to = path.join(dir, name)
  if (!fs.existsSync(to) || fs.statSync(to).mtimeMs < fs.statSync(from).mtimeMs) {
    const r = spawnSync('convert', [from + '[0]', '-resize', resize, '-strip', to])
    if (r.status !== 0) { console.warn('convert failed', from, String(r.stderr).slice(0, 200)); return null }
  }
  return './media/dossier/' + slug + '/' + name
}
/** mean lightness (0..1) of the opaque part of a logo: a light logo gets a dark disc, a dark or coloured one a white disc */
function logoLight(slug: string): number | null {
  const f = path.join(RUNS, 'biz', slug, 'assets/logo.png')
  const r = spawnSync('convert', [f + '[0]', '-background', 'black', '-alpha', 'remove', '-colorspace', 'gray', '-format', '%[fx:mean]', 'info:'])
  const a = spawnSync('convert', [f + '[0]', '-alpha', 'extract', '-format', '%[fx:mean]', 'info:'])
  const m = Number(String(r.stdout)), al = Number(String(a.stdout))
  return isFinite(m) && isFinite(al) && al > 0 ? Math.min(1, m / al) : null
}
// roles short enough for a card (max 4 words): a fragment found verbatim in the named field of reachout.json, never reworded
const ROLE: Record<string, Record<string, { text: string; from: 'chosen.role' | 'role' | 'channel_note' }>> = {
  swmsweets: {
    'S. Y.': { text: 'Founder & Chocolatier', from: 'chosen.role' },
    'G. M. H.': { text: 'marketing and design', from: 'role' },
    'L. F.': { text: 'General Manager', from: 'role' },
  },
}
/** fallback: the role without its parentheses, cut at the first comma when it is longer than four words */
function roleShort(role: string): string {
  const s = (role || '').replace(/\s*\([^)]*\)/g, '').trim()
  return s.split(/\s+/).length > 4 ? s.split(/,\s*/)[0] : s
}
const initialsOf = (n: string) => n.replace(/^@/, '').split(/\s+/).filter(Boolean).map((w) => w[0]).filter((c, i, a) => i === 0 || i === a.length - 1).join('').toUpperCase()
/** the part of the message the screen shows: its lines up to and including the link, whole and verbatim (what follows the link is left out, not rewritten) */
function shownPart(text: string): { text: string; cut: boolean } {
  const lines = (text || '').split('\n')
  const k = lines.findIndex((l) => l.includes('{LINK}'))
  if (k < 0 || k === lines.length - 1) return { text, cut: false }
  const rest = lines.slice(k + 1).join('').trim()
  return rest ? { text: lines.slice(0, k + 1).join('\n').trim(), cut: true } : { text, cut: false }
}
const norm = (v: any) => String(v || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')

for (const slug of slugs) {
  const file = path.join(RUNS, 'biz', slug, 'reachout.json')
  const ro = rd(file)
  if (!ro?.people) { console.warn('no reachout people', slug); continue }
  const src = 'RUNS/biz/' + slug + '/reachout.json'
  const own = host(rd(path.join(RUNS, 'biz', slug, 'dossier.json'))?.url)
  const ch = ro.chosen || {}
  const alts = (ro.alternatives || []).map((a: any) => fam(a.channel) + ' ' + norm(a.value))
  const channels = (ro.channels || []).map((c: any, i: number) => {
    const chosen = !!c.value && norm(c.value) === norm(ch.value) && fam(c.type) === fam(ch.channel)
    return {
      i, type: c.type, label: TYPE[c.type] || c.type, value: c.value, short: short(c.type, c.value), person: c.person || null,
      src: c.source_url, found_at: c.found_at || null, note: c.note || '',
      verdict: verdictOf(slug, c), verdict_src: src + ' channels[' + i + '].note',
      state: chosen ? 'chosen' : alts.includes(fam(c.type) + ' ' + norm(c.value)) ? 'backup' : 'pass',
    }
  })
  const names = new Set((ro.people || []).map((p: any) => p.name))
  const people = (ro.people || []).map((p: any, i: number) => {
    const en = /\(([^)]+)\)/.exec(p.role || '')?.[1]
    const fin = en && /[äöå]|ja |päällikkö|johtaja|tuottaja/i.test(p.role)
    const rs = ROLE[slug]?.[p.name]
    const rsField = rs ? (rs.from === 'chosen.role' ? (ch.person === p.name ? ch.role : '') : rs.from === 'role' ? p.role : (ro.channels || []).filter((c: any) => c.person === p.name).map((c: any) => c.note).join(' ')) : ''
    const rsOk = !!rs && String(rsField || '').includes(rs.text)
    if (rs && !rsOk) console.warn('short role not found verbatim', slug, p.name)
    return {
      role_short: rsOk ? rs!.text : fin ? en!.charAt(0).toUpperCase() + en!.slice(1) : roleShort(p.role), role_short_src: rsOk ? src + ' ' + (rs!.from === 'chosen.role' ? 'chosen.role' : rs!.from === 'role' ? 'people[' + i + '].role' : 'channels[].note of ' + p.name) : src + ' people[' + i + '].role',
      initials: initialsOf(p.name),
      name: p.name, role: p.role, role_show: fin ? en!.charAt(0).toUpperCase() + en!.slice(1) : (p.role || '').length > 50 ? p.role.replace(/\s*\([^)]*\)/g, '') : p.role,
      src: p.source_url, host: own && host(p.source_url) === own ? 'their site' : host(p.source_url), also: (p.also || []).length, found_at: p.found_at || null, note: p.note || p.sure || '',
      verdict: cut(p.note || p.sure || '', 80), take: take(p.note || p.sure || ''), take_src: src + ' people[' + i + '].' + (p.note ? 'note' : 'sure'),
      channels: channels.filter((c: any) => c.person === p.name).map((c: any) => c.i),
      chosen: ch.person === p.name, at: src + ' people[' + i + ']',
    }
  })
  // channels tied to a name not in people[] are still shown under the business
  const shared = channels.filter((c: any) => !c.person || !names.has(c.person)).map((c: any) => c.i)
  const chosenCh = channels.find((c: any) => c.state === 'chosen') || null
  const personKnown = names.has(ch.person)
  const pc = ro.prior_contact
  // the account's picture in the message window: their own logo file; the link chip: the poster of the finished film
  const logo = picture(slug, 'assets/logo.png', 'people-logo.png', '240x240')
  const light = logo ? logoLight(slug) : null
  const poster = picture(slug, 'poster.jpg', 'people-poster.jpg', '160x284')
  const wide = picture(slug, 'poster-16x9.jpg', 'people-poster-wide.jpg', '960x540')
  const st = rd(path.join(RUNS, 'biz', slug, 'status.json'))
  const secs = /film finished: ([\d.]+) s/.exec(st?.note || '')?.[1]
  const chNote = chosenCh?.note || ''
  const followers = /([\d][\d,.]*[KkMm]?) followers/.exec(chNote)?.[1] || null
  const shown = shownPart(ro.message || '')
  const chRole = ch.role || ''
  const chEn = /\(([^)]+)\)/.exec(chRole)?.[1]
  const out = {
    slug, src, done_at: ro.updated_at || ro.edited?.at || ro.written_at || (pc?.checked_at ?? null), done_src: ro.updated_at ? src + ' updated_at' : ro.edited?.at ? src + ' edited.at' : ro.written_at ? src + ' written_at' : src + ' prior_contact.checked_at',
    avatar: logo ? { img: logo, dark: light != null && light > 0.72, src: 'RUNS/biz/' + slug + '/assets/logo.png (their own logo file)' } : null,
    account: chosenCh ? { followers, followers_src: followers ? src + ' channels[' + chosenCh.i + '].note' : null, verified: /\bverified\b/i.test(chNote) && !/not verified|unverified/i.test(chNote), verified_src: src + ' channels[' + chosenCh.i + '].note' } : null,
    film: poster ? { poster, wide, wide_src: wide ? 'RUNS/biz/' + slug + '/poster-16x9.jpg' : null, seconds: secs ? Number(secs) : null, src: 'RUNS/biz/' + slug + '/poster.jpg' + (secs ? ', status.json note' : '') } : null,
    warm: [logo, wide || poster].filter(Boolean),
    people, shared, channels,
    chosen: {
      person: ch.person, person_short: personKnown ? ch.person : (ch.value || ch.person), person_note: personKnown ? null : ch.person,
      role: ch.role || null, role_show: chEn && /[äöå]|päällikkö|johtaja|tuottaja/i.test(chRole) ? chEn.charAt(0).toUpperCase() + chEn.slice(1) : chRole || null, channel: ch.channel, label: TYPE[ch.channel] || ch.channel, value: ch.value, short: chosenCh?.short ?? short(ch.channel, ch.value),
      why: ch.why, why_show: WHY[slug] && WHY[slug].every((f) => (ch.why || '').includes(f)) ? WHY[slug].join(' … ') + ' …' : cutWhy(ch.why || ''), src: src + ' chosen',
    },
    message: {
      form: FORM[ro.channel || ch.channel] || 'email', channel: ro.channel || ch.channel, to: ro.to || ch.value, to_name: personKnown ? ch.person : null,
      subject: ro.subject || '', text: ro.message || '', text_show: shown.text, text_show_cut: shown.cut, text_show_note: shown.cut ? 'the lines of message up to and including the link, verbatim; the lines after the link are not on screen' : 'the whole message', text_en: ro.message_en && ro.message_en !== ro.message ? ro.message_en : '', language: ro.language || 'en',
      sent: false, sent_src: src + ' sent=' + String(ro.sent), src: src + ' message',
    },
    checked_facts: (ro.checked_facts || []).length, checked_src: src + ' checked_facts',
    prior: pc ? { found: !!pc.found, src: src + ' prior_contact' } : null,
    alternatives: (ro.alternatives || []).map((a: any) => ({ person: a.person, channel: a.channel, value: a.value })),
    built_at: new Date().toISOString(),
  }
  fs.writeFileSync(path.join(OUT, 'people-' + slug + '.json'), JSON.stringify(out, null, 1))
  console.log(slug, 'people', people.length, 'channels', channels.length, 'chosen', chosenCh ? chosenCh.label + ' ' + chosenCh.short : 'NOT MATCHED')
}
