#!/usr/bin/env bun
// Turns an owner's "no" into a hold on every channel and a takedown. It never sends a message to anyone.
//   bun pipeline/optout.ts            dry run: reads every inbound it can see, classifies each, prints what it would do. Writes nothing.
//   bun pipeline/optout.ts --apply    does it: hold, do-not-contact line, mailq suppression, unpublish, log. Nothing else.
//   --json   the same as one JSON object      --live   ask mailq to re-read the boxes first      --all   print automatic mail too
// Safe every 5 minutes: each step first looks at what is already true (hold.txt, NO-OUTREACH, the ledger, the live site), so a
// second run does nothing. State RUNS/optout/state.json, lock RUNS/optout/lock, log RUNS/optout/optout.log.
//
// What it reads
//   1. mailq replies tomorrows-studio-night --all --since all   (every reply, bounce and auto-answer to the campaign; web-form answers too)
//   2. mailq replies --all --since 3d                            (all boxes: mail from an address or company domain we wrote to that mailq
//                                                                did not file under the campaign, e.g. an answer from another person there)
//   3. RUNS/optout/manual.tsv   WHEN <tab> CHANNEL <tab> SLUG, ADDRESS, @DOMAIN or HANDLE <tab> THEIR WORDS
//                               the only way in for a "no" said by phone, LinkedIn, Instagram, X or WhatsApp: no code on the box reads
//                               those inboxes (hunter/social_dm.py only sends; reading LinkedIn is off by Touko's word of 4.12.).
// Classes: no | remove | angry-legal | change | question | automatic | other. The first three are a "no" and get acted on.
//
// What a "no" does (--apply)
//   a. hold: every slug of the business goes on RUNS/outreach/hold.txt (+ a line in hold-reasons.tsv) and gets RUNS/biz/SLUG/NO-OUTREACH.
//      "Every slug" = the slug, its row variants (SLUG#x, SLUG-net, SLUG-li) and every other slug that shares an address, a company
//      domain or a social handle with it in sendlist.json, sent-night.jsonl, network-texts/, the dossier or reachout.json.
//   b. do-not-contact: one line in RUNS/optout/do-not-contact.jsonl and its tokens in RUNS/optout/do-not-contact.txt
//      (slug:S, address, @domain, instagram:H, x:H, linkedin:H, phone:N). The senders read the .txt (status/train/optout/*.patch).
//   c. mailq: suppress every address (this also cancels its queued mail), company-stop every company domain, cancel queued one-offs.
//   d. owner site: bun pipeline/night-publish.ts --unpublish SLUG (record, manifest and files leave tomorrowsstudio.com). A paid film is never taken down.
//   e. greenlight-arctic (films.tomorrowsstudio.com, and /m, /go, /api behind the owner site): the slug goes on the server's "hidden" list
//      (front reel, feed, /find) and on its "optout" list. /m, /v, /go and /api/watch refuse an opted-out slug only once
//      status/train/optout/server-optout.patch is deployed; until then this step says so. OPTOUT_REMOTE_DELETE=1 instead deletes the
//      row, its events and its files there (not undoable on the server; the originals stay on the box). Off by default: Touko decides.
// Env: GL_RUNS (run data), OPTOUT_DIR (state dir), OPTOUT_TEST=1 (print the outside commands of --apply instead of running them).
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, renameSync, rmSync, statSync, readdirSync } from 'fs';
import { join, dirname } from 'path';

const R = process.env.GL_RUNS || '/bulk3/runs/arctichack';
const REPO = dirname(import.meta.dir);
const OUT = process.env.OPTOUT_DIR || R + '/optout';
const SITE = 'https://tomorrowsstudio.com', GL = 'https://greenlight-arctic.fly.dev', CAMPAIGN = 'tomorrows-studio-night';
const argv = process.argv.slice(2); const flag = (n: string) => argv.includes('--' + n);
const APPLY = flag('apply'), JSONOUT = flag('json'), TEST = !!process.env.OPTOUT_TEST;
const txt = (p: string) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
const json = (p: string, d: any = null) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const jl = (p: string) => txt(p).split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) as any[];
const now = () => new Date().toISOString();
const atomic = (p: string, s: string) => { writeFileSync(p + '.tmp', s); renameSync(p + '.tmp', p); };
const sh = (cmd: string[], ms = 120000) => { try { const p = Bun.spawnSync(cmd, { stdout: 'pipe', stderr: 'pipe', timeout: ms }); return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() }; } catch (e) { return { code: -1, out: String(e) }; } };
const say = (...a: unknown[]) => { if (!JSONOUT) console.log(...a); };
const logLine = (s: string) => { if (APPLY) { try { appendFileSync(OUT + '/optout.log', now() + ' ' + s + '\n'); } catch {} } say('  ' + s); };

