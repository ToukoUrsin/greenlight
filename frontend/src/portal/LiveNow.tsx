import { useEffect, useState } from 'react';
import type { Job, Live, StepKind } from '../data/sheet';
import { hm } from './bits';

const STEP: Record<StepKind, string> = {
  received: 'Received',
  reading: 'Reading the note',
  typed: 'Edit typed',
  refused: 'Refused',
  recut: 'Re-cutting',
  ready: 'Take ready',
  recorded: 'Recorded, no take',
  failed: 'Failed',
};

const RECENT_MS = 15 * 60 * 1000;

/**
 * What is happening on the owners' pages right now, read from the sheet service every second:
 * a change being worked on, step by step with a running clock, and payments as they land.
 * Only real events appear here; when nothing has happened lately the block is not shown.
 */
export function LiveNow({ live, onPick }: { live: Live | null; onPick: (slug: string) => void }) {
  const [now, setNow] = useState(() => Date.now());
  const running = (live?.jobs || []).some((j) => !j.done);

  // The clock on a running job ticks between polls.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, [running]);
  useEffect(() => setNow(Date.now()), [live]);

  if (!live) return null;
  const jobs = live.jobs.filter((j) => !j.done || now - Date.parse(j.at) < RECENT_MS).slice(0, 4);
  const payments = live.payments.filter((p) => now - Date.parse(p.at) < RECENT_MS).slice(0, 4);
  if (jobs.length === 0 && payments.length === 0) return null;

  type Row = { at: string; node: React.ReactNode; key: string };
  const rows: Row[] = [
    ...jobs.map((j) => ({ at: j.at, key: j.id, node: <JobRow job={j} now={now} onPick={onPick} /> })),
    ...payments.map((p) => ({
      at: p.at,
      key: `pay-${p.slug}-${p.at}`,
      node: (
        <button type="button" className="po-livepay" onClick={() => onPick(p.slug)}>
          <time>{hm(p.at, true)}</time>
          <span>
            <i className="po-dot bought" />
            <b>{p.name}</b> paid 99 €
            <small>
              {p.test ? 'Test payment' : 'Payment'} · {p.source}
            </small>
          </span>
        </button>
      ),
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <section className="po-livenow" aria-live="polite">
      <h2>
        Now <span>{running ? 'working' : 'last 15 min'}</span>
      </h2>
      {rows.map((r) => (
        <div className="po-liverow" key={r.key}>
          {r.node}
        </div>
      ))}
    </section>
  );
}

function JobRow({ job: j, now, onPick }: { job: Job; now: number; onPick: (slug: string) => void }) {
  const start = Date.parse(j.at);
  const elapsed = j.done ? j.seconds ?? 0 : Math.max(0, (now - start) / 1000);
  const last = j.steps[j.steps.length - 1];
  const failed = last?.k === 'failed' || last?.k === 'refused';
  return (
    <button type="button" className={`po-livejob ${j.done ? 'done' : 'running'}`} onClick={() => onPick(j.slug)}>
      <time>{hm(j.at, true)}</time>
      <span>
        <b>{j.name}</b> owner change
        <em>{elapsed.toFixed(1)} s</em>
        <span className="po-steps">
          {j.steps.map((s, i) => {
            const current = !j.done && i === j.steps.length - 1;
            const took = i > 0 ? (Date.parse(s.at) - Date.parse(j.steps[i - 1].at)) / 1000 : 0;
            return (
              <span key={i} className={`${current ? 'current' : ''} ${s.k === 'ready' ? 'ok' : ''} ${s.k === 'failed' || s.k === 'refused' ? 'bad' : ''}`} title={s.note || ''}>
                {STEP[s.k]}
                {s.k === 'ready' && s.note ? ` · ${s.note}` : i > 0 && took >= 0.05 && !current ? ` · ${took.toFixed(1)} s` : ''}
              </span>
            );
          })}
        </span>
        {j.done && last?.note && (last.k === 'recorded' || failed) && <small>{last.note}</small>}
      </span>
    </button>
  );
}
