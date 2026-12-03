#!/usr/bin/env bun
// Buyer-facing lines for "Why this ad". The director's storyboard.why[].decision is a production note (shot ids,
// model names, review rounds); the page a business owner opens needs one plain sentence per decision instead.
// One call per business through the Claude gateway; nothing is added that the note does not say. Notes that are only
// about production come back null and the page falls back to a generic lead for that evidence.
//   hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway bun web/tools/why.ts            all businesses with a storyboard
//   ... bun web/tools/why.ts --slug kaffaroastery [--force] [--dry] [--url http://localhost:8841]
import { readdirSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
const arg = (n: string) => { const i = process.argv.indexOf('--' + n); return i < 0 ? undefined : process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : '1'; };
const read = (p: string) => { try { return readFileSync(p, 'utf8').trim(); } catch { return ''; } };
const URL0 = (arg('url') || process.env.GL_WEB_URL || read(RUNS + '/env/web_url') || 'http://localhost:8841').replace(/\/$/, '');
const KEY = process.env.GL_KEY || read(RUNS + '/env/web_key');
const MODEL = 'claude-opus-5-5';
const only = arg('slug'), force = !!arg('force'), dry = !!arg('dry');
// same hash as web/src/pages.ts
const whyKey = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); };
mkdirSync(RUNS + '/web', { recursive: true });
const cacheFile = RUNS + '/web/why-cache.json';
let cache: Record<string, Record<string, string>> = {}; try { cache = JSON.parse(readFileSync(cacheFile, 'utf8')); } catch {}

const SYSTEM = `You rewrite an ad director's internal production notes into lines for the business owner the ad was made for. The owner reads them on the page that shows their ad, under the heading "Why this ad", next to the piece of evidence each note cites.

For each note write one sentence, at most 22 words, in plain English, speaking to the owner as "you" and "your". Say what the ad does and the reason, using only facts stated in that note. Keep exact quotes, product names and prices as written.

Leave out everything about how the film was produced: shot ids (s1, s2), beats, BPM, seconds, model or tool names (LTX, Wan, Blender, Remotion, i2v, 3d), review rounds, blockers, prompts, renders, takes, blockouts, hex colours, file names, and the word "dossier" (say "your site", "your reviews" or "what is public about you" instead). No em dashes, no exclamation marks, no sales language.

If a note is only about production and nothing in it would mean something to the owner, return null for it. Notes starting "Shot sN:" are usually like that unless they state a clear reason from the business's own material.

Answer with JSON only: {"lines": [<string or null>, ...]} with exactly one entry per note, in the same order.`;

async function claude(user: string): Promise<string> {
  const base = process.env.ANTHROPIC_BASE_URL, key = process.env.ANTHROPIC_API_KEY;
  if (!base || !key) throw new Error('no Claude gateway env (run via hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway)');
  let last = '';
  for (let a = 0; a < 3; a++) {
    try {
      const r = await fetch(base.replace(/\/$/, '') + '/v1/messages', { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: MODEL, max_tokens: 8000, output_config: { effort: 'medium' }, system: SYSTEM, messages: [{ role: 'user', content: user }] }), signal: AbortSignal.timeout(240000) });
      const t = await r.text(); last = r.status + ' ' + t.slice(0, 300);
      if (!r.ok) { await Bun.sleep(2000 * (a + 1)); continue; }
      const j = JSON.parse(t); if (j.stop_reason === 'refusal') throw new Error('refusal');
      return (j.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
    } catch (e: any) { last = String(e?.message || e); await Bun.sleep(1500); }
  }
  throw new Error('claude failed: ' + last);
}
const clean = (s: string) => s.replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/!/g, '.').replace(/\s+/g, ' ').trim();

async function one(slug: string) {
  let sb: any, d: any; try { sb = JSON.parse(readFileSync(join(RUNS, 'biz', slug, 'storyboard.json'), 'utf8')); d = JSON.parse(readFileSync(join(RUNS, 'biz', slug, 'dossier.json'), 'utf8')); } catch { return 0; }
  const why: any[] = (sb.why || []).filter((w: any) => w && typeof w.decision === 'string' && !w.public && !w.why_short && !/^Shot s\d+:/i.test(w.decision));
  const have = cache[slug] || {}; const todo = why.filter(w => force || !(whyKey(w.decision) in have));
  if (!todo.length) return 0;
  const user = 'Business: ' + (d.name || slug) + (d.segment ? ' (' + d.segment + ')' : '') + '\n\nNotes:\n' + todo.map((w, i) => (i + 1) + '. ' + w.decision).join('\n');
  const txt = await claude(user);
  const m = txt.match(/\{[\s\S]*\}/); let lines: any[] = []; try { lines = JSON.parse(m ? m[0] : txt).lines; } catch {}
  if (!Array.isArray(lines) || lines.length !== todo.length) throw new Error(slug + ': got ' + (Array.isArray(lines) ? lines.length : 'no') + ' lines for ' + todo.length + ' notes');
  const out: Record<string, string> = {};
  todo.forEach((w, i) => { out[whyKey(w.decision)] = typeof lines[i] === 'string' ? clean(lines[i]) : ''; });
  if (dry) { todo.forEach((w, i) => console.log('  - ' + w.decision.slice(0, 90) + '\n    > ' + (out[whyKey(w.decision)] || '(generic lead)'))); return todo.length; }
  const r = await fetch(URL0 + '/api/admin/why/' + slug, { method: 'POST', headers: { 'x-gl-key': KEY, 'content-type': 'application/json' }, body: JSON.stringify({ lines: out }) });
  if (!r.ok) throw new Error(slug + ' post ' + r.status);
  cache[slug] = { ...have, ...out }; writeFileSync(cacheFile, JSON.stringify(cache));
  return todo.length;
}
const slugs = readdirSync(RUNS + '/biz').filter(s => (!only || s === only) && !s.startsWith('_') && !/stand-?in/i.test(s) && existsSync(join(RUNS, 'biz', s, 'storyboard.json')));
let n = 0, i = 0;
await Promise.all(Array.from({ length: 4 }, async () => { while (i < slugs.length) { const s = slugs[i++]; try { const k = await one(s); if (k) { n += k; console.log(s, k, 'lines'); } } catch (e: any) { console.error('why', s, e.message); } } }));
console.log('why ->', URL0, n, 'lines for', slugs.length, 'businesses', dry ? '(dry)' : '');
