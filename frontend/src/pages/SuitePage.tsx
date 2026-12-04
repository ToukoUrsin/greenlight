import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Business } from '../types';
import { loadBusiness, mediaUrl, posterImageUrl, previewVideoUrl, widePreviewUrl } from '../data/live';
import { brandInk, inkOn, siteHost } from '../data/wall';
import { useNoIndex } from '../data/partnerHost';
import { sessionId } from '../data/events';
import '../styles/suite.css';

// The screening room, /s/<slug>: one prospect's film, shown the way a studio shows work to a client it is about
// to sign. It is for the larger engagements (hotels, brokers, software companies), where the owner's page
// /v/<slug> is the wrong room: that page carries the public single-film price, another signature and a clock.
//
// What this page never does:
//   - it never reads /live/v/<slug>. That address starts a business's one-time launch price on its first open
//     (web/server.ts, the /v/:slug handler). The record comes from /data/biz/<slug>.json, and when the page
//     server has no record, from /api/biz/<slug>?lite=1 (the film's files and nothing else).
//   - it shows no public price, no countdown and no word about how the film was produced.
//   - it links nowhere else on the site, and search engines are told to leave it out.
//
// For a closing call the link carries the terms:
//   /s/<slug>?title=December+Hospitality+Suite&price=990&checkout=<CREEM checkout link, URL-encoded>
//       title     the name of the engagement, printed above the terms
//       price     whole euros; printed on the approve button
//       checkout  a CREEM checkout link (creem.io only; anything else is ignored). With it the page shows
//                 "Approve & Unlock Suite"; without it, an invitation to reply or leave a note.
//       name      overrides the prospect's name as printed
//       show      which view opens first: vertical (default), wide, reel, site
//
// A revision note goes to POST /api/suite/note/<slug> (web/server.ts, table suite_notes) and is read with
// GET /api/admin/suite-notes and the key.

const HENRI = { name: 'Henri Palonen', studio: 'Tomorrows Studio, Helsinki', email: '[email redacted]' };

type Show = 'vertical' | 'wide' | 'mirror';
type Placement = 'reel' | 'site';
type Cut = 'before' | 'after';

interface Room {
  slug: string;
  name: string;
  host: string;
  ink: string; // their brand colour, or ink when we have none
  onInk: string;
  accent: string;
  caption: string;
  body: string;
  cta: string;
  hasWide: boolean;
}

const HEX = /^#[0-9a-f]{6}$/i;
const prettySlug = (slug: string) => slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());

/** The word on the placement's button, by what the business is. */
function ctaFor(segment: string, kind: string): string {
  const s = `${segment} ${kind}`.toLowerCase();
  if (/hotel|spa|resort|hospitality|restaurant|lodge|retreat|travel|tour/.test(s)) return 'Book now';
  if (/ecom|shop|store|roastery|bakery|chocolate|candle|ceramic|florist|jewel/.test(s)) return 'Shop now';
  return 'Learn more';
}

function roomOf(b: Business, nameOverride: string): Room {
  const ink = brandInk(b.brand_primary);
  const caption = b.headline || b.one_liner || b.name;
  return {
    slug: b.slug,
    name: nameOverride || b.name || prettySlug(b.slug),
    host: siteHost(b.url) || '',
    ink,
    onInk: inkOn(ink),
    accent: HEX.test(b.brand_accent || '') ? b.brand_accent : ink,
    caption,
    body: b.one_liner && b.one_liner !== caption ? b.one_liner : '',
    cta: ctaFor(b.segment || '', b.kind || ''),
    hasWide: Boolean(b.has_wide),
  };
}

