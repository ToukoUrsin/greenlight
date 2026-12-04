import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { mediaUrl } from '../data/live';
import {
  askFree, eur, findFilm, flashPrice, loadPublicWall, loadWall, looksLikeEmail, looksLikeSite, reallyPaid, reserve,
  type Found, type PublicWall, type Wall, type WallFilm,
} from '../data/wall';
import { LIST_PRICE_EUR, PACK_PRICE_EUR, PACK_SIZE, STUDIO } from '../copy';
import '../styles/livewall.css';

// The live wall, /live: the public page for today. A stranger types their site and learns whether a film
// for it already exists; if it does they open it on their own channels (/on/<slug>), if not they can be made
// first or wait for a free one. Under it: the pitch slots, the films people have bought today, and a wall of
// finished films. Every number and name on this page is a record: nothing is invented to look busy, a test
// payment is never shown as a sale, and a section with nothing in it is not drawn.
//
// What is promised here is set in OFFER below, in one place, so it can be changed in a minute.

const OFFER = {
  code: 'TRAIN29', // today's code for a film that already exists (data/wall.ts holds its price)
  express: 49.5, // made next, delivered today
  stage: 990, // a pitch slot: shown in tonight's pitch, pinned on this wall, and a set of five films
  // Tonight: first-round pitches at 18:15, the final on stage at 20:00 for the teams that reach it.
  stageLine: 'Your film is shown in our pitch to the judges tonight (first round 18:15, and on the main stage at 20:00 if we reach the final), your brand is pinned to the top of this wall, and you get a set of five films.',
};

const GROUPS: [string, (f: WallFilm) => boolean][] = [
  ['All', () => true],
  ['Nordic', (f) => f.language === 'fi' || f.language === 'sv' || /\.(fi|se|no|dk)$/.test(f.host)],
  ['Online shops', (f) => f.segment.startsWith('ecom')],
  ['Food and drink', (f) => /bakery|coffee|chocolate|tea|icecream|brewery|meat|food/.test(f.segment)],
  ['Design and craft', (f) => /ceramics|candles|design|jewel|florist|skincare|cards/.test(f.segment)],
];

const clock = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
};

