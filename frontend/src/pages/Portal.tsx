import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Business, StudioStats } from '../types';
import { posterImageUrl, tileVideoUrl } from '../data/live';
import { localMediaUrl } from '../data/localMedia';
import { clock, foundAt, hostOf, methodOf, placeOf, tradeOf } from '../data/facts';
import { STUDIO } from '../copy';
import { listOrders, listSheets, staticSheets, type Order, type Sheet, type SheetRow } from '../data/sheet';
import { byTrade, happenings, loadExtras, methodCounts, stageOf, STAGES, type Extras, type Stage } from '../data/portal';
import { inHelsinki } from '../components/PortalMap';
import '../styles/portal.css';

// The map brings its own library; it loads only when the map is opened.
const PortalMap = lazy(() => import('../components/PortalMap'));

type View = 'overview' | 'map' | 'pipeline' | 'businesses' | 'fleet' | 'money';
const VIEWS: { key: View; label: string; about: string }[] = [
  { key: 'overview', label: 'Overview', about: 'What happened today and what needs us' },
  { key: 'map', label: 'Map', about: 'Where the businesses we found are' },
  { key: 'pipeline', label: 'Pipeline', about: 'Every business in exactly one stage' },
  { key: 'businesses', label: 'Businesses', about: 'Everything found, with the evidence behind it' },
  { key: 'fleet', label: 'Fleet', about: 'The GPU machines on Verda that make the films' },
  { key: 'money', label: 'Money', about: 'Payments through CREEM, and the orders' },
];

const viewFromPath = (): View => {
  const m = /^\/portal\/([a-z]+)/.exec(window.location.pathname);
  return VIEWS.some((v) => v.key === m?.[1]) ? (m![1] as View) : 'overview';
};

