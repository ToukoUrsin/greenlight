import { lazy, Suspense, useMemo, useState } from 'react';
import { markAt, STAGES, type Biz, type Stage, type Timeline } from '../data/portal';
import type { SheetRow, Sheet } from '../data/sheet';
import { CITIES, type CityKey } from '../data/world';
import { hm, matches, n0, StageMark, Thumb } from './bits';
import type { Pin } from '../components/PortalMap';

// The map brings its own library; it loads only when the map is opened.
const PortalMap = lazy(() => import('../components/PortalMap'));

type Shape = 'table' | 'board' | 'map';
type SortKey = 'name' | 'stage' | 'score' | 'lookups' | 'found';
const STAGE_RANK: Record<Stage, number> = { bought: 0, film: 1, making: 2, found: 3, failed: 4 };
const VIEW: Record<CityKey, { center: [number, number]; zoom: number }> = {
  helsinki: { center: [24.9415, 60.1665], zoom: 12.6 },
  'new-york': { center: [-73.985, 40.705], zoom: 11.2 },
  boston: { center: [-71.075, 42.352], zoom: 11.6 },
};

interface BusinessesProps {
  list: Biz[];
  bySlug: Map<string, SheetRow>;
  first: Record<string, Sheet>;
  query: string;
  picked: string | null;
  timeline: Timeline | null;
  /** The moment shown when the day is being replayed; null means now. */
  replay: number | null;
  onPick: (slug: string) => void;
}

/** One list of businesses, seen three ways: a table to sort, a board by stage, a map by place. */
export function BusinessesView({ list, bySlug, first, query, picked, timeline, replay, onPick }: BusinessesProps) {
  const [shape, setShape] = useState<Shape>('table');
  const [city, setCity] = useState<CityKey | 'all'>('all');
  const [stage, setStage] = useState<Stage | 'all'>('all');
  const q = query.trim().toLowerCase();
  const inPlace = useMemo(() => list.filter((b) => (city === 'all' || b.city === city) && matches(b, q)), [list, city, q]);
  const shown = useMemo(() => inPlace.filter((b) => stage === 'all' || b.stage === stage), [inPlace, stage]);
  const cities = CITIES.filter((c) => list.some((b) => b.city === c.key));

  return (
    <div className="po-businesses">
      <div className="po-toolbar">
        <p className="po-pick">
          {(['table', 'board', 'map'] as Shape[]).map((s) => (
            <button type="button" key={s} className={shape === s ? 'on' : ''} aria-pressed={shape === s} onClick={() => setShape(s)}>
              {s === 'table' ? 'Table' : s === 'board' ? 'Board' : 'Map'}
            </button>
          ))}
        </p>
        <p className="po-pick">
          <button type="button" className={city === 'all' ? 'on' : ''} aria-pressed={city === 'all'} onClick={() => setCity('all')}>
            Everywhere
          </button>
          {cities.map((c) => (
            <button type="button" key={c.key} className={city === c.key ? 'on' : ''} aria-pressed={city === c.key} onClick={() => setCity(c.key)}>
              {c.label}
            </button>
          ))}
        </p>
        <p className="po-pick">
          <button type="button" className={stage === 'all' ? 'on' : ''} aria-pressed={stage === 'all'} onClick={() => setStage('all')}>
            All stages
          </button>
          {STAGES.map((s) => (
            <button type="button" key={s.key} className={stage === s.key ? 'on' : ''} aria-pressed={stage === s.key} onClick={() => setStage(s.key)}>
              {s.label} {inPlace.filter((b) => b.stage === s.key).length}
            </button>
          ))}
        </p>
        <p className="po-count">
          {n0(shown.length)} of {n0(list.length)}
          {q && ` · “${query.trim()}”`}
        </p>
      </div>

      {shape === 'table' && <Table list={shown} bySlug={bySlug} first={first} picked={picked} onPick={onPick} />}
      {shape === 'board' && <Board list={shown} picked={picked} onPick={onPick} />}
      {shape === 'map' && <OnMap list={shown} city={city === 'all' ? 'helsinki' : city} picked={picked} timeline={timeline} replay={replay} onPick={onPick} />}
    </div>
  );
}

