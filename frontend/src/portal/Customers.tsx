import { useEffect, useMemo, useState } from 'react';
import { getSheet, type SheetRecord, type SheetRow } from '../data/sheet';
import type { Biz } from '../data/portal';
import type { Learning } from '../data/world';
import { Bars, Card, dayTime, hm, n0 } from './bits';

interface CustomersProps {
  list: Biz[];
  rows: SheetRow[];
  learning: Learning | null;
  onPick: (slug: string) => void;
}

// The ladder from ideas/customer-relationship-and-learning-loop.md: each rung is something the owner
// does, and it gives us a better signal than the rung below. Only rungs we can measure here have a count.
const RUNGS = [
  { rung: 0, does: 'None (not contacted)', tells: 'Public facts, their own ads' },
  { rung: 1, does: 'Opens, watches, edits', tells: 'Taste, facts we got wrong' },
  { rung: 2, does: 'Pays', tells: 'This ad sells at this price' },
  { rung: 3, does: 'Runs it as a paid ad', tells: 'Days they keep paying for it' },
  { rung: 4, does: 'Shares numbers', tells: 'Clicks, plays, watch time' },
  { rung: 5, does: 'Connects the ad account', tells: 'Drop-off, wear-out, sales' },
  { rung: 6, does: 'Lets us launch and test', tells: 'Controlled experiments' },
];

const FIELD: Record<string, string> = {
  closing: 'The last line',
  proof: "The customer's words",
  proposition: 'What the ad says',
  offer: 'The offer',
  language: 'The language',
  pushing: 'What they are promoting',
  note: 'A note in their own words',
};

