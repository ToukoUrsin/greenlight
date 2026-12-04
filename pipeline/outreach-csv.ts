#!/usr/bin/env bun
// One CSV of everyone we reached out to for Tomorrows Studio and what each got.
// One row per message. E-mail rows come from the mailq outbox (what really left), other channels from outreach/sent-night.jsonl.
// Run: bun pipeline/outreach-csv.ts [out.csv]   (default RUNS/outreach/ALL-OUTREACH.csv)
import { Database } from 'bun:sqlite';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'fs';

const R = process.env.GL_RUNS || '/bulk3/runs/arctichack';
const O = R + '/outreach';
const OUT = process.argv[2] || O + '/ALL-OUTREACH.csv';
const DB = process.env.MAILQ_DB || '/home/ubuntu/.local/share/mailq/mailq.db';
const SINCE = '2026-12-03T18:00:00Z';

const txt = (p: string) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
const jl = (p: string) => txt(p).split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
const js = (p: string, d: any = null) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const base = (s: string) => String(s || '').replace(/#.*$/, '').replace(/-(li|net)$/, '');
const hel = (iso: string) => { if (!iso) return ''; const d = new Date(new Date(iso).getTime() + 2 * 3600e3); return isNaN(+d) ? '' : d.toISOString().slice(0, 16).replace('T', ' '); };

// what we know about each business
const meta: Record<string, any> = {};
const put = (slug: string, o: any) => { const m = meta[slug] ||= {}; for (const [k, v] of Object.entries(o)) if (v != null && v !== '' && m[k] == null) m[k] = v; };
let sl: any = js(O + '/sendlist.json', []); sl = Array.isArray(sl) ? sl : (sl.rows || Object.values(sl));
for (const r of sl) put(base(r.slug), { name: r.name, person: r.person, country: r.country, language: r.language, city: r.city, score: r.score });
for (const f of js(O + '/master.json', []) as any[]) if (f?.slug) put(f.slug, { name: f.name, person: f.person, country: f.country, language: f.language, city: f.city, score: f.score });
for (const f of jl(O + '/new-films.jsonl')) put(f.slug, { name: f.name, country: f.country, language: f.language, city: f.city, score: f.score, list: f.list });
const net: Record<string, any> = {};
if (existsSync(O + '/network-texts')) for (const f of readdirSync(O + '/network-texts')) if (f.endsWith('.json') && !f.startsWith('_')) { const n = js(O + '/network-texts/' + f); if (n?.slug) { net[n.slug] = n; put(n.slug, { name: n.business, person: n.name, language: n.language }); } }
for (const slug of Object.keys(meta)) if (!meta[slug].person) { const ro = js(R + '/biz/' + slug + '/reachout.json'); if (ro?.chosen?.person) meta[slug].person = ro.chosen.person; }

const sentLog = jl(O + '/sent-night.jsonl');
const slugOfTo: Record<string, string> = {};
for (const r of sl) if (r.to) slugOfTo[String(r.to).toLowerCase()] = base(r.slug);
for (const r of sentLog) if (r.to) slugOfTo[String(r.to).toLowerCase()] = base(r.slug);
const logOf: Record<string, any> = {}; for (const r of sentLog) logOf[String(r.to).toLowerCase() + '|' + (r.from || '')] = r;

// film page opens (not mail opens). auto = a link preview, not a person
const opened: Record<string, any> = {};
for (const o of jl(O + '/opens.jsonl')) { const s = base(o.slug); if (!opened[s] || (opened[s].auto && !o.auto)) opened[s] = o; }

const db = new Database(DB, { readonly: true });
const mails = db.query("select id, campaign, from_addr, from_name, to_addr, subject, body_text, status, reason, send_at, sent_at, idempotency_key from outbox where campaign in ('tomorrows-studio-night','tomorrows-studio-a') and status != 'cancelled' order by coalesce(sent_at, send_at)").all() as any[];
const inbound = db.query("select from_addr, bounce_for, outbox_id, category, intent, received_at, body_text, mailbox from inbound where received_at >= ? order by received_at").all(SINCE) as any[];
const inById: Record<string, any[]> = {}, inByAddr: Record<string, any[]> = {};
for (const i of inbound) { if (i.outbox_id) (inById[i.outbox_id] ||= []).push(i); for (const a of [i.from_addr, i.bounce_for]) if (a) (inByAddr[String(a).toLowerCase()] ||= []).push(i); }

const rows: any[] = [];
const film = (s: string) => 'https://tomorrowsstudio.com/v/' + s;
for (const m of mails) {
  const to = m.to_addr.toLowerCase();
  const slug = slugOfTo[to] || String(m.idempotency_key || '').replace(/^ts-(night|a)-/, '').replace(/-retry$/, '').replace(/-[^-@]+@.+$/, '');
  const M = meta[slug] || {}; const lg = logOf[to + '|' + m.from_addr] || {};
  const ins = [...new Set([...(inById[m.id] || []), ...(inByAddr[to] || [])])];
  const bounce = ins.find(i => /bounce/.test(i.category));
  const human = ins.filter(i => !/bounce|auto|ooo/.test(i.category));
  const o = opened[slug];
  rows.push({
    sent_at_utc: m.sent_at || '', sent_at_helsinki: hel(m.sent_at), status: m.status === 'sent' ? (bounce ? 'bounced' : 'sent') : m.status + (m.reason ? ': ' + m.reason : ''),
    business: M.name || slug, slug, person: M.person || '', country: M.country || '', language: M.language || '', list: lg.list || M.list || (m.campaign === 'tomorrows-studio-a' ? 'tier A' : ''),
    channel: 'email', to: m.to_addr, from: m.from_addr, signed: m.from_name || '', touch: lg.touch || (/-retry$/.test(m.idempotency_key || '') ? 'bounce_retry' : ''),
    subject: m.subject, message: m.body_text.trim(), film_page: film(slug),
    opened_film_page_utc: o && !o.auto ? o.opened_at : '', reply: human.map(i => i.category + (i.intent ? '/' + i.intent : '')).join('; '), reply_at_utc: human[0]?.received_at || '', reply_text: human.map(i => i.body_text.trim().slice(0, 1500)).join('\n---\n'),
  });
}

// Instagram, LinkedIn, X: the night log is the only record
const igRe = js(O + '/ig-rewrite-4.12.json', {});
const textFor = (slug: string, ch: string, r: any) => {
  if (/^linkedin/.test(ch) && ch !== 'linkedin_connect' && net[slug]) return net[slug].text || (net[slug].note ? '(no own message: ' + net[slug].note + ')' : '');
  const cands = sl.filter((x: any) => base(x.slug) === slug && (x.channel === ch || (/^linkedin(_message)?$/.test(ch) && /^linkedin/.test(x.channel)) || (ch === 'linkedin_connect' && x.channel === 'linkedin_connect')));
  const pick = cands.find((x: any) => x.slug === r.slug) || cands[0];
  if (r.text === 'ig-rewrite-4.12') { const e = (igRe.rows || igRe)[slug]; const t = typeof e === 'string' ? e : e?.text || e?.message; if (t) return t; }
  if (pick) return (pick.text || txt(pick.body_file || '')).trim();
  return '(DM text not logged; the film went as an attached video)';
};
const seen = new Set<string>();
for (const r of [...sentLog].reverse()) {
  const mm = /^(instagram|linkedin_connect|linkedin_message|linkedin|x|whatsapp):(.+)$/.exec(String(r.to)); if (!mm || r.ok === false) continue;
  const key = r.slug + '|' + r.to; if (seen.has(key)) continue; seen.add(key);
  const [, ch, handle] = mm; const slug = base(r.slug); const M = meta[slug] || {}; const o = opened[slug];
  rows.push({
    sent_at_utc: r.at, sent_at_helsinki: hel(r.at), status: 'sent', business: M.name || slug, slug, person: M.person || '', country: M.country || '', language: M.language || '', list: r.list || M.list || (net[slug] ? 'Touko network' : ''),
    channel: ch, to: handle, from: r.from || r.by || (/^linkedin/.test(ch) ? "Touko's LinkedIn" : ch === 'instagram' ? '[handle]' : ch === 'x' ? '[handle]' : ''), signed: 'Touko', touch: r.touch || '',
    subject: '', message: textFor(slug, ch, r), film_page: film(slug), opened_film_page_utc: o && !o.auto ? o.opened_at : '', reply: '', reply_at_utc: '', reply_text: '',
  });
}
rows.sort((a, b) => String(a.sent_at_utc || '9').localeCompare(String(b.sent_at_utc || '9')));

const cols = Object.keys(rows[0]);
const cell = (v: any) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
writeFileSync(OUT, '\ufeff' + [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\r\n') + '\r\n');
const by = (f: (r: any) => string) => rows.reduce((m: any, r) => (m[f(r)] = (m[f(r)] || 0) + 1, m), {});
console.log(JSON.stringify({ out: OUT, rows: rows.length, businesses: new Set(rows.map(r => r.slug)).size, channel: by(r => r.channel), status: by(r => r.status.split(':')[0]), opened: new Set(rows.filter(r => r.opened_film_page_utc).map(r => r.slug)).size, replies: by(r => r.reply || '-'), no_text: by(r => r.message ? '-' : r.channel), no_name: rows.filter(r => r.business === r.slug).length, no_person: rows.filter(r => !r.person).length }, null, 1));