function Table({ list, bySlug, first, picked, onPick }: { list: Biz[]; bySlug: Map<string, SheetRow>; first: Record<string, Sheet>; picked: string | null; onPick: (slug: string) => void }) {
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: 'stage', down: false });
  const rows = useMemo(() => {
    const value = (b: Biz): string | number =>
      sort.key === 'name'
        ? b.name.toLowerCase()
        : sort.key === 'stage'
        ? STAGE_RANK[b.stage] * 1000 - (b.score ?? 0)
        : sort.key === 'score'
        ? b.score ?? -1
        : sort.key === 'lookups'
        ? b.lookups ?? -1
        : b.foundAt || '';
    return [...list].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return sort.down ? -c : c;
    });
  }, [list, sort]);

  const head = (key: SortKey, label: string, numeric = false) => (
    <th className={numeric ? 'num' : ''} aria-sort={sort.key === key ? (sort.down ? 'descending' : 'ascending') : 'none'}>
      <button type="button" onClick={() => setSort((s) => ({ key, down: s.key === key ? !s.down : numeric }))}>
        {label}
        {sort.key === key && <span aria-hidden>{sort.down ? ' ↓' : ' ↑'}</span>}
      </button>
    </th>
  );

  return (
    <div className="po-scroll">
      <table className="po-table po-rows">
        <thead>
          <tr>
            {head('name', 'Business')}
            {head('stage', 'Stage')}
            {head('score', 'Score', true)}
            {head('lookups', 'Lookups', true)}
            <th>Their own ads</th>
            <th>Current line</th>
            <th>Owner</th>
            {head('found', 'Found', true)}
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => {
            const row = bySlug.get(b.slug);
            const sheet = first[b.slug];
            const pushing = row ? row.pushing : sheet?.pushing?.text ?? null;
            return (
              <tr key={b.slug} className={picked === b.slug ? 'on' : ''} onClick={() => onPick(b.slug)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onPick(b.slug)}>
                <td className="po-who">
                  <Thumb biz={b} />
                  <span>
                    <b>{b.name}</b>
                    <small>{[b.place, b.trade].filter(Boolean).join(' · ')}</small>
                  </span>
                </td>
                <td className="nw">
                  <StageMark stage={b.stage} />
                </td>
                <td className="num">{b.score ?? ''}</td>
                <td className="num">{b.lookups ?? ''}</td>
                <td className="nw">{b.ads ? (b.ads.running > 0 ? `${b.ads.running} running${b.ads.hasVideo ? ', with video' : ', no video'}` : 'None running') : ''}</td>
                <td className="po-push">{pushing ? `“${pushing}”` : ''}</td>
                <td className="nw">{row && row.edits > 0 ? `${row.edits} ${row.edits === 1 ? 'change' : 'changes'}` : ''}</td>
                <td className="num">{hm(b.foundAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Board({ list, picked, onPick }: { list: Biz[]; picked: string | null; onPick: (slug: string) => void }) {
  return (
    <div className="po-board">
      {STAGES.map((s) => {
        const col = list.filter((b) => b.stage === s.key).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
        return (
          <section key={s.key}>
            <header>
              <h2>
                {s.label} <b>{col.length}</b>
              </h2>
              <p>{s.means}</p>
            </header>
            {col.map((b) => (
              <button type="button" key={b.slug} className={`po-item ${picked === b.slug ? 'on' : ''}`} onClick={() => onPick(b.slug)}>
                <Thumb biz={b} />
                <span>
                  <b>{b.name}</b>
                  <small>{[b.place, b.trade].filter(Boolean).join(' · ')}</small>
                </span>
              </button>
            ))}
            {col.length === 0 && <p className="po-quiet">None</p>}
          </section>
        );
      })}
    </div>
  );
}

function OnMap({ list, city, picked, timeline, replay, onPick }: { list: Biz[]; city: CityKey; picked: string | null; timeline: Timeline | null; replay: number | null; onPick: (slug: string) => void }) {
  // In a replay a pin lands as a ring when its business is found, turns solid when its film is finished
  // and green when it is bought; before it is found it is not on the map.
  const placed = useMemo(() => list.filter((b) => typeof b.lat === 'number' && typeof b.lon === 'number'), [list]);
  const pins = useMemo<Pin[]>(() => {
    const out: Pin[] = [];
    for (const b of placed) {
      let stage: Stage = b.stage;
      if (replay !== null) {
        const mark = markAt(b, timeline, replay);
        if (mark === 'none') continue;
        stage = mark === 'bought' ? 'bought' : mark === 'film' ? 'film' : mark === 'failed' ? 'failed' : 'found';
      }
      out.push({ slug: b.slug, name: b.name, lat: b.lat as number, lon: b.lon as number, stage });
    }
    return out;
  }, [placed, timeline, replay]);
  const unplaced = list.length - placed.length;
  return (
    <div className="po-mapwrap">
      <Suspense fallback={<div className="pm-map pm-wait">Loading the map</div>}>
        <PortalMap pins={pins} selected={picked} onSelect={onPick} view={VIEW[city]} />
      </Suspense>
      <div className="po-maplegend">
        {STAGES.map((s) => (
          <p key={s.key}>
            <i className={`po-dot ${s.key}`} />
            {s.label}
            <b>{pins.filter((p) => p.stage === s.key).length}</b>
          </p>
        ))}
        {unplaced > 0 && <p className="po-quiet">{unplaced} have no address on record</p>}
      </div>
    </div>
  );
}
