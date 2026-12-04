#!/usr/bin/env bun
// Night sender: mail, social DMs, new rows, opens poll. Runs as its own systemd unit (arctic-sender), not inside a thread.
// Stop: touch /bulk3/runs/arctichack/outreach/STOP-SENDER. Log: /bulk3/runs/arctichack/outreach/sender.log
import { appendFileSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { dirname } from 'path';
const G: any = globalThis;
const R = '/bulk3/runs/arctichack'; G.R = R;
const LOG = R + '/outreach/sender.log';
const log = (...a: any[]) => { const l = new Date().toISOString().slice(11, 19) + ' ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); try { appendFileSync(LOG, l + '\n'); } catch {} console.log(l); };
const sq = (v: any): string => Array.isArray(v) ? v.map(sq).join(' ') : v && typeof v === 'object' && 'raw' in v ? String(v.raw) : "'" + String(v).replace(/'/g, "'\\''") + "'";
class SP { cmd: string; nt = false; ms = 600000; p: Promise<any> | null = null;
  constructor(cmd: string) { this.cmd = cmd; }
  nothrow() { this.nt = true; return this; } quiet() { return this; } timeout(ms: number) { this.ms = ms; return this; }
  run(): Promise<any> { if (!this.p) this.p = (async () => {
    const pr = Bun.spawn(['bash', '-c', this.cmd], { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore', cwd: '/home/ubuntu/work/arctichack' });
    let timedOut = false; const t = setTimeout(() => { timedOut = true; try { pr.kill(9); } catch {} }, this.ms);
    const [o, e] = await Promise.all([new Response(pr.stdout).text(), new Response(pr.stderr).text()]); const code = await pr.exited; clearTimeout(t);
    const out: any = { stdout: o + e, stderr: '', exitCode: timedOut ? null : code, text() { return this.stdout; } };
    if (!this.nt && code !== 0) { const er: any = new Error('exit ' + code + ': ' + this.cmd.slice(0, 120) + ' :: ' + out.stdout.slice(-300)); er.stdout = out.stdout; er.exitCode = code; throw er; }
    return out; })(); return this.p; }
  then(a: any, b: any) { return this.run().then(a, b); } catch(b: any) { return this.run().catch(b); }
  text() { return this.run().then(o => o.stdout); }
}
const $ = (s: any, ...v: any[]) => new SP(typeof s === 'string' ? s : s.raw.reduce((acc: string, part: string, i: number) => acc + part.replace(/\\`/g, '`').replace(/\\\$\{/g, '${') + (i < v.length ? sq(v[i]) : ''), ''));
const file = (p: string) => ({ text: async () => readFileSync(p, 'utf8') });
const write = async (p: string, c: string) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, c); return c.length; };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const OJ = readFileSync('/home/ubuntu/work/arctichack/pipeline/night-sender-offers.js', 'utf8');
G.POOL = ["[email redacted]"];
G.TS_BOX_MAX = 60;   // Touko 4.12. 10:20 UTC: "yes double again" (12 -> 30 at 09:07 UTC -> 60)
// The link in the mail: tomorrowsstudio.com was registered 3.12. 22:49 UTC and a link to it sent the mail to Google spam (tests 4.12. 08:09-08:31 UTC). Same app, same page on the fly.dev host.
G.LINK = 'https://tomorrowstudio.fly.dev/v/';
// Only recipients whose mail is on Google: Microsoft-hosted mailboxes put every test in Junk (SCL 5), with either link and with none.
G.MX = new Map();
G.mxGoogle = async (dom: string) => { if (!G.MX.has(dom)) { const o = (await $`dig +short +time=3 +tries=2 MX ${dom}`.nothrow().text()).toLowerCase(); G.MX.set(dom, /google|googlemail/.test(o)); } return G.MX.get(dom); };
// UK/IE marketers films go to the named person (Touko 4.12. 10:04 EET, relayed by thread b0ce9189): RUNS/outreach/marketers-people-today.json {slug: {to, first}}.
// Touko 4.12. ("send them yes"): the UK/IE/Europe shops on other mail hosts (Zoho, Titan, own servers; not Microsoft), listed by slug in outreach/other-hosts-ok.json, go out too.
G.otherOk = () => { try { return JSON.parse(readFileSync(R + '/outreach/other-hosts-ok.json', 'utf8')); } catch { return {}; } };
G.usEast = () => { try { return JSON.parse(readFileSync(R + '/outreach/us-east-today.json', 'utf8')); } catch { return {}; } };
G.mkMap = () => { let m: any = {}; try { m = JSON.parse(readFileSync(R + '/outreach/marketers-people-today.json', 'utf8')); } catch {} try { for (const s of readFileSync(R + '/outreach/repair-hold.txt', 'utf8').split('\n')) delete m[s.trim()]; } catch {} return m; };   // repair-hold.txt (film line, 10:48 UTC 4.12.): films in a repair round are not released; hold.txt keeps them
// Only the text Touko approved 4.12. goes out: "What do you think?", EUR 99 once, no 79.20, no 48 hours.
G.newText = (s: string) => /What do you think\?|Mitä mieltä/.test(s || '') && !/79[.,]20|48 hours|48 tunnin/i.test(s || '');
G.ALIAS = ["[email redacted]"];
G.WARN_RE = /READ BEFORE SENDING|DO NOT SEND|SHOP IS CLOSED|shop is (currently )?closed|is closed\b|currently closed|checkout (is )?closed|(every|all)( of the| the| three| \w+)? (product|variant|pouch|item)s?[^.]{0,60}(sold out|out of stock)|shows every product[^.]{0,80}sold out|Claim risk|asks? for (one|a) listen/i;
declare var ALIAS: string[], POOL: string[], WARN_RE: RegExp, neverContacted: any, queueMail: any, sendRetries: any, sendReady: any, socialOk: any, sendSocial: any, autoRows: any, pollOpens: any, refreshAlias: any, readSl: any, doneSet: any, holdSet: any;
// ---- neverContacted (function)
G.neverContacted = async (x) => { const p = await $`mailq sent ${x} --since all`.nothrow(); return p.exitCode === 3 || (p.exitCode === 1 && /nothing matches/.test(p.stdout + p.stderr)); };

// ---- queueMail (function)
G.queueMail = async (r, dry = false) => {
  if (r.send_after && Date.parse(r.send_after) > Date.now()) return 'held until ' + r.send_after;
  try { if (!G.newText(readFileSync(r.body_file, 'utf8'))) return 'old text, not sent'; } catch { return 'no body file'; }
  const args = ['queue', '--from', r.from, '--to', r.to, '--subject', r.subject, '--body-file', r.body_file, '--campaign', 'tomorrows-studio-night', '--idempotency-key', 'ts-night-' + r.slug + ((await G.cancSet()).has(String(r.to).toLowerCase()) ? '-' + r.from : '')];
  if (!dry) args.push('--yes');
  const q = await $`mailq ${args}`.nothrow();
  if (!dry && q.exitCode === 0) await $`echo ${JSON.stringify({ slug: r.slug, to: r.to, from: r.from, at: new Date().toISOString() })} >> ${R}/outreach/sent-night.jsonl`;
  return q.exitCode + ' ' + q.stdout.trim().slice(-300);
};

// ---- sendRetries (function)
G.sendRetries = async () => {
  const sl = await readSl(); const out = []; const okS = [];
  for (const r of sl.filter(r => r.source === 'bounce_retry' && r.channel === 'email' && !r.sent && r.ready === true && !r.hard_blocker)) {
    const body = r.body_file || `${R}/outreach/tonight/${r.slug}.txt`;
    try { if (!G.newText(readFileSync(body, 'utf8'))) { out.push(`${r.slug}: retry has old text, left`); continue; } } catch { continue; }
    const q = await $`mailq queue --from ${r.from} --to ${r.to} --subject ${r.subject} --body-file ${body} --campaign tomorrows-studio-night --idempotency-key ${'ts-night-' + r.slug + '-retry'} --yes`.nothrow();
    out.push(`retry ${r.slug} -> ${r.to}: exit ${q.exitCode} ${q.stdout.trim().split('\n').pop().slice(0, 120)}`);
    if (q.exitCode === 0) { okS.push(r.slug); await $`echo ${JSON.stringify({ slug: r.slug + '#retry', to: r.to, from: r.from, touch: 'bounce_retry', at: new Date().toISOString() })} >> ${R}/outreach/sent-night.jsonl`; }
  }
  if (okS.length) { const s2 = await readSl(); for (const r of s2) if (r.source === 'bounce_retry' && okS.includes(r.slug) && !r.sent) r.sent = new Date().toISOString(); await write(`${R}/outreach/sendlist.json`, JSON.stringify(s2, null, 1)); }
  return out;
};

// ---- sendResend (function)
// Touko 4.12. 13:35 EET "yes sound good": the shops mailed in the night that never opened (that mail had the tomorrowsstudio.com link: Google spam in our tests)
// get the approved text once more with the working link, in their own morning. Rows: outreach/resend-link.json (pipeline/resend-link-build.py), body with {NAME}.
// One a box a tick, under the same cap a box as every film mail. Stop: touch outreach/STOP-RESEND. Done log: sent-night.jsonl, slug#r2.
G.RESEND_RESERVE = 6;   // left a box for the mails to named people
G.resendBad = new Set<string>();
G.sendResend = async (dry = false) => {
  if (existsSync(R + '/outreach/STOP-RESEND')) return [];
  let rows: any[] = []; try { rows = JSON.parse(readFileSync(R + '/outreach/resend-link.json', 'utf8')); } catch { return []; }
  const jl = (f: string) => { try { return readFileSync(f, 'utf8').split('\n').map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };
  const sent = jl(R + '/outreach/sent-night.jsonl'); const done = new Set(sent.map((s: any) => s.slug));
  const todo = rows.filter(r => Date.parse(r.send_after) <= Date.now() && !done.has(r.slug + '#r2') && !G.resendBad.has(r.slug)); if (!todo.length) return [];
  const mine: any = {}; for (const s of sent) if (s.from && s.at > '2026-12-04T07:45') mine[s.from] = (mine[s.from] || 0) + 1;
  const free = ALIAS.filter(a => (mine[a] || 0) < G.TS_BOX_MAX - G.RESEND_RESERVE).sort((a, b) => (mine[a] || 0) - (mine[b] || 0)); if (!free.length) return dry ? ['resend: no box under the cap, ' + todo.length + ' wait'] : [];
  const opened = new Set(jl(R + '/outreach/opens.jsonl').map((o: any) => o.slug));
  const hold = new Set<string>(); for (const f of ['hold.txt', 'repair-hold.txt']) { try { for (const s of readFileSync(R + '/outreach/' + f, 'utf8').split('\n')) if (s.trim()) hold.add(s.trim()); } catch {} }
  const DB = process.env.HOME + '/.local/share/mailq/mailq.db';
  const q1 = await $`sqlite3 -readonly ${DB} ${"select lower(from_addr) || ' ' || lower(coalesce(bounce_for,'')) from inbound where received_at > '2026-12-03T12:00'"}`.nothrow();
  const q2 = await $`sqlite3 -readonly ${DB} ${"select lower(value) from suppressions"}`.nothrow();
  const q3 = await $`sqlite3 -readonly ${DB} ${"select lower(to_addr) || ' ' || created_at from outbox where created_at > '2026-12-03T12:00' and status not in ('cancelled','failed')"}`.nothrow();
  if (q1.exitCode !== 0 || q2.exitCode !== 0 || q3.exitCode !== 0) return ['resend: mailq db not readable, nothing sent'];
  const inb = new Set<string>(); for (const l of q1.stdout.split('\n')) for (const a of l.match(/[a-z0-9._%+-]+@[a-z0-9.-]+/g) || []) { inb.add(a); inb.add('@' + a.split('@')[1]); }
  const sup = new Set(q2.stdout.split('\n').map(s => s.trim()).filter(Boolean));
  const out2: any = {}; for (const l of q3.stdout.split('\n')) { const [a, at] = l.trim().split(' '); if (!a || !at) continue; for (const k of [a, '@' + a.split('@')[1]]) (out2[k] = out2[k] || []).push(at); }
  const snap = JSON.parse(await $`curl -s -m 30 https://tomorrowsstudio.com/data/snapshot.json`.text());
  const biz: any = {}; (function walk(o: any) { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (o.slug && 'has_preview' in o) biz[o.slug] = o; else Object.values(o).forEach(walk); } })(snap.biz);
  const log: string[] = []; const bad = (r: any, why: string) => { G.resendBad.add(r.slug); log.push('resend ' + r.slug + ': ' + why + ', left'); };
  mkdirSync(R + '/outreach/resend', { recursive: true });
  for (const r of todo) {
    if (!free.length) break;
    const to = String(r.to).toLowerCase(); const dom = '@' + to.split('@')[1];
    if (opened.has(r.slug)) { G.resendBad.add(r.slug); continue; }
    if (hold.has(r.slug)) continue;
    if (inb.has(to) || inb.has(dom)) { bad(r, 'they wrote back or it bounced'); continue; }
    if (sup.has(to) || sup.has(dom)) { bad(r, 'suppressed'); continue; }
    const after = new Date(Date.parse(r.first_at || '2026-12-04T07:00:00Z') + 600000).toISOString();
    if ((out2[to] || []).concat(out2[dom] || []).some((at: string) => at > after)) { bad(r, 'mailed again since the night'); continue; }
    const b = biz[r.slug]; if (!b || !b.has_preview || b.paid) { bad(r, 'no preview or paid'); continue; }
    if ((await $`ls ${R}/biz/${r.slug}/NETWORK ${R}/biz/${r.slug}/NO-OUTREACH 2>/dev/null`.nothrow().text()).trim()) { bad(r, 'hold file'); continue; }
    if (!/ 200/.test(await $`curl -sI -m 20 https://tomorrowsstudio.com/media/${r.slug}/preview.mp4 | head -1`.nothrow().text())) { log.push('resend ' + r.slug + ': media not 200'); continue; }
    const from = free.shift()!; const name = from[0].toUpperCase() + from.split('@')[0].slice(1);
    const body = String(r.body).replace('{NAME}', name); const bf = R + '/outreach/resend/' + r.slug + '.txt';
    if (!G.newText(body) || !body.includes(G.LINK + r.slug) || /greenlight|\bAI\b|\bagents?\b|[{}]|tomorrowsstudio\.com/i.test(body) || !body.includes(name + ', Tomorrows Studio')) { bad(r, 'text check failed'); free.unshift(from); continue; }
    writeFileSync(bf, body);
    const args = ['queue', '--from', from, '--to', r.to, '--subject', r.subject, '--body-file', bf, '--campaign', 'tomorrows-studio-night', '--idempotency-key', 'ts-night-' + r.slug + '-r2']; if (!dry) args.push('--yes');
    const q = await $`mailq ${args}`.nothrow();
    log.push(`resend ${r.slug} -> ${r.to} from ${from}: ${q.exitCode} ` + q.stdout.trim().split('\n').pop()!.slice(0, 140));
    if (!dry && q.exitCode === 0) appendFileSync(R + '/outreach/sent-night.jsonl', JSON.stringify({ slug: r.slug + '#r2', to: r.to, from, touch: 'resend_link', at: new Date().toISOString() }) + '\n');
    else if (!dry) G.resendBad.add(r.slug);
  }
  return log;
};

// ---- sendReady (function)
G.sendReady = async (dry = false) => {
  const rows = await readSl();
  const snap = JSON.parse(await $`curl -s -m 30 https://tomorrowsstudio.com/data/snapshot.json`.text());
  const biz = {}; (function walk(o) { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (o.slug && 'has_preview' in o) biz[o.slug] = o; else Object.values(o).forEach(walk); } })(snap.biz);
  const done = await doneSet(); const hold = await holdSet(); const log = [];
  for (const r of rows) {
    if (done.has(r.slug) || r.sent || r.channel !== 'email' || r.hard_blocker || !r.to || !r.from || !r.body_file || r.source === 'bounce_retry' || hold.has(r.slug)) continue;
    if (!(r.ready === true || r.ready_when_page_fixed === true)) continue;
    if (G.DEAD && G.DEAD.has(r.from)) continue;
    if (r.network && r.network !== 'clear') continue;
    if (r.send_after && Date.parse(r.send_after) > Date.now()) continue;
    const b = biz[r.slug]; if (!b || !b.has_preview || b.paid) continue;
    if ((await $`ls ${R}/biz/${r.slug}/NETWORK ${R}/biz/${r.slug}/NO-OUTREACH 2>/dev/null`.nothrow().text()).trim()) { log.push(r.slug + ': hold file'); continue; }
    const head = (await $`curl -sI -m 20 https://tomorrowsstudio.com/media/${r.slug}/preview.mp4 | head -1`.nothrow().text());
    if (!/ 200/.test(head)) { log.push(r.slug + ': media not 200'); continue; }
    const dom = r.to.split('@')[1];
    const consumer = /^(gmail|googlemail|yahoo|hotmail|outlook|icloud|live|aol|me|msn|proton|protonmail)\./.test(dom);
    if (!(await neverContacted(r.to))) continue;
    if (!consumer && !(await neverContacted(dom))) { log.push(r.slug + ': domain contacted before'); continue; }
    if (consumer && r.from !== '[email redacted]' && !(/^(gmail|googlemail)\./.test(dom) && /@trytehdo\.com$/.test(r.from))) { log.push(r.slug + ': consumer address needs Gmail'); continue; }   // 10:35 UTC 4.12.: alex@ and [email redacted] reached the inbox of a gmail.com address (2 of 2)
    const body = await file(r.body_file).text();
    if (/greenlight|\bAI\b|\bagents?\b|\{LINK\}/i.test(body)) { log.push(r.slug + ': body has banned word'); continue; }
    if (!G.newText(body)) continue;
    if (!body.includes(G.LINK + r.slug)) { log.push(r.slug + ': link missing'); continue; }
    if (!consumer && !G.otherOk()[r.slug] && !(await G.mxGoogle(dom))) { log.push(r.slug + ': recipient mail not on Google, left'); continue; }
    log.push(`${r.slug} -> ${r.to} from ${r.from}: ` + (await queueMail(r, dry)).split('\n').pop());
  }
  if (!dry) { try { log.push(...await sendRetries()); } catch (e) { log.push('retries: ' + String(e).slice(0, 100)); } }
  return log;
};

// ---- socialOk (function)
G.socialOk = (q) => q.exitCode === 0 && /"(status|sent)":\s*("sent"|"connected"|true)/.test(q.stdout);

// ---- sendSocial (function)
G.sendSocial = async () => {
  const rows = await readSl(); const done = await doneSet(); const hold = await holdSet(); const log = [];
  for (const r of rows) {
    if (done.has(r.slug) || r.sent || r.ready !== true || r.hard_blocker || !['instagram', 'linkedin_connect', 'x'].includes(r.channel)) continue;
    if (r.network && r.network !== 'clear') continue;
    if (r.send_after && Date.parse(r.send_after) > Date.now()) continue;
    const film = r.film || r.slug; if (hold.has(film)) continue;
    if (existsSync(R + '/outreach/STOP-' + r.channel.toUpperCase())) continue;
    const text = (r.text || (r.body_file ? await file(r.body_file).text() : '')).trim();
    if (!text || !text.includes('https://tomorrowsstudio.com/v/' + film) || /greenlight|\bAI\b|\bagents?\b/i.test(text)) { log.push(r.slug + ': text check failed'); continue; }
    if ((await $`ls ${R}/biz/${film}/NETWORK ${R}/biz/${film}/NO-OUTREACH 2>/dev/null`.nothrow().text()).trim()) continue;
    const head = (await $`curl -sI -m 20 https://tomorrowsstudio.com/media/${film}/preview.mp4 | head -1`.nothrow().text());
    if (!/ 200/.test(head)) { log.push(r.slug + ': media not 200'); continue; }
    let q;
    if (r.channel === 'linkedin_connect') { const u = String(r.to).replace(/[/?#]+$/, '').split('/in/')[1]; if (!u || text.length > 295) { log.push(r.slug + ': bad linkedin row'); continue; } q = await $`linkedin-cli connect ${u} ${text}`.nothrow().timeout(180000); }
    else { if (!r.attach) { log.push(r.slug + ': no attach file'); continue; } q = await $`python3 /home/ubuntu/work/arctichack/hunter/social_dm.py ${r.channel === 'x' ? 'x-send' : 'ig-send'} ${String(r.to).replace(/^@/, '')} ${r.attach} ${text}`.nothrow().timeout(420000); }
    if (/proxy offline/i.test(q.stdout)) { log.push(r.slug + ': Mac proxy offline, row kept'); continue; }
    log.push(`${r.slug} ${r.channel} -> ${r.to}: exit ${q.exitCode} ${q.stdout.replace(/\s+/g, ' ').slice(0, 260)}`);
    await $`echo ${JSON.stringify({ slug: r.slug, to: r.channel + ':' + r.to, ok: socialOk(q), out: q.stdout.replace(/\s+/g, ' ').slice(0, 200), at: new Date().toISOString() })} >> ${R}/outreach/sent-night.jsonl`;
    break;
  }
  return log;
};

// ---- autoRows (function)
G.autoRows = async () => {
  const out = [];
  const nf = (await file(`${R}/outreach/new-films.jsonl`).text()).trim().split('\n').map(l => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean);
  let sl = await readSl(); const hold = await holdSet(); const add = [];
  const have = new Set(sl.map(r => r.slug));
  for (const f of nf) {
    if ((f.hold && !G.mkMap()[f.slug]) || !f.slug || have.has(f.slug) || add.some(r => r.slug === f.slug)) continue;   // marketers-people-today.json releases a marketers film (Touko 4.12.: "yes uk marketers films mailed today")
    if ((await $`ls ${R}/biz/${f.slug}/NETWORK ${R}/biz/${f.slug}/NO-OUTREACH 2>/dev/null`.nothrow().text()).trim()) continue;
    const rtxt = await $`cat ${R}/biz/${f.slug}/reachout.json 2>/dev/null`.nothrow().text(); if (!rtxt.trim()) continue;
    let ro; try { ro = JSON.parse(rtxt); } catch { continue; }
    if (ro.channel !== 'email' || !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(ro.to || '') || !ro.message || ro.message.split('{LINK}').length !== 2 || !ro.subject) { out.push(f.slug + ': not an e-mail reach-out'); continue; }
    if (ro.prior_contact && ro.prior_contact.found) { out.push(f.slug + ': prior contact, left'); continue; }
    if (!G.newText(ro.message)) { out.push(f.slug + ': old text, left'); continue; }
    if (/^(UK|GB|UNITED KINGDOM)$/.test(String(f.country || '').toUpperCase()) && !/limited|\bltd\b|\bplc\b|\bllp\b/i.test(String(ro.legal_form && ro.legal_form.form || '')) ) { out.push(f.slug + ': UK, not shown to be a limited company, left'); continue; }
    if (/not a limited company/i.test(String(ro.legal_form && ro.legal_form.form || ''))) { out.push(f.slug + ': not a limited company, left'); continue; }
    const lang = String(f.language || 'en').slice(0, 2).toLowerCase();
    if (String(ro.language || 'en').slice(0, 2).toLowerCase() !== lang) { out.push(f.slug + ': language mismatch'); continue; }
    const mk = G.mkMap()[f.slug];
    if (mk && mk.to && mk.first) { ro.to = mk.to; ro.message = String(ro.message).replace(/^Hi[^\n]*,/, () => 'Hi ' + mk.first + ','); }
    const dom = ro.to.split('@')[1].toLowerCase();
    const consumer = /^(gmail|googlemail|yahoo|hotmail|outlook|icloud|live|aol|me|msn|proton|protonmail)\./.test(dom);
    const cc0 = String(f.country || '').toUpperCase();
    // Today only the UK, Ireland and the rest of Europe go out (their daytime). US and Canada wait for Touko ("only start east coast later", 4.12.), Australia and New Zealand for their morning.
    // US East Coast (outreach/us-east-today.json: state or time zone from the dossier) opens 13:30 UTC = 08:30 Eastern ("only start east coast later"; Touko 09:07 UTC gave the postal address for US mails). The rest of the US, Canada, Australia and New Zealand wait.
    const reg0 = String((G.mkMap()[f.slug] || {}).region || ''); const usEast = /^(US|USA|UNITED STATES)$/.test(cc0) && ((Date.now() >= Date.parse('2026-12-04T13:30:00Z') && !!G.usEast()[f.slug]) || (/Central/.test(reg0) && Date.now() >= Date.parse('2026-12-04T14:30:00Z')) || (/West/.test(reg0) && Date.now() >= Date.parse('2026-12-04T16:30:00Z')));   // named people in US Central 14:30 and West 16:30 UTC, their morning
    if (!usEast && (/^(US|USA|CA|CANADA|UNITED STATES|AU|AUSTRALIA|NZ|NEW ZEALAND)$/.test(cc0) || !cc0)) { out.push(f.slug + ': ' + (cc0 || 'no country') + ' waits, left'); continue; }
    if (!consumer && !G.otherOk()[f.slug] && !(await G.mxGoogle(dom))) { out.push(f.slug + ': recipient mail not on Google, left'); continue; }
    const used = {}; for (const r of sl.concat(add)) if (r.from) used[r.from] = (used[r.from] || 0) + 1;
    let from;
    if (consumer) { const today = sl.concat(add).filter(r => r.from === '[email redacted]' && (r.added_at || '') > '2026-12-04').length; if (today < 22) from = '[email redacted]'; else if (/^(gmail|googlemail)\./.test(dom)) from = ALIAS.filter(a => /@trytehdo\.com$/.test(a)).sort((a, b) => (used[a] || 0) - (used[b] || 0))[0]; if (!from) { out.push(f.slug + ': Gmail budget used, left'); continue; } }
    else from = ALIAS.slice().sort((a, b) => (used[a] || 0) - (used[b] || 0))[0];
    if (!from) { out.push(f.slug + ': no sending box free, left'); continue; }
    const name = from === '[email redacted]' ? 'Touko' : from[0].toUpperCase() + from.split('@')[0].slice(1);
    let body = ro.message.trim().replace('{LINK}', G.LINK + f.slug);
    if (!/Touko, Tomorrows Studio\s*$/.test(body)) { out.push(f.slug + ': signature not found, left'); continue; }
    body = body.replace(/\n*Touko, Tomorrows Studio\s*$/, () => (lang === 'en' ? "\n\nIf you'd rather not hear from us, just reply and say so." : '') + `\n\n${name}, Tomorrows Studio\n` + (/^(US|USA|UNITED STATES|CA|CANADA)$/.test(cc0) ? '3075 Clay St, San Francisco, CA 94115\n' : ''));
    if (/greenlight|\bAI\b|\bagents?\b|\{LINK\}|automat|generated|pipeline/i.test(body)) { out.push(f.slug + ': banned word'); continue; }
    const notes = Array.isArray(ro.notes_internal) ? ro.notes_internal.join(' | ') : String(ro.notes_internal || '');
    const m = WARN_RE.exec(notes);
    const blocker = hold.has(f.slug) ? 'hold.txt' : m ? 'writer warning: ' + notes.slice(Math.max(0, m.index - 20), m.index + 140).replace(/\s+/g, ' ') : null;
    const cc = String(f.country || '').toUpperCase();
    const now = /^(US|USA|CA|CANADA|AU|AUSTRALIA|NZ|NEW ZEALAND|UNITED STATES)$/.test(cc);
    const send_after = now ? undefined : /^(UK|GB|IE|UNITED KINGDOM|IRELAND)$/.test(cc) ? '2026-12-04T07:30:00Z' : '2026-12-04T05:30:00Z';
    const bf = `${R}/outreach/tonight/${f.slug}.txt`; await write(bf, body);
    add.push({ slug: f.slug, name: f.name, tier: 'night', score: f.score, channel: 'email', to: ro.to, from, sender_name: name, subject: ro.subject, body_file: bf, language: lang, country: f.country, person: ro.chosen && ro.chosen.person || '', network: 'clear', page: 'ok', hard_blocker: blocker, warn_checked: true, source: 'auto_reachout', optout_line: true, ready: true, why_not: '', send_after, added_at: new Date().toISOString() });
    out.push(f.slug + ' -> ' + ro.to + ' from ' + from + (send_after ? ' held ' + send_after : '') + (blocker ? ' BLOCKED ' + blocker.slice(0, 60) : ''));
    if (blocker && blocker !== 'hold.txt') await $`printf '%s\n' ${f.slug + '\t' + blocker} >> ${R}/outreach/hold-reasons.tsv`;
  }
  sl = await readSl(); let ch = 0;
  for (const r of add) if (!sl.some(x => x.slug === r.slug)) { sl.push(r); ch++; }
  for (const r of sl) if (hold.has(r.slug) && !r.sent && !r.hard_blocker) { r.hard_blocker = 'hold.txt'; ch++; }
  if (ch) await write(`${R}/outreach/sendlist.json`, JSON.stringify(sl, null, 1));
  return out;
};

// ---- pollOpens (function)
G.pollOpens = async () => {
  const o = await $`hsec exec --only FLY_API_TOKEN -- fly ssh console -a greenlight-arctic -C ${"sh -c 'echo " + btoa(OJ) + " | base64 -d > /tmp/offers2.js && bun /tmp/offers2.js'"} 2>&1`.nothrow().timeout(60000).text();
  const lines = o.split('\n').map(l => l.trim().split(/\s+/));
  const paid = lines.filter(a => a[0] === 'PAID').map(a => a.slice(1).join(' '));
  const rows = lines.filter(a => /^[a-z0-9-]+$/.test(a[0]) && a[1] && /^20\d\d-/.test(a[1]));
  const f = R + '/outreach/opens.jsonl';
  const have = new Set((await $`cat ${f} 2>/dev/null`.nothrow().text()).split('\n').filter(Boolean).map(l => JSON.parse(l).slug));
  const sent = (await $`cat ${R}/outreach/sent-night.jsonl`.text()).split('\n').filter(Boolean).map(l => { try { return JSON.parse(l) } catch { return null } }).filter(s => s && s.ok !== false && s.at);
  const fresh = [];
  for (const a of rows) {
    if (have.has(a[0])) continue;
    const opened = new Date(Date.parse(a[1]) - 48 * 3600e3).toISOString();
    const mine = sent.filter(x => String(x.slug).replace(/[#].*|-li$/, '') === a[0]);
    const s = mine.filter(x => x.at <= opened).pop(); if (!s) continue;
    const row = { slug: a[0], opened_at: opened, sent_at: s.at, to: s.to, min_after_send: Math.round((Date.parse(opened) - Date.parse(s.at)) / 6000) / 10, expires_at: a[1] };
    if (mine.some(x => String(x.to).startsWith('instagram:') && Math.abs(Date.parse(x.at) - Date.parse(opened)) < 20000)) row.auto = 'instagram link preview at send';
    fresh.push(row); await $`printf '%s\n' ${JSON.stringify(row)} >> ${f}`;
  }
  return { started: rows.length, paid, fresh: fresh.filter(x => !x.auto), raw: rows.length ? '' : o.slice(0, 300) };
};

// ---- refreshAlias (function)
G.refreshAlias = async () => {
  const b = JSON.parse(await $`mailq boxes --json 2>/dev/null`.nothrow().text());
  const mine: any = {}; for (const l of (await $`cat ${R}/outreach/sent-night.jsonl 2>/dev/null`.nothrow().text()).split('\n')) { try { const j = JSON.parse(l); if (j.from && j.at > '2026-12-04T07:45') mine[j.from] = (mine[j.from] || 0) + 1; } catch {} }
  const ok = POOL.filter(a => { const x = b.find(y => y.address === a); return x && x.status === 'active' && x.can_send && (mine[a] || 0) < G.TS_BOX_MAX && (x.headroom_today > 3 || /@(trytehdo|heliosonehq)\.com$/.test(a)); });   // these mails are cap-exempt one-offs in mailq; the Microsoft-hosted boxes go by our own cap, the Google-hosted ones also by mailq's headroom (a Google lock there would lose replies)
  let dead: string[] = []; try { const h = JSON.parse(await $`mailq health --json 2>/dev/null`.nothrow().timeout(120000).text()); dead = (h.boxes || []).filter((x: any) => JSON.stringify(x.flags || []).includes('AUTH_FAILED') || x.auth_error).map((x: any) => x.address); } catch {}
  G.DEAD = new Set(dead);
  globalThis.ALIAS = ok.filter(a => !G.DEAD.has(a));
  const head = POOL.reduce((s, a) => { const x = b.find(y => y.address === a); return s + (x ? Math.max(0, x.headroom_today - (x.planned_rest_of_today || 0)) : 0); }, 0);
  return { boxes: ALIAS.length, locked_boxes: POOL.filter(a => G.DEAD.has(a)).length, headroom: head };
};

// ---- readSl (function)
G.readSl = async () => { const sl = JSON.parse(await file(R + '/outreach/sendlist.json').text()); return Array.isArray(sl) ? sl : (sl.rows || Object.values(sl)); };

// ---- doneSet (function)
// The 156 old-text mails cancelled 07:07 UTC 4.12. were logged in sent-night.jsonl but never left: they are not done, and go again (new idempotency key) once their text is the new one.
G.cancSet = async () => { const m = new Map<string, string>(); for (const f of ['cancelled-oldtext.jsonl', 'cancelled-0802.jsonl']) for (const l of (await $`cat ${R + '/outreach/' + f} 2>/dev/null`.nothrow().text()).split('\n').filter(Boolean)) { try { const j = JSON.parse(l); const k = String(j.to).toLowerCase(); if (!m.has(k) || m.get(k)! < j.cancelled_at) m.set(k, j.cancelled_at); } catch {} } return m; };
G.doneSet = async () => { const c = await G.cancSet(); return new Set((await $`cat ${R}/outreach/sent-night.jsonl 2>/dev/null`.nothrow().text()).split('\n').filter(Boolean).map(l => { try { const j = JSON.parse(l); const ca = c.get(String(j.to).toLowerCase()); return ca && (j.at || '') < ca ? '' : j.slug } catch { return '' } })); };

// ---- holdSet (function)
G.holdSet = async () => { const mk = G.mkMap(); return new Set((await $`cat ${R}/outreach/hold.txt 2>/dev/null`.nothrow().text()).split('\n').map(s => s.trim()).filter(s => s && !mk[s])); };   // a slug in marketers-people-today.json is released


const END = Date.parse(process.env.SENDER_END || '2026-12-04T22:45:00Z');   // the second mail to Australia and New Zealand starts 21:00 UTC
const stop = () => existsSync(R + '/outreach/STOP-SENDER') || Date.now() > END;
const loop = async (name: string, everyMs: number, fn: () => Promise<any>) => { while (!stop()) { try { await fn(); } catch (e) { log(name, 'ERROR', String(e).slice(0, 300)); } await sleep(everyMs); } log(name, 'stopped'); };
let n = 0; const paidSeen = new Set<string>(['kaffaroastery', 'kakkugalleria']);
if (process.env.SENDER_TEST) { console.log(JSON.stringify({ alias: await refreshAlias(), rows: (await readSl()).length, done: (await doneSet()).size, hold: [...(await holdSet())], q: sq("a'b"), echo: (await $`printf '%s\n' ${'x y'} ${['1', '2']}`.text()), dry: (await sendReady(true)).slice(0, 8), resend: (await G.sendResend(true)).slice(0, 14), opens: await pollOpens() }, null, 1)); process.exit(0); }
log('sender start pid', process.pid, 'end', new Date(END).toISOString());
G.ALIAS = []; log('alias', await refreshAlias());
await Promise.all([
  loop('alias', 420000, async () => { log('alias', await refreshAlias()); }),
  loop('rows', 60000, async () => { if (existsSync(R + '/outreach/STOP-SEND')) return; const o = await autoRows(); const add = o.filter((l: string) => / -> /.test(l)); if (add.length) log('rows', add); }),
  loop('mail', 150000, async () => { if (existsSync(R + '/outreach/STOP-SEND')) return; n++; const l = await sendReady(false); const s = l.filter((x: string) => / -> | retry /.test(x)); if (s.length) log('mail', s); const rs = await G.sendResend(false); if (rs.length) log('resend', rs); if (n % 2 === 0) { const so = await sendSocial(); if (so.length) log('social', so); } }),
  loop('opens', 240000, async () => { const p = await pollOpens(); if (p.fresh.length) log('opens', p.fresh.map((x: any) => x.slug + ' +' + x.min_after_send + 'min')); for (const x of p.paid) { const s = x.split(' ')[0]; if (!paidSeen.has(s)) { paidSeen.add(s); log('PAID', x); appendFileSync(R + '/outreach/PAID.log', new Date().toISOString() + ' ' + x + '\n'); } } if (p.raw) log('opens raw', p.raw); }),
]);
