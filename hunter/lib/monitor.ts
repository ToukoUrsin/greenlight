// Keenable topic monitors: fire when a matching small business launches something new (the trigger to make an ad before they ask).
//   bun hunter/cli.ts monitor create [--webhook https://...]   create (idempotent) the launch monitors
//   bun hunter/cli.ts monitor list | trigger | poll [--dossier]  poll results -> RUNS/hunter/triggers.jsonl (+ build dossiers)
//   bun hunter/cli.ts monitor serve [--port 8787]              webhook receiver (Standard Webhooks signature check)
import { kreq, kget } from './keenable.ts';
import { RUNS, ensure, host, now } from './util.ts';
import { existsSync, readFileSync, writeFileSync, appendFileSync, chmodSync } from 'fs';
import { createHmac, timingSafeEqual } from 'crypto';

const STATE = RUNS + '/hunter/monitors.json';
const TRIG = RUNS + '/hunter/triggers.jsonl';
export const TOPICS = [
  { key: 'helsinki-launches', query: 'a small independent business in Helsinki, Espoo or Vantaa launches a new product, collection, menu, shop or opens a new place (bakery, coffee roastery, ceramics, chocolate, brewery, skincare, design, florist)', include_domains: null as any },
  { key: 'finland-smb-launches', query: 'Finnish small founder-run consumer brand announces a new product launch or new collection', include_domains: null as any },
];
const outputSchema = { type: 'object', properties: { business_name: { type: 'string' }, website: { type: 'string', description: 'the business own website if named' }, city: { type: 'string' }, what_is_new: { type: 'string' }, segment: { type: 'string', description: 'bakery|coffee-roastery|ceramics|chocolate|craft-brewery|skincare|design|florist|restaurant|fashion|other' } } };

// narrow monitors (per the Keenable docs: a narrow topic with named sources gives precise results): the businesses we already hold dossiers for, and the four sponsors
function trackedTopics() {
  const B = RUNS + '/biz'; const smb: string[] = []; const tech: string[] = [];
  try { for (const s of require('fs').readdirSync(B)) { if (s.startsWith('_')) continue; const f = B + '/' + s + '/dossier.json'; if (!existsSync(f)) continue; try { const d = JSON.parse(readFileSync(f, 'utf8')); if (d.slug !== s || !d.keenable?.calls) continue; const h = host(d.url); if (h) (d.kind === 'tech' ? tech : smb).push(h); } catch {} } } catch {}
  return [
    { key: 'tracked-smb-launches', query: 'new product, new collection, seasonal menu, new shop or opening announced by this small business', include_domains: [...new Set(smb)].sort().slice(0, 100), every: '10m' },
    { key: 'sponsor-launches', query: 'new product launch, feature release, pricing change or announcement', include_domains: [...new Set(tech)].sort(), every: '10m' },
  ];
}
// a page-monitor change is written into the business's dossier (append-only: new evidence id + signals.monitor_changes[]); it is not promoted to signals.trigger automatically
export function applyChange(rec: any, x: any) {
  const f = RUNS + '/biz/' + rec.slug + '/dossier.json'; if (!rec.slug || !existsSync(f)) return false;
  const d = JSON.parse(readFileSync(f, 'utf8')); d.signals ||= {}; const list = d.signals.monitor_changes ||= [];
  if (list.some((c: any) => c.result_id === rec.result_id)) return false;
  const max = Math.max(0, ...(d.evidence || []).map((e: any) => Number(String(e.id).replace(/\D/g, '')) || 0)); const id = 'e' + (max + 1);
  (d.evidence ||= []).push({ id, claim: 'Keenable page monitor saw a change on their homepage: ' + (rec.summary || '').slice(0, 300), ...(x?.diff?.added?.length ? { quote: x.diff.added.join(' | ').slice(0, 400) } : {}), source_url: rec.url, source: host(rec.url), fetched_at: x?.fetched_at || now(), via: 'keenable-monitor' });
  list.push({ result_id: rec.result_id, at: x?.fetched_at || now(), summary: rec.summary, items: x?.items || [], added: x?.diff?.added || [], removed: x?.diff?.removed || [], evidence_id: id, note: (x?.diff?.removed?.length || 0) >= 2 && (x?.diff?.added?.length || 0) >= 2 ? 'items both added and removed: may be a rotating product list, check before using as a launch' : undefined });
  const t = f + '.tmp'; writeFileSync(t, JSON.stringify(d, null, 2)); require('fs').renameSync(t, f); return true;
}
function clean(o: any) { if (!o || typeof o !== 'object') return o; for (const k of Object.keys(o)) if (o[k] === 'null' || o[k] === '' || o[k] === 'none') delete o[k]; return o; }
function state(): any { return existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : { monitors: {} }; }
function save(s: any) { ensure(RUNS + '/hunter'); writeFileSync(STATE, JSON.stringify(s, null, 2)); }

