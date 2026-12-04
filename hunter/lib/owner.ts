// Owner / founder name and public e-mail for the markets added 4.12 (Australia, US west coast), appended to an existing dossier (new evidence ids only).
//   bun hunter/cli.ts owner SLUG[,SLUG]
// 1. more of the site's own pages (about, story, team, contact, FAQ, wholesale): e-mails read from the HTML; the owner by Keenable fetch + schema, kept only if the name is written on that page
// 2. else one Keenable search ("<name> <city> founder owner") and a Haiku read of the results, kept only if the name is written in the result it cites
import { Ledger, search, fetchPages } from './keenable.ts';
import { claude, parseJson, HAIKU } from './llm.ts';
import { siteContacts } from './dossier.ts';
import { RUNS, now, host, norm, pool } from './util.ts';
import { readFileSync, writeFileSync, renameSync } from 'fs';
const UA = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' };
const BAD = /^(none|null|n\/a|unknown|not (named|specified|mentioned|provided|stated|given).*|the (owner|founder|team)|owner|founder)$/i;
export async function addOwner(slug: string) {
  const f = RUNS + '/biz/' + slug + '/dossier.json'; const d: any = JSON.parse(readFileSync(f, 'utf8')); const L = new Ledger(); const dom = host(d.url);
  const newEv: any[] = []; let max = Math.max(0, ...(d.evidence || []).map((e: any) => Number(String(e.id).replace(/\D/g, '')) || 0));
  const ev = (claim: string, source_url: string, source: string, via: string, quote?: string) => { const id = 'e' + (++max); newEv.push({ id, claim, ...(quote ? { quote } : {}), source_url, source, fetched_at: now(), via }); return id; };
  let owner: any = d.owner?.name ? null : undefined; let contact: any = null; const html = new Map<string, string>();
  const get = async (u: string) => { if (html.has(u)) return html.get(u)!; const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(15000), redirect: 'follow' }).catch(() => null); const t = r && r.ok && /html/.test(r.headers.get('content-type') || '') ? (await r.text()).slice(0, 1500000) : ''; html.set(u, t); return t; };
  const home = await get(d.url);
  const links = [...new Set([...home.matchAll(/href="([^"#]+)"/g)].map(m => { try { return new URL(m[1], d.url).href.split('#')[0]; } catch { return ''; } }).filter(h => h && host(h) === dom))];
  const aboutish = links.filter(h => /(about|story|our-|team|founder|maker|meet|who-we|the-studio|studio|bio|philosophy|journal\/?$)/i.test(new URL(h).pathname) && !/\/(products?|collections?|cart|account|blogs?\/.+\/.+)\//.test(new URL(h).pathname + '/')).slice(0, 4);
  const contactish = links.filter(h => /(contact|faq|wholesale|stockist|enquir|get-in-touch|find-us|visit|policies|terms|privacy)/i.test(new URL(h).pathname)).slice(0, 5);
  if (!d.contact?.email || d.contact?.verified_on_site === false) { const c = await siteContacts([d.url, ...contactish, ...aboutish], dom).catch(() => ({ emails: [] as any[] })); if (c.emails.length) contact = c; }
  if (owner === undefined && aboutish.length) {
    const texts = await Promise.all(aboutish.slice(0, 3).map(async u => (await get(u)).replace(/<(script|style|svg|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 9000)));
    const ans = parseJson<any[]>(await claude('Pages from the website of the business "' + d.name + '" (' + dom + '). For each page say who is named as its owner, founder or maker, exactly as written; null when no person is named.\n\n' + texts.map((t, i) => '### ' + i + ' ' + aboutish[i] + '\n' + t).join('\n\n') + '\n\nJSON array [{"i": page index, "owner_or_founder_name": string|null, "owner_role": string|null}], JSON only.', { model: HAIKU, max_tokens: 600 }).catch(() => '')) || [];
    const r = { results: aboutish.slice(0, 3).map((_, i) => ({ structured: ans.find(a => Number(a.i) === i) || {} })) };
    for (const [i, x] of (r?.results || []).entries()) { const n = String(x.structured?.owner_or_founder_name || '').trim(); if (!n || BAD.test(n) || n.length > 60) continue; const page = norm((await get(aboutish[i])).replace(/<[^>]+>/g, ' ')); const first = norm(n).split(' ')[0];
      if (page.includes(norm(n)) || (first.length >= 3 && new RegExp('\\b' + first + '\\b').test(page))) { owner = { name: n, role: x.structured?.owner_role || undefined, source_url: aboutish[i], via: 'site' }; break; } }
  }
  if (owner === undefined) {
    const r = await search(L, '"' + d.name + '" ' + (d.city || '') + ' founder owner', { max_results: 8, snippet_max_length: 700 }).catch(() => null);
    const res = (r?.results || []).filter((y: any) => norm(y.title + ' ' + y.snippet + ' ' + y.url).includes(norm(d.name).split(' ')[0]) && !/linkedin\.com/.test(y.url));
    if (res.length) { const x = parseJson<any>(await claude('Who owns, founded or runs the small business "' + d.name + '" (' + dom + ', ' + (d.city || '') + ': ' + (d.one_liner || '') + ')? Use only these search results, and only a person clearly stated as its owner, founder, co-founder or maker; a different business with a similar name does not count. null if not stated.\n' + res.map((y: any, i: number) => i + ' ' + y.url + '\n' + y.title + '\n' + y.snippet).join('\n\n') + '\nJSON {"name": full name as written|null, "role": string|null, "i": index of the result it came from}', { model: HAIKU, max_tokens: 300 }).catch(() => '')) || {};
      const n = String(x.name || '').trim(); const y = res[x.i];
      if (n && !BAD.test(n) && y && norm(y.title + ' ' + y.snippet).includes(norm(n))) owner = { name: n, role: x.role || undefined, source_url: y.url, via: 'search' }; }
  }
  const d2: any = JSON.parse(readFileSync(f, 'utf8')); const changes: string[] = [];
  if (owner) { owner.evidence_id = ev('Owner or founder: ' + owner.name + (owner.role ? ' (' + owner.role + ')' : ''), owner.source_url, host(owner.source_url), owner.via === 'site' ? 'keenable-fetch' : 'keenable-search'); d2.owner = owner; changes.push('owner ' + owner.name + ' (' + owner.via + ')'); }
  if (contact) { d2.contact = { ...(d2.contact || {}), email: contact.emails[0].email, source_url: contact.emails[0].source_url, emails: contact.emails, verified_on_site: true }; ev('Public e-mail on the site: ' + contact.emails[0].email, contact.emails[0].source_url, dom, 'keenable-fetch'); changes.push('email ' + contact.emails[0].email); }
  d2.owner_checked_at = now();
  if (changes.length) { d2.evidence.push(...newEv); d2.keenable.calls += L.calls; d2.keenable.cost_usd = Math.round((d2.keenable.cost_usd + L.cost) * 10000) / 10000; }
  writeFileSync(f + '.tmp', JSON.stringify(d2, null, 2)); renameSync(f + '.tmp', f);
  return { slug, changes, owner: d2.owner?.name, email: d2.contact?.email, calls: L.calls, cost: L.cost };
}
export async function addOwnerMany(slugs: string[]) { return pool(slugs, 4, s => addOwner(s).catch(e => ({ slug: s, error: String(e).slice(0, 200) }))); }
