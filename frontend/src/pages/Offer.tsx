import { useEffect, useMemo, useRef, useState } from 'react';
import type { Business, UnlockInfo } from '../types';
import { checkoutUrl, checkoutWithToken, fetchUnlock, posterImageUrl, previewVideoUrl, widePreviewUrl } from '../data/live';
import { localMediaUrl } from '../data/localMedia';
import { fetchLivePage, type LaunchOffer } from '../data/offer';
import { pageBeacon, sessionId } from '../data/events';
import { track } from '../analytics';
import {
  briefOpening,
  dayClock,
  deadline,
  endCardOptions,
  euro,
  filmSeconds,
  formatSeconds,
  letterDate,
  localCue,
  quotableFreshLine,
  readDirect,
  writeDirect,
  type Brief,
  type DirectRequest,
  placeOf,
  tradeOf,
} from '../data/facts';
import { COPY, LIST_PRICE_EUR, PACK_PRICE_EUR, PACK_SIZE, STUDIO, type Lang } from '../copy';
import { Film } from '../components/Film';
import { FilmStrip, FrameStill, clockOf } from '../components/FilmStrip';
import { AboutYou } from './AboutYou';
import { Thread, takeSays } from './Thread';
import { rememberMine } from '../data/demo';
import '../styles/owner.css';
import {
  SHEET_SERVICE,
  getSheet,
  sendFeedback,
  ownerWords,
  readyTakes,
  sendEdits,
  type Change,
  type Edit,
  type EditResult,
  type Revision,
  type SheetRecord,
} from '../data/sheet';

interface OfferProps {
  business: Business;
  brief?: Brief | null;
  lang: Lang;
  onLang: (lang: Lang) => void;
  wiping: boolean;
  onHome: () => void;
}

type Tab = 'ad' | 'changes' | 'files' | 'about';
const TABS: Tab[] = ['ad', 'changes', 'files', 'about'];

/** The section a page address asks for: '#changes', or the older '#direct'. */
function tabFromHash(): Tab {
  const h = window.location.hash.replace('#', '');
  if (h === 'direct') return 'changes';
  return (TABS as string[]).includes(h) ? (h as Tab) : 'ad';
}

/** The service's reason for refusing an edit, in the owner's language. */
function whyRefused(lang: Lang, reason: string): string {
  const d = COPY[lang].offer.direct;
  const long = /(\d+) characters.*?(\d+)\s*$/.exec(reason);
  if (long) return d.whyTooLong(long[1], long[2]);
  if (/^no option/i.test(reason)) return d.whyNoOption;
  if (/one sentence/i.test(reason)) return d.whyOneSentence;
  if (/^empty$/i.test(reason)) return d.whyEmpty;
  return reason;
}