const HELSINKI = 'Europe/Helsinki';
const n0 = (n: number) => n.toLocaleString('en-GB');
const usd = (n: number) => `$${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dayTime = (iso: string | number | null | undefined) => {
  if (iso === null || iso === undefined || iso === '') return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: HELSINKI })}, ${d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: HELSINKI,
  })}`;
};
const minSec = (s: number) => `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;

interface PortalProps {
  businesses: Business[];
  stats: StudioStats;
  onOpenFile: (slug: string) => void;
  onOpenLetter: (slug: string) => void;
}

/**
 * Our own console. Everything the studio does in one place: what was found and where, what stage
 * each business is in, the evidence behind each one, the machines that make the films and the money.
 * It is software and looks like it; an owner never sees it. Every figure comes from the snapshot or
 * the sheet service and says which.
 */
export default function Portal({ businesses, stats, onOpenFile, onOpenLetter }: PortalProps) {
  const [view, setView] = useState<View>(viewFromPath);
  const [picked, setPicked] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => (window.localStorage.getItem('gl.portal.theme') === 'light' ? 'light' : 'dark'));
  const [extras, setExtras] = useState<Extras>({ generated_at: null, fleet: null, orders: [] });
  // undefined: not asked yet. null: the sheet service does not answer.
  const [rows, setRows] = useState<SheetRow[] | null | undefined>(undefined);
  const [orders, setOrders] = useState<Order[]>([]);
  const [first, setFirst] = useState<Record<string, Sheet>>({});
  const search = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let live = true;
    loadExtras().then((e) => live && setExtras(e));
    staticSheets().then((s) => live && setFirst(s));
    const load = () => {
      listSheets().then((r) => live && setRows(r));
      listOrders().then((o) => live && setOrders(o));
    };
    load();
    const timer = window.setInterval(load, 8000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    document.title = `${VIEWS.find((v) => v.key === view)?.label} · ${STUDIO.name} portal`;
  }, [view]);

  useEffect(() => {
    const onPop = () => setView(viewFromPath());
    const onKey = (e: KeyboardEvent) => {
      const typing = ['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName);
      if (e.key === '/' && !typing) {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key === 'Escape') {
        setPicked(null);
        (e.target as HTMLElement)?.blur?.();
      }
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const go = (next: View) => {
    setView(next);
    const path = next === 'overview' ? '/portal' : `/portal/${next}`;
    if (window.location.pathname !== path) window.history.pushState({}, '', path);
  };

  const pickTheme = (next: 'dark' | 'light') => {
    setTheme(next);
    try {
      window.localStorage.setItem('gl.portal.theme', next);
    } catch {
      // Private mode: the choice holds for this visit.
    }
  };

  const bySlug = useMemo(() => new Map((rows || []).map((r) => [r.slug, r])), [rows]);
  const staged = useMemo(() => {
    const out: Record<Stage, Business[]> = { found: [], making: [], film: [], bought: [], failed: [] };
    for (const b of businesses) out[stageOf(b)].push(b);
    for (const k of Object.keys(out) as Stage[]) out[k].sort((a, b) => (b.signals?.score ?? 0) - (a.signals?.score ?? 0));
    return out;
  }, [businesses]);

  const subject = picked ? businesses.find((b) => b.slug === picked) || null : null;
  const snapshotAt = dayTime(extras.generated_at);
  const serviceUp = Array.isArray(rows);
  const about = VIEWS.find((v) => v.key === view)!;

  return (
    <div className="portal" data-theme={theme}>
      <aside className="po-side">
        <div className="po-brand">
          <span className="po-mark">
            <i />
            {STUDIO.name}
          </span>
          <span className="po-kind">Portal</span>
        </div>
        <nav aria-label="Portal">
          {VIEWS.map((v) => (
            <button type="button" key={v.key} className={view === v.key ? 'on' : ''} aria-current={view === v.key ? 'page' : undefined} onClick={() => go(v.key)}>
              <span>{v.label}</span>
              {v.key === 'businesses' && <em>{businesses.length}</em>}
              {v.key === 'money' && orders.length > 0 && <em>{orders.length}</em>}
            </button>
          ))}
        </nav>
        <div className="po-side-foot">
          <p>
            <i className={`po-led ${serviceUp ? 'up' : ''}`} />
            Sheet service {rows === undefined ? 'asked' : serviceUp ? 'answering' : 'not answering'}
          </p>
          <p>Snapshot {snapshotAt || 'not loaded'}</p>
          <p className="po-foot-links">
            <button type="button" onClick={() => pickTheme(theme === 'dark' ? 'light' : 'dark')}>
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
            <a href="/">Public site</a>
          </p>
        </div>
      </aside>

      <div className="po-main">
        <header className="po-top">
          <div>
            <h1>{about.label}</h1>
            <p>{about.about}</p>
          </div>
          <label className="po-search">
            <span>Find</span>
            <input
              ref={search}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (view !== 'businesses' && view !== 'pipeline') go('businesses');
              }}
              placeholder="a name, a place, a trade"
              autoComplete="off"
              spellCheck={false}
            />
            <kbd>/</kbd>
          </label>
        </header>

        <div className={`po-body po-${view}`}>
          {view === 'overview' && (
            <Overview businesses={businesses} stats={stats} staged={staged} rows={rows || []} orders={orders} onPick={setPicked} go={go} snapshotAt={snapshotAt} />
          )}
          {view === 'map' && <MapView businesses={businesses} picked={picked} onPick={setPicked} />}
          {view === 'pipeline' && <Pipeline staged={staged} query={query} onPick={setPicked} picked={picked} />}
          {view === 'businesses' && <Table businesses={businesses} bySlug={bySlug} first={first} query={query} onPick={setPicked} picked={picked} />}
          {view === 'fleet' && <FleetView extras={extras} />}
          {view === 'money' && <Money businesses={businesses} stats={stats} extras={extras} orders={orders} onPick={setPicked} />}
        </div>
      </div>

      {subject && (
        <Detail
          business={subject}
          row={bySlug.get(subject.slug) || null}
          sheet={first[subject.slug] || null}
          onClose={() => setPicked(null)}
          onOpenFile={onOpenFile}
          onOpenLetter={onOpenLetter}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- small pieces

const DOT: Record<Stage, string> = { bought: 'bought', film: 'film', making: 'making', found: 'found', failed: 'failed' };

/** A stage, as a mark and a word. The mark's shape differs per stage, so it never rests on colour alone. */
function StagePill({ stage }: { stage: Stage }) {
  return (
    <span className="po-pill">
      <i className={`po-dot ${DOT[stage]}`} />
      {STAGES.find((s) => s.key === stage)?.label}
    </span>
  );
}

function Tile({ label, value, note, children }: { label: string; value: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className="po-tile">
      <p className="po-label">{label}</p>
      <p className="po-value">{value}</p>
      {note && <p className="po-note">{note}</p>}
      {children}
    </div>
  );
}

function Panel({ title, aside, children, className = '' }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`po-panel ${className}`}>
      <header>
        <h2>{title}</h2>
        {aside && <span>{aside}</span>}
      </header>
      {children}
    </section>
  );
}

/** Ranked bars in one tone: a label, a thin bar from the left, the number. One row may be lit. */
function Bars({ rows, lit }: { rows: { label: string; n: number; title?: string }[]; lit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="po-bars">
      {rows.map((r) => (
        <div className="po-bar" key={r.label} title={r.title || `${r.label}: ${n0(r.n)}`}>
          <span>{r.label}</span>
          <span className="po-track">{r.n > 0 && <i className={r.label === lit ? 'lit' : ''} style={{ width: `${Math.max(1.5, (r.n / max) * 100)}%` }} />}</span>
          <b>{n0(r.n)}</b>
        </div>
      ))}
    </div>
  );
}

function Thumb({ business: b }: { business: Business }) {
  const src = b.has_poster ? localMediaUrl(b.slug, 'poster-s.jpg') ?? posterImageUrl(b.slug) : null;
  return (
    <span className="po-thumb" style={{ background: b.brand_primary || undefined }}>
      {src && <img src={src} alt="" loading="lazy" />}
    </span>
  );
}

// ---------------------------------------------------------------- overview

function Overview({
  businesses,
  stats,
  staged,
  rows,
  orders,
  onPick,
  go,
  snapshotAt,
}: {
  businesses: Business[];
  stats: StudioStats;
  staged: Record<Stage, Business[]>;
  rows: SheetRow[];
  orders: Order[];
  onPick: (slug: string) => void;
  go: (v: View) => void;
  snapshotAt: string;
}) {
  const films = businesses.filter((b) => b.has_preview).length;
  const paid = businesses.filter((b) => b.paid);
  const allTest = paid.length > 0 && paid.every((b) => b.paid?.test);
  const lookups = businesses.reduce((n, b) => n + (b.keenable?.calls ?? 0), 0);
  const lookupCost = businesses.reduce((n, b) => n + (b.keenable?.cost_usd ?? 0), 0);
  const feed = useMemo(() => happenings(businesses, rows, orders).slice(0, 60), [businesses, rows, orders]);
  const methods = useMemo(() => methodCounts(businesses), [businesses]);
  const trades = useMemo(() => byTrade(businesses).slice(0, 8), [businesses]);

  const waiting = rows.filter((r) => r.waiting > 0);
  const weak = rows.filter((r) => r.confidence === 'weak').length;
  const name = (slug: string) => businesses.find((b) => b.slug === slug)?.name || slug;

  return (
    <>
      <div className="po-tiles">
        <Tile label="Businesses found" value={n0(businesses.length)} note={`${n0(businesses.filter(inHelsinki).length)} in Helsinki and Espoo`} />
        <Tile label="Films made" value={n0(films)} note={`${staged.making.length} in production, ${staged.failed.length} failed`} />
        <Tile label="Bought" value={n0(paid.length)} note={allTest ? 'Test payments, no real owner yet' : `${n0(paid.length * 99)} € through CREEM`} />
        <Tile label="Keenable lookups" value={n0(lookups)} note={`${usd(lookupCost)} in total, ${usd(lookupCost / Math.max(1, businesses.length))} a business`} />
        {typeof stats.avg_cost_usd_per_ad === 'number' && (
          <Tile
            label="Cost of a film"
            value={usd(stats.avg_cost_usd_per_ad)}
            note={`Mean of ${stats.measured_ads ?? 0} measured${typeof stats.avg_seconds_per_ad === 'number' ? `, ${minSec(stats.avg_seconds_per_ad)} each` : ''}`}
          />
        )}
        <Tile label="Price of an ad" value="99 €" note="One payment, one checkout" />
      </div>

      <div className="po-grid">
        <Panel title="Needs us" aside={`${orders.length + waiting.length + staged.failed.length} open`}>
          <ul className="po-todo">
            {orders.map((o) => (
              <li key={o.at + o.url}>
                <time>{clock(o.at)}</time>
                <span>
                  <b>Asked for an ad</b> {o.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
                  <small>Nothing starts a film from an order yet. Answer to {o.contact}</small>
                </span>
              </li>
            ))}
            {waiting.map((r) => (
              <li key={r.slug}>
                <time>{clock(r.changedAt)}</time>
                <button type="button" onClick={() => onPick(r.slug)}>
                  <b>Change waiting for a re-cut</b> {name(r.slug)}
                  <small>
                    {r.waiting} of {r.edits} {r.edits === 1 ? 'change' : 'changes'} could not be cut on this machine
                  </small>
                </button>
              </li>
            ))}
            {staged.failed.map((b) => (
              <li key={b.slug}>
                <time>{clock(b.status?.updated_at)}</time>
                <button type="button" onClick={() => onPick(b.slug)}>
                  <b>Film failed</b> {b.name}
                  <small>{b.status?.note || 'No reason was recorded'}</small>
                </button>
              </li>
            ))}
            {weak > 0 && (
              <li>
                <time />
                <button type="button" onClick={() => go('businesses')}>
                  <b>{weak} sheets are weak</b>
                  <small>No current line of the owner's own could be quoted, so their letters open without one</small>
                </button>
              </li>
            )}
            {orders.length + waiting.length + staged.failed.length + weak === 0 && <li className="po-empty">Nothing is waiting.</li>}
          </ul>
        </Panel>

        <Panel title="Pipeline" aside={<button type="button" onClick={() => go('pipeline')}>Open</button>}>
          <Bars rows={STAGES.map((s) => ({ label: s.label, n: staged[s.key].length, title: `${s.label}: ${staged[s.key].length}. ${s.means}` }))} lit="Bought" />
        </Panel>

        <Panel title="Today" aside="Newest first, Helsinki time" className="po-tall">
          <ul className="po-feed">
            {feed.map((h, i) => (
              <li key={h.at + h.title + i} className={`k-${h.kind}`}>
                <time>{clock(h.at)}</time>
                <i />
                {h.slug ? (
                  <button type="button" onClick={() => onPick(h.slug as string)}>
                    <b>{h.title}</b>
                    {h.detail && <small>{h.detail}</small>}
                  </button>
                ) : (
                  <span>
                    <b>{h.title}</b>
                    {h.detail && <small>{h.detail}</small>}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="How they were read" aside="Facts kept, by Keenable method">
          <Bars rows={methods.map((m) => ({ label: m.method, n: m.n }))} />
          <p className="po-foot">
            {n0(lookups)} lookups produced {n0(methods.reduce((n, m) => n + m.n, 0))} kept facts across {n0(businesses.length)} businesses.
          </p>
        </Panel>

        <Panel title="By trade" aside="Found, of which filmed">
          <div className="po-bars">
            {trades.map((t) => {
              const max = Math.max(1, ...trades.map((x) => x.found));
              return (
                <div className="po-bar" key={t.trade} title={`${t.trade}: ${t.found} found, ${t.films} filmed, ${t.bought} bought`}>
                  <span>{t.trade}</span>
                  <span className="po-track">
                    <i className="dim" style={{ width: `${(t.found / max) * 100}%` }} />
                    {t.films > 0 && <i className="over" style={{ width: `${(t.films / max) * 100}%` }} />}
                  </span>
                  <b>
                    {t.found} <small>/ {t.films}</small>
                  </b>
                </div>
              );
            })}
          </div>
          <p className="po-foot">The full bar is businesses found; the solid part is those with a finished film.</p>
        </Panel>
      </div>
      <p className="po-source">Figures are from the snapshot of {snapshotAt || 'today'} and, where an owner's change is named, from the sheet service now.</p>
    </>
  );
}

// ---------------------------------------------------------------- map

function MapView({ businesses, picked, onPick }: { businesses: Business[]; picked: string | null; onPick: (slug: string) => void }) {
  const [tilted, setTilted] = useState(true);
  const placed = businesses.filter(inHelsinki);
  const elsewhere = businesses.filter((b) => !inHelsinki(b));
  const counts = STAGES.map((s) => ({ ...s, n: placed.filter((b) => stageOf(b) === s.key).length }));
  return (
    <div className="po-mapwrap">
      <Suspense fallback={<div className="pm-map pm-wait">Loading the map</div>}>
        <PortalMap businesses={businesses} selected={picked} onSelect={onPick} tilted={tilted} />
      </Suspense>
      <div className="po-maplegend">
        <p className="po-label">{placed.length} businesses on the map</p>
        {counts.map((s) => (
          <p key={s.key}>
            <i className={`po-dot ${DOT[s.key]}`} />
            {s.label}
            <b>{s.n}</b>
          </p>
        ))}
        {elsewhere.length > 0 && (
          <p className="po-else">
            {elsewhere.length} more are not on this map:{' '}
            {elsewhere.map((b, i) => (
              <span key={b.slug}>
                {i > 0 && ', '}
                <button type="button" onClick={() => onPick(b.slug)}>
                  {b.name}
                </button>
              </span>
            ))}
          </p>
        )}
      </div>
      <div className="po-mapkeys">
        <button type="button" className={tilted ? 'on' : ''} aria-pressed={tilted} onClick={() => setTilted(true)}>
          3D
        </button>
        <button type="button" className={!tilted ? 'on' : ''} aria-pressed={!tilted} onClick={() => setTilted(false)}>
          Flat
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- pipeline

function matches(b: Business, q: string): boolean {
  if (!q) return true;
  const hay = [b.name, b.slug, placeOf(b), tradeOf(b, 'en'), b.city, stageOf(b)].join(' ').toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w));
}

function Pipeline({ staged, query, onPick, picked }: { staged: Record<Stage, Business[]>; query: string; onPick: (slug: string) => void; picked: string | null }) {
  const q = query.trim().toLowerCase();
  return (
    <div className="po-board">
      {STAGES.map((s) => {
        const list = staged[s.key].filter((b) => matches(b, q));
        return (
          <section key={s.key}>
            <header>
              <h2>
                <i className={`po-dot ${DOT[s.key]}`} />
                {s.label}
                <b>{list.length}</b>
              </h2>
              <p>{s.means}</p>
            </header>
            <div className="po-cards">
              {list.map((b) => (
                <button type="button" key={b.slug} className={`po-card ${picked === b.slug ? 'on' : ''}`} onClick={() => onPick(b.slug)}>
                  <Thumb business={b} />
                  <span>
                    <b>{b.name}</b>
                    <small>{[placeOf(b), tradeOf(b, 'en')].filter(Boolean).join(' · ')}</small>
                  </span>
                  <em title="The hunter's score, 0 to 100">{b.signals?.score ?? ''}</em>
                </button>
              ))}
              {list.length === 0 && <p className="po-empty">None</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- the table

type SortKey = 'name' | 'stage' | 'score' | 'lookups' | 'found';
const STAGE_RANK: Record<Stage, number> = { bought: 0, film: 1, making: 2, found: 3, failed: 4 };

function Table({
  businesses,
  bySlug,
  first,
  query,
  onPick,
  picked,
}: {
  businesses: Business[];
  bySlug: Map<string, SheetRow>;
  first: Record<string, Sheet>;
  query: string;
  onPick: (slug: string) => void;
  picked: string | null;
}) {
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: 'stage', down: false });
  const q = query.trim().toLowerCase();
  const list = useMemo(() => {
    const value = (b: Business): string | number =>
      sort.key === 'name'
        ? b.name.toLowerCase()
        : sort.key === 'stage'
        ? STAGE_RANK[stageOf(b)] * 1000 - (b.signals?.score ?? 0)
        : sort.key === 'score'
        ? b.signals?.score ?? 0
        : sort.key === 'lookups'
        ? b.keenable?.calls ?? 0
        : foundAt(b) || '';
    const out = businesses.filter((b) => matches(b, q));
    out.sort((a, b) => {
      const x = value(a);
      const y = value(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return sort.down ? -c : c;
    });
    return out;
  }, [businesses, q, sort]);

  const head = (key: SortKey, label: string, numeric = false) => (
    <th className={numeric ? 'num' : ''} aria-sort={sort.key === key ? (sort.down ? 'descending' : 'ascending') : 'none'}>
      <button type="button" onClick={() => setSort((s) => ({ key, down: s.key === key ? !s.down : numeric }))}>
        {label}
        {sort.key === key && <span aria-hidden>{sort.down ? ' ↓' : ' ↑'}</span>}
      </button>
    </th>
  );

  return (
    <div className="po-tablewrap">
      <p className="po-count">
        {list.length} of {businesses.length} businesses{q && `, matching “${query.trim()}”`}
      </p>
      <table className="po-table">
        <thead>
          <tr>
            {head('name', 'Business')}
            {head('stage', 'Stage')}
            {head('score', 'Score', true)}
            <th className="num">Photos</th>
            <th className="num">Quotes</th>
            <th>Their own ads</th>
            {head('lookups', 'Lookups', true)}
            <th>What they are pushing</th>
            <th>Owner</th>
            {head('found', 'Found', true)}
          </tr>
        </thead>
        <tbody>
          {list.map((b) => {
            const row = bySlug.get(b.slug);
            const sheet = first[b.slug];
            const pushing = row ? row.pushing : sheet?.pushing?.text ?? null;
            const hasSheet = Boolean(row || sheet);
            return (
              <tr key={b.slug} className={picked === b.slug ? 'on' : ''} onClick={() => onPick(b.slug)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onPick(b.slug)}>
                <td className="po-who">
                  <Thumb business={b} />
                  <span>
                    <b>{b.name}</b>
                    <small>{[placeOf(b), tradeOf(b, 'en')].filter(Boolean).join(' · ')}</small>
                  </span>
                </td>
                <td>
                  <StagePill stage={stageOf(b)} />
                </td>
                <td className="num">{b.signals?.score ?? ''}</td>
                <td className="num">{b.signals?.usable_photos ?? (b.photos || []).length}</td>
                <td className="num">{(b.reviews || []).length}</td>
                <td>{b.own_ads ? (b.own_ads.running > 0 ? `${b.own_ads.running} running${b.own_ads.has_video_ads ? ', with video' : ', no video'}` : 'None running') : ''}</td>
                <td className="num">{b.keenable?.calls ?? ''}</td>
                <td className="po-push">{pushing ? `“${pushing}”` : <span className="po-quiet">{hasSheet ? 'Nothing current found' : 'No sheet'}</span>}</td>
                <td>{row && row.edits > 0 ? `${row.edits} ${row.edits === 1 ? 'change' : 'changes'}` : ''}</td>
                <td className="num">{clock(foundAt(b))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- fleet

function Meter({ value, max, unit, hot }: { value: number; max: number; unit: string; hot?: boolean }) {
  const share = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <span className="po-meter" title={`${n0(Math.round(value))} of ${n0(Math.round(max))} ${unit}`}>
      <span className="po-track">{share > 0 && <i className={hot ? 'hot' : ''} style={{ width: `${Math.max(2, share * 100)}%` }} />}</span>
      <b>{Math.round(share * 100)}%</b>
    </span>
  );
}

function FleetView({ extras }: { extras: Extras }) {
  const f = extras.fleet;
  if (!f) return <p className="po-empty">The snapshot holds no fleet record.</p>;
  const up = f.machines.filter((m) => m.up);
  const perHour = up.reduce((n, m) => n + m.usd_per_h, 0);
  return (
    <>
      <div className="po-tiles">
        <Tile label="Machines up" value={`${up.length} of ${f.machines.length}`} note={`${f.machines.filter((m) => m.serving).length} serving a model`} />
        <Tile label="Running cost" value={`${usd(perHour)} an hour`} note="Sum of the machines that are up" />
        <Tile label="Shots" value={n0(f.done)} note={`${f.failed} failed, ${f.running} running, ${f.queued} queued`} />
        <Tile label="Ads in the queue" value={n0(f.ads_total)} note={`${f.ads_running} being made`} />
      </div>
      <Panel title="Machines" aside={`nvidia-smi, read ${dayTime(f.at)}`}>
        <table className="po-table">
          <thead>
            <tr>
              <th>Machine</th>
              <th>Job</th>
              <th>GPU</th>
              <th>State</th>
              <th>GPU in use</th>
              <th>Memory in use</th>
              <th className="num">Power</th>
              <th className="num">Temp</th>
              <th className="num">Per hour</th>
            </tr>
          </thead>
          <tbody>
            {f.machines.map((m) => (
              <tr key={m.name}>
                <td>
                  <b className="po-mono">{m.name}</b>
                </td>
                <td>
                  {m.role}
                  <small className="po-under">{m.lane}</small>
                </td>
                <td>{m.gpus > 1 ? `${m.gpus} × ` : ''}{m.gpu}</td>
                <td>
                  <span className="po-pill">
                    <i className={`po-dot ${m.up ? (m.serving ? 'bought' : 'film') : 'failed'}`} />
                    {m.up ? (m.serving ? `Serving${m.engine ? ` ${m.engine}` : ''}` : 'Up, idle') : 'Down'}
                  </span>
                </td>
                <td>
                  <Meter value={m.util} max={100} unit="percent" />
                </td>
                <td>
                  <Meter value={m.mem_used} max={m.mem_total} unit="MiB" hot={m.mem_total > 0 && m.mem_used / m.mem_total > 0.9} />
                </td>
                <td className="num">{Math.round(m.power_w)} W</td>
                <td className="num">{m.temp} °C</td>
                <td className="num">{usd(m.usd_per_h)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      <p className="po-source">This is the fleet as the snapshot recorded it, not a live reading. Several of these machines have since been deleted.</p>
    </>
  );
}

// ---------------------------------------------------------------- money

function Money({ businesses, stats, extras, orders, onPick }: { businesses: Business[]; stats: StudioStats; extras: Extras; orders: Order[]; onPick: (slug: string) => void }) {
  const paid = businesses.filter((b) => b.paid).sort((a, b) => (b.paid?.at || '').localeCompare(a.paid?.at || ''));
  const allTest = paid.length > 0 && paid.every((b) => b.paid?.test);
  const events = stats.events || [];
  const funnel = [
    { label: 'Page opened', type: 'open' },
    { label: 'Film played', type: 'play' },
    { label: 'Checkout started', type: 'checkout_start' },
    { label: 'Paid', type: 'paid' },
  ]
    .map((s) => ({ label: s.label, n: events.find((e) => e.type === s.type)?.n ?? 0, test: events.find((e) => e.type === s.type)?.test ?? 0 }))
    .filter((s) => events.length > 0 || s.n > 0);
  const everyEventTest = funnel.length > 0 && funnel.every((s) => s.n === s.test);

  return (
    <>
      <div className="po-tiles">
        <Tile label="Ads bought" value={n0(paid.length)} note={allTest ? 'All test payments' : undefined} />
        <Tile label="Taken through CREEM" value={`${n0(paid.length * 99)} €`} note={allTest ? 'Test mode: no money moved' : undefined} />
        <Tile label="Real owners who paid" value={n0(paid.filter((b) => !b.paid?.test).length)} note="Nothing has been sent to an owner" />
        <Tile label="Asked for an ad" value={n0(orders.length)} note="Through the landing page's form" />
      </div>
      <div className="po-grid po-two">
        <Panel title="Payments" aside="CREEM">
          <table className="po-table">
            <thead>
              <tr>
                <th>Business</th>
                <th>When</th>
                <th className="num">Amount</th>
                <th>Kind</th>
                <th>Licence key</th>
              </tr>
            </thead>
            <tbody>
              {paid.map((b) => (
                <tr key={b.slug} onClick={() => onPick(b.slug)} tabIndex={0}>
                  <td>
                    <b>{b.name}</b>
                  </td>
                  <td>{dayTime(b.paid?.at)}</td>
                  <td className="num">99 €</td>
                  <td>{b.paid?.test ? 'Test payment' : 'Payment'}</td>
                  <td className="po-mono">{b.paid?.license_key || ''}</td>
                </tr>
              ))}
              {paid.length === 0 && (
                <tr>
                  <td colSpan={5} className="po-empty">
                    No payment yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Panel>

        {funnel.length > 0 && (
          <Panel title="On the owners' pages" aside={everyEventTest ? 'All from our own tests' : 'Events on the live site'}>
            <Bars rows={funnel.map((s) => ({ label: s.label, n: s.n }))} lit="Paid" />
            <p className="po-foot">Counted by the live site up to the snapshot. No owner has been sent a page, so these are our own visits.</p>
          </Panel>
        )}

        <Panel title="Asked for an ad" aside="Landing page form, sheet service">
          <table className="po-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Website</th>
                <th>Answer to</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.at + o.url}>
                  <td>{dayTime(o.at)}</td>
                  <td>{o.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</td>
                  <td>{o.contact}</td>
                  <td>{o.note}</td>
                </tr>
              ))}
              {orders.length === 0 && (
                <tr>
                  <td colSpan={4} className="po-empty">
                    Nobody has asked yet, or the sheet service is not answering.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Panel>

        <Panel title="Ordered by an agent" aside="Agent API, sandbox">
          <table className="po-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Website</th>
                <th>Agent</th>
                <th>Order</th>
                <th>Payment</th>
                <th className="num">Credits left</th>
              </tr>
            </thead>
            <tbody>
              {extras.orders.map((o) => (
                <tr key={o.id} onClick={() => businesses.some((b) => b.slug === o.slug) && onPick(o.slug)} tabIndex={0}>
                  <td>{dayTime(o.created_at)}</td>
                  <td>{hostOf(o.url)}</td>
                  <td className="po-mono">{o.agent}</td>
                  <td>{o.status}</td>
                  <td>
                    {o.payment_state}
                    {o.sandbox ? ', sandbox' : ''}
                  </td>
                  <td className="num">{o.credits_left}</td>
                </tr>
              ))}
              {extras.orders.length === 0 && (
                <tr>
                  <td colSpan={6} className="po-empty">
                    The snapshot holds no agent orders.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Panel>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- one business, beside whatever is open

function Detail({
  business: b,
  row,
  sheet,
  onClose,
  onOpenFile,
  onOpenLetter,
}: {
  business: Business;
  row: SheetRow | null;
  sheet: Sheet | null;
  onClose: () => void;
  onOpenFile: (slug: string) => void;
  onOpenLetter: (slug: string) => void;
}) {
  const stage = stageOf(b);
  const pushing = row ? row.pushing : sheet?.pushing?.text ?? null;
  const confidence = row?.confidence ?? sheet?.confidence ?? null;
  const reads = [...(b.evidence || [])].sort((x, y) => (x.fetched_at || '').localeCompare(y.fetched_at || ''));
  return (
    <aside className="po-detail" aria-label={b.name}>
      <header>
        <div>
          <h2>{b.name}</h2>
          <p>{[placeOf(b) || b.city, tradeOf(b, 'en'), b.founded ? `since ${b.founded}` : ''].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close">
          Close
        </button>
      </header>

      <div className="po-detail-body">
        <div className="po-d-top">
          {b.has_preview ? (
            <video key={b.slug} src={tileVideoUrl(b.slug)} poster={posterImageUrl(b.slug)} autoPlay loop muted playsInline />
          ) : (
            <div className="po-nofilm" style={{ background: b.brand_primary || undefined }}>
              No film
            </div>
          )}
          <dl>
            <div>
              <dt>Stage</dt>
              <dd>
                <StagePill stage={stage} />
              </dd>
            </div>
            <div>
              <dt>Score</dt>
              <dd>
                <Meter value={b.signals?.score ?? 0} max={100} unit="points" />
              </dd>
            </div>
            <div>
              <dt>Keenable</dt>
              <dd>
                {b.keenable?.calls ?? 0} lookups, {usd(b.keenable?.cost_usd ?? 0)}, {Math.round(b.keenable?.seconds ?? 0)} s
              </dd>
            </div>
            <div>
              <dt>Found</dt>
              <dd>{dayTime(foundAt(b))}</dd>
            </div>
            {b.paid && (
              <div>
                <dt>Bought</dt>
                <dd>
                  {dayTime(b.paid.at)}
                  {b.paid.test ? ', test payment' : ''}
                </dd>
              </div>
            )}
          </dl>
        </div>

        <p className="po-d-actions">
          <button type="button" className="po-btn" onClick={() => onOpenFile(b.slug)}>
            Open the full file
          </button>
          {b.has_preview && (
            <button type="button" className="po-btn" onClick={() => onOpenLetter(b.slug)}>
              Owner's page
            </button>
          )}
          {b.url && (
            <a className="po-btn" href={b.url} target="_blank" rel="noopener">
              {hostOf(b.url)}
            </a>
          )}
        </p>

        <h3>Why it qualified</h3>
        <ul className="po-why">
          {(b.signals?.why || []).map((w) => (
            <li key={w}>{w}</li>
          ))}
          {(b.signals?.why || []).length === 0 && <li className="po-quiet">No reasons were recorded.</li>}
        </ul>

        <h3>What they are pushing now</h3>
        <p className="po-d-line">
          {pushing ? `“${pushing}”` : <span className="po-quiet">{confidence ? 'Nothing current found on their site.' : 'No sheet has been inferred.'}</span>}
          {confidence && <small>{confidence === 'inferred' ? 'Sheet rests on their own published line' : 'Sheet is weak'}</small>}
        </p>
        {row && row.edits > 0 && (
          <p className="po-d-line">
            The owner has made {row.edits} {row.edits === 1 ? 'change' : 'changes'}
            <small>
              {row.lastTake?.status === 'ready' ? `Last one re-cut in ${Math.round(row.lastTake.seconds * 10) / 10} s` : row.waiting > 0 ? `${row.waiting} waiting for a re-cut` : 'Recorded'}
              {row.changedAt ? `, ${dayTime(row.changedAt)}` : ''}
            </small>
          </p>
        )}

        <h3>
          Read with Keenable <span>{reads.length} facts kept</span>
        </h3>
        <ul className="po-reads">
          {reads.map((e) => (
            <li key={e.id}>
              <time>{clock(e.fetched_at)}</time>
              <span>
                {e.claim}
                <small>
                  {methodOf(e.via)} ·{' '}
                  <a href={e.source_url} target="_blank" rel="noopener">
                    {hostOf(e.source_url) || e.source}
                  </a>
                </small>
              </span>
            </li>
          ))}
        </ul>

        {(b.reviews || []).length > 0 && (
          <>
            <h3>
              What customers say <span>{b.reviews.length} quotes</span>
            </h3>
            <ul className="po-quotes">
              {b.reviews.slice(0, 4).map((r, i) => (
                <li key={i}>
                  “{r.quote}”<small>{[/^customer$/i.test(r.author || '') ? '' : r.author, r.source].filter(Boolean).join(', ')}</small>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </aside>
  );
}