// ---------- who is who: every address, domain and handle we hold, by business ----------
const FREE = /^(gmail|googlemail|yahoo|ymail|hotmail|outlook|icloud|me|mac|live|aol|proton|protonmail|pm|msn|gmx|mail|yandex|zoho|bigpond|btinternet|shaw|telus|rogers|xtra|luukku|suomi24|kolumbus|elisanet|saunalahti|welho|netti|dnainternet|pp\.inet|phnet|kotinet)\./i;
const SLUGRE = /^[a-z0-9][a-z0-9-]{0,80}$/;
const EMAILS = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const bizDir = (s: string) => join(R, 'biz', s);
const baseOf = (slug: string) => { let s = String(slug || '').replace(/#.*$/, ''); for (const suf of ['-net', '-li']) if (s.endsWith(suf) && !existsSync(bizDir(s)) && existsSync(bizDir(s.slice(0, -suf.length)))) s = s.slice(0, -suf.length); return s; };
const li = (u: string) => { const m = /linkedin\.com\/in\/([^/?#\s"]+)/i.exec(u); let h = m ? m[1] : u; try { h = decodeURIComponent(h); } catch {} return 'linkedin:' + h.replace(/[/?#]+$/, '').toLowerCase(); };
const handle = (kind: string, v: string) => kind + ':' + String(v).trim().replace(/^https?:\/\/(www\.)?(instagram\.com|x\.com|twitter\.com)\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '').toLowerCase();
/** The tokens a "to" stands for: the address and its company domain, or a handle. */
function tokensOf(to: string, channel = ''): string[] {
  let t = String(to || '').trim(); if (!t) return [];
  const m = /^(instagram|x|linkedin_connect|linkedin_message|linkedin|whatsapp|phone):(.*)$/i.exec(t); if (m) { channel = m[1].toLowerCase(); t = m[2]; }
  if (/linkedin\.com\/in\//i.test(t) || channel.startsWith('linkedin')) return [li(t)];
  if (channel === 'instagram') return [handle('instagram', t)];
  if (channel === 'x') return [handle('x', t)];
  if (channel === 'whatsapp' || channel === 'phone') { const d = t.replace(/\D/g, ''); return d.length >= 6 ? ['phone:' + d] : []; }
  const out: string[] = []; for (const a of t.toLowerCase().match(EMAILS) || []) { out.push(a); const d = a.split('@')[1]; if (!FREE.test(d)) out.push('@' + d); }
  return out;
}
const tok2slugs = new Map<string, Set<string>>(), slug2toks = new Map<string, Set<string>>(), slug2rows = new Map<string, Set<string>>(), slugName = new Map<string, string>();
const link = (rowSlug: string, toks: string[], film?: string) => {
  const b = baseOf(film || rowSlug); if (!SLUGRE.test(b)) return;
  if (!slug2toks.has(b)) slug2toks.set(b, new Set()); if (!slug2rows.has(b)) slug2rows.set(b, new Set()); slug2rows.get(b)!.add(String(rowSlug)); slug2rows.get(b)!.add(b);
  for (const t of toks) { if (!t) continue; slug2toks.get(b)!.add(t); if (!tok2slugs.has(t)) tok2slugs.set(t, new Set()); tok2slugs.get(t)!.add(b); }
};
const sendlistRaw = json(R + '/outreach/sendlist.json', []) || []; const sendlist: any[] = Array.isArray(sendlistRaw) ? sendlistRaw : (sendlistRaw.rows || Object.values(sendlistRaw));
const OURS = new Set<string>();   // our own sending domains: mail from them is never an owner
for (const r of sendlist) {
  if (!r || !r.slug) continue; if (r.name) slugName.set(baseOf(r.film || r.slug), r.name);
  for (const f of [r.from, r.sent_from, r.queued_from]) if (String(f || '').includes('@')) OURS.add(String(f).toLowerCase().split('@')[1]);
  const t = [...tokensOf(r.to, r.channel), ...tokensOf(r.alt_email || ''), ...(r.alt_instagram ? [handle('instagram', r.alt_instagram)] : []), ...(r.x_username ? [handle('x', r.x_username)] : []), ...(r.linkedin_url ? [li(r.linkedin_url)] : []), ...tokensOf(r.alt_whatsapp || '', 'whatsapp')];
  link(r.slug, t, r.film);
}
for (const s of jl(R + '/outreach/sent-night.jsonl')) { if (!s.slug || !s.to) continue; if (String(s.from || '').includes('@')) OURS.add(String(s.from).toLowerCase().split('@')[1]); link(s.slug, tokensOf(s.to)); }
try { for (const f of readdirSync(R + '/outreach/network-texts')) { if (!f.endsWith('.json') || f.startsWith('_')) continue; const j = json(R + '/outreach/network-texts/' + f, {}); if (j && j.linkedin_url) link(f.replace(/\.json$/, '') + '-net', [li(j.linkedin_url)], f.replace(/\.json$/, '')); } } catch {}
for (const t of [...tok2slugs.keys()]) if (t.startsWith('@') && OURS.has(t.slice(1))) tok2slugs.delete(t);
const fromFiles = new Set<string>();
/** The business's own files: the dossier's site and contacts, the reach-out's addressee. */
function readBiz(slug: string) {
  if (fromFiles.has(slug)) return; fromFiles.add(slug);
  const d = json(join(bizDir(slug), 'dossier.json'), {}) || {}, ro = json(join(bizDir(slug), 'reachout.json'), {}) || {};
  if (d.name && !slugName.has(slug)) slugName.set(slug, d.name);
  const t: string[] = []; const host = String(d.url || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[/?#].*$/, '');
  if (host && host.includes('.') && !FREE.test(host) && !/(instagram|facebook|linktr|etsy|shopify|myshopify|wixsite|squarespace|google|tori|linkedin)\./.test(host)) t.push('@' + host);
  const blob = JSON.stringify([d.contact || {}, d.owner || {}, d.social || {}, ro.to || '', ro.chosen || {}, ro.alternatives || []]);
  t.push(...tokensOf(blob));
  for (const m of blob.matchAll(/instagram\.com\/([A-Za-z0-9._]{2,30})/g)) if (!/^(p|reel|explore|accounts)$/.test(m[1])) t.push(handle('instagram', m[1]));
  for (const m of blob.matchAll(/linkedin\.com\/in\/[^/?#\s"\\]+/gi)) t.push(li(m[0]));
  link(slug, t.filter(x => !(x.startsWith('@') && OURS.has(x.slice(1))) && !OURS.has(x.split('@')[1] || '')));
}
/** Everything that is the same business: slugs that share an address, a company domain or a handle. */
function entity(seedSlugs: string[], seedToks: string[]) {
  const slugs = new Set<string>(seedSlugs.filter(s => SLUGRE.test(s))), toks = new Set<string>(seedToks);
  for (let round = 0; round < 4; round++) {
    const n = slugs.size + toks.size;
    for (const s of [...slugs]) { readBiz(s); for (const t of slug2toks.get(s) || []) toks.add(t); }
    for (const t of [...toks]) for (const s of tok2slugs.get(t) || []) slugs.add(s);
    if (slugs.size + toks.size === n) break;
  }
  const rows = new Set<string>(); for (const s of slugs) { rows.add(s); for (const r of slug2rows.get(s) || []) rows.add(r); }
  const t = [...toks].sort();
  return { slugs: [...slugs].sort(), rows: [...rows].sort(), addresses: t.filter(x => x.includes('@') && !x.startsWith('@')), domains: t.filter(x => x.startsWith('@')), handles: t.filter(x => /^(instagram|x|linkedin|phone):/.test(x)) };
}

// ---------- what they said ----------
const L = '(?<![a-zåäö])', E = '(?![a-zåäö])';
const AUTO_RE = new RegExp(L + "(auto(matic|mated)?[- ]?(reply|response|message)|automaattinen (vastaus|viesti)|(we('ve| have)|has been|your (e-?mail|message|request|enquiry|inquiry) (has|was)) (safely )?received|we('ve| have) received your|received your (e-?mail|message|request|enquiry|inquiry)|your request \\(\\d+\\)|out of (the )?office|poissa toimistolta|lomalla|will (get back|respond|be in touch|reply)|get back to you (as soon|within|asap)|passed your request|connect you with a human agent|delivered by zendesk|type your reply above this line|reply above this line|do not reply to this|noreply|no-reply|address not found|delivery status notification|undeliverable|olemme vastaanottaneet|viestinne on vastaanotettu|vastaamme (teille )?mahdollisimman pian)" + E, 'i');
const LEGAL_RE = new RegExp(L + "(lawyers?|attorney|solicitor|legal (action|team|notice)|sue you|lawsuit|cease and desist|gdpr|ccpa|can-?spam|data protection|report(ed|ing)? (you|this)|this is spam|spam(ming|mer)?|scam(mers?)?|fraud|harass(ment|ing)?|copyright(ed)?|infring\\w*|trademark|without (my|our|any) (consent|permission|approval|authori[sz]ation)|unauthori[sz]ed|did(n't| not) (ask|agree|consent|give)|never (asked|agreed|gave)|how dare|illegal|unlawful|police|f+u+c+k\\w*|bullshit|tietosuoja\\w*|lakimie\\w*|asianajaja\\w*|oikeustoim\\w*|luvatta|ilman (lupaa|lupaamme|suostumusta)|roskaposti\\w*|huijau\\w*|huijari\\w*|laiton\\w*|laitonta|poliisi\\w*|kuluttaja-?asiamie\\w*|tekijänoike\\w*|ilmoitan|ilmoitamme)" + E, 'i');
const REMOVE_RE = new RegExp(L + "(remove|delete|erase|take (it|this|that|the (video|film|ad|page|site)|my \\w+|our \\w+) (down|off)|take down|unsubscribe|opt(ing)?[- ]?out|opt me out|stop (e-?mailing|contacting|messaging|writing|sending|spamming)|do(n't| not) (contact|e-?mail|message|write|send)|no more (e-?mails?|messages?|contact)|off (your|the|this) (mailing )?list|leave (me|us) alone|poista\\w*|lopeta\\w*|lopettaka\\w*|älkää (lähettäkö|ottako|kirjoittako)\\w*|älä (lähetä|ota)|ei enää (viestejä|yhteydenottoja|sähköposteja|postia)|pois (listalta|listoilta|postituslistalta)|ei saa (käyttää|julkaista))" + E, 'i');
const NO_WHOLE = /^[\s\W]*(no|nope|nah|no thanks?|no,? thank you|not interested|pass|ei|ei kiitos|ei kiinnosta|nej|nej tack)[\s\W]*$/i;
const STOP_WHOLE = /^[\s\W]*(stop|unsubscribe|remove( me| us)?|poista|lopeta)[\s\W]*$/i;
const NO_RE = new RegExp(L + "(not interested|no interest|no,? thanks?|no,? thank you|we('ll| will) pass|i('ll| will) pass|not for (us|me)|do(n't| not) (want|need) (this|it|that|a video|an ad|any|your)|no need|not (looking|in the market)|ei kiitos|ei kiinnosta|emme (ole )?kiinnostuneita|en ole kiinnostunut|ei ole kiinnostusta|emme tarvitse|en tarvitse|emme halua|en halua|ei ole tarvetta|ei tarvetta|inte intresserad\\w*)" + E, 'i');
const CHANGE_RE = new RegExp(L + "((can|could|would) you (please )?(change|make|swap|fix|use|replace|shorten|redo|remake|add|cut)|please (change|swap|fix|use|replace|redo|add|cut)|change the|(a )?different (music|song|photo|picture|text|voice|shot|product)|instead of|wrong (name|logo|address|price|product|photo)|typo|misspel\\w*|voisitteko (muuttaa|vaihtaa|korjata|lisätä)|voisiko (sen|sitä|videon)|vaihtakaa|muuttakaa|korjatkaa|väärä (nimi|logo|hinta|osoite|kuva)|eri (musiikki|kuva|teksti))" + E, 'i');
const QUESTION_RE = new RegExp("\\?|" + L + "(how much|what does it cost|who are you|how did you|where did you get|paljonko|mitä (se )?maksaa|kuka (olet|olette)|mistä (saitte|olette saaneet))" + E, 'i');
/** Their own words only: the quoted copy of our mail (which carries our own "say so" line) is cut off. */
function own(body: string) {
  const lines = String(body || '').replace(/\r/g, '').split('\n'); const keep: string[] = [];
  for (const l of lines) {
    if (/^\s*(On .{5,200}wrote:|Le .{5,200}a écrit\s*:|.{0,200}kirjoitti.{0,80}:\s*$|-{2,}\s*(Original Message|Alkuperäinen viesti)|From:\s.+|Lähettäjä:\s.+|_{8,}|Sent from my |Lähetetty )/i.test(l)) break;
    if (/^\s*>/.test(l)) continue; keep.push(l);
  }
  return keep.join('\n').replace(/<br\s*\/?>/gi, '\n').trim();
}
const sentences = (t: string) => t.split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean);
type Cls = 'no' | 'remove' | 'angry-legal' | 'change' | 'question' | 'automatic' | 'other';
function classify(body: string, subject: string, mq: { category?: string; intent?: string }): { cls: Cls; sentence: string; by: string } {
  const cat = String(mq.category || '');
  const text = own(body); const ss = sentences(text); const first = (ss[0] || subject || '').slice(0, 200);
  if (cat === 'bounce' || cat === 'auto' || cat === 'ooo') return { cls: 'automatic', sentence: (ss.find(s => AUTO_RE.test(s)) || first).slice(0, 200), by: 'mailq category ' + cat };
  const find = (re: RegExp) => ss.find(s => re.test(s));
  const whole = text.length < 40 ? text : '';
  const hard = (whole && STOP_WHOLE.test(whole)) ? whole : find(REMOVE_RE); const legal = find(LEGAL_RE);
  const auto = find(AUTO_RE) || (AUTO_RE.test(subject) ? subject : '');
  if (auto && cat !== 'optout' && !legal && !hard) return { cls: 'automatic', sentence: auto.slice(0, 200), by: 'auto-answer wording' };
  if (legal) return { cls: 'angry-legal', sentence: legal.slice(0, 200), by: 'legal or angry wording' };
  if (hard) return { cls: 'remove', sentence: hard.slice(0, 200), by: 'removal wording' };
  const no = (whole && NO_WHOLE.test(whole)) ? whole : (ss.find(s => NO_WHOLE.test(s)) || find(NO_RE));
  if (no) return { cls: 'no', sentence: no.slice(0, 200), by: 'refusal wording' };
  if (cat === 'optout') return { cls: 'no', sentence: first, by: 'mailq category optout' };
  const ch = find(CHANGE_RE); if (ch) return { cls: 'change', sentence: ch.slice(0, 200), by: 'change wording' };
  const q = find(QUESTION_RE); if (q) return { cls: 'question', sentence: q.slice(0, 200), by: mq.intent === 'question' ? 'mailq intent question' : 'question wording' };
  return { cls: 'other', sentence: first, by: 'nothing matched' + (mq.intent ? ' (mailq intent ' + mq.intent + ')' : '') };
}

// ---------- inbound ----------
type In = { key: string; channel: string; id: string; at: string; from: string; box: string; subject: string; body: string; mq: { category?: string; intent?: string }; seed?: string };
const inbound: In[] = []; const sources: string[] = [];
function mailq(args: string[]) { const p = sh(['mailq', 'replies', ...args, '--json'], 180000); try { const j = JSON.parse(p.out.slice(p.out.indexOf('{'))); return { ok: true, replies: (j.replies || []) as any[], synced: j.synced?.line || '', stale: j.synced?.stale || [] }; } catch { return { ok: false, replies: [] as any[], synced: 'mailq replies failed (exit ' + p.code + '): ' + p.out.slice(0, 160), stale: [] }; } }
const live = flag('live') ? ['--live'] : [];
const camp = mailq([CAMPAIGN, '--all', '--since', 'all', ...live]);
const seen = new Set<string>();
for (const r of camp.replies) { seen.add(String(r.id)); inbound.push({ key: 'mailq:' + r.id, channel: r.channel === 'form' ? 'web form' : 'email', id: String(r.id), at: r.received_at, from: String(r.from || '').toLowerCase(), box: r.box || '', subject: r.subject || '', body: typeof r.body === 'string' ? r.body : (r.snippet || ''), mq: { category: r.category, intent: r.intent } }); }
sources.push('mailq campaign ' + CAMPAIGN + ': ' + (camp.ok ? camp.replies.length + ' inbound (' + camp.synced + ')' : camp.synced) + (camp.stale.length ? '; STALE boxes: ' + camp.stale.length : ''));
const allb = mailq(['--all', '--since', '3d']); let extra = 0;
for (const r of allb.replies) {
  if (seen.has(String(r.id))) continue; const from = String(r.from || '').toLowerCase(); const dom = from.split('@')[1] || '';
  if (OURS.has(dom)) continue; if (!(tok2slugs.has(from) || (!FREE.test(dom) && tok2slugs.has('@' + dom)))) continue;
  extra++; inbound.push({ key: 'mailq:' + r.id, channel: r.channel === 'form' ? 'web form' : 'email', id: String(r.id), at: r.received_at, from, box: r.box || '', subject: r.subject || '', body: typeof r.body === 'string' ? r.body : (r.snippet || ''), mq: { category: r.category, intent: r.intent } });
}
sources.push('mailq all boxes, 3 days: ' + (allb.ok ? allb.replies.length + ' inbound read, ' + extra + ' more from an address or company domain we wrote to' : allb.synced));
let manualN = 0;
for (const l of txt(OUT + '/manual.tsv').split('\n')) { const c = l.split('\t'); if (c.length < 4 || l.startsWith('#')) continue; manualN++; inbound.push({ key: 'manual:' + c[0] + '|' + c[2], channel: c[1].trim() || 'manual', id: 'manual', at: c[0].trim(), from: '', box: '', subject: '', body: c.slice(3).join(' '), mq: {}, seed: c[2].trim() }); }
sources.push('RUNS/optout/manual.tsv (phone, LinkedIn, Instagram, X, WhatsApp, said in person): ' + manualN + ' lines');
sources.push('Instagram, X, LinkedIn and WhatsApp inboxes, phone calls: NOT readable by any code on the box; a "no" there must be typed into manual.tsv');
sources.push('owner page: the live page (Owner.tsx) has no "No thanks" control; greenlight-arctic stores no such event type');

// ---------- the live state ----------
async function head(u: string) { try { const r = await fetch(u, { method: 'HEAD', signal: AbortSignal.timeout(20000) }); return { status: r.status, type: r.headers.get('content-type') || '' }; } catch { return { status: 0, type: '' }; } }
let snap: any = null; try { snap = await (await fetch(SITE + '/data/snapshot.json', { signal: AbortSignal.timeout(30000) })).json(); } catch {}
const liveBiz = new Map<string, any>(); if (snap && Array.isArray(snap.biz)) for (const b of snap.biz) liveBiz.set(b.slug, b);
const holdSet = () => new Set(txt(R + '/outreach/hold.txt').split('\n').map(s => s.trim()).filter(Boolean));
const dncSet = () => new Set(txt(OUT + '/do-not-contact.txt').split('\n').map(s => s.trim()).filter(Boolean));
const KEY = (process.env.GL_KEY || txt(join(R, 'env/web_key'))).trim();

// ---------- classify, group by business, plan ----------
const normSub = (s: string) => String(s || '').toLowerCase().replace(/^((re|fwd?|vs|sv|aw)\s*:\s*)+/g, '').trim();
type Row = In & { cls: Cls; sentence: string; by: string; slugs: string[]; how: string };
const rows: Row[] = [];
for (const m of inbound) {
  const c = classify(m.body, m.subject, m.mq);
  let slugs: string[] = [], how = '';
  const pick = (t: string, why: string) => { if (!slugs.length && tok2slugs.has(t)) { slugs = [...tok2slugs.get(t)!]; how = why; } };
  if (m.seed) { if (SLUGRE.test(m.seed) && (slug2toks.has(m.seed) || existsSync(bizDir(m.seed)))) { slugs = [m.seed]; how = 'manual slug'; } else for (const t of [...tokensOf(m.seed), ...tokensOf(m.seed, m.channel.toLowerCase())]) pick(t, 'manual ' + t.split(':')[0]); }
  if (m.from && !OURS.has(m.from.split('@')[1] || '')) { pick(m.from, 'sender address'); const d = m.from.split('@')[1] || ''; if (d && !FREE.test(d)) pick('@' + d, 'sender company domain'); }
  if (!slugs.length && m.subject) { const s = normSub(m.subject); const hit = sendlist.filter(r => r && r.subject && normSub(r.subject) === s && (!m.box || [r.from, r.sent_from, r.queued_from].includes(m.box))); const set = new Set(hit.map(r => baseOf(r.film || r.slug))); if (set.size === 1) { slugs = [...set]; how = 'subject and sending box'; } }
  if (!slugs.length) for (const a of (m.body + ' ' + m.subject).toLowerCase().match(EMAILS) || []) { pick(a, 'address in the text'); if (slugs.length) break; }
  rows.push({ ...m, ...c, slugs, how });
}
const isNo = (c: Cls) => c === 'no' || c === 'remove' || c === 'angry-legal';
type Plan = { key: string; name: string; cls: Cls; at: string; source: string; sentence: string; slugs: string[]; rows: string[]; addresses: string[]; domains: string[]; handles: string[]; state: Record<string, any>; todo: string[]; warn: string[]; remote: string[] };
const plans = new Map<string, Plan>();
for (const r of rows.filter(r => isNo(r.cls)).sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
  const seedT = [...(r.from && !OURS.has(r.from.split('@')[1] || '') ? tokensOf(r.from) : []), ...(r.seed && !SLUGRE.test(r.seed) ? [...tokensOf(r.seed), ...tokensOf(r.seed, r.channel.toLowerCase())] : [])];
  const e = entity(r.slugs, seedT); const key = e.slugs.length ? e.slugs.join('+') : 'addr:' + (seedT[0] || r.key);
  if (plans.has(key)) { const p = plans.get(key)!; if (r.cls === 'angry-legal') p.cls = r.cls; continue; }
  plans.set(key, { key, name: e.slugs.map(s => slugName.get(s) || s).join(' / '), cls: r.cls, at: r.at, source: r.channel + ' ' + (r.id === 'manual' ? 'manual.tsv' : 'mailq #' + r.id), sentence: r.sentence, ...e, state: {}, todo: [], warn: [], remote: [] });
}
const stateFile = OUT + '/state.json';
const state: { seen: Record<string, any>; entities: Record<string, any>; runs: number; last_run?: string } = json(stateFile, null) || { seen: {}, entities: {}, runs: 0 };
for (const p of plans.values()) {
  const hold = holdSet(), dnc = dncSet(), st = state.entities[p.key] || {};
  const notHeld = p.rows.filter(s => !hold.has(s)); const noFile = p.slugs.filter(s => existsSync(bizDir(s)) && !existsSync(join(bizDir(s), 'NO-OUTREACH')));
  const toks = [...p.slugs.map(s => 'slug:' + s), ...p.addresses, ...p.domains, ...p.handles]; const notListed = toks.filter(t => !dnc.has(t));
  p.state.held = p.rows.length - notHeld.length + '/' + p.rows.length; p.state.no_outreach_files = (p.slugs.length - noFile.length) + '/' + p.slugs.length;
  if (notHeld.length) p.todo.push('hold.txt + hold-reasons.tsv: ' + notHeld.join(' '));
  if (noFile.length) p.todo.push('NO-OUTREACH file: ' + noFile.join(' '));
  if (notListed.length) p.todo.push('do-not-contact list: ' + notListed.length + ' tokens (' + p.addresses.length + ' addresses, ' + p.domains.length + ' domains, ' + p.handles.length + ' handles, ' + p.slugs.length + ' slugs)');
  if (!st.mailq) p.todo.push('mailq: suppress ' + p.addresses.length + ' addresses, company-stop ' + p.domains.length + ' domains, cancel queued mail to them');
  p.state.site = {}; p.state.films_host = {};
  for (const s of p.slugs) {
    const b = liveBiz.get(s); const pv = await head(SITE + '/media/' + s + '/preview.mp4'); const up = !!b || (pv.status === 200 && /video/.test(pv.type));
    const paid = !!b?.paid; p.state.site[s] = !snap ? 'snapshot not readable' : paid ? 'PAID, live' : up ? 'live' : 'not on the site';
    if (paid) p.warn.push(s + ' is PAID: the page stays up, a person must talk to the owner');
    else if (up) p.todo.push('unpublish ' + s + ' from the owner site (night-publish.ts --unpublish)');
    const m = await head(GL + '/m/' + s + '/preview.mp4'); const onGl = m.status === 200 && /video/.test(m.type);
    p.state.films_host[s] = onGl ? 'film answers 200' : 'no film (' + m.status + ')';
    // asked once; asked again each hour while the server has no optout list, so the takedown lands by itself once server-optout.patch is live
    const rem = st.remote || {}; const due = !rem.hidden || !!process.env.OPTOUT_REMOTE_DELETE || (!rem.optout_list && Date.now() - Date.parse(rem.hidden) > 3600000);
    if (onGl && !paid && due) { p.remote.push(s); p.todo.push('greenlight-arctic: ' + s + ' on the hidden and optout lists' + (process.env.OPTOUT_REMOTE_DELETE ? ', then DELETE the row and its files' : ' (its /m film stops only when server-optout.patch is live, or with OPTOUT_REMOTE_DELETE=1)')); }
    else if (onGl && !paid) p.warn.push(s + ': the film still answers on the films host; hidden there since ' + rem.hidden + ', the server has no optout list yet');
  }
  if (p.cls === 'angry-legal') p.warn.push('angry or legal wording: Touko reads this one himself');
  if (!p.slugs.length) p.warn.push('no business matched: only the address is suppressed and listed');
}

// ---------- apply ----------
function lock() {
  mkdirSync(OUT, { recursive: true }); const lp = OUT + '/lock';
  try { writeFileSync(lp, String(process.pid), { flag: 'wx' }); return; } catch {}
  const pid = Number(txt(lp)); let alive = false; try { if (pid) { process.kill(pid, 0); alive = true; } } catch {}
  let age = 0; try { age = Date.now() - statSync(lp).mtimeMs; } catch {}
  if (alive && age < 20 * 60000) { console.log('another optout run holds the lock (pid ' + pid + '): leaving'); process.exit(0); }
  writeFileSync(lp, String(process.pid));
}
const appendLineOnce = (p: string, line: string) => { const cur = txt(p); if (cur.split('\n').some(l => l.trim() === line)) return false; appendFileSync(p, (cur && !cur.endsWith('\n') ? '\n' : '') + line + '\n'); return true; };
const outside = (what: string, cmd: string[], ms = 180000) => { if (TEST) { logLine('TEST, not run: ' + cmd.join(' ')); return { code: 0, out: '' }; } const r = sh(cmd, ms); logLine(what + ': exit ' + r.code + ' ' + r.out.trim().split('\n').pop()!.slice(0, 200)); return r; };
async function gl(path: string, method: string, body?: any) { if (TEST) { logLine('TEST, not run: ' + method + ' ' + GL + path + (body ? ' ' + JSON.stringify(body) : '')); return null; } try { const r = await fetch(GL + path, { method, headers: { 'x-gl-key': KEY, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) }); return r.ok ? await r.json() : { error: r.status }; } catch (e) { return { error: String(e).slice(0, 120) }; } }
if (APPLY) {
  lock();
  try {
    for (const p of plans.values()) {
      const st = state.entities[p.key] ||= { first_seen: now(), source: p.source, cls: p.cls, at: p.at }; st.slugs = p.slugs;
      if (!p.todo.length) continue;
      say('\n' + p.key + ' (' + p.cls + ', ' + p.source + ')');
      const why = 'OPTOUT: ' + p.cls + ', owner said "' + p.sentence.replace(/\s+/g, ' ').slice(0, 80) + '" ' + String(p.at).slice(0, 16) + 'Z (' + p.source + '); held on every channel by pipeline/optout.ts; stays held for good';
      // a. hold
      const hold = holdSet(); const add = p.rows.filter(s => !hold.has(s));
      if (add.length) { const hp = R + '/outreach/hold.txt'; const cur = txt(hp); appendFileSync(hp, (cur && !cur.endsWith('\n') ? '\n' : '') + add.join('\n') + '\n'); for (const s of add) appendFileSync(R + '/outreach/hold-reasons.tsv', s + '\t' + why + '\n'); logLine('hold.txt: ' + add.join(' ')); }
      for (const s of p.slugs) { const f = join(bizDir(s), 'NO-OUTREACH'); if (existsSync(bizDir(s)) && !existsSync(f)) { writeFileSync(f, 'opt-out: ' + why + '\n'); logLine('NO-OUTREACH: ' + s); } }
      // b. do-not-contact
      const toks = [...p.slugs.map(s => 'slug:' + s), ...p.addresses, ...p.domains, ...p.handles]; let n = 0; for (const t of toks) if (appendLineOnce(OUT + '/do-not-contact.txt', t)) n++;
      if (n || !st.ledger) { appendFileSync(OUT + '/do-not-contact.jsonl', JSON.stringify({ key: p.key, at: now(), said_at: p.at, cls: p.cls, source: p.source, sentence: p.sentence, name: p.name, slugs: p.slugs, rows: p.rows, addresses: p.addresses, domains: p.domains, handles: p.handles }) + '\n'); st.ledger = now(); logLine('do-not-contact: ' + n + ' new tokens'); }
      // c. mailq
      if (!st.mailq) {
        let ok = true; const reason = 'opt-out ' + String(p.at).slice(0, 10) + ' (' + p.source + ', pipeline/optout.ts)';
        for (const a of p.addresses) { const r = outside('mailq suppress ' + a, ['mailq', 'suppress', a, '--reason', reason, '--yes']); if (r.code !== 0) ok = false; }
        for (const d of p.domains) outside('mailq company-stop ' + d, ['mailq', 'company-stop', d, '--note', reason, '--yes']);   // refuses a freemail or shared domain: fine
        const q = sh(['mailq', 'outbox', '--status', 'queued', '--limit', '5000', '--json']); let queued: any[] = []; try { const j = JSON.parse(q.out.slice(q.out.indexOf('['))); queued = Array.isArray(j) ? j : []; } catch { ok = false; }
        const mine = queued.filter(x => { const to = String(x.to_addr || '').toLowerCase(); return p.addresses.includes(to) || p.domains.includes('@' + to.split('@')[1]); }).map(x => x.id);
        if (mine.length) { const r = outside('mailq outbox cancel ' + mine.join(' '), ['mailq', 'outbox', 'cancel', ...mine, '--yes']); if (r.code !== 0) ok = false; }
        if (ok && !TEST) st.mailq = now();
      }
      // d. the owner site
      const down = p.slugs.filter(s => /^live/.test(p.state.site[s] || ''));
      if (down.length) {
        const r = outside('unpublish ' + down.join(' '), ['bun', join(REPO, 'pipeline/night-publish.ts'), '--unpublish', ...down], 420000);
        st.unpublish ||= {}; for (const l of r.out.split('\n')) { try { const j = JSON.parse(l); if (j.slug) st.unpublish[j.slug] = j.ok ? now() : 'FAILED: ' + (j.error || ''); } catch {} }
      }
      // e. greenlight-arctic
      const onGl = p.remote;
      if (onGl.length && KEY) {
        const cur: any = await gl('/api/admin/config', 'POST', {});
        if (cur && !cur.error) {
          const hidden = [...new Set([...(cur.hidden || []), ...onGl])]; const optout = [...new Set([...(cur.optout || []), ...onGl])];
          const res: any = await gl('/api/admin/config', 'POST', { hidden, optout }); st.remote = { hidden: now(), optout_list: !!(res && Array.isArray(res.optout)) };
          logLine('greenlight-arctic: hidden ' + onGl.join(' ') + (st.remote.optout_list ? '; optout list set' : '; the server has NO optout list yet (server-optout.patch not live): the film still answers on /m'));
        } else if (!TEST) logLine('greenlight-arctic: config not readable: ' + JSON.stringify(cur));
        if (process.env.OPTOUT_REMOTE_DELETE) for (const s of onGl) { const d: any = await gl('/api/biz/' + s, 'DELETE'); logLine('greenlight-arctic DELETE ' + s + ': ' + JSON.stringify(d)); if (d && d.ok) (st.remote ||= {}).deleted = now(); }
      }
      // check what an outsider now sees
      if (!TEST) { st.check = {}; for (const s of p.slugs) { const a = await head(SITE + '/media/' + s + '/preview.mp4'), b = await head(GL + '/m/' + s + '/preview.mp4'); st.check[s] = { site_media: a.status === 200 && /video/.test(a.type) ? 200 : 'gone', films_host: b.status === 200 && /video/.test(b.type) ? 200 : 'gone', at: now() }; } logLine('now: ' + JSON.stringify(st.check)); }
      appendFileSync(OUT + '/actions.jsonl', JSON.stringify({ at: now(), key: p.key, cls: p.cls, source: p.source, did: p.todo, warn: p.warn, test: TEST || undefined }) + '\n');
    }
    for (const r of rows) state.seen[r.key] ||= { cls: r.cls, at: r.at, first_seen: now() };
    state.runs++; state.last_run = now(); atomic(stateFile, JSON.stringify(state, null, 1));
  } finally { try { rmSync(OUT + '/lock', { force: true }); } catch {} }
}

// ---------- print ----------
const count: Record<string, number> = {}; for (const r of rows) count[r.cls] = (count[r.cls] || 0) + 1;
const fresh = rows.filter(r => !state.seen[r.key] || APPLY).length;
const result = { at: now(), mode: APPLY ? (TEST ? 'apply (test: outside commands printed)' : 'apply') : 'dry run', sources, inbound: rows.length, classes: count,
  rows: rows.map(r => ({ at: r.at, channel: r.channel, id: r.id, class: r.cls, sentence: r.sentence, decided_by: r.by, mailq: [r.mq.category, r.mq.intent].filter(Boolean).join('/'), slugs: r.slugs, matched_by: r.how })),
  noes: [...plans.values()].map(p => ({ key: p.key, class: p.cls, said_at: p.at, source: p.source, sentence: p.sentence, slugs: p.slugs, row_slugs: p.rows, addresses: p.addresses.length, domains: p.domains.length, handles: p.handles.length, state: p.state, [APPLY ? 'did' : 'would_do']: p.todo, warn: p.warn })) };
if (JSONOUT) console.log(JSON.stringify(result, null, 1));
else {
  say('\noptout ' + result.mode + ' ' + result.at); for (const s of sources) say('  read: ' + s);
  say('\n' + rows.length + ' inbound: ' + Object.entries(count).map(([k, v]) => v + ' ' + k).join(', '));
  for (const r of rows.filter(r => flag('all') || r.cls !== 'automatic').sort((a, b) => String(a.at).localeCompare(String(b.at)))) say('  ' + String(r.at).slice(5, 16) + '  ' + r.channel.padEnd(8) + ' #' + r.id.padEnd(6) + ' ' + r.cls.padEnd(11) + ' ' + (r.slugs.join('+') || '(no business matched)').padEnd(24) + ' "' + r.sentence.replace(/\s+/g, ' ').slice(0, 90) + '"  [' + r.by + ']');
  say('\n' + plans.size + ' said no:');
  for (const p of plans.values()) { say('  ' + p.key + '  ' + p.cls + '  ' + String(p.at).slice(5, 16) + '  ' + p.source + '  "' + p.sentence.replace(/\s+/g, ' ').slice(0, 60) + '"'); say('    holds: ' + p.rows.length + ' row slugs, ' + p.addresses.length + ' addresses, ' + p.domains.length + ' domains, ' + p.handles.length + ' handles; now: ' + JSON.stringify(p.state)); for (const t of p.todo) say('    ' + (APPLY ? 'did' : 'WOULD') + ': ' + t); if (!p.todo.length) say('    nothing left to do'); for (const w of p.warn) say('    NOTE: ' + w); }
  const need = rows.filter(r => r.cls === 'change' || r.cls === 'question' || r.cls === 'other'); if (need.length) say('\n' + need.length + ' need a person to read them (change, question, other): this script does nothing with them.');
}
