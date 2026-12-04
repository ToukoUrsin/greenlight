import { useEffect, useMemo, useRef, useState } from 'react';
import type { Business, StudioStats } from '../types';
import { STUDIO } from '../copy';
import { getLive, listOrders, listSheets, staticSheets, type Live, type Order, type Sheet, type SheetRow } from '../data/sheet';
import { buildTimeline, joinBusinesses, loadExtras, type Extras, type Timeline } from '../data/portal';
import { loadLearning, loadNumbers, loadRevisions, loadWorld, type Learning, type Numbers, type Revisions, type World } from '../data/world';
import { Today } from '../portal/Today';
import { PipelineView } from '../portal/PipelineView';
import { BusinessesView } from '../portal/BusinessesView';
import { Customers } from '../portal/Customers';
import { Money } from '../portal/Money';
import { Detail } from '../portal/Detail';
import { hm } from '../portal/bits';
import '../styles/portal.css';

type View = 'today' | 'pipeline' | 'businesses' | 'customers' | 'money';
const VIEWS: { key: View; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'pipeline', label: 'Pipeline' },
  { key: 'businesses', label: 'Businesses' },
  { key: 'customers', label: 'Customers' },
  { key: 'money', label: 'Money' },
];

const viewFromPath = (): View => {
  const m = /^\/portal\/([a-z]+)/.exec(window.location.pathname);
  return VIEWS.some((v) => v.key === m?.[1]) ? (m![1] as View) : 'today';
};

interface PortalProps {
  businesses: Business[];
  stats: StudioStats;
  onOpenFile: (slug: string) => void;
  onOpenLetter: (slug: string) => void;
}

/**
 * Our internal tool. Not written for a visitor: labels, numbers, queues and links.
 * Today (the queue and the day's counts), Pipeline (where things get stuck, cost, time, quality),
 * Businesses (the list and each file), Customers (owner changes and the learning loop), Money.
 */
