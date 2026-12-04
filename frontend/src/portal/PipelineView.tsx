import { useEffect, useMemo, useState } from 'react';
import type { Biz, Timeline } from '../data/portal';
import type { SheetRow } from '../data/sheet';
import { CITIES, loadFind, type CityKey, type Find, type FindEvent, type Learning, type Numbers, type Revisions, type World } from '../data/world';
import { Bars, Card, hm, minSec, n0, pct, usd } from './bits';

interface PipelineProps {
  list: Biz[];
  world: World | null;
  timeline: Timeline | null;
  learning: Learning | null;
  numbers: Numbers | null;
  revisions: Revisions | null;
  rows: SheetRow[];
  /** The moment shown when the day is being replayed; null means the whole day. */
  replay: number | null;
  onPick: (slug: string) => void;
}

const KIND: Record<FindEvent['k'], string> = {
  q: 'Search',
  r: 'Page read',
  tm: 'Time Machine',
  ads: 'Ad Library',
  drop: 'Dropped',
  keep: 'Kept',
  mon: 'Monitor set',
  sel: 'Select',
};

/**
 * Where businesses get stuck and what each stage costs: the research funnel with drop reasons and
 * the hunt log, cost and time per step, every business as a row across the day, and critic scores.
 */
export function PipelineView({ list, world, timeline, learning, numbers, revisions, rows, replay, onPick }: PipelineProps) {
  return (
    <div className="po-pipeline">
      <ResearchPhase replay={replay} />
      <Costs list={list} numbers={numbers} revisions={revisions} rows={rows} />
      <ProductionPhase list={list} world={world} timeline={timeline} replay={replay} onPick={onPick} />
      <Quality world={world} learning={learning} />
    </div>
  );
}

// ---------------------------------------------------------------- research

