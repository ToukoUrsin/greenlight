#!/usr/bin/env bun
// Tells the checkout server who each film was mailed to, so the CREEM checkout opens with the owner's e-mail (and name, when we know the person) already filled in.
//   who:   RUNS/outreach/sent-night.jsonl, the last e-mail row per slug (a resend after a bounce replaces the dead address)
//   name:  RUNS/outreach/finland/work/drafts/<slug>.json "person", only when the mail went to that person's own address
//   never: an address that bounced (mailq inbound bounce_for): a receipt sent there would be lost
//   never: a shared address (info@, asiakaspalvelu@, sales@ ...): CREEM locks a prefilled e-mail and name (tested 4.12.2026, both fields read-only),
//          so the buyer could not change it to their own. Those shops get the empty checkout.
// Run: bun pipeline/buyers-sync.ts [--dry] [--all]. Sends only what changed since the last run (state RUNS/outreach/buyers-sync-state.json).
// pipeline/ph-sync.ts runs it on every round (unit arctic-ph-sync.service, every 5 min). Server side: POST /api/admin/buyers, read in /go/:slug (web/server.ts).
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { Database } from 'bun:sqlite';
const R = '/bulk3/runs/arctichack'; const GL = 'https://greenlight-arctic.fly.dev';
const argv = process.argv.slice(2); const dry = argv.includes('--dry'); const all = argv.includes('--all');
const KEY = (process.env.GL_KEY || readFileSync(R + '/env/web_key', 'utf8')).trim();
const STATE = R + '/outreach/buyers-sync-state.json';
const jl = (p: string) => readFileSync(p, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const bounced = new Set<string>();
try { const db = new Database('/home/ubuntu/.local/share/mailq/mailq.db', { readonly: true }); for (const r of db.query("SELECT DISTINCT lower(bounce_for) a FROM inbound WHERE bounce_for IS NOT NULL AND bounce_for != ''").all() as any[]) bounced.add(r.a); db.close(); } catch (e: any) { console.error('mailq db not read, bounces not excluded this round:', e?.message); }
const want: Record<string, { email: string; name?: string } | null> = {};
for (const s of jl(R + '/outreach/sent-night.jsonl')) {
  if (!s.slug || s.ok === false) continue; const to = String(s.to || '').trim().toLowerCase();
  if (!/^[^@\s:]+@[^@\s:]+\.[^@\s:]+$/.test(to)) continue;                       // social rows are "channel:handle"
  const slug = String(s.slug).replace(/#retry$/, '');
  want[slug] = { email: to };
}
for (const [slug, b] of Object.entries(want)) {
  if (!b) continue;
  if (bounced.has(b.email)) { want[slug] = null; continue; }
  const d = R + '/outreach/finland/work/drafts/' + slug + '.json';
  if (existsSync(d)) { try { const j = JSON.parse(readFileSync(d, 'utf8')); const person = String(j.person || '').trim(); if (String(j.to || '').toLowerCase() === b.email && /\S\s+\S/.test(person)) b.name = person; } catch {} }
}
const ROLE = /^(info|hello|hei|moi|hi|hey|hola|bonjour|ahoj|asiakaspalvelu|asiakas|myynti|sales|contact|contacts|kontakt|kontakti|yhteys|support|tuki|help|shop|kauppa|verkkokauppa|webshop|store|office|toimisto|posti|mail|email|admin|tilaukset|tilaus|orders|order|customerservice|customercare|customer|service|care|team|tiimi|press|media|marketing|markkinointi|enquiries|enquiry|inquiries|general|studio|web|palaute|feedback|us|we|business|partners|wholesale|pr|social|community|returns|billing|laskut|laskutus|accounts|finance|jobs|careers|noreply|no-reply)([._+-].*)?$/;
const role = (email: string) => { const [l, d] = email.split('@'); return ROLE.test(l) || l === d.split('.')[0]; };
let shared = 0; for (const [slug, b] of Object.entries(want)) if (b && role(b.email)) { want[slug] = null; shared++; }
const sig = (b: any) => b ? b.email + '|' + (b.name || '') : '';
const state: Record<string, string> = all || !existsSync(STATE) ? {} : JSON.parse(readFileSync(STATE, 'utf8'));
const changed = Object.entries(want).filter(([slug, b]) => (state[slug] ?? (b ? undefined : '')) !== sig(b));
if (dry) { console.log(JSON.stringify({ slugs: Object.keys(want).length, with_name: Object.values(want).filter(b => b?.name).length, not_filled: Object.values(want).filter(b => !b).length, shared, changed: changed.length, sample: changed.slice(0, 3) })); process.exit(0); }
let set = 0, cleared = 0, total = 0;
for (let i = 0; i < changed.length; i += 300) {
  const part = changed.slice(i, i + 300);
  const res = await fetch(GL + '/api/admin/buyers', { method: 'POST', headers: { 'x-gl-key': KEY, 'content-type': 'application/json' }, body: JSON.stringify({ buyers: Object.fromEntries(part) }) });
  if (!res.ok) { console.error('buyers-sync: server said ' + res.status + ' ' + (await res.text()).slice(0, 200)); process.exit(1); }
  const j: any = await res.json(); set += j.set || 0; cleared += j.cleared || 0; total = j.total || total;
  for (const [slug, b] of part) state[slug] = sig(b);
  writeFileSync(STATE, JSON.stringify(state));
}
console.log(JSON.stringify({ changed: changed.length, set, cleared, filled: Object.values(want).filter(Boolean).length }));
