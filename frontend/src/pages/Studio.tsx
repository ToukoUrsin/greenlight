import { useEffect, useMemo, useState } from 'react';
import type { Business, StudioStats } from '../types';
import { posterImageUrl } from '../data/live';
import { localMediaUrl } from '../data/localMedia';
import { clock, isSponsor, placeOf, tradeOf } from '../data/facts';
import { STUDIO } from '../copy';
import { listOrders, listSheets, staticSheets, type Order, type Sheet, type SheetRow } from '../data/sheet';
import '../styles/studio.css';

export interface StudioProps {
  businesses: Business[];
  stats: StudioStats;
  onOpen: (slug: string) => void;
  onOpenLetter: (slug: string) => void;
}

const HELSINKI = 'Europe/Helsinki';
const dayOf = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: HELSINKI });

/** '16:02' for today, '2 Dec, 16:02' for another day, Helsinki time. */
function when(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return dayOf(d) === dayOf(new Date()) ? clock(iso) : `${dayOf(d)}, ${clock(iso)}`;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

interface Line {
  business: Business;
  place: string;
  state: string;
  pushing: string | null;
  confidence: 'inferred' | 'weak' | null;
  row: SheetRow | null;
  changes: string;
  haystack: string;
}

/**
 * The studio: our own door. Every business with a film and where it stands, and from each row
 * its file. For us and for a judge we walk through it; an owner never sees it. A working list.
 *
 * What the owner has changed comes from the sheet service. Without the service the list still
 * stands on the snapshot and the first sheets, and says so.
 */
export function Studio({ businesses, stats, onOpen, onOpenLetter }: StudioProps) {
  // undefined: not asked yet. null: the service does not answer.
  const [rows, setRows] = useState<SheetRow[] | null | undefined>(undefined);
  const [first, setFirst] = useState<Record<string, Sheet>>({});
  const [filter, setFilter] = useState('');
  // Orders from the landing page's form. None, or no service, shows nothing.
  const [orders, setOrders] = useState<Order[]>([]);

  useEffect(() => {
    let live = true;
    const load = () => {
      listSheets().then((r) => live && setRows(r));
      listOrders().then((o) => live && setOrders(o));
    };
    load();
    staticSheets().then((s) => live && setFirst(s));
    const timer = window.setInterval(load, 6000);
    window.addEventListener('focus', load);
    document.title = `The studio · ${STUDIO.name}`;
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
    };
  }, []);

  const serviceUp = Array.isArray(rows);
  const filmed = useMemo(() => businesses.filter((b) => b.has_preview && !b.standin), [businesses]);

  const lines = useMemo<Line[]>(() => {
    const bySlug = new Map((rows || []).map((r) => [r.slug, r]));
    const out = filmed.map((b) => {
      const row = bySlug.get(b.slug) || null;
      const sheet = first[b.slug];
      const pushing = row ? row.pushing : sheet?.pushing?.text ?? null;
      const confidence = row ? row.confidence : sheet?.confidence ?? null;
      const asked = (row?.edits ?? 0) > 0;
      const state = b.paid
        ? asked
          ? 'Bought, and the owner asked for changes'
          : 'Bought'
        : asked
        ? 'Owner asked for changes'
        : 'Film made';
      let changes = '';
      if (row) {
        if (!asked) changes = 'No changes';
        else {
          const parts = [count(row.edits, 'change', 'changes')];
          if (row.waiting > 0) parts.push(`${row.waiting} waiting for a re‑cut`);
          if (row.lastTake?.status === 'ready') parts.push(`the last one re‑cut in ${Math.round(row.lastTake.seconds * 10) / 10} s`);
          else if (row.lastTake?.status === 'failed') parts.push('the last re‑cut failed');
          changes = parts.join(', ');
        }
      }
      const place = [placeOf(b), tradeOf(b, 'en')].filter(Boolean).join(' · ');
      return {
        business: b,
        place,
        state,
        pushing,
        confidence,
        row,
        changes,
        haystack: [b.name, b.slug, place, state, pushing || 'nothing current found', confidence || '', changes].join(' ').toLowerCase(),
      };
    });
    const rank = (b: Business) => (b.paid ? 2000 : 0) + (isSponsor(b) ? -1000 : 0) + (b.signals?.score ?? 0);
    return out.sort((x, y) => {
      const xa = x.row && x.row.edits > 0 ? x.row.changedAt || '' : '';
      const ya = y.row && y.row.edits > 0 ? y.row.changedAt || '' : '';
      if (xa || ya) return ya.localeCompare(xa);
      return rank(y.business) - rank(x.business);
    });
  }, [filmed, rows, first]);

  const q = filter.trim().toLowerCase();
  const shown = q ? lines.filter((l) => q.split(/\s+/).every((word) => l.haystack.includes(word))) : lines;

  const paid = businesses.filter((b) => b.paid);
  const allTest = stats.all_payments_test ?? paid.every((b) => b.paid?.test);
  const sure = lines.filter((l) => l.confidence === 'inferred').length;
  const weak = lines.filter((l) => l.confidence === 'weak').length;
  const askers = lines.filter((l) => (l.row?.edits ?? 0) > 0).length;
  const waiting = lines.reduce((n, l) => n + (l.row?.waiting ?? 0), 0);

  return (
    <div className="page studio" lang="en">
      <header className="top">
        <a className="mark" href="/studio">
          <i />
          {STUDIO.name}
        </a>
        <span className="top-r">Our own view. An owner never sees this page.</span>
      </header>

      <main className="st-main">
        <h1>The studio</h1>
        <p className="st-counts">
          {count(businesses.length, 'business', 'businesses')} found, {count(filmed.length, 'film', 'films')} made.{' '}
          {sure + weak > 0 && (
            <>
              {count(sure, 'sheet rests', 'sheets rest')} on a current line the owner published; {weak}{' '}
              {weak === 1 ? 'is' : 'are'} weak.{' '}
            </>
          )}
          {serviceUp && (
            <>
              {askers === 0
                ? 'No owner has changed a sheet yet. '
                : `${count(askers, 'owner has', 'owners have')} changed their sheet${
                    waiting > 0 ? `, and ${count(waiting, 'change is', 'changes are')} waiting for a re‑cut` : ''
                  }. `}
            </>
          )}
          {paid.length} bought.{' '}
          {paid.length > 0 && allTest && <span className="tag">test payments</span>}
        </p>
        {rows === null && (
          <p className="st-note">
            The sheet service is not running, so what owners have changed is not shown. The list below is the snapshot and
            the first sheets.
          </p>
        )}

        {orders.length > 0 && (
          <section className="st-orders">
            <h2>Asked for an ad</h2>
            <p className="st-quiet">Not started here: making a film runs on the team's machine.</p>
            <ul>
              {orders.map((o) => (
                <li key={o.at + o.url}>
                  <time>{when(o.at)}</time>
                  <span>
                    <a href={o.url} target="_blank" rel="noopener">
                      {o.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
                    </a>
                    , answer to <a href={`mailto:${o.contact}`}>{o.contact}</a>
                    {o.note && <span className="st-order-note">“{o.note}”</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {orders.length > 0 && <h2 className="st-h2">Films made</h2>}

        <label className="st-filter">
          <span>Filter</span>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="a name, a place, “bought”, “waiting”, “weak”"
            autoComplete="off"
            spellCheck={false}
          />
        </label>

        <div className="st-list" role="list">
          <div className="st-row st-head" aria-hidden="true">
            <span />
            <span>Business</span>
            <span>Where it stands</span>
            <span>What they are pushing</span>
            <span>The owner's changes</span>
            <span>Last change</span>
            <span />
          </div>
          {shown.map((l) => {
            const b = l.business;
            return (
              <div
                className="st-row"
                role="listitem"
                key={b.slug}
                tabIndex={0}
                onClick={() => onOpen(b.slug)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onOpen(b.slug);
                }}
              >
                <img className="st-poster" src={localMediaUrl(b.slug, 'poster-s.jpg') ?? posterImageUrl(b.slug)} alt="" loading="lazy" />
                <span className="st-name">
                  <b>{b.name}</b>
                  <span>{l.place}</span>
                </span>
                <span className="st-state">
                  {b.paid && <i className="dot" />}
                  {l.state}
                  {b.paid?.test && <span className="st-quiet"> (test payment)</span>}
                </span>
                <span className="st-push">
                  {l.pushing ? <>“{l.pushing}”</> : <span className="st-quiet">Nothing current found</span>}
                  {l.confidence && (
                    <span className="st-quiet st-sure">
                      {l.confidence === 'inferred' ? 'Sheet inferred from their own line' : 'Sheet is weak'}
                    </span>
                  )}
                  {!l.confidence && <span className="st-quiet st-sure">No sheet yet</span>}
                </span>
                <span className="st-changes">{l.changes}</span>
                <span className="st-when">{l.row && l.row.edits > 0 ? when(l.row.changedAt) : ''}</span>
                <span className="st-go">
                  <button
                    type="button"
                    className="link"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenLetter(b.slug);
                    }}
                  >
                    Owner's page
                  </button>
                </span>
              </div>
            );
          })}
          {shown.length === 0 && <p className="st-note">Nothing matches “{filter.trim()}”.</p>}
        </div>
      </main>
    </div>
  );
}
