#!/usr/bin/env bun
// Outreach facts into PostHog (project "Tomorrows Studio"), so one funnel runs from "film made" and "message sent" to
// "page opened", "film watched", "buy clicked" and "paid". The pages report what a visitor does (frontend/src/analytics.ts,
// web/public/ph.js, web/server.ts); this reports what we did and what came back by mail. It sends nothing to anyone but PostHog.
//   bun pipeline/ph-sync.ts            once
//   bun pipeline/ph-sync.ts --loop 300 every 300 s (unit arctic-ph-sync.service)
//   bun pipeline/ph-sync.ts --dry      print the counts, send nothing
// Events (distinct id biz:SLUG, group business = SLUG, no person profile):
//   film_passed {score, list}                                    RUNS/pipeline/night/state.json
//   outreach_sent {channel, to, to_kind, from, local_hour, ...}  RUNS/outreach/sent-night.jsonl + sendlist.json
//   outreach_open_recorded {min_after_send}                      RUNS/outreach/opens.jsonl (the sender's own count of first opens)
//   outreach_reply / outreach_bounced {category, intent, ...}    mailq replies tomorrows-studio-night
// Group "business" properties: name, domain, country, list, segment, film_score, ads_active, to_kind, channels, sent, opens,
//   replied, person_tier / person_title / person_kind (RUNS/outreach/marketers/people.jsonl when it exists).
// What was already sent is remembered in RUNS/outreach/ph-sync-state.json, so a run sends only what is new.
import { existsSync, readFileSync, writeFileSync, renameSync } from 'fs';
const R = process.env.GL_RUNS || '/bulk3/runs/arctichack';
const KEY = 'phc_tMZxbzFSutxhDUPzCyynfqGLo29edsG66KKhnMEqquZ7', HOST = 'https://eu.i.posthog.com';
const STATE = R + '/outreach/ph-sync-state.json';
const argv = process.argv.slice(2); const dry = argv.includes('--dry'); const loopS = argv.includes('--loop') ? Number(argv[argv.indexOf('--loop') + 1] || 300) : 0;
const txt = (p: string) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
const json = (p: string, d: any = null) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const lines = (p: string) => txt(p).split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) as any[];
const ROLE = /^(info|hello|hi|hey|contact|contactus|sales|support|admin|office|shop|store|orders?|enquir(y|ies)|inquir(y|ies)|team|help|cs|care|customer(service|care)?|service|mail|email|studio|general|press|marketing|wholesale|accounts?|billing|web|online|hola|bonjour|ask|connect|talk|reception|bookings?)[0-9._-]*$/i;
const FREE = /@(gmail|googlemail|yahoo|hotmail|outlook|icloud|me|live|aol|proton|protonmail|msn|bigpond|btinternet|shaw|telus|rogers|xtra)\./i;
const kindOf = (to: string) => !to.includes('@') || /^(instagram|x|linkedin\w*|whatsapp):/.test(to) ? 'social' : ROLE.test(to.split('@')[0]) ? 'role' : 'named';
const channelOf = (to: string) => { const m = /^(instagram|x|linkedin_connect|linkedin_message|linkedin|whatsapp):/.exec(to); return m ? m[1] : 'email'; };
const localHour = (iso: string, tz?: string) => { try { return Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: tz || 'UTC' }).format(new Date(iso))); } catch { return null; } };
const TZ: Record<string, string> = { US: 'America/New_York', CA: 'America/Toronto', GB: 'Europe/London', UK: 'Europe/London', IE: 'Europe/Dublin', AU: 'Australia/Sydney', NZ: 'Pacific/Auckland', FI: 'Europe/Helsinki', Finland: 'Europe/Helsinki', Suomi: 'Europe/Helsinki' };