export async function main(a: string[]) {
  const flag = (k: string) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
  const cmd = a[0]; const s = state();
  if (cmd === 'create') {
    const webhook = flag('webhook');
    for (const t of [...TOPICS, ...trackedTopics()]) {
      if (s.monitors[t.key]?.id) { console.log('exists', t.key, s.monitors[t.key].id); continue; }
      const body: any = { name: 'greenlight-' + t.key, search: { query: t.query, max_results: 25, ...(t.include_domains ? { include_domains: t.include_domains } : {}) }, schedule: { type: 'interval', value: (t as any).every || '30m' }, output_schema: outputSchema, metadata: { app: 'greenlight', topic: t.key } };
      if (webhook) body.webhook = { url: webhook, events: ['monitor.result.found', 'monitor.run.completed'] };
      const m = await kreq('POST', '/v1/monitors', body, { 'Idempotency-Key': 'greenlight-' + t.key + '-v1' });
      s.monitors[t.key] = { id: m.id, created_at: now(), query: t.query, include_domains: t.include_domains || undefined, webhook: webhook || null };
      if (m.webhook?.secret) { ensure(RUNS + '/env'); const f = RUNS + '/env/keenable_webhook_secret_' + t.key; writeFileSync(f, m.webhook.secret); chmodSync(f, 0o600); }
      console.log('created', t.key, m.id, m.status);
    }
    save(s);
  } else if (cmd === 'pages') {
    // one page monitor per business we hold a dossier for: fires when their own homepage announces something new (Keenable page monitor, watch_for)
    const every = flag('every') || '1h'; const only = flag('slugs')?.split(',');
    const B = RUNS + '/biz'; const fs = require('fs'); let made = 0;
    for (const sl of fs.readdirSync(B)) {
      if (sl.startsWith('_') || (only && !only.includes(sl))) continue; const f = B + '/' + sl + '/dossier.json'; if (!existsSync(f)) continue;
      let d: any; try { d = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; } if (d.slug !== sl || !d.keenable?.calls) continue;
      const key = 'page:' + sl; const watch_for = d.kind === 'tech' ? 'a new product, feature, model, pricing or launch announcement' : 'a new product, collection, seasonal item, menu, event or opening';
      if (s.monitors[key]?.id) { if (!s.monitors[key].watch_for) { await kreq('PATCH', '/v1/monitors/' + s.monitors[key].id, { page: { url: s.monitors[key].url, watch_for } }).catch(e => console.error(String(e).slice(0, 200))); s.monitors[key].watch_for = watch_for; } continue; }
      await Bun.sleep(2500);
      for (let k = 0; k < 4; k++) {
        try { const m = await kreq('POST', '/v1/monitors', { name: 'greenlight-page-' + sl, type: 'page', page: { url: d.url, watch_for }, schedule: { type: 'interval', value: every }, metadata: { app: 'greenlight', topic: key, slug: sl } }, { 'Idempotency-Key': 'greenlight-page-' + sl + '-v2' });
          s.monitors[key] = { id: m.id, type: 'page', slug: sl, url: d.url, watch_for, created_at: now(), webhook: null }; made++; save(s); break; }
        catch (e) { const t = String(e); if (/429/.test(t) && k < 3) { await Bun.sleep(15000 * (k + 1)); continue; } console.error(sl, t.slice(0, 200)); break; }
      }
    }
    save(s); console.log(JSON.stringify({ page_monitors: Object.keys(s.monitors).filter(k => k.startsWith('page:')).length, created_now: made }));
  } else if (cmd === 'list') {
    console.log(JSON.stringify(await kget('/v1/monitors?limit=50'), null, 1).slice(0, 6000));
  } else if (cmd === 'trigger') {
    for (const [k, m] of Object.entries<any>(s.monitors)) console.log(k, JSON.stringify(await kreq('POST', '/v1/monitors/' + m.id + '/trigger', {})).slice(0, 300));
  } else if (cmd === 'poll') {
    const seen = new Set<string>(existsSync(TRIG) ? readFileSync(TRIG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).result_id) : []);
    const fresh: any[] = [];
    for (const [k, m] of Object.entries<any>(s.monitors)) {
      if (m.type === 'page') {
        const r = await kget('/v1/monitors/' + m.id + '/versions?limit=10').catch(e => ({ error: String(e) }));
        for (const x of (r as any).data || []) {
          const rid = 'version:' + x.id; if (seen.has(rid) || x.notified === false || (!x.diff && !x.summary && !x.change)) continue; seen.add(rid);
          const rec = { result_id: rid, monitor: k, slug: m.slug, url: m.url, title: 'Change on ' + m.url, summary: x.summary || x.diff?.summary || x.change?.summary || (typeof x.diff === 'string' ? x.diff.slice(0, 400) : JSON.stringify(x.diff || x.change || {}).slice(0, 400)), published_at: x.created_at || x.acquired_at, structured: { website: m.url, slug: m.slug }, via: 'keenable-monitor', type: 'page', at: now() };
          appendFileSync(TRIG, JSON.stringify(rec) + '\n'); fresh.push(rec); try { applyChange(rec, x); } catch (e) { console.error('apply', String(e).slice(0, 200)); }
        }
        continue;
      }
      const r = await kget('/v1/monitors/' + m.id + '/results?limit=50').catch(e => ({ error: String(e) }));
      for (const x of (r as any).results || (r as any).data || []) {
        if (seen.has(x.id)) continue; seen.add(x.id);
        const rec = { result_id: x.id, monitor: k, url: x.url, title: x.title, summary: x.summary, published_at: x.published_at, matched_at: x.matched_at, structured: clean(x.output?.structured || x.structured || x.output || null), via: 'keenable-monitor', at: now() };
        appendFileSync(TRIG, JSON.stringify(rec) + '\n'); fresh.push(rec);
      }
      if ((r as any).error) console.error(k, (r as any).error);
    }
    console.log(JSON.stringify({ new_triggers: fresh.length, file: TRIG, sample: fresh.slice(0, 5) }, null, 1));
    if (a.includes('--dossier')) {
      const { buildDossier } = await import('./dossier.ts');
      for (const t of fresh) { const site = t.structured?.website; if (site && /^https?:/.test(site)) await buildDossier(site, { segment: t.structured?.segment, city: t.structured?.city }).catch(e => console.error('dossier failed', site, e)); }
    }
  } else if (cmd === 'backfill') {
    // monitors do not backfill: seed triggers from the same topics with a dated Keenable search (marked backfill)
    const { Ledger, search, fetchPages } = await import('./keenable.ts');
    const L = new Ledger(); const days = Number(flag('days') || 21); const after = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const qs = ['uusi tuote lanseeraus Helsinki pienyritys', 'new collection launch Helsinki small business', 'avasi uuden liikkeen Helsinki', 'uutuus joulu 2026 käsintehty Helsinki', 'new bakery cafe opens Helsinki', 'Espoo yrittäjä uusi tuote'];
    const rs = await Promise.all(qs.map(q => search(L, q, { max_results: 10, published_after: after }).catch(() => null)));
    const urls = [...new Set(rs.flatMap(r => (r?.results || []).map((x: any) => x.url)))].slice(0, 20);
    const ex = urls.length ? await fetchPages(L, urls, { content: { schema: { type: 'object', properties: { is_small_business_launch: { type: 'boolean', description: 'the page announces a new product, collection, menu or opening by one small independent consumer business' }, ...outputSchema.properties } }, max_chars: 8000 } }).catch(() => null) : null;
    const seen = new Set<string>(existsSync(TRIG) ? readFileSync(TRIG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).url) : []);
    const fresh: any[] = [];
    for (const [i, p] of (ex?.results || []).entries()) { const s = p.structured; if (!s?.is_small_business_launch || !s.business_name || seen.has(urls[i])) continue;
      for (const k of Object.keys(s)) if (s[k] === 'null' || s[k] === 'none' || s[k] === '') delete s[k];
      const rec = { result_id: 'backfill:' + urls[i], monitor: 'backfill', url: urls[i], title: p.title, summary: s.what_is_new, published_at: rs.flatMap(r => r?.results || []).find((x: any) => x.url === urls[i])?.published_at, structured: s, via: 'keenable-search', backfill: true, at: now() };
      appendFileSync(TRIG, JSON.stringify(rec) + '\n'); fresh.push(rec); }
    console.log(JSON.stringify({ searched: qs.length, pages: urls.length, new_triggers: fresh.length, keenable: { calls: L.calls, cost_usd: L.cost }, sample: fresh.slice(0, 6).map(f => ({ name: f.structured.business_name, site: f.structured.website, what: f.structured.what_is_new, url: f.url, published_at: f.published_at })) }, null, 1));
  } else if (cmd === 'serve') {
    const port = Number(flag('port') || 8787);
    const secrets = Object.keys(s.monitors).map(k => RUNS + '/env/keenable_webhook_secret_' + k).filter(existsSync).map(f => readFileSync(f, 'utf8').trim());
    Bun.serve({ port, async fetch(req) {
      if (req.method !== 'POST') return new Response('greenlight monitor receiver');
      const body = await req.text();
      if (!verifyStandardWebhook(body, req.headers, secrets)) return new Response('bad signature', { status: 401 });
      const ev = JSON.parse(body); const x = ev.data?.result || ev.data || {};
      appendFileSync(TRIG, JSON.stringify({ result_id: x.id || ev.id, monitor: ev.data?.monitor?.metadata?.topic, url: x.url, title: x.title, summary: x.summary, published_at: x.published_at, structured: ev.data?.run?.output?.structured || null, event: ev.type, via: 'keenable-monitor', at: now() }) + '\n');
      return new Response('ok');
    } });
    console.log('listening on :' + port + ' (expose with a public https URL, then: monitor create --webhook URL)');
  } else console.log('monitor create [--webhook URL] | list | trigger | poll [--dossier] | serve [--port N]');
}

// Standard Webhooks: signature = base64(HMAC-SHA256(secret, id + "." + timestamp + "." + body)), header "v1,<sig> ..."
export function verifyStandardWebhook(body: string, h: Headers, secrets: string[]) {
  const id = h.get('webhook-id'), ts = h.get('webhook-timestamp'), sig = h.get('webhook-signature');
  if (!id || !ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 600) return false;
  for (const sec of secrets) {
    const key = Buffer.from(sec.replace(/^whsec_/, ''), 'base64');
    const exp = createHmac('sha256', key).update(id + '.' + ts + '.' + body).digest();
    for (const part of sig.split(' ')) { const [v, b] = part.split(','); if (v === 'v1' && b) { const got = Buffer.from(b, 'base64'); if (got.length === exp.length && timingSafeEqual(got, exp)) return true; } }
  }
  return false;
}
