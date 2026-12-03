// Greenlight web: APIs, preview page, operator console. Bun + Hono + bun:sqlite.
import { Hono } from 'hono';
import { Database } from 'bun:sqlite';
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { renameSync, mkdirSync, existsSync, readFileSync, rmSync, statSync, readdirSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { previewPage, consolePage, notFoundPage, agentDoc, frontPage, agentsPage } from './src/pages.ts';

const ROOT = import.meta.dir;
const DATA = process.env.DATA_DIR || join(ROOT, 'data');
const MEDIA = join(DATA, 'media');
mkdirSync(MEDIA, { recursive: true });
const readMaybe = (p: string) => { try { return readFileSync(p, 'utf8').trim(); } catch { return ''; } };
const KEY = process.env.GL_KEY || readMaybe('/bulk3/runs/arctichack/env/web_key') || 'dev-key';
const SIGN = createHmac('sha256', KEY).update('gl-sign-v1').digest('hex');
const PORT = Number(process.env.PORT || 8787);
const BOOT = Date.now();

const db = new Database(join(DATA, 'gl.sqlite'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
db.exec(
  'CREATE TABLE IF NOT EXISTS biz (slug TEXT PRIMARY KEY, name TEXT, segment TEXT, kind TEXT, standin INTEGER DEFAULT 0, dossier TEXT, storyboard TEXT, status TEXT, files TEXT DEFAULT \'{}\', paid_at TEXT, paid_test INTEGER DEFAULT 0, license_key TEXT, order_id TEXT, receipt_url TEXT, plan TEXT, created_at TEXT, updated_at TEXT);' +
  'CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT, type TEXT, value REAL, session TEXT, at TEXT, test INTEGER DEFAULT 0);' +
  'CREATE INDEX IF NOT EXISTS ev_slug ON events(slug, type);' +
  'CREATE TABLE IF NOT EXISTS feed (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, kind TEXT, slug TEXT, data TEXT);' +
  'CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);' +
  'CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, url TEXT, agent TEXT, status TEXT, slug TEXT, payment TEXT, note TEXT, created_at TEXT, updated_at TEXT);'
);
const kvGet = (k: string) => { const r = db.query('SELECT v FROM kv WHERE k=?').get(k) as any; return r ? JSON.parse(r.v) : null; };
const kvSet = (k: string, v: unknown) => db.query('INSERT INTO kv (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v));
const now = () => new Date().toISOString();
const J = (s: string | null | undefined) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

// ---------- live stream ----------
type Client = { send: (s: string) => void; slug?: string };
const clients = new Set<Client>();
const insFeed = db.query('INSERT INTO feed (at, kind, slug, data) VALUES (?,?,?,?)');
// Slugs kept out of the console, the feed and the stats (director: no Boat unless it is plugged in). POST /api/admin/config {"hidden":[...]} changes the list.
let HIDDEN: Set<string> | null = null;
const hid = (s: string | null | undefined) => !!s && (HIDDEN ||= new Set<string>(((kvGet('hidden') as string[] | null) ?? (process.env.GL_HIDE ?? '').split(',')).map(x => String(x).trim()).filter(Boolean))).has(s);
function broadcast(kind: string, slug: string | null, data: unknown, store = true) {
  if (hid(slug)) return;
  const at = Date.now();
  let id = 0;
  if (store) id = Number(insFeed.run(at, kind, slug, JSON.stringify(data)).lastInsertRowid);
  const msg = 'data: ' + JSON.stringify({ id, at, kind, slug, data }) + '\n\n';
  for (const c of clients) {
    if (c.slug) { if (c.slug === slug && kind === 'paid') c.send(msg); continue; }
    c.send(msg);
  }
}

// ---------- helpers ----------
const okSlug = (s: string) => /^[a-z0-9_][a-z0-9_-]{0,80}$/i.test(s);
const okPath = (p: string) => /^[\w][\w\-./ ]{0,200}$/.test(p) && !p.includes('..') && !p.startsWith('/');
const PUBLIC_MEDIA = /^(preview(-16x9)?\.mp4|poster(-16x9)?\.jpg|poster-s\.jpg|tile(-16x9)?\.mp4)$/;
const isClean = (p: string) => /^(final|clean)/i.test(p) || /(^|\/)final[^/]*\.mp4$/i.test(p);
// The key (header or ?key=) or the console cookie set by /ops?key= opens every internal route; the public site needs neither.
const OPS = createHmac('sha256', SIGN).update('ops').digest('hex').slice(0, 32);
const opsCookie = (c: any) => (c.req.header('cookie') || '').split(/;\s*/).includes('gl_ops=' + OPS);
const authed = (c: any) => { const k = c.req.header('x-gl-key') || c.req.query('key') || ''; return (k.length === KEY.length && timingSafeEqual(Buffer.from(k), Buffer.from(KEY))) || opsCookie(c); };
const keyOnly = (c: any) => { const k = c.req.header('x-gl-key') || c.req.query('key') || ''; return k.length === KEY.length && timingSafeEqual(Buffer.from(k), Buffer.from(KEY)); };
// The buyer's private link: /v/SLUG?t=<vt(slug)>. Unguessable, stable (HMAC of the key). What is paid for (the clean films, the licence key, the order and receipt) is given only to this link
// or the console's key: /api/unlock and the paid state of /v. The page itself (/v/SLUG: watermarked preview and the buy button), /go, /api/stream?slug= and /api/biz?lite work by slug (F2, 14:10 UTC),
// because the films' end cards, the pitch screen and older notes carry the bare /v/SLUG.
const vt = (slug: string) => createHmac('sha256', SIGN).update('view:' + slug).digest('base64url').slice(0, 16);
const tOK = (slug: string, t: string | undefined | null) => { const want = vt(slug); return !!t && t.length === want.length && timingSafeEqual(Buffer.from(t), Buffer.from(want)); };
const viewOK = (c: any, slug: string) => tOK(slug, c.req.query('t')) || authed(c);
// The page token: every buyer page carries one (the private link's own token when the page was opened through it, else this one), and the page's events must show it.
// It proves a page view only: it opens nothing that is paid for.
const et = (slug: string) => createHmac('sha256', SIGN).update('page:' + slug).digest('base64url').slice(0, 16);
const evOK = (slug: string, t: string | undefined | null) => tOK(slug, t) || (!!t && okSlug(slug) && t === et(slug));
const privateLink = (origin: string, slug: string) => origin + '/v/' + slug + '?t=' + vt(slug);
// Display names drop the legal suffix ("MuroLe Ceramics Oy" -> "MuroLe Ceramics").
const displayName = (n: string) => String(n || '').replace(/[\s,]+(Oy|Oyj|Ab|Ky|Tmi|Ltd\.?|Inc\.?|LLC|AB|GmbH|Ry)$/i, '').trim() || String(n || '');
const publicDossier = (d: any) => { if (!d) return d; const { contact, ...rest } = d; return rest; };
const sign = (slug: string, name: string, exp: number) => createHmac('sha256', SIGN).update(slug + '/' + name + '/' + exp).digest('hex').slice(0, 40);
const signedUrl = (slug: string, name: string, ttl = 3600, dl = false) => { const e = Math.floor(Date.now() / 1000) + ttl; return '/dl/' + slug + '/' + name + '?e=' + e + '&s=' + sign(slug, name, e) + (dl ? '&dl=1' : ''); };
const MIME: Record<string, string> = { '.mp4': 'video/mp4', '.webm': 'video/webm', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };

function serveFile(req: Request, path: string, extra: Record<string, string> = {}) {
  if (!existsSync(path) || !statSync(path).isFile()) return new Response('not found', { status: 404 });
  const f = Bun.file(path); const size = f.size;
  const h: Record<string, string> = { 'content-type': MIME[extname(path).toLowerCase()] || 'application/octet-stream', 'accept-ranges': 'bytes', ...extra };
  const range = req.headers.get('range');
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (m) {
    let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2] || 0));
    let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response('range', { status: 416, headers: { 'content-range': 'bytes */' + size } });
    return new Response(f.slice(start, end + 1), { status: 206, headers: { ...h, 'content-range': 'bytes ' + start + '-' + end + '/' + size, 'content-length': String(end - start + 1) } });
  }
  return new Response(f, { headers: { ...h, 'content-length': String(size) } });
}

const isSponsorRow = (b: any) => b.kind === 'tech' || b.segment === 'tech-launch';
function getBiz(slug: string) { return db.query('SELECT * FROM biz WHERE slug=?').get(slug) as any; }
function ensureBiz(slug: string) {
  if (!getBiz(slug)) db.query('INSERT INTO biz (slug, created_at, updated_at) VALUES (?,?,?)').run(slug, now(), now());
}
function fullBiz(r: any) {
  return { slug: r.slug, standin: !!r.standin, dossier: publicDossier(J(r.dossier)), storyboard: J(r.storyboard), status: J(r.status), files: J(r.files) || {}, paid: r.paid_at ? { at: r.paid_at, test: !!r.paid_test } : null, created_at: r.created_at };
}
function setFile(slug: string, path: string, size: number) {
  const r = getBiz(slug); const files = J(r.files) || {};
  files[path] = { size, v: Date.now() };
  db.query('UPDATE biz SET files=?, updated_at=? WHERE slug=?').run(JSON.stringify(files), now(), slug);
  broadcast('file', slug, { path, ...files[path] });
}
function setJson(slug: string, which: 'dossier' | 'storyboard' | 'status', obj: any, standin?: boolean) {
  ensureBiz(slug);
  if (which === 'dossier') {
    const st = standin || obj.standin || obj.stand_in || /stand-?in/i.test(slug) ? 1 : 0;
    db.query('UPDATE biz SET dossier=?, name=?, segment=?, kind=?, standin=MAX(standin,?), updated_at=? WHERE slug=?').run(JSON.stringify(obj), obj.name || slug, obj.segment || '', obj.kind || 'smb', st, now(), slug);
    broadcast('dossier', slug, { ...publicDossier(obj), standin: !!st });
  } else if (which === 'storyboard') {
    db.query('UPDATE biz SET storyboard=?, updated_at=? WHERE slug=?').run(JSON.stringify(obj), now(), slug);
    broadcast('storyboard', slug, obj);
  } else {
    const prev = J(getBiz(slug).status);
    if (prev && JSON.stringify(prev) === JSON.stringify(obj)) return;
    db.query('UPDATE biz SET status=?, updated_at=? WHERE slug=?').run(JSON.stringify(obj), now(), slug);
    broadcast('status', slug, obj);
  }
}

// ---------- ffmpeg derivatives ----------
const jobs: (() => Promise<void>)[] = []; let running = 0;
function enqueue(fn: () => Promise<void>) { jobs.push(fn); pump(); }
function pump() { while (running < 2 && jobs.length) { const j = jobs.shift()!; running++; j().catch(e => console.error('job', e)).finally(() => { running--; pump(); }); } }
async function ff(args: string[]) { const p = Bun.spawn(['ffmpeg', '-v', 'error', '-y', ...args], { stdout: 'ignore', stderr: 'pipe' }); const code = await p.exited; if (code !== 0) throw new Error('ffmpeg ' + (await new Response(p.stderr).text()).slice(0, 400)); }
async function derive(slug: string, path: string) {
  const dir = join(MEDIA, slug); const src = join(dir, path);
  if (path === 'preview.mp4') {
    mkTile(slug);
    enqueue(async () => {
      const p = Bun.spawn(['ffmpeg', '-v', 'error', '-i', src, '-ac', '1', '-ar', '4000', '-f', 's16le', '-'], { stdout: 'pipe', stderr: 'ignore' });
      const buf = new Int16Array(await new Response(p.stdout).arrayBuffer()); await p.exited;
      if (!buf.length) return;
      const N = 480, per = Math.max(1, Math.floor(buf.length / N)), peaks: number[] = [];
      for (let i = 0; i < N; i++) { let m = 0; for (let k = i * per; k < Math.min(buf.length, (i + 1) * per); k++) { const a = Math.abs(buf[k]); if (a > m) m = a; } peaks.push(Math.round(m / 327.68) / 100); }
      await Bun.write(join(dir, 'peaks.json'), JSON.stringify({ duration: buf.length / 4000, peaks }));
      setFile(slug, 'peaks.json', 1);
    });
    if (!existsSync(join(dir, 'poster.jpg'))) enqueue(async () => { await ff(['-ss', '1', '-i', src, '-frames:v', '1', '-q:v', '3', join(dir, 'poster.jpg')]); setFile(slug, 'poster.jpg', 1); });
  }
  if (path === 'final.mp4' && getBiz(slug)?.paid_at) mkTile(slug);
  if (path === 'poster.jpg') enqueue(async () => { await ff(['-i', src, '-vf', 'scale=360:-2', '-q:v', '5', join(dir, 'poster-s.jpg')]); setFile(slug, 'poster-s.jpg', 1); });
}
// Small silent tile (360 px wide) for the console and the front page. Cut from the watermarked preview; from the finished film
// with a small corner mark only once the ad is paid for. /m/ is public, so nothing clean leaves before payment.
const MARK = 'drawbox=x=8:y=8:w=14:h=14:color=0x0B0D0C@0.85:t=fill,drawbox=x=12:y=12:w=6:h=6:color=0x2BE47A:t=fill';
function mkTile(slug: string) {
  enqueue(async () => {
    const dir = join(MEDIA, slug); const fin = join(dir, 'final.mp4'); const clean = !!getBiz(slug)?.paid_at && existsSync(fin); const src = clean ? fin : join(dir, 'preview.mp4'); if (!existsSync(src)) return;
    const tmp = join(dir, 'tile.' + Date.now().toString(36) + '.tmp.mp4');
    await ff(['-i', src, '-an', '-vf', 'scale=360:-2' + (clean ? ',' + MARK : ''), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p', '-g', '30', '-movflags', '+faststart', '-f', 'mp4', tmp]);
    renameSync(tmp, join(dir, 'tile.mp4')); setFile(slug, 'tile.mp4', Bun.file(join(dir, 'tile.mp4')).size); kvSet('tile3:' + slug, clean ? 'final' : 'preview');
  });
}
// The wide film is the film lane's own cut (RUNS/biz/<slug>/final-16x9.mp4, pushed by sync.ts), never a blurred pillarbox of the vertical (director 14:10 EET).
// Nothing is rendered here any more; the page is told to fetch its download links again.
function renderAspects(slug: string) { broadcast('paid', slug, { aspects: true }, false); }
const hasWide = (slug: string) => { const r = getBiz(slug); return !!(J(r?.files) || {})['final-16x9.mp4'] && existsSync(join(MEDIA, slug, 'final-16x9.mp4')); };

// ---------- CREEM ----------
function creemCfg() {
  const k = kvGet('creem') || {};
  return { apiKey: process.env.CREEM_API_KEY || k.apiKey || '', webhookSecret: process.env.CREEM_WEBHOOK_SECRET || k.webhookSecret || '', base: process.env.CREEM_BASE_URL || process.env.CREEM_BASE || k.baseUrl || k.base || 'https://test-api.creem.io', products: { single: process.env.CREEM_PRODUCT_SINGLE || k.products?.single || '', pack: process.env.CREEM_PRODUCT_PACK5 || process.env.CREEM_PRODUCT_PACK || k.products?.pack5 || k.products?.pack || '', monthly: process.env.CREEM_PRODUCT_MONTHLY || k.products?.monthly || '' } as Record<string, string> };
}
let creemLane: any = null;
try { creemLane = await import('../creem/index.ts'); } catch { creemLane = null; }
function verifySig(raw: string, sig: string, secret: string) {
  if (!secret || !sig) return false;
  try { if (creemLane?.verifyWebhook) { const r = creemLane.verifyWebhook(raw, sig, secret); if (typeof r === 'boolean') return r; if (r && typeof r === 'object' && 'ok' in r) return !!r.ok; if (r && typeof r === 'object' && 'valid' in r) return !!r.valid; } } catch {}
  const mac = createHmac('sha256', secret).update(raw).digest('hex');
  return mac.length === sig.length && timingSafeEqual(Buffer.from(mac), Buffer.from(sig));
}
function markPaid(slug: string, o: { test: boolean; order_id?: string; license_key?: string; receipt_url?: string; plan?: string }) {
  const r = getBiz(slug); if (!r) return null;
  if (r.paid_at) return r;
  const lic = o.license_key || 'GL-' + createHmac('sha256', SIGN).update(slug + ':' + (o.order_id || randomBytes(8).toString('hex'))).digest('hex').toUpperCase().slice(0, 20).replace(/(.{5})(?=.)/g, '$1-');
  db.query('UPDATE biz SET paid_at=?, paid_test=?, license_key=?, order_id=?, receipt_url=?, plan=?, updated_at=? WHERE slug=?').run(now(), o.test ? 1 : 0, lic, o.order_id || null, o.receipt_url || null, o.plan || 'single', now(), slug);
  addEvent({ slug, type: 'paid', value: o.plan === 'pack' ? 349 : o.plan === 'monthly' ? 299 : 99, session: 'creem:' + (o.order_id || 'manual'), at: now(), test: o.test });
  broadcast('paid', slug, { test: o.test, plan: o.plan || 'single' });
  try { const gc = goCode.get(slug); if (gc) { offerUsed(slug, gc); goCode.delete(slug); } } catch {}
  renderAspects(slug);
  return getBiz(slug);
}
const EVT = new Set(['open', 'play', 'progress', 'complete', 'evidence_click', 'checkout_start', 'paid', 'download']);
function addEvent(e: any) {
  if (!e || !okSlug(String(e.slug || '')) || !EVT.has(e.type)) return false;
  const ev = { slug: String(e.slug), type: String(e.type), value: e.value == null ? null : Number(e.value), session: String(e.session || '').slice(0, 80), at: typeof e.at === 'string' ? e.at : now(), test: e.test ? 1 : 0 };
  const id = Number(db.query('INSERT INTO events (slug,type,value,session,at,test) VALUES (?,?,?,?,?,?)').run(ev.slug, ev.type, ev.value, ev.session, ev.at, ev.test).lastInsertRowid);
  broadcast('event', ev.slug, { id, ...ev, test: !!ev.test });
  return true;
}

function stats() {
  const biz = db.query('SELECT slug, name, segment, kind, standin, status, paid_at, paid_test, plan, files FROM biz').all() as any[];
  const evs = db.query("SELECT slug, type, MAX(COALESCE(value,0)) v, COUNT(*) n, COUNT(DISTINCT session) sessions, MIN(test) alltest FROM events GROUP BY slug, type").all() as any[];
  const by: Record<string, Record<string, any>> = {}; for (const e of evs) (by[e.slug] ||= {})[e.type] = e;
  const seg: Record<string, any> = {}; let ads = 0, paid = 0, revenue = 0, tSum = 0, tN = 0, cSum = 0, cN = 0, inprod = 0;
  let sponsorAds = 0;
  for (const b of biz) {
    if (b.standin || hid(b.slug)) continue;
    if (isSponsorRow(b)) { if ((J(b.files) || {})['preview.mp4']) sponsorAds++; continue; }   // sponsor ads are on the Wall only
    const st = J(b.status) || {}; const files = J(b.files) || {}; const published = st.stage === 'published' || !!files['preview.mp4'];
    const s = (seg[b.segment || 'unknown'] ||= { segment: b.segment || 'unknown', found: 0, sent: 0, opened: 0, played: 0, watched: 0, checkout: 0, paid: 0 });
    s.found++;
    if (st.stage && !['published', 'failed', 'queued'].includes(st.stage)) inprod++;
    if (published) { ads++; s.sent++; }
    const e = by[b.slug] || {};
    if (e.open) s.opened++; if (e.play) s.played++;
    if (e.complete || (e.progress && e.progress.v >= 75)) s.watched++;
    if (e.checkout_start) s.checkout++;
    if (b.paid_at) { s.paid++; paid++; revenue += b.plan === 'pack' ? 349 : b.plan === 'monthly' ? 299 : 99; }
    const t = Object.values(st.timings_s || {}).reduce((a: number, x: any) => a + (Number(x) || 0), 0) as number;
    const c = Object.values(st.costs_usd || {}).reduce((a: number, x: any) => a + (Number(x) || 0), 0) as number;
    if (published && t > 0) { tSum += t; tN++; } if (published && c > 0) { cSum += c; cN++; }
  }
  const totals = db.query('SELECT type, COUNT(*) n, SUM(test) test FROM events GROUP BY type').all();
  return { businesses: biz.filter(b => !b.standin && !hid(b.slug) && !isSponsorRow(b)).length, sponsor_ads: sponsorAds, in_production: inprod, ads, paid, revenue_eur: revenue, all_payments_test: !biz.some(b => b.paid_at && !b.paid_test), avg_seconds_per_ad: tN ? Math.round(tSum / tN) : null, avg_cost_usd_per_ad: cN ? Math.round(cSum / cN * 100) / 100 : null, measured_ads: tN, segments: Object.values(seg), events: totals, standins: biz.filter(b => b.standin).length, at: now() };
}

// ---------- app ----------
const app = new Hono();
app.use('*', async (c, next) => { await next(); c.header('x-robots-tag', 'noindex, nofollow'); });
app.get('/robots.txt', c => c.text('User-agent: *\nDisallow: /\n'));
app.get('/healthz', c => c.json({ ok: true, up_s: Math.round((Date.now() - BOOT) / 1000) }));
// The console's own code and styles live in web/ops/ and are served only with the key or the console cookie.
app.get('/ops/static/*', c => !authed(c) ? c.html(notFoundPage(), 404) : serveFile(c.req.raw, join(ROOT, 'ops', c.req.path.replace(/^\/ops\/static\//, '').replace(/\.\./g, '')), { 'cache-control': 'private, no-cache' }));
app.get('/static/*', c => serveFile(c.req.raw, join(ROOT, 'public', c.req.path.replace(/^\/static\//, '').replace(/\.\./g, '')), { 'cache-control': process.env.FLY_APP_NAME ? 'public, max-age=300' : 'no-cache' }));

app.post('/api/ingest/:slug', async c => {
  if (!authed(c)) return c.json({ error: 'bad or missing x-gl-key' }, 401);
  const slug = c.req.param('slug'); if (!okSlug(slug)) return c.json({ error: 'bad slug' }, 400);
  const standin = c.req.query('standin') === '1'; const meta = slug.startsWith('_');
  if (!meta) ensureBiz(slug);
  const saved: string[] = []; const ct = c.req.header('content-type') || '';
  const takeJson = (name: string, obj: any) => { const w = name.replace(/\.json$/, ''); if (!meta && (w === 'dossier' || w === 'storyboard' || w === 'status')) { setJson(slug, w as any, obj, standin); saved.push(w + '.json'); return true; } return false; };
  if (ct.includes('application/json')) { const b = await c.req.json(); for (const k of ['dossier', 'storyboard', 'status']) if (b[k]) takeJson(k, b[k]); return c.json({ ok: true, slug, saved }); }
  const form = await c.req.formData();
  for (const [name, val] of form.entries()) {
    const isFile = typeof val !== 'string';
    let path = /[./]/.test(name) ? name : isFile ? ((val as File).name || name) : name;
    path = path.replace(/^\.?\//, '');
    if (!okPath(path)) return c.json({ error: 'bad path ' + path }, 400);
    const buf = isFile ? Buffer.from(await (val as File).arrayBuffer()) : Buffer.from(val as string);
    const dest = join(MEDIA, slug, path); mkdirSync(dirname(dest), { recursive: true }); await Bun.write(dest, buf);
    if (/^(dossier|storyboard|status)(\.json)?$/.test(path)) { try { takeJson(path, JSON.parse(buf.toString('utf8'))); } catch (e) { return c.json({ error: 'invalid json in ' + path }, 400); } continue; }
    if (!meta) { setFile(slug, path, buf.length); derive(slug, path); if (path === 'final.mp4' && getBiz(slug)?.paid_at) renderAspects(slug); } else broadcast('file', slug, { path, size: buf.length, v: Date.now() });
    saved.push(path);
  }
  if (standin && !meta) db.query('UPDATE biz SET standin=1 WHERE slug=?').run(slug);
  return c.json({ ok: true, slug, saved, url: '/v/' + slug + '?t=' + vt(slug) });
});
app.delete('/api/biz/:slug', c => {
  if (!authed(c)) return c.json({ error: 'key' }, 401);
  const slug = c.req.param('slug'); if (!okSlug(slug)) return c.json({ error: 'bad slug' }, 400);
  db.query('DELETE FROM biz WHERE slug=?').run(slug); db.query('DELETE FROM events WHERE slug=?').run(slug); db.query('DELETE FROM feed WHERE slug=?').run(slug);
  rmSync(join(MEDIA, slug), { recursive: true, force: true }); broadcast('gone', slug, {}, false);
  return c.json({ ok: true });
});
app.post('/api/status', async c => {
  if (!authed(c)) return c.json({ error: 'bad or missing x-gl-key' }, 401);
  const b = await c.req.json(); const list = Array.isArray(b) ? b : [b];
  for (const s of list) { if (!s?.slug || !okSlug(s.slug)) return c.json({ error: 'status needs slug' }, 400); setJson(s.slug, 'status', s); }
  return c.json({ ok: true, n: list.length });
});
// Beacons from the buyer page: each event carries its page's link token (t), and one address sends at most 240 events in 10 minutes.
const evRate = new Map<string, { n: number; at: number }>();
app.post('/api/events', async c => {
  let b: any; try { b = JSON.parse(await c.req.text()); } catch { return c.json({ error: 'json' }, 400); }
  const list = Array.isArray(b) ? b : [b]; let n = 0; const key = authed(c);
  if (!key) {
    const ip = (c.req.header('fly-client-ip') || c.req.header('x-forwarded-for') || 'x').split(',')[0].trim(); const r = evRate.get(ip); const nowMs = Date.now();
    const cur = r && nowMs - r.at < 600000 ? r : { n: 0, at: nowMs }; cur.n += Math.min(list.length, 10); evRate.set(ip, cur);
    if (evRate.size > 5000) for (const [k, v] of evRate) if (nowMs - v.at > 600000) evRate.delete(k);
    if (cur.n > 240) return c.json({ error: 'slow down' }, 429);
  }
  for (const e of list.slice(0, key ? 50 : 10)) { if (!key && (e?.type === 'paid' || !evOK(String(e?.slug || ''), e?.t))) continue; if (addEvent(e)) n++; }
  return c.json({ ok: true, n });
});
app.get('/api/events', c => {
  if (!authed(c)) return c.json({ error: 'not found' }, 404);
  const since = Number(c.req.query('since') || 0); const lim = Math.min(5000, Number(c.req.query('limit') || 2000));
  const rows = (db.query('SELECT e.id, e.slug, e.type, e.value, e.session, e.at, e.test, b.segment FROM events e LEFT JOIN biz b ON b.slug=e.slug WHERE e.id>? ORDER BY e.id LIMIT ?').all(since, lim) as any[]).filter(r => !hid(r.slug)).map(r => ({ ...r, test: !!r.test }));
  return c.json({ events: rows, last: rows.length ? rows[rows.length - 1].id : since });
});
app.get('/api/stats', c => authed(c) ? c.json(stats()) : c.json({ error: 'not found' }, 404));
const sandbox = () => /test|sandbox/i.test(String(creemCfg().base || ''));
const orderView = (o: any) => { const p = typeof o.payment === 'string' ? J(o.payment) : o.payment; return { id: o.id, url: o.url, agent: o.agent, status: o.status, slug: o.slug || null, payment_state: p?.state || o.payment_state || null, credits_left: p?.credits_left ?? null, sandbox: sandbox(), created_at: o.created_at }; };
app.get('/api/state', c => {
  if (!authed(c)) return c.json({ error: 'not found' }, 404);
  const rows = db.query('SELECT * FROM biz ORDER BY created_at').all() as any[];
  const last = (db.query('SELECT MAX(id) m FROM feed').get() as any).m || 0;
  return c.json({ biz: rows.filter(r => !hid(r.slug)).map(fullBiz), fleet: kvGet('fleet'), learn: kvGet('learn'), stats: stats(), orders: (db.query('SELECT * FROM orders ORDER BY created_at DESC LIMIT 12').all() as any[]).map(orderView), last, now: Date.now() });
});
app.get('/api/biz/:slug', c => { const r = getBiz(c.req.param('slug')); if (!r || (!c.req.query('lite') && !authed(c))) return c.json({ error: 'not found' }, 404); return c.req.query('lite') ? c.json({ slug: r.slug, files: Object.fromEntries(Object.entries(J(r.files) || {}).filter(([k]) => PUBLIC_MEDIA.test(k))), paid: !!r.paid_at }) : c.json(fullBiz(r)); });
app.get('/api/feed', c => {
  if (!authed(c)) return c.json({ error: 'not found' }, 404);
  const from = Number(c.req.query('from') || 0), to = Number(c.req.query('to') || 9e15);
  const rows = (db.query('SELECT id, at, kind, slug, data FROM feed WHERE id>=? AND id<=? ORDER BY id LIMIT 20000').all(from, to) as any[]).filter(r => !hid(r.slug)).map(r => ({ ...r, data: J(r.data) }));
  return c.json({ rows });
});
app.get('/api/stream', c => {
  const slug = c.req.query('slug') || undefined;
  // the buyer page listens for its own payment only (?slug=); the whole live feed is the console's
  if (slug ? !(okSlug(slug) && getBiz(slug)) : !authed(c)) return c.json({ error: 'not found' }, 404); let me: Client; let ka: any;
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(ctrl) { me = { slug, send: s => { try { ctrl.enqueue(enc.encode(s)); } catch { clients.delete(me); } } }; clients.add(me); me.send('retry: 1500\n\n: hello\n\n'); ka = setInterval(() => me.send(': ka\n\n'), 15000); },
    cancel() { clients.delete(me); clearInterval(ka); },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no', connection: 'keep-alive' } });
});
let lastFleetKept = 0;
app.post('/api/fleet', async c => { if (!authed(c)) return c.json({ error: 'key' }, 401); const b = await c.req.json(); const cur = kvGet('fleet') || {};
  // two writers: web/tools/fleet-push.ts sends {machines:[...]} (nvidia-smi), the pipeline sends its queue counters. Keep both.
  const next = Array.isArray(b.machines) ? { ...cur, ...b, at: Date.now() } : { ...cur, queue: { ...b, at: Date.now() } };
  if (!Array.isArray(next.machines)) delete next.machines;
  kvSet('fleet', next);
  // every reading goes out live; the recording keeps one every 15 s so a whole day still replays
  const keep = Date.now() - lastFleetKept > 15000; if (keep) lastFleetKept = Date.now();
  broadcast('fleet', null, next, keep); return c.json({ ok: true }); });
app.get('/api/fleet', c => !authed(c) ? c.json({ error: 'not found' }, 404) : c.json(kvGet('fleet') || { machines: [] }));
app.get('/api/learn', c => !authed(c) ? c.json({ error: 'not found' }, 404) : c.json(kvGet('learn') || { arms: [], rounds: [], note: 'no learn data posted yet' }));
app.post('/api/learn', async c => { if (!authed(c)) return c.json({ error: 'key' }, 401); const b = await c.req.json(); if (typeof b.arms === 'string') delete b.arms; const cur = kvGet('learn') || {}; const next = { ...cur, ...b, updated_at: now() }; kvSet('learn', next); broadcast('learn', null, next); return c.json({ ok: true }); });

// CREEM checkout redirect + webhook (client and signature check are the creem lane's: ../creem/index.ts)
const originOf = (c: any) => { if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, ''); const u = new URL(c.req.url); const p = c.req.header('x-forwarded-proto'); if (p) u.protocol = p.split(',')[0].trim() + ':'; return u.origin; };
function laneCfg(origin: string) { const c = creemCfg(); return creemLane.toConfig({ apiKey: c.apiKey, base: c.base, webhookSecret: c.webhookSecret, products: c.products, webUrl: origin }); }
// Launch codes are one use. Once a code has paid for a sale (or CREEM refuses it), the buyer page stops offering it.
const goCode = new Map<string, string>();
function offerUsed(slug: string, code: string) { const o = kvGet('offer:' + slug); if (o?.code && o.code === code && !o.used) kvSet('offer:' + slug, { ...o, used: true }); }
app.get('/go/:slug', async c => {
  const slug = c.req.param('slug'); const credits = slug === 'agent-credits'; const r = credits ? null : getBiz(slug); if (!credits && !r) return c.html(notFoundPage(), 404);  const plan = ['single', 'pack', 'monthly'].includes(c.req.query('plan') || '') ? c.req.query('plan')! : credits ? 'pack' : 'single';
  const cfg = creemCfg(); const origin = originOf(c);
  if (r && !(J(r.files) || {})['preview.mp4']) return c.html(notFoundPage('This ad is still rendering', 'There is nothing to buy yet. Nothing was charged.'), 409);
  if (!cfg.apiKey || !cfg.products[plan]) return c.html(notFoundPage('Checkout is not connected yet', 'The CREEM product for this plan has not been set on this server. Nothing was charged.'), 503);
  const successUrl = credits ? origin + '/api/agent' : privateLink(origin, slug) + '&paid=1';
  if (r && c.req.query('code')) goCode.set(slug, String(c.req.query('code')));
  try {
    if (creemLane?.createCheckout) { const s = await creemLane.createCheckout({ slug, plan, successUrl, discountCode: c.req.query('code') || undefined, metadata: { session: String(c.req.query('s') || '').slice(0, 60) } }, laneCfg(origin)); return c.redirect(s.url, 302); }
    const res = await fetch(cfg.base + '/v1/checkouts', { method: 'POST', headers: { 'x-api-key': cfg.apiKey, 'content-type': 'application/json' }, body: JSON.stringify({ product_id: cfg.products[plan], request_id: slug + '--' + Date.now().toString(36), success_url: successUrl, metadata: { slug, plan } }) });
    const j: any = await res.json();
    if (!res.ok || !j.checkout_url) return c.html(notFoundPage('CREEM did not open a checkout', 'Nothing was charged. ' + String(j.message || j.error || res.status).slice(0, 200)), 502);
    return c.redirect(j.checkout_url, 302);
  } catch (e: any) { console.error('checkout', e?.message);
    // a launch code that CREEM no longer takes (one use, already used): the page stops offering it and shows the list price
    const code = c.req.query('code'); if (r && code && /CREEM 400\b.*Discount/i.test(String(e?.message || ''))) { offerUsed(slug, code); const t = c.req.query('t'); return c.redirect('/v/' + slug + (t ? '?t=' + encodeURIComponent(t) : ''), 302); }
    return c.html(notFoundPage('CREEM did not open a checkout', 'Nothing was charged. Try again in a moment.'), 502); }
});
app.post('/api/creem/webhook', async c => {
  const raw = await c.req.text(); const sig = c.req.header('creem-signature') || '';
  const cfg = creemCfg(); const k = kvGet('creem') || {};
  const secrets = [cfg.webhookSecret, process.env.CREEM_CLI_WEBHOOK_SECRET, k.cliWebhookSecret].filter(Boolean) as string[];
  let action: any = null, type = '';
  if (creemLane?.handleWebhook) {
    const h = creemLane.handleWebhook(raw, sig, secrets);
    if (!h.ok) return c.json({ error: h.error }, h.status);
    action = h.action; type = h.event.eventType;
    const o: any = h.event.object || {};
    if (action.type === 'unlock') action.receipt_url = o.receipt_url || o.order?.receipt_url || o.order?.invoice_url || undefined;
  } else {
    if (!secrets.some(s => verifySig(raw, sig, s))) return c.json({ error: 'bad creem-signature' }, 401);
    let ev: any; try { ev = JSON.parse(raw); } catch { return c.json({ error: 'json' }, 400); }
    type = ev.eventType || ''; const o = ev.object || {};
    if (type === 'checkout.completed') action = { type: 'unlock', slug: o.metadata?.slug, plan: o.metadata?.plan, orderId: o.order?.id, checkoutId: o.id, licenseKey: o.license_keys?.[0]?.key, test: o.mode !== 'live' && o.mode !== 'prod' };
  }
  kvSet('creem_last_webhook', { at: now(), type, action: action?.type });
  if (action?.type === 'refund' && action.slug && getBiz(action.slug)?.paid_at) { unpay(action.slug); return c.json({ ok: true, locked: action.slug }); }
  if (action?.type === 'unlock' && action.slug && getBiz(action.slug)) { markPaid(action.slug, { test: !!action.test, order_id: action.orderId || action.checkoutId, license_key: action.licenseKey, receipt_url: action.receipt_url, plan: action.plan === 'pack5' ? 'pack' : action.plan }); return c.json({ ok: true, unlocked: action.slug }); }
  return c.json({ ok: true, action: action?.type || 'ignore' });
});
app.post('/api/admin/config', async c => { if (!authed(c)) return c.json({ error: 'key' }, 401); const b = await c.req.json(); if (b.creem) kvSet('creem', { ...(kvGet('creem') || {}), ...b.creem }); if (Array.isArray(b.hidden)) { kvSet('hidden', b.hidden.map(String)); HIDDEN = null; } if (Array.isArray(b.keenable_secrets)) kvSet('keenable_secrets', b.keenable_secrets.map(String)); if (Array.isArray(b.front)) kvSet('front', b.front.map(String)); if (Array.isArray(b.public)) kvSet('public', b.public.map(String)); if (Array.isArray(b.front_lead)) kvSet('front_lead', b.front_lead.map(String)); const cfg = creemCfg(); return c.json({ ok: true, front: kvGet('front') || [], public: kvGet('public') || [], front_lead: kvGet('front_lead') || null, hidden: kvGet('hidden') ?? (process.env.GL_HIDE ?? '').split(',').filter(Boolean), creem: { apiKey: !!cfg.apiKey, webhookSecret: !!cfg.webhookSecret, products: cfg.products, base: cfg.base } }); });
app.post('/api/admin/paid/:slug', c => { if (!authed(c)) return c.json({ error: 'key' }, 401); const r = markPaid(c.req.param('slug'), { test: true, order_id: 'manual-' + Date.now().toString(36) }); return r ? c.json({ ok: true, license_key: r.license_key }) : c.json({ error: 'not found' }, 404); });
function unpay(slug: string) { db.query('UPDATE biz SET paid_at=NULL, paid_test=0, license_key=NULL, order_id=NULL, receipt_url=NULL WHERE slug=?').run(slug); db.query("DELETE FROM events WHERE slug=? AND type='paid'").run(slug); rmSync(join(MEDIA, slug, 'final-1x1.mp4'), { force: true }); if (!hasWide(slug)) rmSync(join(MEDIA, slug, 'final-16x9.mp4'), { force: true }); broadcast('unpaid', slug, {}, false); }
app.post('/api/admin/unpay/:slug', c => { if (!authed(c)) return c.json({ error: 'key' }, 401); unpay(c.req.param('slug')); return c.json({ ok: true }); });
// buyer-facing lines for "Why this ad" (web/tools/why.ts writes them on the box through the Claude gateway): {lines: {<decision hash>: "text"}}
app.post('/api/admin/why/:slug', async c => { if (!authed(c)) return c.json({ error: 'key' }, 401); const b = await c.req.json(); kvSet('why:' + c.req.param('slug'), { ...(kvGet('why:' + c.req.param('slug')) || {}), ...(b.lines || {}) }); return c.json({ ok: true }); });
app.get('/api/unlock/:slug', c => {
  const slug = c.req.param('slug'); const r = getBiz(slug); if (!r) return c.json({ error: 'not found' }, 404);
  if (!r.paid_at) return c.json({ paid: false });
  // paid: the films, the licence key and the order go to the private link (or the console's key) only; the slug alone learns that it is sold
  if (!viewOK(c, slug)) return c.json({ paid: true, locked: true });
  const has = (n: string) => existsSync(join(MEDIA, slug, n));
  return c.json({ paid: true, test: !!r.paid_test, at: r.paid_at, license_key: r.license_key, receipt_url: r.receipt_url, order_id: r.order_id, stream: has('final.mp4') ? signedUrl(slug, 'final.mp4', 6 * 3600) : null, stream_wide: hasWide(slug) ? signedUrl(slug, 'final-16x9.mp4', 6 * 3600) : null,
    files: { '9:16': has('final.mp4') ? signedUrl(slug, 'final.mp4', 3600, true) : null, '16:9': hasWide(slug) ? signedUrl(slug, 'final-16x9.mp4', 3600, true) : null } });
});
app.get('/dl/:slug/:name', c => {
  const { slug, name } = c.req.param(); const e = Number(c.req.query('e') || 0); const s = c.req.query('s') || '';
  const r = getBiz(slug);
  // an agent that paid for an order with a credit gets the file through a link signed for that order; the owner's page stays locked
  const oid = c.req.query('o') || ''; const ord = oid ? db.query('SELECT * FROM orders WHERE id=?').get(oid) as any : null;
  const byOrder = !!ord && ord.slug === slug && ord.status === 'done' && J(ord.payment)?.state === 'paid' && name === 'final.mp4' && s === sign(slug, name + '#' + oid, e);
  if (!r || (!r.paid_at && !byOrder)) return c.text('This file unlocks when the ad is greenlit.', 402);
  if (!okPath(name) || e < Date.now() / 1000 || (!byOrder && s !== sign(slug, name, e))) return c.text('This link has expired. Open the ad page again for a fresh one.', 403);
  if (c.req.query('dl') && !byOrder) addEvent({ slug, type: 'download', session: 'dl', at: now(), test: !!r.paid_test });
  return serveFile(c.req.raw, join(MEDIA, slug, name), c.req.query('dl') ? { 'content-disposition': 'attachment; filename="' + slug + '-' + (name === 'final-16x9.mp4' ? 'ad-wide-1920x1080.mp4' : name === 'final.mp4' ? 'ad-vertical-1080x1920.mp4' : name) + '"', 'cache-control': 'private, no-store' } : { 'cache-control': 'private, no-store' });
});
app.get('/m/:slug/*', c => {
  const slug = c.req.param('slug'); const path = decodeURIComponent(c.req.path.split('/').slice(3).join('/'));
  if (!okSlug(slug) || !okPath(path)) return c.text('bad path', 400);
  if (isClean(path)) return c.text('The clean file is served only after payment.', 402);
  // public: the watermarked films and their posters; everything else in a bundle (notes, research, shots) is for the console
  if (!PUBLIC_MEDIA.test(path) && !authed(c)) return c.text('not found', 404);
  return serveFile(c.req.raw, join(MEDIA, slug, path), { 'cache-control': 'public, max-age=60' });
});

// Keenable monitor webhooks land here (hunter: `monitor create --webhook <origin>/api/keenable/monitor`). The box has no public address,
// so deliveries are verified (Standard Webhooks, secrets from POST /api/admin/config {"keenable_secrets":[...]} or KEENABLE_WEBHOOK_SECRET),
// stored, and read back by the hunter with GET /api/keenable/monitor?since=<id> (key).
db.exec('CREATE TABLE IF NOT EXISTS hooks (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, source TEXT, verified INTEGER, headers TEXT, body TEXT)');
function verifyStandardWebhook(body: string, h: Headers, secrets: string[]) {
  const id = h.get('webhook-id'), ts = h.get('webhook-timestamp'), sig = h.get('webhook-signature');
  if (!id || !ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 600) return false;
  for (const sec of secrets) {
    const key = Buffer.from(sec.replace(/^whsec_/, ''), 'base64'); const exp = createHmac('sha256', key).update(id + '.' + ts + '.' + body).digest();
    for (const part of sig.split(' ')) { const [v, b] = part.split(','); if (v === 'v1' && b) { const got = Buffer.from(b, 'base64'); if (got.length === exp.length && timingSafeEqual(got, exp)) return true; } }
  }
  return false;
}
app.post('/api/keenable/monitor', async c => {
  const body = await c.req.text(); if (body.length > 2_000_000) return c.text('too large', 413);
  const secrets = [...((kvGet('keenable_secrets') as string[] | null) || []), ...(process.env.KEENABLE_WEBHOOK_SECRET || '').split(',')].filter(Boolean);
  const ok = secrets.length ? verifyStandardWebhook(body, c.req.raw.headers, secrets) : false;
  if (secrets.length && !ok) return c.text('bad signature', 401);
  const keep: Record<string, string> = {}; for (const k of ['webhook-id', 'webhook-timestamp', 'webhook-signature', 'content-type', 'user-agent']) { const v = c.req.header(k); if (v) keep[k] = v; }
  const id = Number(db.query('INSERT INTO hooks (at, source, verified, headers, body) VALUES (?,?,?,?,?)').run(now(), 'keenable-monitor', ok ? 1 : 0, JSON.stringify(keep), body).lastInsertRowid);
  let ev: any = null; try { ev = JSON.parse(body); } catch {}
  const x = ev?.data?.result || ev?.data || {};
  broadcast('monitor', null, { id, verified: ok, event: ev?.type || null, topic: ev?.data?.monitor?.metadata?.topic || ev?.data?.monitor?.name || null, url: x.url || null, title: x.title || null, summary: typeof x.summary === 'string' ? x.summary.slice(0, 400) : null });
  return c.text('ok');
});
app.get('/api/keenable/monitor', c => { if (!authed(c)) return c.json({ error: 'key' }, 401); const since = Number(c.req.query('since') || 0);
  const rows = (db.query('SELECT * FROM hooks WHERE id>? ORDER BY id LIMIT 500').all(since) as any[]).map(r => ({ id: r.id, at: r.at, verified: !!r.verified, headers: J(r.headers), body: r.body }));
  return c.json({ deliveries: rows, last: rows.length ? rows[rows.length - 1].id : since }); });

// agents can buy too
// the order side door is off the public site (director 14:10 EET: the buyer sees a studio); with the key it still answers
// The paid order calls stay open for a paying caller (credits, orders, order status: the side door the director let stay deployed; no page loads them).
app.use('/api/agent/*', async (c, next) => { const p = c.req.path, m = c.req.method; const open = (m === 'POST' && (p === '/api/agent/credits' || p === '/api/agent/orders')) || (m === 'GET' && /^\/api\/agent\/(credits|orders)\/[^/]+$/.test(p)); if (!open && !authed(c)) return c.json({ error: 'not found' }, 404); await next(); });
app.get('/api/agent', c => authed(c) ? c.text(agentDoc(originOf(c))) : c.html(notFoundPage(), 404));
app.get('/llms.txt', c => authed(c) ? c.text(agentDoc(originOf(c))) : c.html(notFoundPage(), 404));
app.post('/api/agent/credits', async c => {
  if (!creemLane?.buyAgentCredits) return c.json({ error: 'credits are not connected on this server' }, 503);
  let b: any = {}; try { b = await c.req.json(); } catch {}
  try { return c.json(await creemLane.buyAgentCredits({ agent: b.agent, email: b.email, successUrl: originOf(c) + '/api/agent' }, laneCfg(originOf(c))), 201); } catch (e: any) { return c.json({ error: String(e?.message || e).slice(0, 200) }, 502); }
});
app.get('/api/agent/credits/:id', async c => {
  if (!creemLane?.claimAgentCredential) return c.json({ error: 'credits are not connected on this server' }, 503);
  try { const r: any = await creemLane.claimAgentCredential(c.req.param('id'), c.req.query('claim') || '', laneCfg(originOf(c))); return c.json(r, r.status === 'forbidden' ? 403 : 200); } catch (e: any) { return c.json({ error: String(e?.message || e).slice(0, 200) }, 502); }
});
app.post('/api/agent/orders', async c => {
  let b: any; try { b = await c.req.json(); } catch { return c.json({ error: 'json body: {url, agent, payment:{creem_customer_id|credits_token}}' }, 400); }
  if (!b.url || !/^https?:\/\//.test(b.url)) return c.json({ error: 'url (the business site the ad is for) is required' }, 400);
  const id = 'ord_' + randomBytes(9).toString('base64url'); let payment: any = { state: 'unpaid', method: 'creem-credits', price_credits: 1 };
  try { if (creemLane?.chargeAgentOrder) payment = await creemLane.chargeAgentOrder({ ...(b.payment || {}), order_id: id, url: b.url, authorization: c.req.header('authorization'), cfg: laneCfg(originOf(c)) }); else if (creemLane?.spendCredits && b.payment?.creem_customer_id) payment = await creemLane.spendCredits(b.payment.creem_customer_id, 1, { order_id: id }); } catch (e: any) { payment = { state: 'failed', error: String(e?.message || e).slice(0, 200) }; }
  // an order exists only once it is paid for
  if (payment?.state !== 'paid') return c.json({ error: payment?.error || 'payment required', payment, how: originOf(c) + '/api/agent' }, payment?.http_status || (payment?.state === 'failed' ? 502 : 402));
  db.query('INSERT INTO orders (id,url,agent,status,payment,created_at,updated_at) VALUES (?,?,?,?,?,?,?)').run(id, b.url, String(b.agent || c.req.header('user-agent') || 'agent').slice(0, 120), 'queued', JSON.stringify(payment), now(), now());
  broadcast('order', null, orderView({ id, url: b.url, agent: String(b.agent || c.req.header('user-agent') || 'agent').slice(0, 120), status: 'queued', payment, created_at: now() }));
  return c.json({ id, status: 'queued', payment, poll: '/api/agent/orders/' + id }, 201);
});
app.get('/api/agent/orders', c => { if (!authed(c)) return c.json({ error: 'key' }, 401); return c.json({ orders: (db.query('SELECT * FROM orders ORDER BY created_at DESC LIMIT 200').all() as any[]).map(o => ({ ...o, payment: J(o.payment) })) }); });
app.delete('/api/agent/orders/:id', c => { if (!authed(c)) return c.json({ error: 'key' }, 401); const n = db.query('DELETE FROM orders WHERE id=?').run(c.req.param('id')).changes; if (n) broadcast('order', null, { id: c.req.param('id'), gone: true }, false); return c.json({ ok: true, deleted: n }); });
app.get('/api/agent/orders/:id', c => { const o = db.query('SELECT * FROM orders WHERE id=?').get(c.req.param('id')) as any; if (!o) return c.json({ error: 'not found' }, 404); const r = o.slug ? getBiz(o.slug) : null; return c.json({ id: o.id, url: o.url, agent: o.agent, status: o.status, note: o.note || null, slug: o.slug || null, payment: J(o.payment), created_at: o.created_at, updated_at: o.updated_at, preview_url: o.slug ? '/v/' + o.slug + '?t=' + vt(o.slug) : null, page: o.slug ? privateLink(originOf(c), o.slug) : null, download: orderDl(o, originOf(c)) || (r?.paid_at ? originOf(c) + signedUrl(o.slug, 'final.mp4', 3600, true) : null) }); });
function orderDl(o: any, origin: string) { if (o.status !== 'done' || !o.slug || J(o.payment)?.state !== 'paid' || !existsSync(join(MEDIA, o.slug, 'final.mp4'))) return null; const e = Math.floor(Date.now() / 1000) + 3600; return origin + '/dl/' + o.slug + '/final.mp4?e=' + e + '&o=' + encodeURIComponent(o.id) + '&s=' + sign(o.slug, 'final.mp4#' + o.id, e) + '&dl=1'; }
app.post('/api/agent/orders/:id', async c => { if (!authed(c)) return c.json({ error: 'key' }, 401); const b = await c.req.json(); const o = db.query('SELECT * FROM orders WHERE id=?').get(c.req.param('id')) as any; if (!o) return c.json({ error: 'not found' }, 404); db.query('UPDATE orders SET status=?, slug=?, note=?, updated_at=? WHERE id=?').run(b.status || o.status, b.slug || o.slug, b.note || o.note, now(), o.id); if (b.paid && (b.slug || o.slug)) markPaid(b.slug || o.slug, { test: true, order_id: o.id, plan: 'single' }); broadcast('order', null, orderView({ ...o, status: b.status || o.status, slug: b.slug || o.slug })); return c.json({ ok: true }); });

// pages
// how the ad was made: 'presenter' (a synthetic person speaks to camera) has its own small print on the buyer page
function bundleMode(slug: string, b: any): string { let m = ''; try { m = String(JSON.parse(readFileSync(join(MEDIA, slug, 'studio.bundle.json'), 'utf8')).mode || ''); } catch {} return m || String(b.status?.mode || b.storyboard?.mode || ''); }
app.get('/v/:slug', async c => {
  let r = getBiz(c.req.param('slug')); if (!r || !r.dossier) return c.html(notFoundPage(), 404);
  // /v/SLUG shows the watermarked preview and the buy button to anyone. Only the private link /v/SLUG?t=... (or the console's key/cookie) starts the 48 h clock and, once paid, shows the clean films and the licence key.
  const byLink = tOK(r.slug, c.req.query('t')); const open = byLink || authed(c);
  // Back from CREEM: the redirect is signed, so unlock right here without waiting for the webhook.
  if (!r.paid_at && c.req.query('checkout_id') && creemLane?.unlockFromRedirect) {
    try {
      const u: any = await creemLane.unlockFromRedirect(originOf(c) + c.req.path + '?' + new URL(c.req.url).searchParams.toString(), laneCfg(originOf(c)));
      const uslug = u?.slug ?? u?.metadata?.slug;
      if (u?.ok && (!uslug || uslug === r.slug)) { markPaid(r.slug, { test: u.test !== false, order_id: u.orderId || u.checkoutId || c.req.query('order_id'), license_key: u.licenseKey, plan: u.plan === 'pack5' ? 'pack' : u.plan }); r = getBiz(r.slug); }
    } catch (e: any) { console.error('redirect unlock', e?.message); }
  }
  const b: any = fullBiz(r); const cfg = creemCfg(); b.dossier = { ...(b.dossier || {}), name: displayName(b.dossier?.name || r.slug) };
  const sold = !!r.paid_at && !open ? { test: !!r.paid_test } : null; if (sold) b.paid = null;
  // 48 h launch price (director, 13:15 EET): a real CREEM discount code per business, made by the creem lane the first time the page is opened
  let offer: any = null;
  if (!r.paid_at && b.files['preview.mp4'] && !b.standin && cfg.apiKey && cfg.products.single && creemLane?.launchOffer) {
    offer = kvGet('offer:' + r.slug);
    if (!offer && byLink) { try { offer = await Promise.race([creemLane.launchOffer(r.slug, {}, laneCfg(originOf(c))), new Promise(res => setTimeout(() => res(null), 4000))]); if (offer?.code) kvSet('offer:' + r.slug, offer); } catch (e: any) { console.error('offer', e?.message); offer = null; } }
    if (!offer?.code || offer.used || !offer.expires_at || Date.parse(offer.expires_at) < Date.now()) offer = null;
  }
  return c.html(previewPage(b, { t: open ? vt(r.slug) : et(r.slug), sold, origin: originOf(c), wide: !!b.files['preview-16x9.mp4'], paidWide: hasWide(r.slug), checkout: !!(cfg.apiKey && cfg.products.single), packs: { pack: !!cfg.products.pack, monthly: !!cfg.products.monthly }, why: kvGet('why:' + r.slug) || {}, offer, mode: bundleMode(r.slug, b) }));
});
app.get('/v/:slug/unlocked', c => c.redirect('/v/' + c.req.param('slug') + '?t=' + encodeURIComponent(c.req.query('t') || '') + '&paid=1' + (c.req.query('checkout_id') ? '&checkout_id=' + encodeURIComponent(c.req.query('checkout_id')!) : ''), 302));
// ---------- public site: front page, agent docs, MCP. The operator console lives at /ops behind the key. ----------
const critiqueOf = (slug: string) => { try { return JSON.parse(readFileSync(join(MEDIA, slug, 'critique.json'), 'utf8')); } catch { return null; } };
const passedGate = (b: any) => !!b.files['studio.bundle.json'] || b.status?.gate?.pass === true || (() => { const k = critiqueOf(b.slug); return !!k && k.pass === true && Number(k.score) >= 7.5; })();
// What the front page plays (director, 13:35 EET): the best finished ads. Studio films first (studio.bundle.json), then ads whose gate passed
// or whose critics scored 7.5 or more. Never a draft, a stand-in, a hidden slug or a business the hunter flagged as not showable (signals.show.ok === false).
// POST /api/admin/config {"front":["slug",...]} pins an exact list and order.
const FRONT_FIRST: string[] = [];   // no V1 film leads the reel any more (checker 13:05 UTC)
// RUNS/films/done.jsonl (one line per finished round: {slug, round, critic_scores, ...}) comes up through sync.ts as /m/_films/done.jsonl
// V2 (director 14:10 EET): a film is V2 when RUNS/films/done.jsonl has a line for its slug with "round":"v2-...". Its score is the mean of that line's critic_scores (the newest V2 line wins).
function filmScores() {
  const all: Record<string, number> = {}, v2: Record<string, number> = {};
  try { for (const l of readFileSync(join(MEDIA, '_films', 'done.jsonl'), 'utf8').split('\n')) { if (!l.trim()) continue; let x: any; try { x = JSON.parse(l); } catch { continue; } if (!x?.slug) continue;
    const sc = (Array.isArray(x.critic_scores) ? x.critic_scores : Object.values(x.critic_scores || {})).map(Number).filter((n: number) => n > 0); const m = sc.length ? sc.reduce((a: number, n: number) => a + n, 0) / sc.length : 0;
    const s2 = m || Number(x.your_score) || 0; if (s2) all[x.slug] = s2; if (/^v2/i.test(String(x.round ?? '')) || x.v2 === true || /^v2/i.test(String(x.version ?? ''))) v2[x.slug] = s2; } } catch {}
  return { all, v2 };
}
export type FrontAd = { slug: string; name: string; v: number; poster: boolean; tile: boolean; wide: number | null; posterWide: boolean; v2: boolean };
// The reel at / is public and plays every film of the studio reel with its watermark (director, F2 14:10 UTC: the pitch needs the reel; the pages' words were changed to say so).
// frontAds(false) is the consent-only list (a real payment, or POST /api/admin/config {"public":[...]}); nothing calls it today.
const consented = (r: any) => (!!r.paid_at && !r.paid_test) || ((kvGet('public') as string[] | null) || []).includes(r.slug);
// how much of a film is full-frame picture (sync.ts writes look.json from the clean film: picture_share 0..1, poster_t)
const lookOf = (slug: string) => { try { return JSON.parse(readFileSync(join(MEDIA, slug, 'look.json'), 'utf8')); } catch { return null; } };
function frontAds(all = true): FrontAd[] {
  // the public reel: real businesses only (sponsor and hidden films never; a flagged business never; drafts and stand-ins never)
  const rows = (db.query('SELECT * FROM biz ORDER BY created_at').all() as any[]).filter(r => !hid(r.slug) && !r.standin && r.dossier).map(fullBiz)
    .filter(b => (all || consented(getBiz(b.slug))) && b.files['preview.mp4'] && !b.status?.draft && b.dossier?.signals?.show?.ok !== false && !isSponsorRow(b.dossier || {}));
  const pin = (kvGet('front') as string[] | null) || [];
  const at = (b: any) => (b.files['studio.bundle.json'] || b.files['preview.mp4']).v || 0;
  const first = (b: any) => { const i = FRONT_FIRST.indexOf(b.slug); return i < 0 ? 99 : i; };
  const fs = filmScores(); const score = (b: any) => fs.all[b.slug] ?? Number(b.status?.gate?.score ?? critiqueOf(b.slug)?.score ?? 0);
  const wideOf = (b: any) => b.files['preview-16x9.mp4'] ? 1 : 0;   // until V2 lines exist, a gated film with its wide cut goes before a vertical-only one
  let list: any[];
  if (pin.length) list = pin.map(x => rows.find(b => b.slug === x)).filter(Boolean) as any[];
  else {
    // V2 films: the most moving picture first (look.json), then the critics' score; a film that is mostly type on colour (picture_share under 0.4) goes last. Ties by slug, so the order holds still.
    const lead = (kvGet('front_lead') as string[] | null) || ['soilofbeauty', 'ryechocolates'];
    const ps = (b: any) => { const l = lookOf(b.slug); return l && typeof l.picture_share === 'number' ? l.picture_share : 0.5; };
    const li = (b: any) => { const i = lead.indexOf(b.slug); return i < 0 ? 99 : i; };
    const v2 = rows.filter(b => fs.v2[b.slug] != null || li(b) < 99).sort((x, y) => li(x) - li(y) || Number(ps(y) >= 0.4) - Number(ps(x) >= 0.4) || fs.v2[y.slug] - fs.v2[x.slug] || ps(y) - ps(x) || (x.slug < y.slug ? -1 : 1));
    const rest = rows.filter(b => fs.v2[b.slug] == null && passedGate(b)).sort((x, y) => first(x) - first(y) || wideOf(y) - wideOf(x) || score(y) - score(x) || at(y) - at(x));
    // the founder's bar: mostly moving picture. With six or more V2 films that clear a quarter of their running time as full-frame picture, the rest stay off the reel.
    const moving = v2.filter(b => li(b) < 99 || ps(b) >= 0.25);
    list = moving.length >= 6 ? moving : v2.length >= 6 ? v2 : [...v2, ...rest];
  }
  return list.slice(0, 12).map(b => ({ slug: b.slug, name: displayName(b.dossier.name || b.slug), v: b.files['preview.mp4'].v, poster: !!b.files['poster.jpg'], tile: !!b.files['tile.mp4'], wide: b.files['preview-16x9.mp4'] ? b.files['preview-16x9.mp4'].v : null, posterWide: !!b.files['poster-16x9.jpg'], v2: fs.v2[b.slug] != null }));
}
const hostOf = (u: string) => { try { return new URL(/^https?:/i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
app.get('/', c => c.html(frontPage({ ads: frontAds(), origin: originOf(c) })));
// the private buyer link for a slug (console, reach-out drafts, the creem lane's test sale)
app.get('/api/admin/link/:slug', c => { if (!authed(c)) return c.json({ error: 'key' }, 401); const s = c.req.param('slug'); if (!getBiz(s)) return c.json({ error: 'not found' }, 404); return c.json({ slug: s, t: vt(s), url: privateLink(originOf(c), s) }); });
app.get('/api/admin/links', c => { if (!authed(c)) return c.json({ error: 'key' }, 401); const o = originOf(c); return c.json(Object.fromEntries((db.query('SELECT slug FROM biz').all() as any[]).map(r => [r.slug, privateLink(o, r.slug)]))); });
// "We may have made yours already": the owner types the site, and lands on the ad if one is finished.
app.get('/find', c => {
  if (!authed(c)) return c.redirect('/', 302);
  const h = hostOf(String(c.req.query('site') || '').trim()); if (!h) return c.redirect('/', 302);
  const r = (db.query('SELECT slug, dossier, files, standin FROM biz').all() as any[]).find(x => !x.standin && !hid(x.slug) && hostOf(J(x.dossier)?.url || '') === h && (J(x.files) || {})['preview.mp4']);
  return c.redirect(r ? '/v/' + r.slug + '?t=' + vt(r.slug) : '/', 302);
});
const AGENT_DOCS = process.env.GL_AGENT_DOCS === '1';   // the docs page with curl and the MCP endpoint are off the public site (director, 13:35 EET)
app.get('/agents', c => AGENT_DOCS ? c.html(agentsPage(originOf(c), sandbox())) : c.html(notFoundPage(), 404));
// The finished ads an agent may look at (same list as the front page) and the gate every other ad has to pass before its owner sees it.
app.get('/api/ads', c => c.json({ ads: frontAds().map(a => ({ slug: a.slug, name: a.name, preview: originOf(c) + '/m/' + a.slug + '/preview.mp4', preview_wide: a.wide ? originOf(c) + '/m/' + a.slug + '/preview-16x9.mp4' : null })) }));
app.get('/ops', c => {
  const ck = opsCookie(c);
  if (c.req.query('key')) { if (!keyOnly(c)) return c.html(notFoundPage(), 404); c.header('set-cookie', 'gl_ops=' + OPS + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800'); const q = new URL(c.req.url).searchParams; q.delete('key'); const s = q.toString(); return c.redirect('/ops' + (s ? '?' + s : ''), 302); }
  if (!ck && !authed(c)) return c.html(notFoundPage(), 404);
  // opened with the header: set the cookie too, so the console's own data calls (same origin, no header) pass
  if (!ck) c.header('set-cookie', 'gl_ops=' + OPS + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800');
  return c.html(consolePage());
});
// MCP (streamable HTTP, stateless, JSON answers): the same four calls as the HTTP API, for agents that speak MCP.
const MCP_TOOLS = [
  { name: 'buy_credits', description: 'Start a CREEM checkout for 5 video credits (EUR 349). Returns checkout_url for the owner to pay, plus checkout_id and claim_token for claim_credits.', inputSchema: { type: 'object', properties: { agent: { type: 'string', description: 'A name for your agent' } }, additionalProperties: false } },
  { name: 'claim_credits', description: 'After the owner has paid: exchange checkout_id and claim_token for the credential (gla_...) that orders are paid with.', inputSchema: { type: 'object', properties: { checkout_id: { type: 'string' }, claim_token: { type: 'string' } }, required: ['checkout_id', 'claim_token'], additionalProperties: false } },
  { name: 'order_ad', description: 'Order one finished vertical video ad for a business. Costs one credit. Returns the order id; poll order_status.', inputSchema: { type: 'object', properties: { url: { type: 'string', description: 'The website of the business the ad is for' }, credential: { type: 'string', description: 'gla_... from claim_credits' }, agent: { type: 'string' } }, required: ['url', 'credential'], additionalProperties: false } },
  { name: 'order_status', description: 'Status of an order: queued, making, done or failed. When done, page is where the ad plays.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false } },
];
app.post('/mcp', async c => {
  if (!AGENT_DOCS) return c.html(notFoundPage(), 404);
  let m: any; try { m = await c.req.json(); } catch { return c.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }, 400); }
  if (Array.isArray(m)) return c.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'send one request at a time' } }, 400);
  if (m.id === undefined || m.id === null) return c.body(null, 202);   // notifications
  const ok = (result: any) => c.json({ jsonrpc: '2.0', id: m.id, result }); const o = originOf(c);
  if (m.method === 'initialize') return ok({ protocolVersion: m.params?.protocolVersion || '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'greenlight', version: '1' }, instructions: 'Order a finished video ad for a business and pay with CREEM credits. Plain HTTP docs: ' + o + '/llms.txt' });
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: MCP_TOOLS });
  if (m.method === 'tools/call') {
    const a = m.params?.arguments || {}; const n = m.params?.name; const H: Record<string, string> = { 'content-type': 'application/json', 'x-forwarded-proto': new URL(o).protocol.replace(':', '') };
    const base = 'http://' + new URL(o).host; let r: Response;
    if (n === 'buy_credits') r = await app.request(base + '/api/agent/credits', { method: 'POST', headers: H, body: JSON.stringify({ agent: a.agent }) });
    else if (n === 'claim_credits') r = await app.request(base + '/api/agent/credits/' + encodeURIComponent(String(a.checkout_id || '')) + '?claim=' + encodeURIComponent(String(a.claim_token || '')), { headers: H });
    else if (n === 'order_ad') r = await app.request(base + '/api/agent/orders', { method: 'POST', headers: { ...H, authorization: 'Bearer ' + String(a.credential || '').replace(/^Bearer\s+/i, '') }, body: JSON.stringify({ url: a.url, agent: a.agent || 'mcp-agent' }) });
    else if (n === 'order_status') r = await app.request(base + '/api/agent/orders/' + encodeURIComponent(String(a.id || '')), { headers: H });
    else return c.json({ jsonrpc: '2.0', id: m.id, error: { code: -32602, message: 'unknown tool ' + n } });
    const text = await r.text(); return ok({ content: [{ type: 'text', text }], isError: r.status >= 400 });
  }
  return c.json({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'method not found' } });
});
app.get('/mcp', c => AGENT_DOCS ? c.text('POST JSON-RPC here (MCP, streamable HTTP). Docs: ' + originOf(c) + '/agents', 405) : c.html(notFoundPage(), 404));
app.notFound(c => c.html(notFoundPage(), 404));

// one pass at boot: tiles from an earlier version are cut again
setTimeout(() => { try { for (const r of db.query('SELECT slug, files FROM biz').all() as any[]) { const f = J(r.files) || {}; if (f['preview.mp4'] && !kvGet('tile3:' + r.slug)) mkTile(r.slug); } } catch (e) { console.error('retile', e); } }, 4000);
export default { port: PORT, hostname: '0.0.0.0', fetch: app.fetch, maxRequestBodySize: 2 * 1024 * 1024 * 1024, idleTimeout: 255 };
console.log('greenlight web on :' + PORT + ' data=' + DATA + ' creem lane=' + (creemLane ? 'loaded' : 'stand-in verify'));