/** The film's files alone, for a business the page server holds no record of. */
async function loadLite(slug: string, nameOverride: string): Promise<Room | null> {
  try {
    const res = await fetch(`/api/biz/${encodeURIComponent(slug)}?lite=1`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return null;
    const body = await res.json();
    if (!body?.files?.['preview.mp4']) return null;
    const name = nameOverride || prettySlug(slug);
    return {
      slug, name, host: '', ink: '#0B0B0C', onInk: '#FFFFFF', accent: '#0B0B0C', caption: name, body: '', cta: 'Learn more',
      hasWide: Boolean(body.files['preview-16x9.mp4']),
    };
  } catch {
    return null;
  }
}

/** A checkout given in the link is followed only when it is CREEM's own page. */
function creemCheckout(raw: string | null): string {
  if (!raw) return '';
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && /(^|\.)creem\.io$/i.test(u.hostname) ? u.toString() : '';
  } catch {
    return '';
  }
}

const euro = (n: number) => `EUR ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

const isLocalHost = () => /^(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(window.location.hostname);

function pingSuite(slug: string, event: 'open' | 'unmute' | 'mirror' | 'checkout_click', extra: { mode?: string; title?: string; price?: number }) {
  if (isLocalHost()) return;
  const payload = JSON.stringify({
    event,
    mode: extra.mode || '',
    title: extra.title || '',
    price: extra.price ? String(extra.price) : '',
    session: sessionId(),
  });
  const url = `/api/suite/ping/${encodeURIComponent(slug)}`;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      if (navigator.sendBeacon(url, new Blob([payload], { type: 'text/plain;charset=UTF-8' }))) return;
    }
    fetch(url, { method: 'POST', body: payload, keepalive: true, headers: { 'content-type': 'text/plain;charset=UTF-8' } }).catch(() => {});
  } catch {
    // never the room's problem
  }
}

export function SuitePage({ slug }: { slug: string }) {
  useNoIndex();
  const q = useMemo(() => new URLSearchParams(window.location.search), []);
  const title = (q.get('title') || '').trim().slice(0, 90);
  const price = Number(q.get('price')) > 0 ? Number(q.get('price')) : 0;
  const checkout = creemCheckout(q.get('checkout'));
  const nameOverride = (q.get('name') || '').trim().slice(0, 80);
  const first = (q.get('show') || '').toLowerCase();

  const [room, setRoom] = useState<Room | null | 'none'>(null);
  const [show, setShow] = useState<Show>(first === 'wide' ? 'wide' : first === 'reel' || first === 'site' || first === 'mirror' ? 'mirror' : 'vertical');
  const [placement, setPlacement] = useState<Placement>(first === 'site' ? 'site' : 'reel');
  const [cut, setCut] = useState<Cut>('after');
  const [muted, setMuted] = useState(true);
  const [hasWide, setHasWide] = useState(false);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    let live = true;
    (async () => {
      const got = await loadBusiness(slug);
      const found = got && got !== 'missing' && got.has_preview ? roomOf(got, nameOverride) : await loadLite(slug, nameOverride);
      if (!live) return;
      setRoom(found || 'none');
      if (found?.hasWide) setHasWide(true);
    })();
    // Older records do not say whether a wide cut exists, so the file itself is asked.
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.muted = true;
    probe.onloadedmetadata = () => live && setHasWide(true);
    probe.src = widePreviewUrl(slug);
    return () => {
      live = false;
      probe.removeAttribute('src');
    };
  }, [slug, nameOverride]);

  const r = room && room !== 'none' ? room : null;
  const sentPing = useRef(new Set<string>());
  const sendOnce = (ev: 'open' | 'unmute' | 'mirror' | 'checkout_click', mode?: string) => {
    if (!r || sentPing.current.has(ev)) return;
    sentPing.current.add(ev);
    pingSuite(r.slug, ev, { mode, title, price });
  };

  useEffect(() => {
    document.title = r ? `${r.name} · Private screening · Tomorrows Studio` : 'Private screening · Tomorrows Studio';
    if (r) sendOnce('open', first || 'vertical');
  }, [r]);

  // A view that needs the wide cut falls back while there is none.
  const view: Show = show === 'wide' && !hasWide ? 'vertical' : show;

  if (room === null) {
    return (
      <div className="su su-center">
        <img className="su-logo" src="/brand/tomorrow-studio-logo-ink.svg" alt="Tomorrows Studio" />
      </div>
    );
  }
  if (!r) {
    return (
      <div className="su su-center">
        <img className="su-logo" src="/brand/tomorrow-studio-logo-ink.svg" alt="Tomorrows Studio" />
        <p className="su-none">This screening is not open. Write to {HENRI.name} and he will send you the right link.</p>
        <a className="su-mail" href={`mailto:${HENRI.email}`}>{HENRI.email}</a>
      </div>
    );
  }

  const vertical = previewVideoUrl(r.slug);
  const wide = widePreviewUrl(r.slug);
  const poster = posterImageUrl(r.slug);
  const posterWide = mediaUrl(r.slug, 'poster-16x9.jpg');
  const onMeta = (e: { currentTarget: HTMLVideoElement }) => {
    const d = e.currentTarget.duration;
    if (Number.isFinite(d) && d > 0) setSeconds(Math.round(d));
  };

  // In a placement the film plays the way it would there: looping, silent until it is tapped.
  const placed = (isWide: boolean): ReactNode =>
    cut === 'after' ? (
      <video
        key={isWide ? 'w' : 'v'}
        className="su-fill"
        src={isWide ? wide : vertical}
        poster={isWide ? posterWide : poster}
        autoPlay
        loop
        playsInline
        muted={muted}
        onClick={() => {
          setMuted((m) => {
            if (m) sendOnce('unmute', `${placement}/${cut}`);
            return !m;
          });
        }}
        onLoadedMetadata={onMeta}
      />
    ) : (
      <Still className="su-fill" src={isWide ? posterWide : poster} fallback={poster} />
    );

  return (
    <div className="su" style={{ ['--su-brand' as string]: r.ink, ['--su-on-brand' as string]: r.onInk, ['--su-accent' as string]: r.accent }}>
      <header className="su-top">
        <img className="su-logo" src="/brand/tomorrow-studio-logo-ink.svg" alt="Tomorrows Studio" />
        <span className="su-top-r">Private screening</span>
      </header>

      <main className="su-main">
        <section className="su-head">
          <p className="su-eyebrow">Prepared for {r.name}</p>
          <h1>{title || `A film for ${r.name}`}</h1>
        </section>

        <div className="su-grid">
          <section className="su-gallery">
            <div className="su-tabs" role="tablist" aria-label="Views">
              <button type="button" role="tab" aria-selected={view === 'vertical'} className={view === 'vertical' ? 'on' : ''} onClick={() => setShow('vertical')}>
                Vertical <small>9:16</small>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === 'wide'}
                className={view === 'wide' ? 'on' : ''}
                disabled={!hasWide}
                title={hasWide ? undefined : 'The wide cut is being finished'}
                onClick={() => setShow('wide')}
              >
                Cinema wide <small>16:9</small>
              </button>
              <button type="button" role="tab" aria-selected={view === 'mirror'} className={view === 'mirror' ? 'on' : ''} onClick={() => { setShow('mirror'); sendOnce('mirror', placement); }}>
                Live on your channels
              </button>
            </div>

            <div className={`su-stage is-${view}${view === 'mirror' ? ` is-${placement}` : ''}`}>
              {view === 'vertical' && (
                <video key="v" className="su-film su-film-v" src={vertical} poster={poster} controls autoPlay muted loop playsInline onLoadedMetadata={onMeta} onVolumeChange={(e) => { if (!e.currentTarget.muted) sendOnce('unmute', 'vertical'); }} />
              )}
              {view === 'wide' && (
                <video key="w" className="su-film su-film-w" src={wide} poster={posterWide} controls autoPlay muted loop playsInline onLoadedMetadata={onMeta} onVolumeChange={(e) => { if (!e.currentTarget.muted) sendOnce('unmute', 'wide'); }} />
              )}

              {view === 'mirror' && placement === 'reel' && (
                <div className="su-phone">
                  {placed(false)}
                  <div className="su-reel-top">
                    <b>Reels</b>
                    <Icon d="M4 8.5h3l1.6-2.5h6.8L17 8.5h3v10H4zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
                  </div>
                  <div className="su-rail" aria-hidden>
                    <Icon d="M12 20.5s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.9c0 5.6-7.5 10-7.5 10z" />
                    <Icon d="M20.5 11.5a8.2 8.2 0 0 1-12 7.3L3.5 20l1.3-4.6a8.2 8.2 0 1 1 15.7-3.9z" />
                    <Icon d="M21 3.5 10.5 14M21 3.5l-6.5 17-4-6.5-6.5-4z" />
                  </div>
                  <div className="su-reel-foot">
                    <p className="su-who">
                      <Avatar host={r.host} name={r.name} />
                      <b>{(r.host || r.slug).split('.')[0]}</b>
                      <span>Sponsored</span>
                    </p>
                    <p className="su-cap">{r.caption}</p>
                    <span className="su-cta">
                      {r.cta} <i aria-hidden>›</i>
                    </span>
                  </div>
                </div>
              )}

              {view === 'mirror' && placement === 'site' && (
                <div className="su-browser">
                  <p className="su-chrome">
                    <i /> <i /> <i />
                    <span>{r.host || `${r.slug}.com`}</span>
                  </p>
                  <div className="su-nav">
                    <Avatar host={r.host} name={r.name} />
                    <b>{r.name}</b>
                    <span className="su-nav-links" aria-hidden>
                      <i /> <i /> <i />
                    </span>
                  </div>
                  <div className={`su-hero ${hasWide ? '' : 'is-split'}`}>
                    <div className="su-hero-film">{placed(hasWide)}</div>
                    <div className="su-hero-words">
                      <h2>{r.caption}</h2>
                      {r.body && <p>{r.body}</p>}
                      <span className="su-cta">{r.cta}</span>
                    </div>
                  </div>
                  <div className="su-below" aria-hidden>
                    <i /> <i /> <i />
                  </div>
                </div>
              )}
            </div>

            {view === 'mirror' ? (
              <div className="su-controls">
                <div className="su-seg" role="group" aria-label="Placement">
                  <button type="button" className={placement === 'reel' ? 'on' : ''} aria-pressed={placement === 'reel'} onClick={() => setPlacement('reel')}>
                    Instagram Reels
                  </button>
                  <button type="button" className={placement === 'site' ? 'on' : ''} aria-pressed={placement === 'site'} onClick={() => setPlacement('site')}>
                    Your website
                  </button>
                </div>
                <div className="su-seg su-seg-cut" role="group" aria-label="Before and after">
                  <button type="button" className={cut === 'before' ? 'on' : ''} aria-pressed={cut === 'before'} onClick={() => setCut('before')}>
                    Before · a still image
                  </button>
                  <button type="button" className={cut === 'after' ? 'on' : ''} aria-pressed={cut === 'after'} onClick={() => setCut('after')}>
                    After · your film
                  </button>
                </div>
              </div>
            ) : null}

            {/* The label beside the work, as in a gallery. */}
            <div className="su-placard">
              <b>{r.name}</b>
              <span>
                Commercial film, 2026{seconds ? ` · ${seconds} seconds` : ''}
                {view === 'vertical' ? ' · vertical 9:16, 1080 × 1920' : view === 'wide' ? ' · wide 16:9, 1920 × 1080' : ''}
              </span>
              <span className="su-fine">
                {view === 'mirror'
                  ? `${cut === 'after' && muted ? 'Tap the film for sound. ' : ''}A study of how the film would sit there. Nothing has been published anywhere.`
                  : 'Screening copy, marked. The delivered masters carry no mark.'}
              </span>
            </div>
          </section>

          <aside className="su-side">
            <div className="su-terms">
              {title && <p className="su-terms-title">{title}</p>}
              {price > 0 && <p className="su-terms-price">{euro(price)}</p>}
              {checkout ? (
                <>
                  <a className="su-approve" href={checkout} onClick={() => sendOnce('checkout_click', view)}>
                    Approve &amp; Unlock Suite{price > 0 ? ` — ${euro(price)}` : ''}
                  </a>
                  <p className="su-terms-note">Secure checkout with CREEM, in {HENRI.name}&apos;s name. An invoice follows at once.</p>
                </>
              ) : (
                <p className="su-terms-open">
                  Prepared exclusively for {r.name}. Reply directly to Henri or leave a revision note below.
                </p>
              )}
            </div>

            <NoteBox slug={r.slug} name={r.name} view={view === 'mirror' ? `${placement}/${cut}` : view} title={title} price={price} />

            <address className="su-sign">
              <b>{HENRI.name}</b>
              <span>{HENRI.studio}</span>
              <a href={`mailto:${HENRI.email}`}>{HENRI.email}</a>
            </address>
          </aside>
        </div>
      </main>
    </div>
  );
}

/** A still frame; when the wide one does not exist the vertical one stands in. */
function Still({ src, fallback, className }: { src: string; fallback: string; className?: string }) {
  return (
    <img
      className={className}
      src={src}
      alt=""
      onError={(e) => {
        const img = e.currentTarget;
        if (!img.dataset.fell) {
          img.dataset.fell = '1';
          img.src = fallback;
        }
      }}
    />
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

/** The site's own icon when it has one, else the first letter on the brand colour. */
function Avatar({ host, name }: { host: string; name: string }) {
  const [broken, setBroken] = useState(!host);
  return (
    <span className={`su-av ${broken ? 'is-letter' : ''}`}>
      {broken ? (
        name.trim().charAt(0).toUpperCase()
      ) : (
        <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`} alt="" onError={() => setBroken(true)} referrerPolicy="no-referrer" />
      )}
    </span>
  );
}