export function LiveWall() {
  const [wall, setWall] = useState<Wall | null>(null);
  const [pub, setPub] = useState<PublicWall | null>(null);
  // Payments the sheet service heard of, kept only once the film site confirms each (data/wall.ts, reallyPaid).
  const [confirmed, setConfirmed] = useState<{ slug: string; name: string; at: string }[]>([]);
  const checked = useRef(new Map<string, boolean>());
  const [now, setNow] = useState(() => Date.now());
  const [group, setGroup] = useState(0);
  const [claim, setClaim] = useState<{ kind: 'express' | 'stage'; url?: string } | null>(null);

  useEffect(() => {
    document.title = `Live from the train · ${STUDIO.name}`;
    let on = true;
    loadWall().then((w) => on && setWall(w));
    const poll = () => {
      loadPublicWall().then(async (p) => {
        if (!on || !p) return;
        setPub(p);
        for (const b of p.bought || []) if (!checked.current.has(b.slug)) checked.current.set(b.slug, await reallyPaid(b.slug));
        if (on) setConfirmed((p.bought || []).filter((b) => checked.current.get(b.slug)));
      });
    };
    poll();
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    const slow = window.setInterval(poll, 8000);
    const wallAgain = window.setInterval(() => loadWall().then((w) => on && w && setWall(w)), 60000);
    return () => {
      on = false;
      window.clearInterval(tick);
      window.clearInterval(slow);
      window.clearInterval(wallAgain);
    };
  }, []);

  const deadline = wall ? Date.parse(wall.deadline) : NaN;
  const left = Number.isFinite(deadline) ? Math.max(0, deadline - now) : 0;
  const open = left > 0;
  const hh = String(Math.floor(left / 3600000)).padStart(2, '0');
  const mm = String(Math.floor((left % 3600000) / 60000)).padStart(2, '0');
  const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
  const flash = flashPrice(OFFER.code, wall?.deadline);

  // Bought: the wall's own record (real payments in the snapshot) and payments the film site has confirmed since.
  const greenlit = useMemo(() => {
    const out = new Map<string, { slug: string; name: string; host: string; at: string; film?: WallFilm }>();
    for (const f of wall?.greenlit || []) out.set(f.slug, { slug: f.slug, name: f.name, host: f.host, at: f.paid_at || '', film: f });
    for (const p of confirmed) if (!out.has(p.slug)) out.set(p.slug, { slug: p.slug, name: p.name, host: '', at: p.at });
    return [...out.values()].sort((a, b) => b.at.localeCompare(a.at));
  }, [wall, confirmed]);

  const slots = wall?.stage_slots ?? 3;
  const taken = pub?.stage.confirmed || [];
  const films = useMemo(() => (wall?.films || []).filter(GROUPS[group][1]), [wall, group]);
  const mirror = (slug: string) => `/on/${encodeURIComponent(slug)}?${flash ? `code=${flash.code}&` : ''}s=live`;

  const events = useMemo(() => {
    const out: { at: string; text: string }[] = [];
    for (const p of confirmed) out.push({ at: p.at, text: `${p.name} bought their film` });
    for (const r of pub?.recent || [])
      out.push({ at: r.at, text: r.kind === 'stage' ? 'A brand asked for a pitch slot' : r.kind === 'pack' ? 'A brand asked for a set of five' : 'A brand asked to be made next' });
    return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  }, [confirmed, pub]);

  return (
    <div className="page lw">
      <header className="top">
        <a className="mark" href="/">
          <img className="logo" src="/brand/tomorrow-studio-logo-ink.svg" alt={STUDIO.name} />
        </a>
        <span className="top-r">Live from the Arctic Express, Helsinki to Lapland</span>
      </header>

      <div className="lw-strip">
        <p>
          <b>{open ? `${hh}:${mm}:${ss}` : 'Closed'}</b>
          <span>{open ? `until today's prices end (${clock(wall!.deadline)} Helsinki time)` : "today's prices have ended"}</span>
        </p>
        <p>
          <b>{wall ? wall.total.toLocaleString('en-GB') : '…'}</b>
          <span>ad films made, each from the brand's own site</span>
        </p>
        {greenlit.length > 0 && (
          <p>
            <b>{greenlit.length}</b>
            <span>bought so far</span>
          </p>
        )}
        <p>
          <b>
            {Math.max(0, slots - taken.length)} of {slots}
          </b>
          <span>pitch slots open</span>
        </p>
      </div>

      <section className="lw-hero">
        <h1>Did we already make your ad?</h1>
        <p className="lw-sub">
          We are a small film studio working from a train to Lapland. We have made {wall ? wall.total.toLocaleString('en-GB') : 'more than a thousand'} short ad films for small
          brands, each one from the brand's own website, before the brand asked. Type your site and see if yours is one of them.
        </p>
        <Finder mirror={mirror} flash={flash} expressLink={wall?.links.express || ''} open={open} />
      </section>

      <section className="lw-band">
        <div className="lw-head">
          <h2>Pitch slots</h2>
          <p>{OFFER.stageLine}</p>
        </div>
        <div className="lw-slots">
          {Array.from({ length: slots }, (_, i) => {
            const who = taken[i];
            return who ? (
              <a key={i} className="lw-slot is-taken" href={`https://${who.host}`} target="_blank" rel="noopener noreferrer">
                <small>
                  <i className="dot" /> Slot {i + 1}
                </small>
                <b>{who.name}</b>
                <span>{who.host}</span>
              </a>
            ) : (
              <button key={i} type="button" className="lw-slot" onClick={() => setClaim({ kind: 'stage' })}>
                <small>Slot {i + 1}</small>
                <b>Open</b>
                <span>Claim it · {eur(OFFER.stage)}</span>
              </button>
            );
          })}
        </div>
        {(pub?.stage.reserved || 0) > 0 && <p className="lw-note">{pub!.stage.reserved} asked for and not yet paid. A slot is taken when it is paid.</p>}
      </section>

      {greenlit.length > 0 && (
        <section className="lw-band">
          <div className="lw-head">
            <h2>Bought today</h2>
            <p>Brands that saw their film and took it.</p>
          </div>
          <div className="lw-grid">
            {greenlit.map((g) =>
              g.film ? (
                <Tile key={g.slug} film={g.film} href={mirror(g.slug)} bought />
              ) : (
                <a key={g.slug} className="lw-tile is-text" href={mirror(g.slug)}>
                  <span className="lw-cap">
                    <b>
                      <i className="dot" /> {g.name}
                    </b>
                    <span>{clock(g.at)}</span>
                  </span>
                </a>
              )
            )}
          </div>
        </section>
      )}

      <section className="lw-band">
        <div className="lw-head">
          <h2>From the wall</h2>
          <p>
            {wall ? `${wall.films.length} of the ${wall.total.toLocaleString('en-GB')}.` : ''} Open one to see it as a reel, as a sponsored post and on the brand's own site. A single film is{' '}
            {eur(LIST_PRICE_EUR)}; a set of {PACK_SIZE} is {eur(PACK_PRICE_EUR)}.
          </p>
        </div>
        <div className="lw-chips">
          {GROUPS.map(([label, test], i) => {
            const n = (wall?.films || []).filter(test).length;
            return n > 0 ? (
              <button key={label} type="button" className={group === i ? 'on' : ''} onClick={() => setGroup(i)}>
                {label}
              </button>
            ) : null;
          })}
        </div>
        <div className="lw-grid">
          {films.map((f) => (
            <Tile key={f.slug} film={f} href={mirror(f.slug)} />
          ))}
        </div>
      </section>

      {events.length > 0 && (
        <section className="lw-band">
          <div className="lw-head">
            <h2>What just happened</h2>
          </div>
          <ul className="lw-log">
            {events.map((e, i) => (
              <li key={`${e.at}-${i}`}>
                <time>{clock(e.at)}</time> {e.text}
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="lw-foot">
        <p>
          {STUDIO.name} is being built this week on the Arctic Express hackathon, 3 to 6 December 2026. Films are made by our own software from what a brand shows on its public site; a brand
          that does not want its film shown here can write to us and it is taken down.
        </p>
      </footer>

      {claim && <Claim kind={claim.kind} url={claim.url} link={claim.kind === 'stage' ? wall?.links.stage || '' : wall?.links.express || ''} onClose={() => setClaim(null)} />}
    </div>
  );
}

/** The one box: type a site, learn whether its film exists. */
function Finder({ mirror, flash, expressLink, open }: { mirror: (slug: string) => string; flash: { code: string; price: number } | null; expressLink: string; open: boolean }) {
  // /live?site=yourstore.com arrives with the answer already looked up.
  const given = useRef(new URLSearchParams(window.location.search).get('site') || '').current;
  const [site, setSite] = useState(given);
  const [state, setState] = useState<'idle' | 'bad' | 'looking' | 'failed'>('idle');
  const [found, setFound] = useState<Found | null>(null);

  const lookUp = async (value: string) => {
    if (!looksLikeSite(value)) return setState('bad');
    setState('looking');
    setFound(null);
    const got = await findFilm(value);
    setFound(got);
    setState(got ? 'idle' : 'failed');
  };
  const look = (e: FormEvent) => {
    e.preventDefault();
    lookUp(site);
  };
  useEffect(() => {
    if (given) lookUp(given);
  }, [given]);

  return (
    <div className="lw-find">
      <form onSubmit={look} noValidate>
        <input type="text" inputMode="url" autoComplete="url" placeholder="yourstore.com" aria-label="Your website" value={site} onChange={(e) => setSite(e.target.value)} aria-invalid={state === 'bad'} />
        <button type="submit" className="go-btn" disabled={state === 'looking'}>
          {state === 'looking' ? 'Looking' : 'Look'}
        </button>
      </form>
      {state === 'bad' && <p className="lw-err">The address of a website, like yourstore.com</p>}
      {state === 'failed' && <p className="lw-err">We could not look that up just now. Try once more.</p>}

      {found?.found && (
        <div className="lw-hit" role="status">
          <img src={mediaUrl(found.slug, 'poster-s.jpg')} alt="" onError={(e) => (e.currentTarget.style.display = 'none')} />
          <div>
            <p className="lw-hit-t">
              <i className="dot" /> Yes. The film for {found.name} is ready.
            </p>
            <p>
              {found.paid
                ? 'It has been bought already. Open it to see it.'
                : flash
                  ? `See it on your own channels. Until today's prices end it is ${eur(flash.price)} instead of ${eur(LIST_PRICE_EUR)}.`
                  : 'See it on your own channels.'}
            </p>
            <a className="go-btn" href={mirror(found.slug)}>
              See my film
            </a>
          </div>
        </div>
      )}

      {found && !found.found && <Miss host={found.host} expressLink={expressLink} open={open} />}
    </div>
  );
}

/** No film for this site yet: be made next (paid), or ask for a free one. */
function Miss({ host, expressLink, open }: { host: string; expressLink: string; open: boolean }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'bad' | 'sending' | 'express' | 'free' | 'failed'>('idle');

  const send = async (kind: 'express' | 'free') => {
    if (!looksLikeEmail(email)) return setState('bad');
    setState('sending');
    const ok = kind === 'express' ? await reserve({ kind: 'express', url: host, contact: email.trim() }) : await askFree(host, email.trim(), 'from the live wall');
    if (!ok) return setState('failed');
    if (kind === 'express' && expressLink) {
      window.location.href = expressLink;
      return;
    }
    setState(kind);
  };

  if (state === 'express')
    return (
      <div className="lw-miss" role="status">
        <p className="lw-hit-t">You are in the queue for {host}.</p>
        <p>We will write to {email.trim()} with the payment link, and your film is made as soon as it is paid.</p>
      </div>
    );
  if (state === 'free')
    return (
      <div className="lw-miss" role="status">
        <p className="lw-hit-t">We have {host}.</p>
        <p>You will hear from us at {email.trim()} when your film is ready. There is no charge for seeing it.</p>
      </div>
    );

  return (
    <div className="lw-miss">
      <p className="lw-hit-t">Not yet: we have no film for {host}.</p>
      <label>
        <span>Where we send it</span>
        <input type="email" autoComplete="email" placeholder="[email redacted]" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={state === 'bad'} />
      </label>
      {state === 'bad' && <p className="lw-err">An email address we can answer</p>}
      <div className="lw-ways">
        {open && (
          <button type="button" className="lw-way is-first" disabled={state === 'sending'} onClick={() => send('express')}>
            <b>Make mine next · {eur(OFFER.express)}</b>
            <span>Your film goes to the front of the queue and you get it today, without a watermark, vertical and wide.</span>
          </button>
        )}
        <button type="button" className="lw-way" disabled={state === 'sending'} onClick={() => send('free')}>
          <b>Make mine when you can · free to see</b>
          <span>We make it in turn and write to you. You pay only if you want the film without the watermark.</span>
        </button>
      </div>
      {state === 'failed' && <p className="lw-err">That did not go through. Try once more.</p>}
    </div>
  );
}

/** A pitch slot or a queue jump asked for from a button: site and email, then the payment link or a reservation. */
function Claim({ kind, url, link, onClose }: { kind: 'express' | 'stage'; url?: string; link: string; onClose: () => void }) {
  const [site, setSite] = useState(url || '');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [state, setState] = useState<'idle' | 'bad-site' | 'bad-email' | 'sending' | 'sent' | 'failed'>('idle');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!looksLikeSite(site)) return setState('bad-site');
    if (!looksLikeEmail(email)) return setState('bad-email');
    setState('sending');
    const ok = await reserve({ kind, url: site.trim(), contact: email.trim(), name: name.trim() });
    if (!ok) return setState('failed');
    if (link) {
      window.location.href = link;
      return;
    }
    setState('sent');
  };

  const price = kind === 'stage' ? OFFER.stage : OFFER.express;
  return (
    <div className="lw-modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="lw-modal-in" onClick={(e) => e.stopPropagation()}>
        {state === 'sent' ? (
          <>
            <h2>Reserved for {name.trim() || site.trim()}.</h2>
            <p>We will write to {email.trim()} in the next minutes with the payment link or an invoice, whichever you prefer. The slot is yours when it is paid.</p>
            <button type="button" className="go-btn" onClick={onClose}>
              Close
            </button>
          </>
        ) : (
          <form onSubmit={submit} noValidate>
            <h2>
              {kind === 'stage' ? 'A pitch slot' : 'Make mine next'} · {eur(price)}
            </h2>
            {kind === 'stage' && <p>{OFFER.stageLine}</p>}
            <label>
              <span>Your website</span>
              <input type="text" inputMode="url" placeholder="yourbrand.com" value={site} onChange={(e) => setSite(e.target.value)} aria-invalid={state === 'bad-site'} />
            </label>
            {kind === 'stage' && (
              <label>
                <span>The name to show on the wall</span>
                <input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
              </label>
            )}
            <label>
              <span>Your email</span>
              <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={state === 'bad-email'} />
            </label>
            {state === 'bad-site' && <p className="lw-err">The address of a website, like yourbrand.com</p>}
            {state === 'bad-email' && <p className="lw-err">An email address we can answer</p>}
            {state === 'failed' && <p className="lw-err">That did not go through. Try once more.</p>}
            <button type="submit" className="go-btn" disabled={state === 'sending'}>
              {state === 'sending' ? 'Sending' : link ? 'Continue to payment' : 'Reserve it'}
            </button>
            <button type="button" className="link lw-cancel" onClick={onClose}>
              Not now
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

/** A film on the wall. It plays only while it is on screen. */
function Tile({ film: f, href, bought = false }: { film: WallFilm; href: string; bought?: boolean }) {
  const ref = useRef<HTMLAnchorElement | null>(null);
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') return setOnScreen(true);
    const io = new IntersectionObserver((entries) => setOnScreen(entries[0]?.isIntersecting ?? false), { rootMargin: '120px' });
    io.observe(node);
    return () => io.disconnect();
  }, []);
  return (
    <a className="lw-tile" href={href} ref={ref}>
      <span className="lw-thumb">
        <img src={mediaUrl(f.slug, 'poster-s.jpg')} alt="" loading="lazy" />
        {onScreen && f.tile && <video src={mediaUrl(f.slug, 'tile.mp4')} autoPlay loop muted playsInline preload="metadata" aria-label={f.name} />}
      </span>
      <span className="lw-cap">
        <b>
          {bought && <i className="dot" />} {f.name}
        </b>
        <span>{[f.city, f.host].filter(Boolean).join(' · ')}</span>
      </span>
    </a>
  );
}

export default LiveWall;