/** The four sections' marks on the rail: a film, a pencil, a tray with an arrow, a shopfront. Drawn here, 18 px. */
function TabIcon({ tab }: { tab: Tab }) {
  const paths: Record<Tab, React.ReactNode> = {
    ad: (
      <>
        <rect x="5.5" y="2.5" width="13" height="19" rx="2.5" />
        <path d="M10.2 9.2v5.6l4.6-2.8z" fill="currentColor" stroke="none" />
      </>
    ),
    changes: (
      <>
        <path d="M4 20h4.2L19.4 8.8a1.9 1.9 0 0 0 0-2.7l-1.5-1.5a1.9 1.9 0 0 0-2.7 0L4 15.8z" />
        <path d="M13.5 6.5l4 4" />
      </>
    ),
    files: (
      <>
        <path d="M12 3.5v11" />
        <path d="M7.5 10.5l4.5 4.5 4.5-4.5" />
        <path d="M4.5 16.5v2a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2" />
      </>
    ),
    about: (
      <>
        <path d="M4 9.5l1.6-5h12.8l1.6 5" />
        <path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0" />
        <path d="M5.5 12v8.5h13V12" />
        <path d="M10 20.5v-4.5h4v4.5" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {paths[tab]}
    </svg>
  );
}

/**
 * The owner's own page: the letter and the film a small studio made them, and around it their
 * place. Four sections in plain words: the ad with its one price and one button, the changes
 * they ask for, the files once it is theirs, and what we know about them. The link is the key;
 * there is no account. No machinery on this page (SPEC 14:10), and nothing promised that the
 * live /v/ page does not promise.
 */
export function Offer({ business: b, brief, lang, onLang, wiping, onHome }: OfferProps) {
  const t = COPY[lang].offer;
  const [muted, setMuted] = useState(true);
  const [unlock, setUnlock] = useState<UnlockInfo | null>(null);
  const [offer, setOffer] = useState<LaunchOffer | null>(null);
  const [hasWide, setHasWide] = useState(false);
  const [wantWide, setWantWide] = useState(false);
  const [copied, setCopied] = useState(false);
  const [noThanks, setNoThanks] = useState(false);
  const [saidNo, setSaidNo] = useState<'idle' | 'sending' | 'done'>('idle');
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const tabsRef = useRef<HTMLElement | null>(null);
  const sideRef = useRef<HTMLDivElement | null>(null);
  const [buyInView, setBuyInView] = useState(false);
  const buyRef = useRef<HTMLAnchorElement | null>(null);
  // The sheet service, when it answers: this business's sheet and the takes made from the owner's edits.
  const [record, setRecord] = useState<SheetRecord | null>(null);
  const [version, setVersion] = useState(0); // 0 is the film we made; 1, 2, ... are the owner's takes
  const [words, setWords] = useState<Record<number, string>>({}); // the owner's own words per take, as sent from this page
  const filmRef = useRef<HTMLElement | null>(null);
  // A moment of the film the owner wants to say something about: it opens the note with its time.
  const [pin, setPin] = useState<{ at: string; n: number } | null>(null);
  const [marked, setMarked] = useState<number[]>([]); // the moments pinned on this visit, in seconds
  const [compare, setCompare] = useState(false); // two versions side by side
  // Read once: a wide screen gets the console (rail, player, inspector), a phone the stacked page.
  const desk = useRef(window.matchMedia('(min-width: 1024px)').matches).current;
  // What happens on this page, told to the live site once each (data/events.ts): open, play, half, nearly all, buy pressed.
  const beacon = useMemo(() => pageBeacon(b.slug), [b.slug]);
  const mutedNow = useRef(muted);
  mutedNow.current = muted;

  // Asked once when the page opens: the clean film and the real key for a business
  // known as paid (so they are loaded before any wipe), the launch offer, and
  // whether a wide cut exists.
  useEffect(() => {
    let live = true;
    setUnlock(null);
    setOffer(null);
    setHasWide(false);
    setWantWide(false);
    setMuted(true);
    setNoThanks(false);
    setSaidNo('idle');
    setTab(tabFromHash());
    rememberMine(b.slug);
    setRecord(null);
    setVersion(0);
    setWords({});
    setPin(null);
    setMarked([]);
    setCompare(false);
    getSheet(b.slug).then((r) => live && setRecord(r));
    fetchUnlock(b.slug).then((u) => live && setUnlock(u));
    // One read of the live page: the launch offer, and the page token that lets this page's events count.
    fetchLivePage(b.slug).then((page) => {
      if (!live) return;
      setOffer(page.offer);
      beacon.setToken(page.pageToken);
    });
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.muted = true;
    probe.onloadedmetadata = () => live && setHasWide(true);
    probe.src = widePreviewUrl(b.slug);
    return () => {
      live = false;
      probe.removeAttribute('src');
    };
  }, [b.slug, beacon]);

  // A forwarded link should preview as their own film, and a private page stays out of search.
  useEffect(() => {
    const previous = document.title;
    document.title = t.title(b.name);
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex';
    const og = document.createElement('meta');
    og.setAttribute('property', 'og:image');
    og.content = posterImageUrl(b.slug);
    document.head.append(robots, og);
    return () => {
      document.title = previous;
      robots.remove();
      og.remove();
    };
  }, [b.slug, b.name, t]);

  const paid = Boolean(b.paid);

  // The checkout link, with the launch code and the owner's token when we hold them.
  const [tokenHref, setTokenHref] = useState('');
  // The 5-pack's checkout. Never with the launch code: that code is for the single ad, and CREEM refusing it would spend it.
  const [packHref, setPackHref] = useState('');
  useEffect(() => {
    let live = true;
    setTokenHref('');
    setPackHref('');
    checkoutWithToken(b.slug, offer?.code).then((href) => live && setTokenHref(href));
    checkoutWithToken(b.slug).then((href) => live && setPackHref(`${href}${href.includes('?') ? '&' : '?'}plan=pack`));
    return () => {
      live = false;
    };
  }, [b.slug, offer?.code]);

  // The film played (with sound or without), half of it was seen, and nearly all of it. Only the film in
  // the frame counts (not the strip's stills), and only while the page is in front of someone.
  useEffect(() => {
    const host = filmRef.current;
    if (!host) return;
    const filmOf = (e: Event) => (e.target instanceof HTMLVideoElement && e.target.closest('.film-wrap') ? e.target : null);
    const onPlaying = (e: Event) => {
      if (!filmOf(e)) return;
      if (mutedNow.current) beacon.once('play', 0);
      else beacon.once('play', 1, 'play-sound');
    };
    const onTime = (e: Event) => {
      const v = filmOf(e);
      if (!v || !Number.isFinite(v.duration) || v.duration <= 0 || document.visibilityState !== 'visible') return;
      const seen = v.currentTime / v.duration;
      if (seen >= 0.5) beacon.once('progress', 50);
      if (seen >= 0.9) beacon.once('complete', 100);
    };
    // Media events do not bubble; listening in the capture phase hears every video inside the film.
    host.addEventListener('playing', onPlaying, true);
    host.addEventListener('timeupdate', onTime, true);
    return () => {
      host.removeEventListener('playing', onPlaying, true);
      host.removeEventListener('timeupdate', onTime, true);
    };
  }, [beacon]);
  // Sound turned on: the film is being watched, not just playing.
  useEffect(() => {
    if (!muted) beacon.once('play', 1, 'play-sound');
  }, [muted, beacon]);

  // When the page turns paid while it is open, ask again for the key and the clean films.
  const wasPaid = useRef(paid);
  useEffect(() => {
    if (paid && !wasPaid.current) fetchUnlock(b.slug).then((u) => u && setUnlock(u));
    wasPaid.current = paid;
  }, [paid, b.slug]);

  // One green button at a time: the bar at the bottom of a phone shows only while the
  // button in the letter is off screen.
  useEffect(() => {
    const node = buyRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => setBuyInView(entries[0]?.isIntersecting ?? false));
    io.observe(node);
    return () => io.disconnect();
  }, [paid, b.slug]);

  const opening = briefOpening(brief, lang);
  const fresh = quotableFreshLine(b);
  // With a sheet, only the sheet opens the letter: what the owner is pushing, in their own
  // published words, and only when that stands on a current line of theirs.
  const sheet = record?.sheet ?? null;
  const sawLine = sheet
    ? sheet.confidence === 'inferred' && sheet.pushing
      ? t.saw(sheet.pushing.text)
      : ''
    : opening || (fresh ? t.saw(fresh) : '');
  const takes = readyTakes(record?.takes ?? []);
  // Every request that changed the sheet is a version, whether or not a film could be cut for it.
  const requests = (record?.takes ?? []).filter((r) => r.changes.some((c) => c.field !== 'note'));
  const shown = !wiping && version > 0 ? takes[version - 1] : undefined;

  const onEdited = (result: EditResult, ownWords: string) => {
    const at = new Date().toISOString();
    const revision: Revision = { rev: result.sheet.rev, at, changes: result.changes, recut: result.recut, take: result.take };
    const next: SheetRecord = { sheet: result.sheet, takes: [...(record?.takes ?? []), revision] };
    setRecord(next);
    if (result.take.status === 'ready') {
      const n = readyTakes(next.takes).length;
      setVersion(n);
      setWantWide(false);
      if (ownWords) setWords((w) => ({ ...w, [n]: ownWords }));
      showChange();
    }
  };

  // An owner's change lands on the end of the film. So a version is shown from just before its end,
  // and on a phone the film is brought back into view: the change is seen at once, not after a wait.
  const showChange = () => {
    const film = filmRef.current;
    if (film && film.getBoundingClientRect().top < 0) film.scrollIntoView({ block: 'start', behavior: 'smooth' });
    let tries = 0;
    const id = window.setInterval(() => {
      const all = Array.from(filmRef.current?.querySelectorAll('video') ?? []);
      if (all.length > 0 && all.every((v) => Number.isFinite(v.duration) && v.duration > 0)) {
        window.clearInterval(id);
        for (const v of all) {
          v.currentTime = Math.max(0, v.duration - 4.5);
          v.play().catch(() => {});
        }
      } else if (++tries > 30) window.clearInterval(id);
    }, 100);
  };
  const pickVersion = (n: number) => {
    setVersion(n);
    if (n > 0) setWantWide(false);
    showChange();
  };
  const toggleCompare = () => {
    setCompare((c) => !c);
    setWantWide(false);
    showChange();
  };
  /** Take the film (every layer of it) to a moment and let it play from there. */
  const seekTo = (seconds: number) => {
    for (const v of Array.from(filmRef.current?.querySelectorAll('video') ?? [])) {
      try {
        v.currentTime = Math.max(0, Math.min(seconds, (v.duration || seconds) - 0.05));
      } catch {
        // not seekable yet
      }
      v.play().catch(() => {});
    }
  };
  const fullScreen = () => {
    const player = filmRef.current?.querySelector('.c-player');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else player?.requestFullscreen?.().catch(() => {});
  };

  const seconds = filmSeconds(b);
  // Whole seconds in a letter: nobody writes 'a 16.5 second ad' to a person.
  const secs = seconds ? String(Math.round(seconds)) : '';
  const price = offer ? offer.price_eur : LIST_PRICE_EUR;
  const priceText = euro(price, lang);
  // The tab's session rides along to the checkout (web/server.ts passes it to CREEM), so a payment can be tied to its visit.
  const withSession = (href: string) => `${href}${href.includes('?') ? '&' : '?'}s=${encodeURIComponent(sessionId())}`;
  const goHref = withSession(tokenHref || checkoutUrl(b.slug) + (offer ? `?code=${encodeURIComponent(offer.code)}` : ''));
  const packGoHref = withSession(packHref || `${checkoutUrl(b.slug)}?plan=pack`);
  const startCheckout = () => beacon.once('checkout_start', price, 'checkout-single');
  const cue = localCue(price, lang);

  // The clean film: the server's signed stream, else the copy mirrored to this machine,
  // so a bought film stays clean even while the live site is restarting.
  const localClean = localMediaUrl(b.slug, 'final.mp4');
  const cleanWide = unlock?.stream_wide || localMediaUrl(b.slug, 'final-16x9.mp4');
  // Once bought, the wide version is offered only if its clean file exists: no
  // "it is yours" over a watermarked film.
  const canWide = hasWide && (!paid || Boolean(cleanWide));
  const wide = wantWide && canWide;
  const cleanSrc = (wide ? cleanWide : unlock?.stream || localClean) || undefined;
  const cleanFile = unlock?.download || unlock?.stream || localClean;
  const cleanWideFile = unlock?.download_wide || cleanWide;
  const licenceKey = unlock?.license_key || b.paid?.license_key;
  const isTest = unlock?.test ?? b.paid?.test ?? false;
  const paidWhen = dayClock(unlock?.paid_at || b.paid?.at, lang);
  const dated = letterDate(b.status?.updated_at || b.created_at, lang);

  // The film that is playing, as a file the strip can take its stills from.
  // Two versions side by side: the film we made, and the owner's chosen version (the latest, if the first is chosen).
  const cmpTake = compare && !wiping && takes.length > 0 ? shown ?? takes[takes.length - 1] : null;
  const numberOf = (rev: number) => (takes.some((k) => k.rev === rev) ? requests.findIndex((r) => r.rev === rev) + 2 : 0);
  const playing = cmpTake
    ? cmpTake.url
    : shown
    ? shown.url
    : wide
    ? (paid && cleanSrc) || widePreviewUrl(b.slug)
    : (paid && cleanSrc) || previewVideoUrl(b.slug);
  // Every moment the owner has commented on: this visit's, and the ones kept with their notes ('0:06 ...').
  const pinned = [
    ...marked,
    ...(record?.takes ?? []).flatMap((r) =>
      r.changes.flatMap((c) => {
        const m = c.field === 'note' && c.to ? /^(\d+):(\d\d)\b/.exec(c.to) : null;
        return m ? [Number(m[1]) * 60 + Number(m[2])] : [];
      })
    ),
  ];

  const copyKey = () => {
    if (!licenceKey) return;
    navigator.clipboard?.writeText(licenceKey);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const o = COPY[lang].owner;

  // An address that names a section (a link in a message, the back button) opens that section.
  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Move between the sections. The address remembers the section, and on a phone the row of
  // sections is brought back to the top when the new section would start out of sight.
  const go = (next: Tab) => {
    setTab(next);
    window.history.replaceState({}, '', `${window.location.pathname}${next === 'ad' ? '' : `#${next}`}`);
    // On a wide screen the section opens in the inspector, from its top.
    sideRef.current?.scrollTo({ top: 0 });
    const nav = tabsRef.current;
    if (!nav || nav.offsetParent === null) return;
    const top = nav.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.7) nav.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  // "No thanks", said to us and kept with the business, so it is more than a sentence on a page.
  const sayNo = async () => {
    if (saidNo !== 'idle') return;
    setSaidNo('sending');
    const out = await sendEdits(b.slug, { edits: [{ op: 'note', text: o.noThanksNote }] });
    setSaidNo(out ? 'done' : 'idle');
    // PostHog hears every "no thanks", also when the sheet service had nowhere to keep it
    track('no_thanks', { slug: b.slug, delivered: !!out });
  };

  // The files as a list: a picture of each, what it is, and the way to get it. Before the ad is
  // bought the same list says what will be here.
  const fileRow = (key: string, src: string, title: string, meta: string, href: string | null | undefined, name: string, lead: boolean) => (
    <li key={key} className={key === 'wide' ? 'is-wide' : undefined}>
      <FrameStill src={src} at={2} />
      <span className="f-what">
        <b>{title}</b>
        <span>{meta}</span>
      </span>
      {href ? (
        <a className={lead ? 'ink-btn' : 'line-btn'} href={href} download={name} target="_blank" rel="noopener">
          {o.files.download}
        </a>
      ) : (
        <span className="f-later">{paid ? o.files.missing : o.files.later}</span>
      )}
    </li>
  );
  const files = (
    <>
      {!paid && <p className="files-later">{o.filesLater}</p>}
      {paid && !cleanFile && <p className="note">{t.noCleanFile}</p>}
      <ul className="file-list">
        {fileRow('tall', previewVideoUrl(b.slug), o.files.vertical, o.files.verticalMeta, paid ? cleanFile : null, `${b.slug}-1080x1920.mp4`, true)}
        {hasWide && fileRow('wide', widePreviewUrl(b.slug), o.files.wide, o.files.wideMeta, paid ? cleanWideFile : null, `${b.slug}-1920x1080.mp4`, false)}
      </ul>
      <p className="get rights">{o.rights}</p>
      {licenceKey && (
        <div className="key">
          {t.licence}
          <code>{licenceKey}</code>
          <span className="row">
            <button type="button" className="link" onClick={copyKey}>
              {copied ? t.copied : t.copy}
            </button>
            {unlock?.receipt_url && (
              <a className="link" href={unlock.receipt_url} target="_blank" rel="noopener">
                {t.receipt}
              </a>
            )}
          </span>
        </div>
      )}
    </>
  );

  return (
    <div className={`page owner tab-${tab} ${paid ? 'is-paid' : ''}`} lang={lang}>
      <header className="top">
        <button type="button" className="mark" onClick={onHome}>
          <img className="logo" src="/brand/tomorrow-studio-logo-ink.svg" alt={STUDIO.name} />
        </button>
        {/* On a wide screen: whose place this is and where the ad stands. */}
        <div className="c-biz">
          <img src={posterImageUrl(b.slug)} alt="" />
          <span className="c-name">
            <b>{b.name}</b>
            <span>{[placeOf(b), tradeOf(b, lang)].filter(Boolean).join(' · ')}</span>
          </span>
          <span className="c-pill">{o.console.private}</span>
          <span className={`c-pill ${paid ? 'is-paid' : ''}`}>
            {paid && <i className="dot" />}
            {paid ? o.console.bought : o.console.preview}
          </span>
        </div>
        {/* Where the ad stands: made, changed as the owner asked, and the green light. */}
        <ol className="c-steps">
          <li className="done">
            <i />
            <span>
              {o.steps.made}
              {dated && <small>{dated}</small>}
            </span>
          </li>
          <li className={requests.length > 0 ? 'done' : paid ? 'skip' : 'now'}>
            <i />
            <span>
              {o.steps.changes}
              <small>{requests.length > 0 ? o.steps.asked(requests.length) : o.steps.free}</small>
            </span>
          </li>
          <li className={paid ? 'done go' : requests.length > 0 ? 'now' : ''}>
            <i />
            <span>
              {o.steps.greenlight}
              <small>{paid ? paidWhen || o.console.bought : priceText}</small>
            </span>
          </li>
        </ol>
        <span className="top-r">
          <button type="button" className="link" onClick={() => onLang(lang === 'fi' ? 'en' : 'fi')}>
            {COPY[lang].switchTo}
          </button>
          {/* One green button at a time: this one shows only while the section with the price is closed. */}
          {!paid && tab !== 'ad' && (
            <a className="go-btn c-buy" href={goHref} target="_blank" rel="noopener" onClick={startCheckout}>
              {t.buy(priceText)}
            </a>
          )}
        </span>
      </header>

      <main className={`offer-main ${wide && !shown ? 'is-wide' : ''}`}>
        {/* The sections as a rail down the left of a wide screen. On a phone the row of words below does this. */}
        <nav className="c-rail" aria-label={o.sections}>
          {TABS.map((k) => (
            <button type="button" key={k} className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}>
              <TabIcon tab={k} />
              {o.tabs[k]}
              {k === 'changes' && requests.length > 0 && <span className="count">{requests.length + 1}</span>}
            </button>
          ))}
          {desk && (
            <div className="c-vers">
              <span className="c-rail-label">{t.direct.versions}</span>
              <button type="button" className={`c-ver ${version === 0 ? 'on' : ''}`} aria-pressed={version === 0} onClick={() => pickVersion(0)}>
                <FrameStill src={previewVideoUrl(b.slug)} />
                <span>
                  <b>{t.direct.version(1)}</b>
                  <span>{t.direct.original}</span>
                </span>
              </button>
              {requests.map((r, i) => {
                const n = r.take?.status === 'ready' ? takes.findIndex((k) => k.rev === r.rev) + 1 : 0;
                const first = r.changes.find((c) => c.field !== 'note');
                // On the rail a version is named by what changed in it, not by the sentence that asked for it.
                const own =
                  (first?.field === 'language' && first.to ? t.direct.languages[first.to as Lang] || first.to : first?.to) ||
                  ownerWords(r.changes) ||
                  '';
                return n > 0 ? (
                  <button type="button" key={r.rev} className={`c-ver ${n === version ? 'on' : ''}`} aria-pressed={n === version} onClick={() => pickVersion(n)}>
                    <FrameStill src={takes[n - 1].url} />
                    <span>
                      <b>{t.direct.version(i + 2)}</b>
                      <span>{own}</span>
                    </span>
                  </button>
                ) : (
                  <div key={r.rev} className="c-ver is-wait">
                    <span className="still" />
                    <span>
                      <b>{t.direct.version(i + 2)}</b>
                      <span>{r.take?.status === 'failed' ? t.direct.failed : t.direct.pending}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <span className="c-rail-foot">{o.keys}</span>
        </nav>

        <section className="o-film" ref={filmRef}>
          <div className="c-player">
          <div className={`film-wrap ${wiping ? 'wiping' : ''} ${cmpTake ? 'is-cmp' : ''}`}>
            {cmpTake ? (
              <>
                <figure className="cmp">
                  <Film slug={b.slug} muted cleanSrc={unlock?.stream || localClean || undefined} paid={paid} onPaper />
                  <figcaption>
                    <b>{t.direct.version(1)}</b> {t.direct.original}
                  </figcaption>
                </figure>
                <figure className="cmp">
                  <TakeFilm key={cmpTake.url} url={cmpTake.url} muted={muted} onToggleSound={() => setMuted((m) => !m)} />
                  <figcaption>
                    <b>{t.direct.version(numberOf(cmpTake.rev))}</b>{' '}
                    {requests.find((r) => r.rev === cmpTake.rev)?.changes.find((c) => c.field !== 'note')?.to || cmpTake.words}
                  </figcaption>
                </figure>
              </>
            ) : shown ? (
              <TakeFilm key={shown.url} url={shown.url} muted={muted} onToggleSound={() => setMuted((m) => !m)} />
            ) : (
              <Film
                slug={b.slug}
                wide={wide}
                muted={muted}
                onToggleSound={() => setMuted((m) => !m)}
                cleanSrc={cleanSrc}
                paid={paid}
                wiping={wiping}
                onPaper
              />
            )}
            <div className="sweep-clip">
              <i className="sweep" />
            </div>
            {muted && !cmpTake && <span className="film-hint">{t.tapForSound}</span>}
          </div>
          <p className="film-note">
            {!paid && <span>{t.watermark}</span>}
            <button type="button" className="link" onClick={() => setMuted((m) => !m)}>
              {muted ? t.soundOn : t.soundOff}
            </button>
            {canWide && !shown && !cmpTake && (
              <button type="button" className="link" onClick={() => setWantWide((w) => !w)}>
                {wide ? t.vertical : t.wide}
              </button>
            )}
            {takes.length > 0 && !wiping && (
              <button type="button" className={`link ${compare ? 'on' : ''}`} aria-pressed={compare} onClick={toggleCompare}>
                {compare ? o.compareOff : o.compare}
              </button>
            )}
            <button type="button" className="link p-full" onClick={fullScreen}>
              {o.fullScreen}
            </button>
          </p>
          {!wiping && (
            <FilmStrip
              key={playing}
              host={filmRef}
              src={playing}
              words={o.strip}
              frames={window.matchMedia('(min-width: 1024px)').matches ? 12 : 8}
              pins={pinned}
              onComment={
                record
                  ? (seconds) => {
                      setMarked((m) => [...m, seconds]);
                      setPin((p) => ({ at: clockOf(seconds), n: (p?.n ?? 0) + 1 }));
                      go('changes');
                    }
                  : undefined
              }
            />
          )}
          </div>
        </section>

        <div className="o-side" ref={sideRef}>
        <section className="o-hello">
          <p className="owner-line">{o.whose(b.name)}</p>
          {dated && <p className="dateline">{t.dateLine(dated)}</p>}
          <h1>{t.hello(b.name)}</h1>
          <div className="letter">
            {sawLine && <p>{sawLine}</p>}
            <p>
              {sawLine ? (secs ? t.didAbout(secs) : t.didAboutPlain) : secs ? t.did(secs) : t.didPlain} {t.nobody}
            </p>
            <p>
              {!paid && `${t.ifYouLike} `}
              {t.onlyYou}
            </p>
          </div>
        </section>

        <section className="o-body">
          <nav className="o-tabs" ref={tabsRef} aria-label={o.sections}>
            {TABS.map((k) => (
              <button type="button" key={k} className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}>
                {o.tabs[k]}
              </button>
            ))}
          </nav>

          {/* 1. The ad: the price and the one button, or "it is yours". */}
          <div className="o-panel" hidden={tab !== 'ad'}>
            {!paid ? (
              <div className="buy">
                <div className="price">
                  <b>{priceText}</b>
                  {cue && <span className="cue">{cue}</span>}
                  {offer && <s>{euro(offer.list_eur, lang)}</s>}
                  <span>{t.onePayment}</span>
                </div>
                {offer && <p className="offer-line">{t.launch(priceText, deadline(offer.expires_at, lang))}</p>}
                <a ref={buyRef} className="go-btn" href={goHref} target="_blank" rel="noopener" onClick={startCheckout}>
                  {t.buy(priceText)}
                </a>
                <p className="reassure">{t.reassure}</p>

                <h2 className="sub">{t.whatYouGet}</h2>
                <p className="get">{t.gets[0]}</p>
                {hasWide && <p className="get">{t.getsWide}</p>}
                <p className="get">{t.gets[1]}</p>
              </div>
            ) : null}

            {/* More than one: the 5-pack, quiet under the order card. The single ad keeps the one green button. */}
            {!paid ? (
              <div className="pack">
                <p className="pack-title">{t.packTitle}</p>
                <p className="aside">
                  {t.packLine(
                    [euro(PACK_PRICE_EUR, lang), localCue(PACK_PRICE_EUR, lang) && `(${localCue(PACK_PRICE_EUR, lang)})`].filter(Boolean).join(' '),
                    euro(PACK_PRICE_EUR / PACK_SIZE, lang)
                  )}
                </p>
                <a
                  className="line-btn"
                  href={packGoHref}
                  target="_blank"
                  rel="noopener"
                  onClick={() => beacon.once('checkout_start', PACK_PRICE_EUR, 'checkout-pack')}
                >
                  {t.packBuy(euro(PACK_PRICE_EUR, lang))}
                </a>
              </div>
            ) : (
              <div className="yours">
                <h2>{t.yours}</h2>
                <p className="when">
                  <i className="dot" />
                  {paidWhen && <span>{t.paidAt(paidWhen)}</span>}
                  {isTest && <span className="tag">{t.testPayment}</span>}
                </p>
                {cleanFile ? (
                  <div className="dls">
                    <a className="ink-btn" href={cleanFile} download={`${b.slug}-1080x1920.mp4`} target="_blank" rel="noopener">
                      {t.downloadVertical}
                    </a>
                    <button type="button" className="link" onClick={() => go('files')}>
                      {o.allFiles}
                    </button>
                  </div>
                ) : (
                  <p className="note">{t.noCleanFile}</p>
                )}
              </div>
            )}

            <p className="to-changes">
              <button type="button" className="link" onClick={() => go('changes')}>
                {o.toChanges}
              </button>
            </p>

            {!paid && (
              <div className="o-links">
                <div>
                  <button type="button" className="link" onClick={() => setNoThanks((v) => !v)} aria-expanded={noThanks}>
                    {t.noThanks}
                  </button>
                  {noThanks && (
                    <p className="aside">
                      {t.noThanksLine}{' '}
                      {record &&
                        (saidNo === 'done' ? (
                          <span role="status">{o.noThanksDone}</span>
                        ) : (
                          <button type="button" className="link" onClick={sayNo} disabled={saidNo === 'sending'}>
                            {o.noThanksTell}
                          </button>
                        ))}
                    </p>
                  )}
                </div>
              </div>
            )}

            {paid && (
              <p className="aside friend">
                {o.friend}{' '}
                <a className="link" href="/#order">
                  {o.friendLink}
                </a>
              </p>
            )}

            <p className="sign">
              {t.regards}{' '}
              <b>{STUDIO.person || STUDIO.name}</b>
              <span>
                {[STUDIO.person ? STUDIO.name : '', STUDIO.place, STUDIO.businessId].filter(Boolean).join(', ')}
              </span>
              {STUDIO.email && (
                <a className="link" href={`mailto:${STUDIO.email}`}>
                  {STUDIO.email}
                </a>
              )}
            </p>

            {!paid && <p className="fine">{t.notAffiliated(b.name)}</p>}
          </div>

          {/* 2. Changes: every version asked for, and the way to ask for another. */}
          <div className="o-panel o-direct" hidden={tab !== 'changes'}>
            <h2 className="c-title">{o.tabs.changes}</h2>
            {!desk && requests.length > 0 && (
              <div className="versions">
                <p className="slip-label">{t.direct.versions}</p>
                <div className="vers">
                  <button type="button" className={`ver ${version === 0 ? 'on' : ''}`} aria-pressed={version === 0} onClick={() => pickVersion(0)}>
                    <FrameStill src={previewVideoUrl(b.slug)} />
                    <b>{t.direct.version(1)}</b>
                    <span>{t.direct.original}</span>
                  </button>
                  {requests.map((r, i) => {
                    // Its place among the takes that have a film, if it has one.
                    const n = r.take?.status === 'ready' ? takes.findIndex((k) => k.rev === r.rev) + 1 : 0;
                    if (n === 0) return null;
                    const first = r.changes.find((c) => c.field !== 'note');
                    const own =
                      words[n] ||
                      ownerWords(r.changes) ||
                      (first?.field === 'language' && first.to ? t.direct.languages[first.to as Lang] || first.to : first?.to) ||
                      '';
                    return (
                      <button type="button" key={`${r.rev}-${i}`} className={`ver ${n === version ? 'on' : ''}`} aria-pressed={n === version} onClick={() => pickVersion(n)}>
                        <FrameStill src={takes[n - 1].url} />
                        <b>{t.direct.version(i + 2)}</b>
                        {own && <span>{own}</span>}
                      </button>
                    );
                  })}
                </div>
                {/* Asked for, with no film yet: said plainly, one line each. */}
                {requests.some((r) => r.take?.status !== 'ready') && (
                  <ul>
                    {requests.map((r, i) => {
                      if (r.take?.status === 'ready') return null;
                      const first = r.changes.find((c) => c.field !== 'note');
                      const own = ownerWords(r.changes) || first?.to || '';
                      return (
                        <li key={`${r.rev}-${i}`}>
                          <b>{t.direct.version(i + 2)}</b>{' '}
                          <span>
                            {own && `”${own}”, `}
                            {r.take?.status === 'failed' ? t.direct.failed : t.direct.pending}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
            {record && (
              <>
                <Thread
                  lang={lang}
                  revisions={record.takes}
                  numberOf={numberOf}
                  filmOf={(rev) => takes.find((k) => k.rev === rev)?.url ?? null}
                  onPlay={(rev) => pickVersion(takes.findIndex((k) => k.rev === rev) + 1)}
                  onSeek={seekTo}
                />
                <h3 className="c-sub">{o.thread.next}</h3>
              </>
            )}
            {record ? (
              <DirectSheet business={b} lang={lang} record={record} onEdited={onEdited} pin={pin} playing={playing} />
            ) : (
              <ReplySlip business={b} lang={lang} />
            )}
          </div>

          {/* 3. Files: what is theirs once it is bought. */}
          <div className="o-panel" hidden={tab !== 'files'}>
            <h2 className="c-title">{o.tabs.files}</h2>
            {files}
          </div>

          {/* 4. About you: the sheet shown to its owner, each line with its source, each correctable. */}
          <div className="o-panel" hidden={tab !== 'about'}>
            <h2 className="c-title">{o.tabs.about}</h2>
            <AboutYou business={b} lang={lang} record={record} onEdited={onEdited} why={(reason) => whyRefused(lang, reason)} />
          </div>
        </section>
        </div>
      </main>

      {!paid && (
        <div className={`buybar ${buyInView ? 'is-away' : ''}`} aria-hidden={buyInView}>
          <b>{priceText}</b>
          <a className="go-btn" href={goHref} target="_blank" rel="noopener" tabIndex={buyInView ? -1 : 0} onClick={startCheckout}>
            {t.buy(priceText)}
          </a>
        </div>
      )}
    </div>
  );
}

/**
 * The owner's reply: what they would change about their ad. Three kinds of ready-made
 * choices drawn from their own record (language, a customer's words to close on, a last
 * line) and one free note, sent together. It is kept with this page and shown in the
 * paper trail; no re-cut and no time is promised, because nothing behind it makes one.
 */
function ReplySlip({ business: b, lang }: { business: Business; lang: Lang }) {
  const d = COPY[lang].offer.direct;
  const quotes = (b.reviews || []).slice(0, 3);
  const endCards = endCardOptions(b);
  const [sent, setSent] = useState<DirectRequest | null>(null);
  // Where the last request stands: on its way, with us, or only in this browser.
  const [status, setStatus] = useState<'sending' | 'reached' | 'local'>('local');
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<Lang | null>(null);
  const [quoteIndex, setQuoteIndex] = useState<number | null>(null);
  const [endCard, setEndCard] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [contact, setContact] = useState('');

  useEffect(() => {
    const stored = readDirect(b.slug);
    setSent(stored);
    setStatus(stored?.reached ? 'reached' : 'local');
    setOpen(false);
    setLanguage(stored?.language ?? null);
    setQuoteIndex(stored?.quoteIndex ?? null);
    setEndCard(stored?.endCard ?? null);
    setNote(stored?.note ?? '');
    setContact(stored?.contact ?? '');
  }, [b.slug]);

  const empty = language === null && quoteIndex === null && endCard === null && !note.trim();

  // Kept in this browser first, then sent. The page says it reached us only when the service says so.
  const deliver = async (request: DirectRequest) => {
    writeDirect(b.slug, { ...request, reached: false });
    setSent(request);
    setStatus('sending');
    const ok = await sendFeedback(b.slug, {
      language: request.language,
      quoteIndex: request.quoteIndex,
      quote: request.quoteIndex !== null ? quotes[request.quoteIndex]?.quote : undefined,
      endCard: request.endCard,
      note: request.note || undefined,
      contact: request.contact || undefined,
    });
    if (ok) writeDirect(b.slug, { ...request, reached: true });
    setSent((now) => (now === request ? { ...request, reached: ok } : now));
    setStatus(ok ? 'reached' : 'local');
  };

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (empty) return;
    setOpen(false);
    deliver({
      at: new Date().toISOString(),
      language,
      quoteIndex,
      endCard,
      note: note.trim(),
      contact: contact.trim(),
    });
    // PostHog hears every change request too, also when the sheet service does not answer
    track('change_request', { slug: b.slug, language, quote_index: quoteIndex, end_card: endCard, note: note.trim(), contact_given: !!contact.trim(), kept: 'sheet_service' });
  };

  if (sent && !open) {
    return (
      <div className="slip">
        <ul className="sent">
          {sent.language && (
            <li>
              {d.language}: {d.languages[sent.language]}
            </li>
          )}
          {sent.quoteIndex !== null && quotes[sent.quoteIndex] && (
            <li>
              {d.sentClosing}: {quotes[sent.quoteIndex].author}
            </li>
          )}
          {sent.endCard && (
            <li>
              {d.lastLine}: {sent.endCard}
            </li>
          )}
          {sent.note && (
            <li>
              {d.note}: {sent.note}
            </li>
          )}
        </ul>
        <p className="aside" role="status">
          {status === 'sending' ? d.slipSending : status === 'reached' ? d.received : d.notReached}{' '}
          {status === 'local' && (
            <button type="button" className="link" onClick={() => deliver({ ...sent, at: new Date().toISOString() })}>
              {d.retry}
            </button>
          )}{' '}
          {status !== 'sending' && (
            <button type="button" className="link" onClick={() => setOpen(true)}>
              {d.change}
            </button>
          )}
        </p>
        {status === 'local' && STUDIO.email && (
          <p className="aside">
            <a className="link" href={`mailto:${STUDIO.email}?subject=${encodeURIComponent(b.name)}`}>
              {d.writeUs(STUDIO.email)}
            </a>
          </p>
        )}
      </div>
    );
  }

  if (!open) {
    return (
      <div>
        <button type="button" className="link" onClick={() => setOpen(true)} aria-expanded={false}>
          {d.ask}
        </button>
      </div>
    );
  }

  const pick = <T,>(current: T | null, value: T, set: (v: T | null) => void) => set(current === value ? null : value);

  return (
    <form className="slip" onSubmit={send}>
      <p className="slip-title">{d.ask}</p>
      <p className="aside">{d.intro}</p>

      <div className="slip-row">
        <span className="slip-label">{d.language}</span>
        <span className="opts">
          {(['fi', 'en'] as const).map((code) => (
            <button
              type="button"
              key={code}
              className={`opt ${language === code ? 'on' : ''}`}
              aria-pressed={language === code}
              onClick={() => pick(language, code, setLanguage)}
            >
              {d.languages[code]}
            </button>
          ))}
        </span>
      </div>

      {quotes.length > 0 && (
        <div className="slip-row">
          <span className="slip-label">{d.closing}</span>
          <span className="opts stack">
            {quotes.map((q, i) => (
              <button
                type="button"
                key={q.author + i}
                className={`opt ${quoteIndex === i ? 'on' : ''}`}
                aria-pressed={quoteIndex === i}
                onClick={() => pick(quoteIndex, i, setQuoteIndex)}
              >
                “{q.quote.length > 84 ? `${q.quote.slice(0, 82).trimEnd()}…` : q.quote}” {q.author}
              </button>
            ))}
          </span>
        </div>
      )}

      {endCards.length > 0 && (
        <div className="slip-row">
          <span className="slip-label">{d.lastLine}</span>
          <span className="opts stack">
            {endCards.map((line) => (
              <button
                type="button"
                key={line}
                className={`opt ${endCard === line ? 'on' : ''}`}
                aria-pressed={endCard === line}
                onClick={() => pick(endCard, line, setEndCard)}
              >
                {line}
              </button>
            ))}
          </span>
        </div>
      )}

      <label className="slip-row">
        <span className="slip-label">{d.note}</span>
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={d.notePlaceholder}
          maxLength={240}
        />
      </label>

      <label className="slip-row">
        <span className="slip-label">{d.contact}</span>
        <input
          type="text"
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          placeholder={d.contactPlaceholder}
          autoComplete="email"
          maxLength={200}
        />
      </label>

      <div className="slip-actions">
        <button type="submit" className="ink-btn" disabled={empty}>
          {d.send}
        </button>
        <button type="button" className="link" onClick={() => setOpen(false)}>
          {d.cancel}
        </button>
      </div>
    </form>
  );
}

/** A take the owner's edits produced, playing in the same frame as the film. Tried from this site first, then from the service. */
function TakeFilm({ url, muted, onToggleSound }: { url: string; muted: boolean; onToggleSound: () => void }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const [src, setSrc] = useState(url);
  useEffect(() => {
    if (ref.current) ref.current.muted = muted;
  }, [muted]);
  return (
    <div
      className="film-frame on-paper cursor-pointer"
      onClick={() => {
        onToggleSound();
        ref.current?.play().catch(() => {});
      }}
    >
      <video
        ref={ref}
        src={src}
        autoPlay
        loop
        muted
        playsInline
        onError={() => {
          if (src.startsWith('/')) setSrc(`${SHEET_SERVICE}${src}`);
        }}
      />
    </div>
  );
}

const cut = (text: string, max = 84) => (text.length > max ? `${text.slice(0, max - 2).trimEnd()}…` : text);

/**
 * The owner's sheet, in their words, and the way to change it. The choices are the sheet's own
 * options (customers' words that can close the film, lines for the end card), the language, one
 * line of their own and one note, all sent as one request. What the service answers is said back
 * in sentences: what changed, what could not and why, and whether a new version exists.
 */
function DirectSheet({
  business: b,
  lang,
  record,
  onEdited,
  pin,
  playing,
}: {
  business: Business;
  lang: Lang;
  record: SheetRecord;
  onEdited: (result: EditResult, ownWords: string) => void;
  pin: { at: string; n: number } | null;
  /** The film on screen now, for the picture of its last frame. */
  playing: string;
}) {
  const d = COPY[lang].offer.direct;
  const o = COPY[lang].owner;
  const { sheet } = record;
  const asked = record.takes.some((r) => r.changes.length > 0);
  // It has its own section, so it is open from the start and the owner sees what can be changed.
  // Once something has been asked, the answer shows first and the form is one tap away.
  const [open, setOpen] = useState(true);
  const [remembered, setRemembered] = useState(false);
  const noteRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [language, setLanguage] = useState<Lang | null>(null);
  const [proof, setProof] = useState<number | null>(null);
  const [closing, setClosing] = useState<number | null>(null);
  const [ownLine, setOwnLine] = useState('');
  const [note, setNote] = useState('');
  const [result, setResult] = useState<EditResult | null>(null);
  const [lost, setLost] = useState(false); // the service stopped answering mid-request

  const firstSlug = useRef(b.slug);
  useEffect(() => {
    if (firstSlug.current !== b.slug) setOpen(true);
    firstSlug.current = b.slug;
    setRemembered(false);
    setBusy(false);
    setResult(null);
    setLost(false);
    setLanguage(null);
    setProof(null);
    setClosing(null);
    setOwnLine('');
    setNote('');
  }, [b.slug]);

  // A comment pinned to a moment of the film: the time goes in front of the note.
  useEffect(() => {
    if (!pin) return;
    setOpen(true);
    setNote((n) => (n.startsWith(`${pin.at} `) ? n : `${pin.at} ${n}`));
    window.setTimeout(() => {
      noteRef.current?.focus();
      noteRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 60);
  }, [pin?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // Who said it and where: 'Leah T., postcard.inc'. A placeholder name ('Customer') is left out.
  const saidBy = (text: string) => {
    const r = (b.reviews || []).find((x) => x.quote.trim() === text.trim());
    if (!r) return '';
    return [/^(customer|asiakas)$/i.test(r.author || '') ? '' : r.author, r.source].filter(Boolean).join(', ');
  };
  const proofs = sheet.options.proof.map((line, option) => ({ line, option })).filter((o) => o.line.text !== sheet.proof.text);
  const closings = sheet.options.closing.map((line, option) => ({ line, option })).filter((o) => o.line.text !== sheet.closing.text);
  const empty = language === null && proof === null && closing === null && !ownLine.trim() && !note.trim();
  const pick = <T,>(current: T | null, value: T, set: (v: T | null) => void) => set(current === value ? null : value);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (empty || busy) return;
    const edits: Edit[] = [];
    if (language && language !== sheet.language) edits.push({ op: 'language', to: language });
    if (proof !== null) edits.push({ op: 'pick', field: 'proof', option: proof });
    if (ownLine.trim()) edits.push({ op: 'write', field: 'closing', text: ownLine.trim() });
    else if (closing !== null) edits.push({ op: 'pick', field: 'closing', option: closing });
    setBusy(true);
    setLost(false);
    const out = await sendEdits(b.slug, { edits, note: note.trim() || undefined });
    setBusy(false);
    if (!out) {
      // Nothing answered: keep the request with this page, as the letter did before the service.
      const quoteIndex = proof === null ? null : (b.reviews || []).findIndex((r) => r.quote.trim() === sheet.options.proof[proof]?.text.trim());
      writeDirect(b.slug, {
        at: new Date().toISOString(),
        language,
        quoteIndex: quoteIndex !== null && quoteIndex >= 0 ? quoteIndex : null,
        endCard: ownLine.trim() || (closing !== null ? sheet.options.closing[closing]?.text ?? null : null),
        note: note.trim(),
      });
      setLost(true);
      setOpen(false);
      return;
    }
    setResult(out);
    setRemembered(false);
    setOpen(false);
    setLanguage(null);
    setProof(null);
    setClosing(null);
    onEdited(out, note.trim() || ownLine.trim() || ownerWords(out.changes));
    setOwnLine('');
    setNote('');
  };

  const say = (c: Change): string => {
    const label = d.fields[c.field as keyof typeof d.fields] || c.field;
    if (c.field === 'note') return `${label}: ${c.to ?? ''}`;
    const word = (v: string | null) =>
      v === null ? d.removed : c.field === 'language' ? d.languages[v as Lang] || v : `”${cut(v, 70)}”`;
    return c.from === null ? `${label}: ${word(c.to)}` : `${label}: ${word(c.from)} → ${word(c.to)}`;
  };

  const why = (reason: string): string => whyRefused(lang, reason);

  const tried = (edit: Edit): string => {
    if (edit.op === 'write' || edit.op === 'note') return `”${cut(edit.text, 50)}”`;
    if (edit.op === 'pick') return d.fields[edit.field];
    if (edit.op === 'language') return d.fields.language;
    return d.fields.offer;
  };

  if (busy) {
    return (
      <div className="slip">
        <p className="aside" role="status">
          {d.sending}
        </p>
      </div>
    );
  }

  // What to say back: the answer to the request just sent, else (on a later visit) the last
  // request the service holds. The service's own reason for not re-cutting is for the paper
  // trail; the letter says only whether a new version exists.
  const earlier = [...record.takes].reverse().find((r) => r.changes.length > 0);
  const answer = result
    ? { changes: result.changes, refused: result.refused, take: result.take }
    : earlier
    ? { changes: earlier.changes, refused: [] as EditResult['refused'], take: earlier.take }
    : null;

  if (!open) {
    return (
      <div className={answer || lost ? 'slip' : undefined}>
        {!answer && !lost && <p className="aside">{d.free}</p>}
        {lost && <p className="aside">{d.notReached}</p>}
        {answer && (
          <div role="status">
            {answer.changes.length === 0 && answer.refused.length === 0 && <p className="aside">{d.nothingChanged}</p>}
            {answer.refused.length > 0 && (
              <>
                <p className="slip-label after">{d.notChanged}</p>
                <ul className="sent">
                  {answer.refused.map((r, i) => (
                    <li key={i}>
                      {tried(r.edit)}: {why(r.why)}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {/* Said once, right after asking. On a later visit the versions above already say where each request stands. */}
            {result && (answer.changes.length > 0 || answer.take?.status === 'ready') && (
              <p className="answer">
                {answer.take?.status === 'ready'
                  ? d.takeReady(formatSeconds(Math.round(answer.take.seconds * 10) / 10, lang))
                  : answer.take
                  ? takeSays(lang, answer.take, answer.changes.every((c) => c.field === 'note'))
                  : d.takeRecorded}
              </p>
            )}
            {result && answer.changes.some((c) => c.field !== 'note') && (
              <p className="aside">
                {remembered ? (
                  d.remembered
                ) : (
                  <button
                    type="button"
                    className="link"
                    onClick={async () => {
                      const what = answer.changes.filter((c) => c.field !== 'note').map(say).join('; ');
                      const out = await sendEdits(b.slug, { edits: [{ op: 'note', text: d.rememberNote(what) }] });
                      if (out) setRemembered(true);
                    }}
                  >
                    {d.remember}
                  </button>
                )}
              </p>
            )}
          </div>
        )}
        <button type="button" className="link" onClick={() => setOpen(true)} aria-expanded={false}>
          {answer || lost ? d.again : d.ask}
        </button>
      </div>
    );
  }

  return (
    <form className="slip" onSubmit={send}>
      <p className="aside">{d.free} {d.intro}</p>

      {/* The last picture of the film as it is, and beside it the line that can replace its last line. */}
      <div className="slip-row last">
        <FrameStill src={playing} />
        <div>
          <span className="slip-label">{o.lastPicture}</span>
          <span className="slip-label new">{o.lastLineNew}</span>
          {closings.length > 0 && (
            <span className="opts stack">
              {closings.map(({ line, option }) => (
                <button
                  type="button"
                  key={option}
                  className={`opt ${closing === option && !ownLine.trim() ? 'on' : ''}`}
                  aria-pressed={closing === option && !ownLine.trim()}
                  onClick={() => {
                    setOwnLine('');
                    pick(closing, option, setClosing);
                  }}
                >
                  {line.text}
                </button>
              ))}
            </span>
          )}
          <input
            type="text"
            value={ownLine}
            onChange={(e) => setOwnLine(e.target.value)}
            placeholder={d.ownLinePlaceholder}
            aria-label={d.ownLine}
            maxLength={120}
          />
        </div>
      </div>

      <div className="slip-row">
        <span className="slip-label">{d.language}</span>
        <span className="opts">
          {(['fi', 'en'] as const).map((code) => {
            const on = language === code || (language === null && sheet.language === code);
            return (
              <button
                type="button"
                key={code}
                className={`opt ${on ? 'on' : ''}`}
                aria-pressed={on}
                onClick={() => setLanguage(code === sheet.language ? null : code)}
              >
                {d.languages[code]}
              </button>
            );
          })}
        </span>
      </div>

      {proofs.length > 0 && (
        <div className="slip-row">
          <span className="slip-label">{o.quotes}</span>
          <span className="opts stack quotes">
            {proofs.map(({ line, option }) => (
              <button
                type="button"
                key={option}
                className={`opt ${proof === option ? 'on' : ''}`}
                aria-pressed={proof === option}
                onClick={() => pick(proof, option, setProof)}
              >
                {lang === 'fi' ? '”' : '“'}
                {line.text}”{saidBy(line.text) && <small>{saidBy(line.text)}</small>}
              </button>
            ))}
          </span>
        </div>
      )}

      <label className="slip-row">
        <span className="slip-label">{pin && note.startsWith(`${pin.at} `) ? o.noteAt(pin.at) : d.note}</span>
        <input
          ref={noteRef}
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={d.notePlaceholder}
          maxLength={240}
        />
      </label>

      <div className="slip-actions">
        <button type="submit" className="ink-btn" disabled={empty}>
          {d.send}
        </button>
        {asked && (
          <button type="button" className="link" onClick={() => setOpen(false)}>
            {d.cancel}
          </button>
        )}
      </div>
    </form>
  );
}
