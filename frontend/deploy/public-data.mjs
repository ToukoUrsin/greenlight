// The small public files made from the full snapshot (frontend/public/data/snapshot.json, every business we made a film for, 4 MB).
// Before 4.12.2026 every visitor of every page downloaded that whole file. Now:
//   data/biz/<slug>.json   what one owner's page needs about its own business: name, language, bought or not, which cuts exist (about 150 bytes)
//   data/wall.json         what the front page, /work and /login show: one short record per film, no evidence, reviews, signals, addresses or links
// Only /portal and /studio/<slug> (our own console) still read the full snapshot.
// Used three ways, always from the same code:
//   vite build                      writes both into dist/data (vite.config.ts, publicData)
//   the page server                 answers /data/biz/<slug>.json and /data/wall.json from the snapshot it serves, read again whenever that file
//                                   changes, so a film the night publisher adds or removes is right at once (vite.config.ts, publicData)
//   node public-data.mjs [SNAPSHOT] [DATA_DIR]   writes the files again; pipeline/night-publish-apply.mjs and -remove.mjs run it on the machine
// wall-allow.json next to the snapshot (a list of slugs), when it exists, limits wall.json to those films. Without it wall.json lists every
// film, as the pages did before; whose films may be shown is Touko's call.
import { readFileSync, writeFileSync, renameSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// The worked example on the front page (frontend/src/pages/Landing.tsx, EXAMPLE) shows what was read about that one business.
const SHOWCASE = ['swmsweets'];
const FILE_SLUG = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,100}$/;
// as frontend/src/data/live.ts extractDistrict: the pages show a district, never the street address
const DISTRICTS = ['Punavuori', 'Kallio', 'Kamppi', 'Töölö', 'Kruununhaka', 'Ullanlinna', 'Eira', 'Vallila', 'Lauttasaari', 'Espoo', 'Kaartinkaupunki', 'Kluuvi', 'Arabianranta', 'Hakaniemi'];
const POSTAL = [['00150', 'Punavuori'], ['00120', 'Punavuori'], ['00100', 'Kamppi'], ['00530', 'Kallio'], ['00130', 'Kaartinkaupunki'], ['00170', 'Kruununhaka'], ['00140', 'Ullanlinna']];
function district(address) {
  const a = String(address || ''); if (!a) return '';
  for (const d of DISTRICTS) if (a.toLowerCase().includes(d.toLowerCase())) return d;
  for (const [code, d] of POSTAL) if (a.includes(code)) return d;
  return '';
}
const paidOf = (b) => (b.paid ? { at: b.paid.at || '', test: !!b.paid.test } : null);   // never the licence key or the order

/** One owner's page: nothing but its own business. */
export function ownerRecord(b) {
  return { slug: b.slug, name: b.name || '', language: b.language || 'en', has_preview: !!b.has_preview, ...(b.has_wide ? { has_wide: true } : {}), paid: paidOf(b) };
}

/** One film on the wall, in the shape of frontend/src/types.ts Business with everything the public pages do not show left empty. */
export function wallRecord(b) {
  const show = SHOWCASE.includes(b.slug);
  return {
    slug: b.slug, standin: !!b.standin, paid: paidOf(b), created_at: null,
    has_preview: !!b.has_preview, ...(b.has_wide ? { has_wide: true } : {}), has_tile: !!b.has_tile, has_poster: !!b.has_poster,
    logo_path: null, photos: [], name: b.name || '', url: show ? b.url || '' : '', kind: b.kind || '', segment: b.segment || '', city: b.city || '', lat: null, lon: null,
    language: b.language || 'en', one_liner: '', address: district(b.address), founded: '', headline: show ? b.headline || '' : '',
    brand_primary: b.brand_primary || '', brand_accent: b.brand_accent || '',
    signals: { score: Number(b.signals?.score) || 0, no_video_ads: false, why: [], trigger_en: '', usable_photos: 0 },
    own_ads: { running: 0, has_video_ads: false, source_url: '' }, keenable: { calls: 0, cost_usd: 0, features: [], seconds: 0 },
    reviews: show ? b.reviews || [] : [], evidence: [],
    storyboard: show && b.storyboard ? { concept: '', hook: '', duration_s: Number(b.storyboard.duration_s) || 0, template: '' } : null,
    status: { stage: '', substage: '', mode: '', note: show ? b.status?.note || '' : '', shots_done: 0, shots_total: 0, updated_at: null },
  };
}

/** Everything public, from one parsed snapshot. allow: a list of slugs, or null for every film. */
export function derive(snap, allow = null) {
  const owners = new Map();
  const biz = Array.isArray(snap?.biz) ? snap.biz : [];
  for (const b of biz) if (b && typeof b.slug === 'string' && b.has_preview) owners.set(b.slug, JSON.stringify(ownerRecord(b)));
  const ok = Array.isArray(allow) ? new Set(allow.filter((x) => typeof x === 'string')) : null;
  const wall = JSON.stringify({
    generated_at: snap?.generated_at || '', media_base: snap?.media_base || '', stats: snap?.stats || {},
    // private: true (pipeline/night-publish.ts, from dossier.private) marks a film made for one prospect's screening room (/s/<slug>): it is never listed
    biz: biz.filter((b) => b && b.has_preview && !b.standin && !b.private && !String(b.slug).startsWith('_') && (!ok || ok.has(b.slug))).map(wallRecord),
  });
  return { owners, wall };
}

export function readAllow(snapPath) {
  try { const j = JSON.parse(readFileSync(join(dirname(snapPath), 'wall-allow.json'), 'utf8')); return Array.isArray(j) ? j : null; } catch { return null; }
}

/** Writes DATA_DIR/biz/<slug>.json and DATA_DIR/wall.json from the snapshot; a record whose film is gone is removed. Only changed files are written. */
export function writeAll(snapPath, dataDir = dirname(snapPath)) {
  const { owners, wall } = derive(JSON.parse(readFileSync(snapPath, 'utf8')), readAllow(snapPath));
  const dir = join(dataDir, 'biz'); mkdirSync(dir, { recursive: true });
  const put = (p, text) => { let old = null; try { old = readFileSync(p, 'utf8'); } catch {} if (old === text) return 0; const t = p + '.pd-tmp'; writeFileSync(t, text); renameSync(t, p); return 1; };
  let written = 0, removed = 0, skipped = 0;
  for (const [slug, text] of owners) { if (!FILE_SLUG.test(slug)) { skipped++; continue; } written += put(join(dir, slug + '.json'), text); }
  for (const f of readdirSync(dir)) if (/\.json$/.test(f) && !owners.has(f.slice(0, -5))) { rmSync(join(dir, f), { force: true }); removed++; }
  written += put(join(dataDir, 'wall.json'), wall);
  return { owners: owners.size, written, removed, skipped, wall_bytes: Buffer.byteLength(wall) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const snap = process.argv[2] || '/app/frontend/dist/data/snapshot.json';
  if (!existsSync(snap)) { console.error('no snapshot at ' + snap); process.exit(1); }
  console.log('PUBLIC-DATA ' + JSON.stringify(writeAll(snap, process.argv[3] || dirname(snap))));
}
