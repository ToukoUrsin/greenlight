#!/usr/bin/env node
// Runs ON the tomorrowstudio machine, sent there by "bun pipeline/night-publish.ts --unpublish SLUG...".
//   node remove.mjs SLUG [SLUG...]
// Takes a film off the owner site: its record leaves /data/site/biz/ and the served snapshot (so /v/SLUG is "no such page"), its files leave the
// manifest and move from /data/media/SLUG to /data/site/unpublished/SLUG-TIME (kept, so a mistake can be undone). A paid film is never touched.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
const SITE = '/data/site', MEDIA = '/data/media', BIZ = join(SITE, 'biz'), GONE = join(SITE, 'unpublished');
const SNAPS = ['/app/frontend/dist/data/snapshot.json', '/app/frontend/public/data/snapshot.json'];
const PUBLIC_DATA = '/app/frontend/deploy/public-data.mjs';   // makes /data/biz/<slug>.json and /data/wall.json again, so the removed film's own record goes too
const SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/;
const out = { ok: true, removed: [], kept_paid: [], snapshot: {}, manifest: 0, problems: [] };
const atomic = (p, text) => { const t = p + '.np-tmp'; writeFileSync(t, text); renameSync(t, p); };
try {
  let slugs = process.argv.slice(2).filter(s => SLUG.test(s));
  const snaps = SNAPS.filter(p => existsSync(p)).map(p => ({ p, snap: JSON.parse(readFileSync(p, 'utf8')) }));
  for (const s of snaps) if (!Array.isArray(s.snap.biz)) throw new Error('no biz list in ' + s.p);
  const paid = new Set(); for (const s of snaps) for (const b of s.snap.biz) if (b.paid && slugs.includes(b.slug)) paid.add(b.slug);
  for (const slug of slugs) { try { const r = JSON.parse(readFileSync(join(BIZ, slug + '.json'), 'utf8')); if (r.paid) paid.add(slug); } catch {} }
  out.kept_paid = [...paid]; slugs = slugs.filter(s => !paid.has(s));
  mkdirSync(GONE, { recursive: true });
  for (const slug of slugs) {
    rmSync(join(BIZ, slug + '.json'), { force: true });
    if (existsSync(join(MEDIA, slug))) renameSync(join(MEDIA, slug), join(GONE, slug + '-' + Date.now()));
    out.removed.push(slug);
  }
  const mp = join(MEDIA, 'manifest.json'); let list = []; try { const j = JSON.parse(readFileSync(mp, 'utf8')); if (Array.isArray(j)) list = j.filter(x => typeof x === 'string'); } catch {}
  const keep = list.filter(x => !slugs.includes(x.split('/')[0])); if (keep.length !== list.length) atomic(mp, '[' + keep.map(x => JSON.stringify(x)).join(', ') + ']'); out.manifest = keep.length;
  for (const { p, snap } of snaps) { const n = snap.biz.length; snap.biz = snap.biz.filter(b => !slugs.includes(b.slug)); if (snap.biz.length !== n) atomic(p, JSON.stringify(snap)); out.snapshot[p] = { biz: snap.biz.length, removed: n - snap.biz.length }; }
  if (existsSync(PUBLIC_DATA) && existsSync(SNAPS[0])) { try { out.public_data = JSON.parse(execSync('node ' + PUBLIC_DATA + ' ' + SNAPS[0], { timeout: 60000 }).toString().split('PUBLIC-DATA ')[1]); } catch (e) { out.problems.push('public data not rewritten: ' + String(e && e.message || e).slice(0, 120)); } }
} catch (e) { out.ok = false; out.error = String(e && e.message || e); }
console.log('NP-APPLY ' + JSON.stringify(out));
process.exit(out.ok ? 0 : 1);
