import type { ReactNode } from 'react';
import { posterImageUrl } from '../data/live';
import { localMediaUrl } from '../data/localMedia';
import { STAGES, type Biz, type Stage } from '../data/portal';

const HELSINKI = 'Europe/Helsinki';

export const n0 = (n: number) => n.toLocaleString('en-GB');
export const usd = (n: number) => `$${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '');

/** '14:03', Helsinki time. */
export const hm = (t: string | number | null | undefined, seconds = false) => {
  if (t === null || t === undefined || t === '') return '';
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: seconds ? '2-digit' : undefined, timeZone: HELSINKI });
};

/** '3 Dec, 14:03', Helsinki time. */
export const dayTime = (t: string | number | null | undefined) => {
  if (t === null || t === undefined || t === '') return '';
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: HELSINKI })}, ${hm(t)}`;
};

export const minSec = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s)} s`);
export const host = (url: string) => (url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '');

/** A stage as a mark and a word. The mark's shape differs per stage, so it never rests on colour alone. */
export function StageMark({ stage }: { stage: Stage }) {
  return (
    <span className="po-stage">
      <i className={`po-dot ${stage}`} />
      {STAGES.find((s) => s.key === stage)?.label}
    </span>
  );
}

export function Card({ title, aside, children, className = '' }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`po-card ${className}`}>
      {(title || aside) && (
        <header>
          {title && <h2>{title}</h2>}
          {aside && <span className="po-aside">{aside}</span>}
        </header>
      )}
      {children}
    </section>
  );
}

/** The film's poster when it is on this machine, else a swatch of the business's own colour. */
export function Thumb({ biz: b, large = false }: { biz: Biz; large?: boolean }) {
  const src = b.snap?.has_poster ? localMediaUrl(b.slug, 'poster-s.jpg') ?? posterImageUrl(b.slug) : null;
  return (
    <span className={`po-thumb ${large ? 'large' : ''}`} style={{ background: b.snap?.brand_primary || undefined }}>
      {src && <img src={src} alt="" loading="lazy" />}
    </span>
  );
}

/**
 * Ranked bars in one tone: a label, a thin bar from the left, the number. Used for magnitudes only,
 * so there is one series and no legend; one row may be lit (green means bought, or passed).
 */
export function Bars({
  rows,
  lit,
  wide = false,
}: {
  rows: { label: string; n: number; note?: string; title?: string; under?: number }[];
  lit?: string;
  wide?: boolean;
}) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className={`po-bars ${wide ? 'wide' : ''}`}>
      {rows.map((r) => (
        <div className="po-bar" key={r.label} title={r.title || `${r.label}: ${n0(r.n)}`}>
          <span>{r.label}</span>
          <span className="po-track">
            {r.under !== undefined && r.under > 0 && <i className="dim" style={{ width: `${(r.under / max) * 100}%` }} />}
            {r.n > 0 && <i className={r.label === lit ? 'lit' : ''} style={{ width: `${Math.max(0.8, (r.n / max) * 100)}%` }} />}
          </span>
          <b>{n0(r.n)}</b>
          {r.note !== undefined && <em>{r.note}</em>}
        </div>
      ))}
    </div>
  );
}

/** Whether a business matches what is typed in the search box. */
export function matches(b: Biz, q: string): boolean {
  if (!q) return true;
  const hay = [b.name, b.slug, b.place, b.trade, b.city.replace('-', ' '), STAGES.find((s) => s.key === b.stage)?.label].join(' ').toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w));
}