async function post(batch: any[]) {
  for (let i = 0; i < batch.length; i += 200) {
    const r = await fetch(HOST + '/batch/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: KEY, batch: batch.slice(i, i + 200) }), signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error('PostHog batch ' + r.status + ' ' + (await r.text()).slice(0, 200));
  }
}

async function once() {
  const state: { done: Record<string, 1>; groups: Record<string, string> } = json(STATE, null) || { done: {}, groups: {} };
  const night = json(R + '/pipeline/night/state.json', { films: {} });
  const films: Record<string, any> = night.films || {};
  const base = (slug: string) => { const s = String(slug || '').replace(/#.*$/, ''); return films[s] ? s : films[s.replace(/-net$/, '')] ? s.replace(/-net$/, '') : s; };
  const sendlist: any[] = json(R + '/outreach/sendlist.json', []) || [];
  const row = new Map<string, any>(); for (const r of sendlist) if (r && r.slug && !row.has(r.slug + '|' + r.to)) row.set(r.slug + '|' + r.to, r);
  const sent = lines(R + '/outreach/sent-night.jsonl').filter(s => s.slug && s.to && s.at && s.ok !== false);
  const opens = lines(R + '/outreach/opens.jsonl');
  const people = new Map<string, any>(lines(R + '/outreach/marketers/people.jsonl').map(p => [p.slug, p]));
  const out: any[] = []; const keys: string[] = [];
  const ev = (key: string, event: string, slug: string, timestamp: string, properties: Record<string, unknown>) => {
    if (state.done[key]) return; keys.push(key);
    out.push({ event, distinct_id: 'biz:' + slug, timestamp, properties: { slug, site: 'outreach', $lib: 'outreach-sync', $groups: { business: slug }, $process_person_profile: false, ...properties } });
  };
  const dossier = (slug: string) => json(R + '/biz/' + slug + '/dossier.json', {}) || {};
  const bySlug = new Map<string, any[]>(); for (const s of sent) { const b = base(s.slug); if (!bySlug.has(b)) bySlug.set(b, []); bySlug.get(b)!.push(s); }
  const byAddr = new Map<string, string>(); for (const s of sent) if (String(s.to).includes('@')) { byAddr.set(String(s.to).toLowerCase(), base(s.slug)); byAddr.set('@' + String(s.to).toLowerCase().split('@')[1], base(s.slug)); }

  // what came back by mail
  let replies: any[] = [];
  try { const p = Bun.spawnSync(['mailq', 'replies', 'tomorrows-studio-night', '--all', '--json'], { stdout: 'pipe', stderr: 'ignore' }); replies = JSON.parse(p.stdout.toString()).replies || []; } catch { replies = []; }
  const replied = new Map<string, string>();
  for (const r of replies) {
    const hay = [r.lead, r.from, r.to, r.snippet, r.subject, typeof r.body === 'string' ? r.body.slice(0, 4000) : ''].map(x => String(x || '').toLowerCase()).join(' ');
    let slug = ''; for (const a of hay.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []) { if (byAddr.has(a)) { slug = byAddr.get(a)!; break; } }
    if (!slug) { const d = '@' + String(r.from || '').toLowerCase().split('@')[1]; if (!FREE.test(d) && byAddr.has(d)) slug = byAddr.get(d)!; }
    if (!slug) continue;
    const cat = String(r.category || 'reply');
    if (cat !== 'bounce' && cat !== 'auto') replied.set(slug, cat === 'reply' && replied.get(slug) !== 'optout' ? 'reply' : replied.get(slug) || cat);
    ev('reply|' + r.id, cat === 'bounce' ? 'outreach_bounced' : 'outreach_reply', slug, r.received_at, { category: cat, intent: r.intent || undefined, box: r.box, from: r.from, subject: String(r.subject || '').slice(0, 160), snippet: String(r.snippet || '').slice(0, 300), answered: !!r.answered_at, mailq_id: r.id });
  }

  for (const [slug, f] of Object.entries(films)) {
    if (f.state !== 'passed') continue;
    const d = dossier(slug); const ss = (bySlug.get(slug) || []).sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const country = d.contact?.country || d.country || null; const tz = d.contact?.timezone || TZ[country] || undefined;
    const when = f.passed_at || f.ended_at || f.done_at || f.finished_at;
    if (when) ev('film|' + slug, 'film_passed', slug, new Date(when).toISOString(), { list: f.list, score: f.score ?? f.gate?.score, country });
    for (const s of ss) {
      const r = row.get(s.slug + '|' + String(s.to).replace(/^\w+:/, '')) || row.get(s.slug + '|' + s.to) || sendlist.find(x => x.slug === s.slug.replace(/#.*$/, '')) || {};
      const to = String(s.to); const channel = channelOf(to);
      ev('sent|' + s.slug + '|' + to + '|' + s.at, 'outreach_sent', slug, s.at, {
        channel, to, to_kind: kindOf(to), to_free_mail: FREE.test(to), from: s.from || undefined, from_domain: s.from ? String(s.from).split('@')[1] : undefined, touch: s.touch || (s.slug.includes('#') ? s.slug.split('#')[1] : 'first'),
        country, list: f.list, local_hour: localHour(s.at, r.tz || tz), weekday: new Date(s.at).getUTCDay(), subject: r.subject, person: r.person, tier: r.tier, language: r.language, source: typeof r.source === 'string' ? r.source.slice(0, 40) : undefined, film_score: r.score,
      });
    }
    const myOpens = opens.filter(o => base(o.slug) === slug);
    for (const o of myOpens) ev('open|' + slug + '|' + o.opened_at, 'outreach_open_recorded', slug, o.opened_at, { to: o.to, min_after_send: o.min_after_send, sent_at: o.sent_at });
    const p = people.get(slug); const first = ss[0];
    const props: Record<string, unknown> = {
      name: d.name || slug, domain: String(d.url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, ''), country, list: f.list, segment: d.segment, film_score: f.score ?? f.gate?.score,
      ads_active: d.ads?.active ?? null, ads_video: d.ads?.video ?? null, owner_named: !!(d.owner?.name || d.contact?.owner_name), has_email: !!d.contact?.email,
      sent: ss.length > 0, sends: ss.length, first_sent_at: first?.at, channels: [...new Set(ss.map(s => channelOf(String(s.to))))].join(','), to: first ? String(first.to) : undefined, to_kind: first ? kindOf(String(first.to)) : undefined,
      from_box: first?.from, sent_local_hour: first ? localHour(first.at, tz) : undefined, opens_recorded: myOpens.length, first_open_at: myOpens[0]?.opened_at, replied: replied.get(slug) || undefined,
      ...(p ? { person_tier: p.tier, person_kind: p.person?.kind, person_title: p.person?.title, person_name: p.person?.name, person_email_status: p.email?.status, person_differs: !!(p.email?.address && first && String(first.to).toLowerCase() !== String(p.email.address).toLowerCase()) } : {}),
    };
    const sig = JSON.stringify(props);
    if (state.groups[slug] !== sig) { out.push({ event: '$groupidentify', distinct_id: 'biz:' + slug, properties: { $group_type: 'business', $group_key: slug, $group_set: props, $lib: 'outreach-sync', $process_person_profile: false } }); keys.push('g|' + slug + '|' + sig); }
  }
  const count: Record<string, number> = {}; for (const e of out) count[e.event] = (count[e.event] || 0) + 1;
  if (dry || !out.length) return count;
  await post(out);
  for (const k of keys) { if (k.startsWith('g|')) { const [, slug, ...rest] = k.split('|'); state.groups[slug] = rest.join('|'); } else state.done[k] = 1; }
  writeFileSync(STATE + '.tmp', JSON.stringify(state)); renameSync(STATE + '.tmp', STATE);
  return count;
}

do {
  try { const c = await once(); console.log(new Date().toISOString().slice(11, 19), dry ? 'dry' : 'sent', JSON.stringify(c)); } catch (e) { console.log(new Date().toISOString().slice(11, 19), 'error', String(e).slice(0, 300)); }
  // who each film was mailed to, for the checkout prefill (pipeline/buyers-sync.ts); its own process, so a failure there never stops this loop
  if (loopS && !dry) { try { const p = Bun.spawnSync(['bun', '/home/ubuntu/work/arctichack/pipeline/buyers-sync.ts'], { cwd: '/home/ubuntu/work/arctichack', timeout: 120000 }); console.log(new Date().toISOString().slice(11, 19), 'buyers', (p.stdout.toString() + p.stderr.toString()).trim().slice(0, 200)); } catch (e) { console.log(new Date().toISOString().slice(11, 19), 'buyers error', String(e).slice(0, 200)); } }
  if (loopS) await Bun.sleep(loopS * 1000);
} while (loopS);