/** The revision note: it is stored on the server, and when that fails the same words open as an email to Henri. */
function NoteBox({ slug, name, view, title, price }: { slug: string; name: string; view: string; title: string; price: number }) {
  const [note, setNote] = useState('');
  const [from, setFrom] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const [sentAt, setSentAt] = useState('');
  const busy = useRef(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = note.trim();
    if (!text || busy.current) return;
    busy.current = true;
    setState('sending');
    try {
      const res = await fetch(`/api/suite/note/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ note: text, from: from.trim(), mode: view, title, price: price || '', page: window.location.href.slice(0, 400) }),
        signal: AbortSignal.timeout(12000),
      });
      const body = res.ok && (res.headers.get('content-type') || '').includes('json') ? await res.json() : null;
      if (!body?.ok) throw new Error('not stored');
      setSentAt(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }));
      setNote('');
      setState('sent');
    } catch {
      setState('failed');
    } finally {
      busy.current = false;
    }
  };

  const mailto = `mailto:${HENRI.email}?subject=${encodeURIComponent(`Revision note · ${name}`)}&body=${encodeURIComponent(note.trim())}`;

  if (state === 'sent') {
    return (
      <div className="su-note su-note-done" role="status">
        <p>
          <b>Received at {sentAt}.</b> Henri reads these as they arrive and replies to you directly. Small changes are usually back within minutes.
        </p>
        <button type="button" className="su-link" onClick={() => setState('idle')}>
          Add another note
        </button>
      </div>
    );
  }
  return (
    <form className="su-note" onSubmit={submit}>
      <label htmlFor="su-note-text">Revision note</label>
      <p className="su-note-hint">A line, a shot, the music, a word on screen. It reaches Henri at once, and small changes are usually back within minutes.</p>
      <textarea id="su-note-text" rows={4} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should change?" required />
      <input type="text" value={from} maxLength={200} onChange={(e) => setFrom(e.target.value)} placeholder="Your name or email (optional)" aria-label="Your name or email" autoComplete="email" />
      <button type="submit" className="su-send" disabled={state === 'sending' || !note.trim()}>
        {state === 'sending' ? 'Sending' : 'Send to Henri'}
      </button>
      {state === 'failed' && (
        <p className="su-note-failed" role="alert">
          That did not go through. Your words are still here: <a href={mailto}>send them as an email instead</a>.
        </p>
      )}
    </form>
  );
}

export default SuitePage;
