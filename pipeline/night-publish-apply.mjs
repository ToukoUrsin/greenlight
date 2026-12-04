#!/usr/bin/env node
// Runs ON the tomorrowstudio machine. Sent there by pipeline/night-publish.ts (the box) inside every push; a copy stays at /data/site/apply.mjs.
//   node apply.mjs IN     take a push: IN/fetch.json [{slug,name,size}] is fetched from greenlight-arctic's public /m (same Fly region, so the box
//                         uploads nothing big), IN/media/<slug>/<file> is taken as sent; both go to /data/media/<slug>/; IN/biz/<slug>.json ->
//                         /data/site/biz/; then the overlay
//   node apply.mjs        the overlay alone (after a machine restart: the image's snapshot knows only the films it was built with)
// The overlay: every record in /data/site/biz/ whose film is on the volume is put into the site's snapshot (replaced by slug, else added),
// and its files are listed in /data/media/manifest.json. Nothing else in the snapshot or the manifest changes; /data/store and takes/ are never touched.
import { readFileSync, writeFileSync, renameSync, mkdirSync, readdirSync, existsSync, statSync, rmSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
const SITE = '/data/site', MEDIA = '/data/media', BIZ = join(SITE, 'biz');
const SNAPS = ['/app/frontend/dist/data/snapshot.json', '/app/frontend/public/data/snapshot.json'];
const PUBLIC_DATA = '/app/frontend/deploy/public-data.mjs';
const ALLOWED = /^(preview(-16x9)?\.mp4|poster(-16x9)?\.jpg|poster-s\.jpg|tile\.mp4)$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/;
const IN = process.argv[2];
const GL = 'https://greenlight-arctic.fly.dev';
const out = { ok: true, moved: [], fetch_failed: [], records: [], snapshot: {}, manifest: 0, free_mb: null, problems: [] };
const atomic = (p, text) => { const t = p + '.np-tmp'; writeFileSync(t, text); renameSync(t, p); };
try {
  mkdirSync(BIZ, { recursive: true });
  if (IN) {
    const md = join(IN, 'media');
    let want = []; try { want = JSON.parse(readFileSync(join(IN, 'fetch.json'), 'utf8')); } catch {}
    want = want.filter(w => w && SLUG.test(w.slug) && ALLOWED.test(w.name) && w.size > 0);
    const one = async (w) => {
      const dst = join(md, w.slug, w.name); mkdirSync(join(md, w.slug), { recursive: true });
      for (let i = 0; i < 2; i++) { try { const r = await fetch(GL + '/m/' + w.slug + '/' + w.name, { signal: AbortSignal.timeout(120000) }); if (!r.ok) throw new Error('status ' + r.status);
        writeFileSync(dst, Buffer.from(await r.arrayBuffer())); if (statSync(dst).size === w.size) return; } catch (e) {} }
      try { rmSync(dst, { force: true }); } catch {} out.fetch_failed.push({ slug: w.slug, name: w.name });
    };
    const q = want.slice(); await Promise.all(Array.from({ length: 6 }, async () => { for (;;) { const w = q.shift(); if (!w) return; await one(w); } }));
    if (existsSync(md)) for (const slug of readdirSync(md)) {
      if (!SLUG.test(slug)) continue; mkdirSync(join(MEDIA, slug), { recursive: true });
      for (const f of readdirSync(join(md, slug))) { if (!ALLOWED.test(f)) continue; const src = join(md, slug, f); if (!statSync(src).isFile() || statSync(src).size === 0) continue; renameSync(src, join(MEDIA, slug, f)); out.moved.push(slug + '/' + f); }
    }
    const bd = join(IN, 'biz');
    if (existsSync(bd)) for (const f of readdirSync(bd)) {
      const slug = f.replace(/\.json$/, ''); if (!/\.json$/.test(f) || !SLUG.test(slug)) continue;
      const rec = JSON.parse(readFileSync(join(bd, f), 'utf8')); if (rec.slug !== slug) { out.problems.push('record ' + f + ' names ' + rec.slug); continue; }
      atomic(join(BIZ, f), JSON.stringify(rec));
    }
    if (existsSync(join(IN, 'apply.mjs'))) { copyFileSync(join(IN, 'apply.mjs'), join(SITE, 'apply.mjs.np-tmp')); renameSync(join(SITE, 'apply.mjs.np-tmp'), join(SITE, 'apply.mjs')); }
  }
  // records whose film is on the volume
  const recs = [];
  for (const f of readdirSync(BIZ).sort()) { if (!/\.json$/.test(f)) continue; try { const r = JSON.parse(readFileSync(join(BIZ, f), 'utf8')); if (r && SLUG.test(r.slug) && existsSync(join(MEDIA, r.slug, 'preview.mp4'))) recs.push(r); else out.problems.push('record without a film: ' + f); } catch (e) { out.problems.push('unreadable record ' + f); } }
  out.records = recs.map(r => r.slug);
  // manifest: what is listed stays listed; the published films' own files are added
  const mp = join(MEDIA, 'manifest.json'); let list = []; try { const j = JSON.parse(readFileSync(mp, 'utf8')); if (Array.isArray(j)) list = j.filter(x => typeof x === 'string'); } catch {}
  const set = new Set(list);
  for (const r of recs) for (const f of readdirSync(join(MEDIA, r.slug))) if (ALLOWED.test(f) && statSync(join(MEDIA, r.slug, f)).size > 0) set.add(r.slug + '/' + f);
  if (set.size !== list.length) atomic(mp, '[' + [...set].sort().map(x => JSON.stringify(x)).join(', ') + ']');
  out.manifest = set.size;
  // snapshot
  for (const p of SNAPS) {
    if (!existsSync(p)) { out.snapshot[p] = null; continue; }
    const snap = JSON.parse(readFileSync(p, 'utf8')); if (!Array.isArray(snap.biz)) throw new Error('no biz list in ' + p);
    let changed = 0;
    for (const r of recs) {
      const i = snap.biz.findIndex(b => b.slug === r.slug); const next = { ...r };
      if (i >= 0) { if (snap.biz[i].paid && !next.paid) next.paid = snap.biz[i].paid; if (JSON.stringify(snap.biz[i]) !== JSON.stringify(next)) { snap.biz[i] = next; changed++; } }
      else { snap.biz.push(next); changed++; }
    }
    if (changed) atomic(p, JSON.stringify(snap));
    out.snapshot[p] = { biz: snap.biz.length, has_preview: snap.biz.filter(b => b.has_preview).length, changed };
  }
  // the small public files (one per owner page, and the film list of the front page) are made again from the patched snapshot. The page server
  // also reads them straight from the snapshot, so a failure here is a note, not an error. An image from before 4.12.2026 has no generator.
  if (existsSync(PUBLIC_DATA) && existsSync(SNAPS[0])) { try { out.public_data = JSON.parse(execSync('node ' + PUBLIC_DATA + ' ' + SNAPS[0], { timeout: 60000 }).toString().split('PUBLIC-DATA ')[1]); } catch (e) { out.problems.push('public data not rewritten: ' + String(e && e.message || e).slice(0, 120)); } }
  if (IN) { try { rmSync(IN, { recursive: true, force: true }); } catch {} }
  try { const ind = join(SITE, 'in'); for (const d of readdirSync(ind)) if (Date.now() - statSync(join(ind, d)).mtimeMs > 3600e3) rmSync(join(ind, d), { recursive: true, force: true }); } catch {}
  try { out.free_mb = Number(execSync('df -Pm /data').toString().trim().split('\n').pop().split(/\s+/)[3]); } catch {}
} catch (e) { out.ok = false; out.error = String(e && e.message || e); }
console.log('NP-APPLY ' + JSON.stringify(out));
process.exit(out.ok ? 0 : 1);