export default function Portal({ businesses, stats, onOpenFile, onOpenLetter }: PortalProps) {
  const [view, setView] = useState<View>(viewFromPath);
  const [picked, setPicked] = useState<string | null>(() => new URLSearchParams(window.location.search).get('b'));
  const [query, setQuery] = useState('');
  const [world, setWorld] = useState<World | null>(null);
  const [learning, setLearning] = useState<Learning | null>(null);
  const [numbers, setNumbers] = useState<Numbers | null>(null);
  const [revisions, setRevisions] = useState<Revisions | null>(null);
  const [extras, setExtras] = useState<Extras>({ generated_at: null, fleet: null, orders: [] });
  // undefined: not asked yet. null: the sheet service does not answer.
  const [rows, setRows] = useState<SheetRow[] | null | undefined>(undefined);
  const [orders, setOrders] = useState<Order[]>([]);
  const [first, setFirst] = useState<Record<string, Sheet>>({});
  const [live, setLive] = useState<Live | null>(null);
  // The replay of the real day: the moment being shown (null means now), whether it runs, and how fast.
  const [replay, setReplay] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(600);
  const search = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let live = true;
    loadWorld().then((w) => live && setWorld(w));
    loadLearning().then((l) => live && setLearning(l));
    loadNumbers().then((n) => live && setNumbers(n));
    loadRevisions().then((r) => live && setRevisions(r));
    loadExtras().then((e) => live && setExtras(e));
    staticSheets().then((s) => live && setFirst(s));
    const load = () => {
      listSheets().then((r) => live && setRows(r));
      listOrders().then((o) => live && setOrders(o));
    };
    load();
    const timer = window.setInterval(load, 8000);
    // What the owners' pages are doing right now: asked every second, so a change or a payment shows as it happens.
    let seen = '';
    const beat = () =>
      getLive().then((now) => {
        if (!live) return;
        setLive(now);
        // A job finishing or a payment landing changes the lists above: read them again at once.
        const mark = now ? `${now.jobs.filter((j) => j.done).length}:${now.payments.length}:${now.payments[0]?.at || ''}` : '';
        if (mark !== seen) {
          seen = mark;
          load();
        }
      });
    beat();
    const pulse = window.setInterval(beat, 1000);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.clearInterval(pulse);
    };
  }, []);

  useEffect(() => {
    document.title = `${VIEWS.find((v) => v.key === view)?.label} · ${STUDIO.name}`;
  }, [view]);

  useEffect(() => {
    const onPop = () => {
      setView(viewFromPath());
      setPicked(new URLSearchParams(window.location.search).get('b'));
    };
    const onKey = (e: KeyboardEvent) => {
      const typing = ['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName);
      if (e.key === '/' && !typing) {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key === 'Escape') {
        pick(null);
        (e.target as HTMLElement)?.blur?.();
      }
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The address holds the place and the open business, so a link to either can be passed on.
  const address = (v: View, slug: string | null) => `${v === 'today' ? '/portal' : `/portal/${v}`}${slug ? `?b=${encodeURIComponent(slug)}` : ''}`;
  const go = (next: View) => {
    setView(next);
    window.history.pushState({}, '', address(next, picked));
    document.querySelector('.po-body')?.scrollTo(0, 0);
  };
  const pick = (slug: string | null) => {
    setPicked(slug);
    window.history.replaceState({}, '', address(viewFromPath(), slug));
  };

  // A payment the sheet service holds counts here even if this tab's snapshot does not know it yet.
  const paidKey = (live?.payments || []).map((p) => `${p.slug}@${p.at}`).join(',');
  const list = useMemo(() => {
    const paid = new Map((live?.payments || []).map((p) => [p.slug, p]));
    const merged = businesses.map((b) => (!b.paid && paid.has(b.slug) ? { ...b, paid: { at: paid.get(b.slug)!.at, test: paid.get(b.slug)!.test, license_key: paid.get(b.slug)!.license_key } } : b));
    return joinBusinesses(merged, world);
  }, [businesses, world, paidKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const timeline = useMemo(() => (world?.day ? buildTimeline(world.day.events) : null), [world]);

  // The replay clock: the day's own log played forward at a multiple of real time, ten steps a second.
  useEffect(() => {
    if (!playing || !timeline) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      setReplay((t) => {
        const next = (t ?? timeline.start) + dt * speed;
        if (next >= timeline.end) {
          setPlaying(false);
          return timeline.end;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(timer);
  }, [playing, speed, timeline]);
  const bySlug = useMemo(() => new Map((rows || []).map((r) => [r.slug, r])), [rows]);
  const subject = picked ? list.find((b) => b.slug === picked) || null : null;

  return (
    <div className={`portal ${subject ? 'with-detail' : ''}`}>
      <header className="po-top">
        <a className="mark" href="/portal" onClick={(e) => (e.preventDefault(), go('today'))}>
          <i />
          {STUDIO.name}
        </a>
        <nav aria-label="Our own pages">
          {VIEWS.map((v) => (
            <button type="button" key={v.key} className={view === v.key ? 'on' : ''} aria-current={view === v.key ? 'page' : undefined} onClick={() => go(v.key)}>
              {v.label}
            </button>
          ))}
        </nav>
        <label className="po-search">
          <input
            ref={search}
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (view !== 'businesses') go('businesses');
            }}
            placeholder="Find a business"
            aria-label="Find a business by name, place or trade"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
      </header>

      <main className="po-body">
        <div className={`po-page po-${view}`}>
          {view === 'today' && (
            <Today list={list} world={world} timeline={timeline} rows={rows || []} orders={orders} learning={learning} numbers={numbers} live={live} replay={replay} go={go} onPick={pick} />
          )}
          {view === 'pipeline' && (
            <PipelineView list={list} world={world} timeline={timeline} learning={learning} numbers={numbers} revisions={revisions} rows={rows || []} replay={replay} onPick={pick} />
          )}
          {view === 'businesses' && <BusinessesView list={list} bySlug={bySlug} first={first} query={query} picked={picked} timeline={timeline} replay={replay} onPick={pick} />}
          {view === 'customers' && <Customers list={list} rows={rows || []} learning={learning} onPick={pick} />}
          {view === 'money' && <Money list={list} stats={stats} extras={extras} orders={orders} numbers={numbers} onPick={pick} />}
        </div>
        <footer className="po-end">
          <span>
            Day log {world?.day ? hm(world.day.generatedAt) : 'missing'} · numbers {numbers ? hm(numbers.measured_at) : 'missing'} · snapshot {extras.generated_at ? hm(extras.generated_at) : 'missing'} · sheet
            service {rows === undefined ? 'asked' : rows === null ? 'down' : 'live'}
          </span>
          <span>Refresh data: frontend/tools/sync_world.sh</span>
          <a href="/">Public site</a>
        </footer>
      </main>

      {timeline && (
        <ReplayBar
          timeline={timeline}
          at={replay}
          playing={playing}
          speed={speed}
          onPlay={() => {
            setReplay((t) => (t === null || t >= timeline.end ? timeline.start : t));
            setPlaying(true);
          }}
          onPause={() => setPlaying(false)}
          onSeek={(t) => setReplay(t)}
          onSpeed={setSpeed}
          onLeave={() => {
            setPlaying(false);
            setReplay(null);
          }}
        />
      )}

      {subject && (
        <Detail
          biz={subject}
          world={world}
          row={bySlug.get(subject.slug) || null}
          sheet={first[subject.slug] || null}
          replay={replay}
          onClose={() => pick(null)}
          onOpenFile={onOpenFile}
          onOpenLetter={onOpenLetter}
        />
      )}
    </div>
  );
}

const SPEEDS = [120, 600, 1800];

/**
 * The transport for the day's replay. Off, it is one quiet button. On, it says plainly that this is
 * a replay, of which day and how fast, with play, pause, a scrubber and the way back to now.
 * Everything it drives is read from the day's own log; nothing is made up to fill the gaps.
 */
function ReplayBar({
  timeline,
  at,
  playing,
  speed,
  onPlay,
  onPause,
  onSeek,
  onSpeed,
  onLeave,
}: {
  timeline: Timeline;
  at: number | null;
  playing: boolean;
  speed: number;
  onPlay: () => void;
  onPause: () => void;
  onSeek: (t: number) => void;
  onSpeed: (s: number) => void;
  onLeave: () => void;
}) {
  const day = new Date(timeline.start).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Helsinki' });
  if (at === null) {
    return (
      <div className="po-replay off">
        <button type="button" onClick={onPlay}>
          Replay {day}, {hm(timeline.start)} to {hm(timeline.end)}
        </button>
      </div>
    );
  }
  return (
    <div className="po-replay on" role="group" aria-label="Replay of the day">
      <b>
        Replay of {day} <span>not live</span>
      </b>
      <button type="button" className="po-replay-play" onClick={playing ? onPause : onPlay}>
        {playing ? 'Pause' : at >= timeline.end ? 'Again' : 'Play'}
      </button>
      <time>{hm(at, true)}</time>
      <input
        type="range"
        min={timeline.start}
        max={timeline.end}
        step={1000}
        value={at}
        onChange={(e) => onSeek(Number(e.target.value))}
        aria-label="Moment of the day"
      />
      <span className="po-replay-speed">
        {SPEEDS.map((x) => (
          <button type="button" key={x} className={speed === x ? 'on' : ''} aria-pressed={speed === x} onClick={() => onSpeed(x)}>
            {x}×
          </button>
        ))}
      </span>
      <button type="button" className="po-replay-leave" onClick={onLeave}>
        Back to now
      </button>
    </div>
  );
}