function ResearchPhase({ replay }: { replay: number | null }) {
  const [city, setCity] = useState<CityKey>('helsinki');
  const [find, setFind] = useState<Find | null | undefined>(undefined);
  const [kind, setKind] = useState<FindEvent['k'] | 'all'>('all');
  const [shown, setShown] = useState(12);

  useEffect(() => {
    let live = true;
    setFind(undefined);
    setShown(12);
    loadFind(city).then((f) => live && setFind(f));
    return () => {
      live = false;
    };
  }, [city]);

  const reasons = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of find?.events || []) if (e.k === 'drop' && e.why) counts.set(e.why, (counts.get(e.why) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [find]);

  // In a replay the log holds only what had happened by then, newest first, so it reads as a stream.
  const log = useMemo(() => {
    const all = (find?.events || []).filter((e) => kind === 'all' || e.k === kind);
    if (replay === null || !find) return all;
    const from = new Date(find.from).getTime();
    return all.filter((e) => from + e.t <= replay).reverse();
  }, [find, kind, replay]);
  const kinds = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of find?.events || []) counts.set(e.k, (counts.get(e.k) || 0) + 1);
    return counts;
  }, [find]);

  const stages = find?.pipes?.stages || [];
  const first = stages[0]?.count || 0;
  const judged = find?.totals?.judged?.n ?? 0;
  const dropped = find?.totals?.dropped?.n ?? 0;
  const start = find ? new Date(find.from).getTime() : 0;

  return (
    <section className="po-section">
      <header className="po-sechead">
        <div>
          <h2>Research</h2>
        </div>
        <p className="po-pick">
          {CITIES.map((c) => (
            <button type="button" key={c.key} className={city === c.key ? 'on' : ''} aria-pressed={city === c.key} onClick={() => setCity(c.key)}>
              {c.label}
            </button>
          ))}
        </p>
      </header>

      {find === undefined && <p className="po-quiet">Loading.</p>}
      {find === null && <p className="po-quiet">No hunt record for this city on this machine.</p>}
      {find && (
        <>
          <div className="po-two">
            <Card title="Funnel" aside={`${hm(find.from)} to ${hm(find.to)}`}>
              <Bars
                wide
                rows={stages.map((s, i) => ({
                  label: s.label,
                  n: s.count,
                  note: i === 0 ? '' : s.id === 'kept' && judged > 0 ? `${pct(s.count, judged)} of judged` : i === 1 && first > 0 ? `${(s.count / first).toFixed(1)} a search` : '',
                  title: `${s.label}: ${n0(s.count)}${s.unit ? ` ${s.unit}` : ''}. ${s.src}`,
                }))}
              />
              {find.totals?.monitors?.n ? <p className="po-foot">{n0(find.totals.monitors.n)} Keenable Monitors set.</p> : null}
            </Card>

            <Card title="Drop reasons" aside={`${n0(dropped)} dropped`}>
              <Bars rows={reasons.slice(0, 8).map(([why, n]) => ({ label: why, n }))} wide />
              {reasons.length > 8 && <p className="po-foot">+ {reasons.length - 8} other reasons</p>}
            </Card>
          </div>

          <Card
            title="Hunt log"
            aside={
              <span className="po-pick small">
                <button type="button" className={kind === 'all' ? 'on' : ''} onClick={() => setKind('all')}>
                  All {n0(find.events.length)}
                </button>
                {(Object.keys(KIND) as FindEvent['k'][])
                  .filter((k) => kinds.has(k))
                  .map((k) => (
                    <button type="button" key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
                      {KIND[k]} {n0(kinds.get(k) || 0)}
                    </button>
                  ))}
              </span>
            }
          >
            <table className="po-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Step</th>
                  <th>What</th>
                  <th>Why</th>
                </tr>
              </thead>
              <tbody>
                {log.slice(0, shown).map((e, i) => (
                  <tr key={i} title={e.src}>
                    <td className="nw num">{hm(start + e.t, true)}</td>
                    <td className="nw">
                      <i className={`po-dot ${e.k === 'keep' ? 'film' : e.k === 'drop' ? 'failed' : 'found'}`} /> {KIND[e.k]}
                    </td>
                    <td>{e.x}</td>
                    <td className="po-quiet">{e.why || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {log.length > shown && (
              <p className="po-foot">
                <button type="button" className="po-link" onClick={() => setShown((n) => n + 200)}>
                  {Math.min(200, log.length - shown)} more ({n0(log.length - shown)} left)
                </button>
              </p>
            )}
          </Card>
          <p className="po-source">{find.note}</p>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- what each stage costs

function Costs({ list, numbers, revisions, rows }: { list: Biz[]; numbers: Numbers | null; revisions: Revisions | null; rows: SheetRow[] }) {
  const metered = list.filter((b) => (b.snap?.keenable?.calls ?? 0) > 0);
  const researchCost = metered.reduce((n, b) => n + (b.snap?.keenable?.cost_usd ?? 0), 0) / Math.max(1, metered.length);
  const researchSecs = metered.reduce((n, b) => n + (b.snap?.keenable?.seconds ?? 0), 0) / Math.max(1, metered.length);
  const value = (key: string) => {
    const v = numbers?.tokens?.[key]?.value;
    const n = v === null || v === undefined ? NaN : Number(String(v).replace(/[^0-9.]/g, ''));
    return Number.isFinite(n) ? n : null;
  };
  const filmCost = value('COST_PER_AD');
  const filmMin = value('MIN_PER_AD');
  const recuts = rows.map((r) => (r.lastTake?.status === 'ready' ? r.lastTake.seconds : null)).filter((x): x is number => x !== null);
  const recut = recuts.length ? recuts[recuts.length - 1] : null;
  if (metered.length === 0 && filmCost === null) return null;

  const max = Math.max(researchCost, filmCost ?? 0, 0.01);
  const times = [
    metered.length > 0 ? { label: 'Research a business', value: minSec(researchSecs), note: `mean of ${metered.length}` } : null,
    filmMin !== null ? { label: 'Make a film', value: `${Math.round(filmMin)} min`, note: 'median, ledger' } : null,
    revisions ? { label: 'Revision by the film agent', value: `${revisions.totals.medianMinutes.toFixed(1)} min`, note: `median of ${revisions.totals.reviseRuns}` } : null,
    revisions ? { label: 'Re-render after an edit', value: minSec(revisions.editor.seconds), note: `median of ${revisions.editor.renders}` } : null,
    recut !== null ? { label: 'End-card re-cut', value: `${(Math.round(recut * 10) / 10).toString()} s`, note: 'latest, this machine' } : null,
  ].filter((x): x is { label: string; value: string; note: string } => x !== null);

  return (
    <section className="po-section">
      <header className="po-sechead">
        <div>
          <h2>Cost and time</h2>
        </div>
      </header>
      <div className="po-two">
        <Card
          title="Cost per business"
          aside={filmCost !== null && researchCost > 0 ? `film = ${Math.round(filmCost / researchCost)} × research` : 'USD'}
        >
          <div className="po-bars wide">
            {metered.length > 0 && (
              <div className="po-bar" title={`Research: ${usd(researchCost)} a business, mean of ${metered.length} whose Keenable calls were metered`}>
                <span>Research</span>
                <span className="po-track">
                  <i style={{ width: `${Math.max(0.6, (researchCost / max) * 100)}%` }} />
                </span>
                <b>{usd(researchCost)}</b>
              </div>
            )}
            {filmCost !== null && (
              <div className="po-bar" title={`Film: ${usd(filmCost)} a film. ${numbers?.tokens?.COST_PER_AD?.source || ''}`}>
                <span>Film</span>
                <span className="po-track">
                  <i style={{ width: `${(filmCost / max) * 100}%` }} />
                </span>
                <b>{usd(filmCost)}</b>
              </div>
            )}
          </div>
          <p className="po-foot">
            Research: mean Keenable cost, {metered.length} businesses (snapshot). {filmCost !== null ? `Film: ledger mean per ad, ${hm(numbers?.measured_at)} (GPU seconds, Keenable, tokens at list price).` : ''}
          </p>
        </Card>

        <Card title="Time per step">
          <dl className="po-times">
            {times.map((t) => (
              <div key={t.label}>
                <dt>{t.label}</dt>
                <dd>
                  {t.value}
                  <small>{t.note}</small>
                </dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- production

interface Lane {
  biz: Biz;
  found: number;
  researchEnd: number;
  makeStart: number | null;
  makeEnd: number | null;
  filmed: boolean;
  shots: number;
}

function ProductionPhase({ list, world, timeline, replay, onPick }: { list: Biz[]; world: World | null; timeline: Timeline | null; replay: number | null; onPick: (slug: string) => void }) {
  const [all, setAll] = useState(false);

  const lanes = useMemo(() => {
    if (!world || !timeline) return [];
    const out: Lane[] = [];
    for (const b of list) {
      const steps = world.steps[b.slug] || [];
      const ms = (kinds: string[]) => steps.filter((s) => kinds.includes(s.kind)).map((s) => new Date(s.at).getTime()).filter((t) => !Number.isNaN(t));
      const lookups = ms(['keenable', 'review']);
      const making = ms(['storyboard', 'shot', 'critique']);
      const films = ms(['film']);
      const mark = timeline.marks.get(b.slug);
      const found = mark?.found ?? (lookups.length ? Math.min(...lookups) : null);
      if (found === null) continue;
      const researchEnd = Math.max(mark?.researched ?? found, lookups.length ? Math.max(...lookups) : found);
      const filmAt = films.length ? Math.max(...films) : mark?.film ?? null;
      const makeStart = making.length ? Math.min(...making) : filmAt !== null ? researchEnd : null;
      const makeEnd = filmAt ?? (making.length ? Math.max(...making) : null);
      if (makeStart === null) continue;
      out.push({ biz: b, found, researchEnd, makeStart, makeEnd, filmed: filmAt !== null, shots: steps.filter((s) => s.kind === 'shot').length });
    }
    return out.sort((a, b) => a.found - b.found);
  }, [list, world, timeline]);

  if (!world || !timeline) {
    return (
      <section className="po-section">
        <header className="po-sechead">
          <div>
            <h2>Production timeline</h2>
            <p>No day log on this machine.</p>
          </div>
        </header>
      </section>
    );
  }

  const t0 = timeline.start;
  const t1 = timeline.end;
  const span = Math.max(1, t1 - t0);
  const x = (t: number) => `${Math.min(100, Math.max(0, ((t - t0) / span) * 100))}%`;
  const w = (a: number, b: number) => `${Math.max(0.35, ((b - a) / span) * 100)}%`;

  // A tick on every half hour, Helsinki time.
  const ticks: number[] = [];
  const half = 30 * 60 * 1000;
  for (let t = Math.ceil(t0 / half) * half; t <= t1; t += half) ticks.push(t);

  // In a replay only what had started by then is drawn, each bar as far as the replay clock.
  const cap = replay ?? Infinity;
  const started = lanes.filter((l) => l.found <= cap);
  const shown = all ? started : started.slice(0, 24);
  const withFilm = lanes.filter((l) => l.filmed);
  const makeMins = withFilm.filter((l) => l.makeEnd !== null && l.makeStart !== null).map((l) => ((l.makeEnd as number) - (l.makeStart as number)) / 60000).sort((a, b) => a - b);
  const median = makeMins.length ? makeMins[Math.floor(makeMins.length / 2)] : null;

  return (
    <section className="po-section">
      <header className="po-sechead">
        <div>
          <h2>Production timeline</h2>
          {median !== null && <p>First storyboard to finished film: median {Math.round(median)} min, {makeMins.length} films.</p>}
        </div>
      </header>

      <Card>
        <div className="po-lanes">
          <div className="po-lane po-axis" aria-hidden>
            <span />
            <span className="po-lanetrack">
              {ticks.map((t) => (
                <i key={t} style={{ left: x(t) }}>
                  {hm(t)}
                </i>
              ))}
            </span>
          </div>
          {shown.map((l) => (
            <button
              type="button"
              className="po-lane"
              key={l.biz.slug}
              onClick={() => onPick(l.biz.slug)}
              title={`${l.biz.name}: found ${hm(l.found)}, research to ${hm(l.researchEnd)}${l.makeStart !== null ? `, production from ${hm(l.makeStart)}` : ''}${
                l.filmed && l.makeEnd !== null ? `, film finished ${hm(l.makeEnd)}` : ', no film yet'
              }${l.shots ? `, ${l.shots} shots logged` : ''}`}
            >
              <span>{l.biz.name}</span>
              <span className="po-lanetrack">
                {ticks.map((t) => (
                  <u key={t} style={{ left: x(t) }} />
                ))}
                <i className="research" style={{ left: x(l.found), width: w(l.found, Math.min(l.researchEnd, cap)) }} />
                {l.makeStart !== null && l.makeEnd !== null && l.makeStart <= cap && (
                  <i className={`making ${l.makeEnd > cap ? 'open' : ''}`} style={{ left: x(l.makeStart), width: w(l.makeStart, Math.min(l.makeEnd, cap)) }} />
                )}
                {l.filmed && l.makeEnd !== null && l.makeEnd <= cap && <b className={l.biz.stage === 'bought' && replay === null ? 'bought' : ''} style={{ left: x(l.makeEnd) }} />}
                {replay !== null && <s style={{ left: x(replay) }} />}
              </span>
            </button>
          ))}
        </div>
        <p className="po-foot po-key">
          <span>
            <i className="k research" /> Research
          </span>
          <span>
            <i className="k making" /> Production
          </span>
          <span>
            <i className="k film" /> Film
          </span>
          <span>
            <i className="k bought" /> Bought
          </span>
          {lanes.length > 24 && (
            <button type="button" className="po-link" onClick={() => setAll((v) => !v)}>
              {all ? 'First 24' : `All ${lanes.length}`}
            </button>
          )}
        </p>
      </Card>
      <p className="po-source">
        From the lanes' logs (Keenable calls, storyboards, shots, critiques, films). {lanes.length} businesses with a production step; {withFilm.length} with a film.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------- quality

const DIMENSION: Record<string, string> = {
  hook: 'First second',
  product: 'Product',
  realism: 'Realism',
  type: 'Type',
  cohesion: 'Cohesion',
  claims: 'Claims',
  end_card: 'End card',
};

function Quality({ world, learning }: { world: World | null; learning: Learning | null }) {
  const critiques = useMemo(
    () =>
      Object.values(world?.steps || {})
        .flat()
        .filter((s) => s.kind === 'critique' && typeof s.score === 'number'),
    [world]
  );
  const dims = useMemo(() => {
    const sums = new Map<string, { sum: number; n: number }>();
    for (const c of critiques) {
      const scores = (c.scores || {}) as Record<string, number>;
      for (const [k, v] of Object.entries(scores)) {
        if (typeof v !== 'number') continue;
        const row = sums.get(k) || { sum: 0, n: 0 };
        row.sum += v;
        row.n += 1;
        sums.set(k, row);
      }
    }
    return [...sums.entries()].map(([k, v]) => ({ key: k, mean: v.sum / v.n, n: v.n })).sort((a, b) => a.mean - b.mean);
  }, [critiques]);

  if (critiques.length === 0 && !learning) return null;
  const mean = critiques.length ? critiques.reduce((n, c) => n + (c.score as number), 0) / critiques.length : 0;
  const faults = [...(learning?.faults || [])].sort((a, b) => b.films - a.films);

  return (
    <section className="po-section">
      <header className="po-sechead">
        <div>
          <h2>Quality</h2>
        </div>
      </header>
      <div className="po-two">
        {dims.length > 0 && (
          <Card title="Critic score by dimension" aside={`mean of ${critiques.length} first critiques, 0 to 10`}>
            <div className="po-bars wide">
              {dims.map((d) => (
                <div className="po-bar" key={d.key} title={`${DIMENSION[d.key] || d.key}: mean ${d.mean.toFixed(2)} over ${d.n} films`}>
                  <span>{DIMENSION[d.key] || d.key}</span>
                  <span className="po-track">
                    <i style={{ width: `${(d.mean / 10) * 100}%` }} />
                  </span>
                  <b>{d.mean.toFixed(1)}</b>
                </div>
              ))}
            </div>
            <p className="po-foot">Overall mean {mean.toFixed(2)}. Sorted lowest first.</p>
          </Card>
        )}
        {faults.length > 0 && (
          <Card title="Faults by films affected" aside="brain/LESSONS.md">
            <Bars wide rows={faults.map((f) => ({ label: f.fault, n: f.films, title: `${f.id}: ${f.fault}, found in ${f.films} films` }))} />
            <p className="po-foot">Each is a craft rule (BL-01 to BL-{String(faults.length).padStart(2, '0')}) in the film agents' brief.</p>
          </Card>
        )}
      </div>
    </section>
  );
}
