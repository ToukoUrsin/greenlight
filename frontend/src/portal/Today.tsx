import { useMemo, useRef, useState } from 'react';
import type { Live, Order, SheetRow } from '../data/sheet';
import { LiveNow } from './LiveNow';
import { indexAt, type Biz, type Timeline } from '../data/portal';
import type { Learning, Numbers, World } from '../data/world';
import { hm, n0, pct } from './bits';

interface TodayProps {
  list: Biz[];
  world: World | null;
  timeline: Timeline | null;
  rows: SheetRow[];
  orders: Order[];
  learning: Learning | null;
  numbers: Numbers | null;
  live: Live | null;
  /** The moment the page shows when the day is being replayed; null means now. */
  replay: number | null;
  go: (view: 'pipeline' | 'customers' | 'businesses' | 'money') => void;
  onPick: (slug: string) => void;
}

const num = (numbers: Numbers | null, key: string): number | null => {
  const v = numbers?.tokens?.[key]?.value;
  if (v === null || v === undefined) return null;
  const n = Number(String(v).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : null;
};

/**
 * The working page: what is waiting for one of us, the day's counts, the key figures, the day's
 * curve and the latest activity. Labels and numbers; nothing here is written for a visitor.
 */
export function Today({ list, world, timeline, rows, orders, learning, numbers, live, replay, go, onPick }: TodayProps) {
  const t = world?.day?.totals;
  const paid = list.filter((b) => b.snap?.paid);
  const real = paid.filter((b) => !b.snap?.paid?.test);
  const films = t?.films ?? list.filter((b) => b.stage === 'film' || b.stage === 'bought').length;
  const passed = num(numbers, 'FILMS_PASSED');
  const written = num(numbers, 'REACHOUTS');
  const cost = numbers?.tokens?.COST_PER_AD?.value || null;
  const minutes = num(numbers, 'MIN_PER_AD');
  const gpu = numbers?.tokens?.GPU_COST?.value || null;

  // During a replay the first three counts are read off the day's log at that moment; the rest have no
  // time series, so they are left blank instead of showing today's figure against an earlier clock.
  const then = replay !== null && timeline ? timeline.counts[indexAt(timeline, replay)] ?? { found: 0, page: 0, researched: 0, film: 0 } : null;
  // `part` marks a step that is a share of the step before it.
  const flow: { label: string; n: number | null; part: boolean }[] = [
    { label: 'Found', n: then ? then.found : t?.found ?? list.length, part: false },
    { label: 'Researched', n: then ? then.researched : t?.researched ?? list.length, part: true },
    { label: 'Films', n: then ? then.film : films, part: true },
    ...(passed !== null ? [{ label: 'Passed 2 critics', n: then ? null : passed, part: true }] : []),
    ...(written !== null ? [{ label: 'Messages written', n: then ? null : written, part: false }] : []),
    { label: 'Sent', n: then ? null : 0, part: false },
    { label: 'Bought', n: then ? null : real.length, part: false },
  ];

  const name = (slug: string) => list.find((b) => b.slug === slug)?.name || slug;
  const weak = rows.filter((r) => r.confidence === 'weak').length;
  // Businesses with a message written for a named person. Nothing is sent without one of us.
  const messages = list.filter((b) => world?.files.has(`people-${b.slug}.json`));

  type Item = { key: string; at: string; kind: string; what: string; note: string; slug: string | null; href?: string; act?: string };
  const queue: Item[] = [
    ...orders.map((o) => ({
      key: `o${o.at}${o.url}`,
      at: o.at,
      kind: 'Request',
      what: o.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''),
      note: `${o.contact}${o.note ? ` · “${o.note}”` : ''}`,
      slug: null,
      href: `mailto:${o.contact}`,
      act: 'Reply',
    })),
    ...rows
      .filter((r) => r.waiting > 0)
      .map((r) => ({ key: `w${r.slug}`, at: r.changedAt || '', kind: 'Re-cut', what: name(r.slug), note: `${r.waiting} of ${r.edits} owner changes not cut`, slug: r.slug })),
    ...list
      .filter((b) => b.stage === 'failed')
      .map((b) => ({ key: `f${b.slug}`, at: b.snap?.status?.updated_at || '', kind: 'Failed film', what: b.name, note: b.snap?.status?.note || 'no reason recorded', slug: b.slug })),
    ...messages.map((b) => ({ key: `m${b.slug}`, at: '', kind: 'Message to approve', what: b.name, note: 'written, not sent', slug: b.slug })),
  ];

  return (
    <div className="po-today">
      <section className="po-flow" aria-label="Counts today">
        {flow.map((s, i) => (
          <div key={s.label} className={`po-flowstep ${!s.n ? 'none' : ''}`}>
            <b className={s.label === 'Bought' && !!s.n ? 'lit' : ''}>{s.n === null ? '–' : n0(s.n)}</b>
            <span>{s.label}</span>
            <small>{i > 0 && s.part && s.n && flow[i - 1].n && s.n <= (flow[i - 1].n as number) ? pct(s.n, flow[i - 1].n as number) : '\u00a0'}</small>
          </div>
        ))}
      </section>

      <dl className="po-figures">
        {cost && (
          <div>
            <dt>Cost per film</dt>
            <dd>{cost}</dd>
          </div>
        )}
        {minutes !== null && (
          <div>
            <dt>Time per film</dt>
            <dd>{Math.round(minutes)} min</dd>
          </div>
        )}
        <div>
          <dt>Price</dt>
          <dd>99 €</dd>
        </div>
        <div>
          <dt>Test payments</dt>
          <dd>{n0(paid.length - real.length)}</dd>
        </div>
        {t && (
          <div>
            <dt>Keenable calls</dt>
            <dd>{n0(t.keenableCalls)}</dd>
          </div>
        )}
        {gpu && (
          <div>
            <dt>GPU, metered</dt>
            <dd>{gpu}</dd>
          </div>
        )}
        {weak > 0 && (
          <div>
            <dt>Weak sheets</dt>
            <dd>
              <button type="button" className="po-link" onClick={() => go('businesses')}>
                {n0(weak)}
              </button>
            </dd>
          </div>
        )}
        {learning && (
          <div>
            <dt>Decisions on a stand-in</dt>
            <dd>
              <button type="button" className="po-link" onClick={() => go('customers')}>
                {learning.decisions.filter((d) => /stand-in|designed/i.test(d.signal)).length} of {learning.decisions.length}
              </button>
            </dd>
          </div>
        )}
      </dl>

      <div className="po-split">
        <section>
          {replay === null && <LiveNow live={live} onPick={onPick} />}
          <h2>
            Queue <span>{queue.length}</span>
          </h2>
          {queue.length === 0 ? (
            <p className="po-quiet">Empty.</p>
          ) : (
            <table className="po-table po-queue">
              <tbody>
                {queue.map((x) => (
                  <tr key={x.key} tabIndex={x.slug ? 0 : undefined} onClick={x.slug ? () => onPick(x.slug as string) : undefined}>
                    <td className="nw po-quiet">{hm(x.at)}</td>
                    <td className="nw">{x.kind}</td>
                    <td>
                      <b>{x.what}</b>
                      <small>{x.note}</small>
                    </td>
                    <td className="nw num">
                      {x.href ? (
                        <a className="po-link" href={x.href}>
                          {x.act}
                        </a>
                      ) : (
                        <span className="po-link">Open</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section>{timeline ? <DayCurve timeline={timeline} until={replay} /> : <p className="po-quiet">No day log on this machine.</p>}</section>
      </div>

      {timeline && <Grouped timeline={timeline} list={list} until={replay} onPick={onPick} />}
    </div>
  );
}

// ---------------------------------------------------------------- the day as one curve

const W = 640;
const H = 260;
const PAD = { l: 34, r: 118, t: 14, b: 26 };
const SERIES = [
  { key: 'found', label: 'Found', cls: 'a' },
  { key: 'researched', label: 'Researched', cls: 'b' },
  { key: 'film', label: 'Films', cls: 'c' },
] as const;

/** Found, researched and filmed, counted up through the day. One axis; each line is named at its end. */
function DayCurve({ timeline: tl, until }: { timeline: Timeline; until: number | null }) {
  const box = useRef<SVGSVGElement | null>(null);
  const [at, setAt] = useState<number | null>(null);

  const samples = useMemo(() => {
    const step = 4 * 60 * 1000;
    const out: { ms: number; found: number; researched: number; film: number }[] = [];
    for (let ms = tl.start; ms <= tl.end + step; ms += step) {
      const i = indexAt(tl, Math.min(ms, tl.end));
      const c = i >= 0 ? tl.counts[i] : { found: 0, researched: 0, film: 0, page: 0 };
      out.push({ ms: Math.min(ms, tl.end), found: c.found, researched: c.researched, film: c.film });
    }
    return out;
  }, [tl]);

  const last = samples[samples.length - 1];
  const top = Math.max(1, last.found);
  const nice = Math.ceil(top / 100) * 100;
  const x = (ms: number) => PAD.l + ((ms - tl.start) / Math.max(1, tl.end - tl.start)) * (W - PAD.l - PAD.r);
  const y = (n: number) => H - PAD.b - (n / nice) * (H - PAD.t - PAD.b);
  // During a replay the lines are drawn only as far as the replay clock.
  const drawn = until === null ? samples : samples.filter((s) => s.ms <= until);
  const path = (key: 'found' | 'researched' | 'film') => drawn.map((s, i) => `${i === 0 ? 'M' : 'L'}${x(s.ms).toFixed(1)},${y(s[key]).toFixed(1)}`).join(' ');

  const hours: number[] = [];
  const hour = 60 * 60 * 1000;
  for (let t = Math.ceil(tl.start / hour) * hour; t <= tl.end; t += hour) hours.push(t);
  const grid = [0, nice / 4, nice / 2, (nice * 3) / 4, nice];

  const hover = at !== null ? samples[at] : null;

  const move = (e: React.MouseEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const px = ((e.clientX - r.left) / r.width) * W;
    const ms = tl.start + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (tl.end - tl.start);
    let best = 0;
    for (let i = 1; i < samples.length; i++) if (Math.abs(samples[i].ms - ms) < Math.abs(samples[best].ms - ms)) best = i;
    setAt(best);
  };

  // Keep the three end labels from sitting on top of each other.
  const tip = drawn[drawn.length - 1] || samples[0];
  const ends = SERIES.map((s) => ({ ...s, n: tip[s.key], y: y(tip[s.key]) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 16) ends[i].y = ends[i - 1].y + 16;

  return (
    <figure className="po-chart">
      <figcaption>
        <h2>
          Found, researched, films <span>cumulative</span>
        </h2>
      </figcaption>
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Businesses found, researched and filmed through the day" onMouseMove={move} onMouseLeave={() => setAt(null)}>
        {grid.map((g) => (
          <g key={g}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={y(g)} y2={y(g)} />
            <text className="tick" x={PAD.l - 6} y={y(g) + 4} textAnchor="end">
              {n0(g)}
            </text>
          </g>
        ))}
        {hours.map((t) => (
          <text key={t} className="tick" x={x(t)} y={H - 8} textAnchor="middle">
            {hm(t)}
          </text>
        ))}
        {SERIES.map((s) => (
          <path key={s.key} className={`line ${s.cls}`} d={path(s.key)} />
        ))}
        {until !== null && <line className="nowline" x1={x(tip.ms)} x2={x(tip.ms)} y1={PAD.t} y2={H - PAD.b} />}
        {ends.map((s) => (
          <text key={s.key} className="end" x={(until === null ? W - PAD.r : x(tip.ms)) + 8} y={s.y + 4}>
            {s.label} {n0(s.n)}
          </text>
        ))}
        {hover && (
          <g>
            <line className="cross" x1={x(hover.ms)} x2={x(hover.ms)} y1={PAD.t} y2={H - PAD.b} />
            {SERIES.map((s) => (
              <circle key={s.key} className="pt" cx={x(hover.ms)} cy={y(hover[s.key])} r={3.5} />
            ))}
          </g>
        )}
      </svg>
      <p className="po-src">
        {hover
          ? `${hm(hover.ms)} · found ${n0(hover.found)} · researched ${n0(hover.researched)} · films ${n0(hover.film)}`
          : `${n0(tl.events.length)} events, ${hm(tl.start)} to ${hm(tl.end)}`}
      </p>
    </figure>
  );
}

// ---------------------------------------------------------------- activity, grouped

/** The day in groups: "12 films finished at 14:07", not twelve rows. */
function Grouped({ timeline: tl, list, until, onPick }: { timeline: Timeline; list: Biz[]; until: number | null; onPick: (slug: string) => void }) {
  const groups = useMemo(() => {
    const bucket = 10 * 60 * 1000;
    const known = new Map(list.map((b) => [b.slug, b.name]));
    const out = new Map<string, { ms: number; kind: string; slugs: string[] }>();
    for (let i = 0; i < tl.events.length; i++) {
      const e = tl.events[i];
      if (until !== null && tl.times[i] > until) break;
      if (e.kind === 'page') continue;
      const start = Math.floor(tl.times[i] / bucket) * bucket;
      const key = `${start}-${e.kind}`;
      const g = out.get(key) || { ms: start, kind: e.kind, slugs: [] };
      g.slugs.push(e.slug);
      out.set(key, g);
    }
    return [...out.values()]
      .sort((a, b) => b.ms - a.ms || a.kind.localeCompare(b.kind))
      .slice(0, 9)
      .map((g) => ({ ...g, named: g.slugs.filter((s) => known.has(s)).map((s) => ({ slug: s, name: known.get(s) as string })) }));
  }, [tl, list, until]);

  const say = (kind: string, n: number) =>
    kind === 'film' ? `${n} ${n === 1 ? 'film' : 'films'} finished` : kind === 'researched' ? `${n} ${n === 1 ? 'dossier' : 'dossiers'} finished` : `${n} ${n === 1 ? 'business' : 'businesses'} found`;

  return (
    <section className="po-grouped">
      <h2>Activity</h2>
      <ul className="po-list">
        {groups.map((g) => (
          <li key={`${g.ms}-${g.kind}`}>
            <time>{hm(g.ms)}</time>
            <span>
              <b>{say(g.kind, g.slugs.length)}</b>
              <small>
                {g.named.slice(0, 6).map((b, i) => (
                  <span key={b.slug}>
                    {i > 0 && ', '}
                    <button type="button" className="po-link" onClick={() => onPick(b.slug)}>
                      {b.name}
                    </button>
                  </span>
                ))}
                {g.named.length > 6 && ` and ${g.named.length - 6} more`}
                {g.named.length === 0 && 'candidates only, none kept'}
              </small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