/** Per-owner learning: where each business stands on the trust ladder, what owners changed, and the six decisions of the learning loop with the signal each rests on. */
export function Customers({ list, rows, learning, onPick }: CustomersProps) {
  const [records, setRecords] = useState<Record<string, SheetRecord>>({});
  const active = useMemo(() => rows.filter((r) => r.edits > 0), [rows]);
  const activeKey = active.map((r) => `${r.slug}:${r.rev}`).join(',');

  // The full record of every business whose owner's page has been used: each change, in order.
  useEffect(() => {
    let live = true;
    Promise.all(active.map((r) => getSheet(r.slug).then((rec) => [r.slug, rec] as const))).then((all) => {
      if (!live) return;
      const out: Record<string, SheetRecord> = {};
      for (const [slug, rec] of all) if (rec) out[slug] = rec;
      setRecords(out);
    });
    return () => {
      live = false;
    };
  }, [activeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const paid = list.filter((b) => b.snap?.paid);
  const real = paid.filter((b) => !b.snap?.paid?.test);
  const held = list.filter((b) => b.stage === 'film' || b.stage === 'bought');
  const onRung = [held.length - active.length, active.length, real.length];
  const name = (slug: string) => list.find((b) => b.slug === slug)?.name || slug;

  // Which line owners change most, across everyone.
  const changed = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rec of Object.values(records)) for (const t of rec.takes) for (const c of t.changes) counts.set(c.field, (counts.get(c.field) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [records]);
  const totalChanges = changed.reduce((n, [, c]) => n + c, 0);

  return (
    <div className="po-customers">
      <section className="po-section">
        <header className="po-sechead">
          <div>
            <h2>Trust ladder</h2>
            <p>
              {held.length} businesses with a film and a page. {real.length} paid by an owner{paid.length > real.length ? `, ${paid.length - real.length} test payments` : ''}.
            </p>
          </div>
        </header>
        <table className="po-table po-ladder">
          <thead>
            <tr>
              <th>Step</th>
              <th>Owner action</th>
              <th>Signal we get</th>
              <th className="num">Businesses</th>
            </tr>
          </thead>
          <tbody>
            {RUNGS.map((r) => {
              const n = onRung[r.rung];
              return (
                <tr key={r.rung} className={n === undefined ? 'later' : ''}>
                  <td className="num">{r.rung}</td>
                  <td>
                    <b>{r.does}</b>
                  </td>
                  <td>{r.tells}</td>
                  <td className="num">
                    {n === undefined ? <span className="po-quiet">not measured</span> : n0(n)}
                    {r.rung === 1 && n > 0 && <small>our tests</small>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="po-src">Steps 0 to 2 from the sheet service and CREEM. Steps 3 to 6 have no measurement yet. Definition: ideas/customer-relationship-and-learning-loop.md, section 2.</p>
      </section>

      <section className="po-section">
        <header className="po-sechead">
          <div>
            <h2>Owner changes</h2>
            <p>Metric to watch: changes before greenlight, per ad number. One ad per business so far.</p>
          </div>
        </header>
        <div className="po-two">
          <Card title="By business" aside={`${active.length} with changes · sheet service, live`}>
            {active.map((r) => {
              const rec = records[r.slug];
              const changes = (rec?.takes || []).flatMap((t) => t.changes.map((c) => ({ ...c, at: t.at, rev: t.rev })));
              return (
                <div className="po-owner" key={r.slug}>
                  <p>
                    <button type="button" className="po-link" onClick={() => onPick(r.slug)}>
                      <b>{name(r.slug)}</b>
                    </button>
                    <span className="po-quiet">
                      {' '}
                      ad 1, {r.edits} {r.edits === 1 ? 'change' : 'changes'}
                      {r.lastTake?.status === 'ready' ? `, last one back in ${Math.round(r.lastTake.seconds * 10) / 10} s` : r.waiting > 0 ? `, ${r.waiting} waiting for a re-cut` : ''}
                    </span>
                  </p>
                  <ul className="po-list tight">
                    {changes.slice(-5).map((c, i) => (
                      <li key={i}>
                        <time>{hm(c.at)}</time>
                        <span>
                          <b>{FIELD[c.field] || c.field}</b>
                          <small>
                            {c.from ? `“${c.from.length > 60 ? `${c.from.slice(0, 58)}…` : c.from}” became ` : ''}
                            {c.to ? `“${c.to.length > 80 ? `${c.to.slice(0, 78)}…` : c.to}”` : 'removed'}
                          </small>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
            {active.length === 0 && <p className="po-quiet">None.</p>}
          </Card>

          <Card title="By field" aside={`${n0(totalChanges)} changes`}>
            {changed.length > 0 ? (
              <Bars wide rows={changed.map(([field, n]) => ({ label: FIELD[field] || field, n }))} />
            ) : (
              <p className="po-quiet">None.</p>
            )}
            <p className="po-foot">All changes so far are our own tests.</p>
          </Card>
        </div>
      </section>

      {learning && (
        <section className="po-section">
          <header className="po-sechead">
            <div>
              <h2>Learning loop</h2>
              <p>
                {learning.decisions.filter((d) => /stand-in|designed/i.test(d.signal)).length} of {learning.decisions.length} decisions on a stand-in signal. brain/LOOP.md, {dayTime(learning.written_at)}.
              </p>
            </div>
          </header>
          <table className="po-table po-decisions">
            <thead>
              <tr>
                <th>Decision</th>
                <th>Signal</th>
                <th>Policy</th>
                <th>Evidence</th>
              </tr>
            </thead>
            <tbody>
              {learning.decisions.map((d) => {
                const standIn = /stand-in|designed/i.test(d.signal);
                return (
                  <tr key={d.decision}>
                    <td className="nw">
                      <b>{d.decision}</b>
                    </td>
                    <td>
                      <span className="po-stage">
                        <i className={`po-dot ${standIn ? 'found' : 'film'}`} />
                        {standIn ? 'Stand-in' : 'Measured'}
                      </span>
                      <small>{d.signal}</small>
                    </td>
                    <td className="po-long">{d.policy.length > 260 ? `${d.policy.slice(0, 258)}…` : d.policy}</td>
                    <td>{d.evidence}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="po-src">A copy from that time, not live. Refresh: bun brain/cli.ts cycle, then frontend/tools/sync_world.sh.</p>
        </section>
      )}
    </div>
  );
}
