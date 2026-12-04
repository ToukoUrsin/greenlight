import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { Business, StudioStats } from './types';
import { fetchLiveStats, loadBusiness, loadOwner, loadPublic, loadSnapshot, watchPayment } from './data/live';
import { deletePayment, getLive, postPayment, type Live } from './data/sheet';
import { STUDIO, type Lang } from './copy';
import type { Brief } from './data/facts';
import { Offer } from './pages/Offer';
import { Screening } from './pages/Screening';
import { Landing } from './pages/Landing';
import { Portfolio } from './pages/Portfolio';
import { Trail } from './pages/Trail';
import { Mirror } from './pages/Mirror';
import { LiveWall } from './pages/LiveWall';
import { NoSuchPage, SignIn } from './pages/SignIn';
import { PartnerPage } from './pages/PartnerPage';
import { SellPage } from './pages/SellPage';
import { SuitePage } from './pages/SuitePage';
import { isPartnerHost, okPartnerTag, partnerPath, sellPath } from './data/partnerHost';
import { readMine } from './data/demo';

// Our own console is a different piece of software from the owner's pages, with its own map library.
// It loads only when somebody opens it.
const Portal = lazy(() => import('./pages/Portal'));

// An owner's link shows the film at once. The page needs only the slug (the film comes from /api/watch, the button goes to /go);
// the name, the language and the paid mark arrive with the business's own small record (/data/biz/<slug>.json). Before 4.12.2026 the
// page was a logo on white until the whole snapshot (every business, 4 MB) had loaded, and stayed that way when that read stalled.
// Who reads what: an owner's page its own short record; the front page, /work and /login the short film list (/data/wall.json); the
// mirror and the console of one business that business's whole record (/data/record/<slug>.json); only our own console
// (/portal, /studio/<slug>) the full snapshot.
// the record is slow: the page opens in the reader's own language until it says which one the business reads
const ownerStub = (slug: string) =>
  ({ slug, name: '', language: /^fi/i.test(navigator.language || '') ? 'fi' : 'en', paid: null, has_preview: true }) as unknown as Business;

// A link to one of the console's sections still opens the console (pages/Offer.tsx) instead of the screening page.
const consoleHash = () => /^#(changes|direct|files|about)$/.test(window.location.hash);

// Our own browsers: this machine, or one marked with ?internal=1 (index.html). Only they get the keys that change a payment.
const ours = () => {
  try {
    return /^(localhost$|127\.|\[::1\])/.test(window.location.hostname) || localStorage.getItem('ts_internal') === '1';
  } catch {
    return false;
  }
};

// Three doors for three readers. The landing page is for an owner or a stranger. The owner's page is for
// one owner: their link opens it, and the sign-in page opens it with the code from our message. The studio
// is ours: every business, and one business's file (the paper trail lives there).
// Nothing on the landing page or an owner's page links into the studio.
//
// The partner side is a second world on the same build (data/partnerHost.ts): the reseller hub and the partners'
// pages. Nothing on the studio's pages links to it. It answers on its own host name (partners. / sell.) and, with
// no DNS to wait for, at /sell and /p/<tag> here. /s/<slug> is the private screening room for one prospect.
type Route =
  | { page: 'landing' }
  | { page: 'signin' }
  | { page: 'work' }
  | { page: 'letter'; slug: string }
  // The same business as its letter, shown where its customers would meet the film (pages/Mirror.tsx).
  | { page: 'mirror'; slug: string }
  // Today's public wall (pages/LiveWall.tsx). It loads its own slim data and never the snapshot.
  | { page: 'live' }
  | { page: 'studio' }
  | { page: 'trail'; slug: string }
  | { page: 'partner'; tag: string; stats: boolean }
  | { page: 'sell' }
  // The screening room (pages/SuitePage.tsx): one prospect's film, no prices of the public offer, no clock.
  | { page: 'suite'; slug: string };

// Pages that load their own slim data and never the whole snapshot.
const OWN_DATA = new Set<Route['page']>(['letter', 'mirror', 'live', 'partner', 'sell', 'suite']);
// Our own console: the only pages that read the full snapshot.
const CONSOLE = new Set<Route['page']>(['studio', 'trail']);
// The partner side and the screening room: they title themselves, and the stage keys are off on them.
const APART = new Set<Route['page']>(['partner', 'sell', 'suite']);

function parseLocation(): Route {
  const path = window.location.pathname;
  const partner = path.match(/^\/p\/([^/]+)(\/stats)?\/?$/);
  if (partner) return { page: 'partner', tag: decodeURIComponent(partner[1]), stats: Boolean(partner[2]) };
  if (/^\/sell\/?$/.test(path)) return { page: 'sell' };
  const suite = path.match(/^\/s\/([^/]+)\/?$/);
  if (suite) return { page: 'suite', slug: decodeURIComponent(suite[1]) };
  const letter = path.match(/^\/v\/([^/]+)/);
  if (letter) return { page: 'letter', slug: decodeURIComponent(letter[1]) };
  const mirror = path.match(/^\/on\/([^/]+)/);
  if (mirror) return { page: 'mirror', slug: decodeURIComponent(mirror[1]) };
  if (isPartnerHost) {
    // On the partner side's own host name: /<tag> and /<tag>/stats, and every other address is the hub.
    // The studio's landing page, its work and our console do not open here.
    const own = path.match(/^\/([^/]+)(\/stats)?\/?$/);
    const tag = own ? decodeURIComponent(own[1]) : '';
    return own && okPartnerTag(tag) ? { page: 'partner', tag, stats: Boolean(own[2]) } : { page: 'sell' };
  }
  if (/^\/(live|wall)\/?$/.test(path)) return { page: 'live' };
  // /how/<slug> is the old address of a business's file.
  const trail = path.match(/^\/(?:studio|how)\/([^/]+)/);
  if (trail) return { page: 'trail', slug: decodeURIComponent(trail[1]) };
  // Our own console: /portal and its views. /studio is its old address.
  if (/^\/portal(\/[a-z]*)?\/?$/.test(path) || /^\/studio\/?$/.test(path)) return { page: 'studio' };
  if (/^\/login\/?$/.test(path)) return { page: 'signin' };
  if (/^\/work\/?$/.test(path)) return { page: 'work' };
  return { page: 'landing' };
}

function pathOf(route: Route): string {
  if (route.page === 'partner') return partnerPath(route.tag, route.stats);
  if (route.page === 'sell') return sellPath();
  if (route.page === 'suite') return `/s/${encodeURIComponent(route.slug)}${window.location.search}`;
  if (route.page === 'letter') return `/v/${encodeURIComponent(route.slug)}`;
  if (route.page === 'mirror') return `/on/${encodeURIComponent(route.slug)}${window.location.search}`;
  if (route.page === 'live') return '/live';
  if (route.page === 'trail') return `/studio/${encodeURIComponent(route.slug)}`;
  if (route.page === 'studio') return '/portal';
  if (route.page === 'signin') return '/login';
  if (route.page === 'work') return '/work';
  return '/';
}

const EMPTY_STATS: StudioStats = {
  businesses: 0,
  sponsor_ads: 0,
  in_production: 0,
  ads: 0,
  paid: 0,
  revenue_eur: 0,
};

export function App() {
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [stats, setStats] = useState<StudioStats>(EMPTY_STATS);
  // which list is in `businesses`: none yet, the short public one, or the full snapshot
  const [loaded, setLoaded] = useState<'none' | 'public' | 'all'>('none');
  // owners' own short records by slug, as their pages asked for them; null = the server knows no such page
  const [owners, setOwners] = useState<Record<string, Business | null>>({});
  // a whole record could not be had from its own address: the snapshot then
  const [needFull, setNeedFull] = useState(false);
  const [missing, setMissing] = useState<string[]>([]); // whole records the server says do not exist
  const asked = useRef(new Set<string>());
  const fullLoaded = loaded === 'all';
  const [briefs, setBriefs] = useState<Record<string, Brief>>({});
  const [route, setRoute] = useState<Route>(parseLocation);
  // null until someone picks: a letter then opens in the business's own language.
  const [lang, setLang] = useState<Lang | null>(null);
  const [lastSlug, setLastSlug] = useState(() => {
    const r = parseLocation();
    return r.page === 'letter' || r.page === 'mirror' || r.page === 'trail' ? r.slug : 'kaffaroastery';
  });
  const [wipingSlug, setWipingSlug] = useState<string | null>(null);

  const navigate = useCallback((to: Route) => {
    // On the partner side's own host name the brand mark leads to the hub: the studio's pages do not open there.
    const next: Route = isPartnerHost && !OWN_DATA.has(to.page) ? { page: 'sell' } : to;
    setRoute(next);
    if (next.page === 'letter' || next.page === 'trail') setLastSlug(next.slug);
    if (window.location.pathname !== pathOf(next)) window.history.pushState({}, '', pathOf(next));
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Payments an owner's page saw land earlier (kept by the sheet service) still stand after a reload.
  const seenPaid = useRef<Map<string, Live['payments'][number]> | null>(null);
  const withPaid = useCallback((b: Business): Business => {
    const p = !b.paid ? seenPaid.current?.get(b.slug) : undefined;
    return p ? { ...b, paid: { at: p.at, test: p.test, license_key: p.license_key } } : b;
  }, []);
  // New records in, the ones already here kept: a payment this page has seen is not lost to an older record.
  const mergeIn = useCallback(
    (incoming: Business[]) =>
      setBusinesses((prev) => {
        const before = new Map(prev.map((b) => [b.slug, b]));
        const out = incoming.map((b) => {
          const had = before.get(b.slug);
          return withPaid(had?.paid && !b.paid ? { ...b, paid: had.paid } : b);
        });
        const fresh = new Set(incoming.map((b) => b.slug));
        for (const b of prev) if (!fresh.has(b.slug)) out.push(b);
        return out;
      }),
    [withPaid]
  );

  useEffect(() => {
    let live = true;
    getLive().then((now) => {
      if (!live || !now) return;
      seenPaid.current = new Map(now.payments.map((p) => [p.slug, p]));
      setBusinesses((prev) => prev.map(withPaid));
    });
    // The brief lane's file (27 KB). No file, or one that does not parse, means no briefs.
    fetch('/data/briefs.json')
      .then((r) => (r.ok ? r.json() : {}))
      .then((all: unknown) => {
        if (live && all && typeof all === 'object') setBriefs(all as Record<string, Brief>);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [withPaid]);

  // What this page reads. 'owner': the screening page, its own short record. 'record': one business's whole record (the mirror,
  // the console). 'public': the short film list. 'all': the full snapshot. 'own': the page loads its data itself.
  const scope: 'owner' | 'record' | 'public' | 'all' | 'own' =
    route.page === 'letter'
      ? consoleHash()
        ? 'record'
        : 'owner'
      : route.page === 'mirror'
        ? 'record'
        : CONSOLE.has(route.page)
          ? 'all'
          : OWN_DATA.has(route.page)
            ? 'own'
            : 'public';
  const ownerSlug = scope === 'owner' && route.page === 'letter' ? route.slug : '';
  const recordSlug = scope === 'record' && (route.page === 'letter' || route.page === 'mirror') ? route.slug : '';

  // An owner's page asks for its own record only. A failed read leaves the page on the film and the button, which need only the slug.
  useEffect(() => {
    if (!ownerSlug || ownerSlug in owners) return;
    let live = true;
    loadOwner(ownerSlug)
      .then((rec) => live && setOwners((prev) => ({ ...prev, [ownerSlug]: rec })))
      .catch((err) => console.error('Owner record failed to load:', err));
    return () => {
      live = false;
    };
  }, [ownerSlug, owners]);

  // The mirror and the console: that business's whole record.
  const haveRecord = recordSlug ? businesses.some((b) => b.slug === recordSlug) : false;
  useEffect(() => {
    if (!recordSlug || haveRecord || fullLoaded || asked.current.has(recordSlug)) return;
    asked.current.add(recordSlug);
    loadBusiness(recordSlug).then((got) => {
      if (got === 'missing') setMissing((m) => [...m, recordSlug]);
      else if (got) mergeIn([got]);
      // No answer from the light address (an older server, a network hiccup): the snapshot then.
      else setNeedFull(true);
    });
  }, [recordSlug, haveRecord, fullLoaded, mergeIn]);

  // The public pages load the short film list, our console the full snapshot; live counts replace the file's counts when they answer.
  const want: 'public' | 'all' | null = scope === 'all' || needFull ? 'all' : scope === 'public' ? 'public' : null;
  useEffect(() => {
    if (!want || loaded === 'all' || loaded === want) return;
    let live = true;
    (want === 'all' ? loadSnapshot() : loadPublic())
      .then((snap) => {
        if (!live) return;
        mergeIn(snap.biz);
        setStats(snap.stats);
        setLoaded(want);
        fetchLiveStats().then((s) => {
          if (live && s && typeof s.businesses === 'number') setStats(s);
        });
      })
      .catch((err) => console.error('Snapshot failed to load:', err));
    return () => {
      live = false;
    };
  }, [want, loaded, mergeIn]);

  // A payment landed: mark the business bought and let the green line cross its film.
  const markPaid = useCallback((slug: string, payload?: { at?: string; test?: boolean; license_key?: string }, source = 'test key on the page') => {
    setWipingSlug(slug);
    // Our own pages hear of it through the sheet service.
    postPayment({ slug, test: payload?.test ?? true, source, at: payload?.at, license_key: payload?.license_key });
    setBusinesses((prev) =>
      prev.map((b) =>
        b.slug === slug
          ? {
              ...b,
              paid: {
                at: payload?.at || new Date().toISOString(),
                test: payload?.test ?? true,
                license_key: payload?.license_key || b.paid?.license_key,
              },
            }
          : b
      )
    );
    setOwners((prev) =>
      prev[slug] ? { ...prev, [slug]: { ...prev[slug]!, paid: { at: payload?.at || new Date().toISOString(), test: payload?.test ?? true, license_key: payload?.license_key } } } : prev
    );
    window.setTimeout(() => setWipingSlug((curr) => (curr === slug ? null : curr)), 1250);
  }, []);


  // Stage keys. Nothing on screen mentions them.
  // 1 landing, 2 studio, 3 letter, 4 that business's file, W test payment on the open letter, R back to unpaid.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
      // No stage keys on the partner side or in the screening room: a stray key must not open our console there.
      if (isPartnerHost || APART.has(route.page)) return;
      const key = e.key.toLowerCase();
      if (key === '1') navigate({ page: 'landing' });
      else if (key === '2') navigate({ page: 'studio' });
      else if (key === '3') navigate({ page: 'letter', slug: lastSlug });
      else if (key === '4') navigate({ page: 'trail', slug: lastSlug });
      // The two keys that change a payment are for our own browsers only: the sheet service keeps what they do, and an owner
      // who happens to press W on their own page must not find it marked as bought.
      else if (route.page === 'letter' && key === 'w' && ours()) {
        const b = owners[route.slug] || businesses.find((x) => x.slug === route.slug);
        if (b && !b.paid) markPaid(b.slug, { test: true });
      } else if (route.page === 'letter' && key === 'r' && ours()) {
        setWipingSlug(null);
        deletePayment(route.slug);
        seenPaid.current?.delete(route.slug);
        setBusinesses((prev) => prev.map((b) => (b.slug === route.slug ? { ...b, paid: null } : b)));
        setOwners((prev) => (prev[route.slug] ? { ...prev, [route.slug]: { ...prev[route.slug]!, paid: null } } : prev));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [route, lastSlug, businesses, owners, navigate, markPaid]);

  // The screening page shows what its own record and the live site say (pages/Screening.tsx asks the live site itself). A payment
  // the sheet service remembers is for the console and the mirror: anybody can post one there, so it never hides an owner's buy button.
  const subject =
    scope === 'owner' && route.page === 'letter'
      ? owners[route.slug] || businesses.find((b) => b.slug === route.slug) || null
      : route.page === 'letter' || route.page === 'mirror' || route.page === 'trail'
        ? businesses.find((b) => b.slug === route.slug) || null
        : null;
  // The owner's record normally answers in a blink, and the page then opens complete and in the right language. If it has not answered
  // after 1.2 seconds (or cannot be read at all), the page stops waiting and shows the film and the button, which need only the slug.
  const ownerPending = Boolean(ownerSlug) && !subject && owners[ownerSlug] === undefined;
  const [waitedFor, setWaitedFor] = useState('');
  useEffect(() => {
    if (!ownerPending) return;
    const slug = ownerSlug;
    const timer = window.setTimeout(() => setWaitedFor(slug), 1200);
    return () => window.clearTimeout(timer);
  }, [ownerPending, ownerSlug]);

  // While an unpaid owner's page is open, listen for its real CREEM payment on the live site.
  const watching = (route.page === 'letter' || route.page === 'mirror') && subject && !subject.paid ? subject.slug : null;
  useEffect(() => {
    if (!watching) return;
    return watchPayment(watching, (payload) => markPaid(watching, payload, 'CREEM, heard from the live site'));
  }, [watching, markPaid]);

  // The letter, the partner side and the screening room title themselves.
  useEffect(() => {
    if (route.page === 'letter' || route.page === 'mirror' || route.page === 'live' || APART.has(route.page)) return;
    document.title = subject ? `${subject.name} · ${STUDIO.name}` : STUDIO.name;
  }, [subject, route.page]);

  if (route.page === 'partner') {
    return (
      <PartnerPage
        key={`${route.tag}:${route.stats ? 'stats' : 'offer'}`}
        tag={route.tag}
        showStats={route.stats}
        onSell={() => navigate({ page: 'sell' })}
        onOpenOffer={(t) => navigate({ page: 'partner', tag: t, stats: false })}
      />
    );
  }

  if (route.page === 'sell') {
    return (
      <SellPage
        onHome={() => navigate({ page: 'sell' })}
        onOpenPartner={(t) => navigate({ page: 'partner', tag: t, stats: false })}
        onOpenStats={(t) => navigate({ page: 'partner', tag: t, stats: true })}
      />
    );
  }

  if (route.page === 'suite') return <SuitePage key={route.slug} slug={route.slug} />;

  if (route.page === 'live') return <LiveWall />;

  const logo = (
    <div className="page" style={{ display: 'grid', placeItems: 'center' }}>
      <span className="mark">
        <img className="logo" src="/brand/tomorrow-studio-logo-ink.svg" alt={STUDIO.name} />
      </span>
    </div>
  );

  // The owner's page is the screening page (pages/Screening.tsx, the Matinee look): their film, the price as a ticket, one button.
  // The page before it (film, one price, one button, plain) is pages/Owner.tsx, no longer opened from here.
  if (ownerSlug) {
    const shown = subject || (ownerPending && waitedFor === ownerSlug ? ownerStub(ownerSlug) : null);
    if (shown) {
      return (
        <Screening
          business={shown}
          lang={lang ?? (shown.language === 'fi' ? 'fi' : 'en')}
          onLang={setLang}
          wiping={wipingSlug === shown.slug}
          onHome={() => navigate({ page: 'landing' })}
        />
      );
    }
    if (ownerPending) return logo;
    // A private link that leads nowhere says so; it does not quietly turn into the front page.
    return <NoSuchPage lang={lang ?? 'en'} onHome={() => navigate({ page: 'landing' })} onSignIn={() => navigate({ page: 'signin' })} />;
  }

  const ready = recordSlug ? Boolean(subject) || fullLoaded || missing.includes(recordSlug) : fullLoaded || (scope === 'public' && loaded === 'public');
  if (!ready) return logo;

  if (route.page === 'letter' && subject) {
    return (
      <Offer
        business={subject}
        brief={briefs[subject.slug] ?? null}
        lang={lang ?? (subject.language === 'fi' ? 'fi' : 'en')}
        onLang={setLang}
        wiping={wipingSlug === subject.slug}
        onHome={() => navigate({ page: 'landing' })}
      />
    );
  }

  if (route.page === 'mirror' && subject && subject.has_preview) {
    return <Mirror business={subject} lang={lang ?? (subject.language === 'fi' ? 'fi' : 'en')} onLang={setLang} wiping={wipingSlug === subject.slug} />;
  }

  // A private link that leads nowhere says so; it does not quietly turn into the front page.
  if (route.page === 'letter' || route.page === 'mirror') {
    return <NoSuchPage lang={lang ?? 'en'} onHome={() => navigate({ page: 'landing' })} onSignIn={() => navigate({ page: 'signin' })} />;
  }

  if (route.page === 'signin') {
    return (
      <SignIn
        businesses={businesses}
        lang={lang ?? 'en'}
        onLang={setLang}
        onOpen={(slug) => navigate({ page: 'letter', slug })}
        onHome={() => navigate({ page: 'landing' })}
      />
    );
  }

  if (route.page === 'trail' && subject) {
    return (
      <Trail
        business={subject}
        onHome={() => navigate({ page: 'studio' })}
        onOpenLetter={(slug) => navigate({ page: 'letter', slug })}
      />
    );
  }

  if (route.page === 'studio' || route.page === 'trail') {
    return (
      <Suspense fallback={<div className="page" />}>
        <Portal
          businesses={businesses}
          stats={stats}
          onOpenFile={(slug) => navigate({ page: 'trail', slug })}
          onOpenLetter={(slug) => navigate({ page: 'letter', slug })}
        />
      </Suspense>
    );
  }

  if (route.page === 'work') {
    return <Portfolio businesses={businesses} lang={lang ?? 'en'} onLang={setLang} onHome={() => navigate({ page: 'landing' })} />;
  }

  // The page this browser last opened as its owner, if it still exists: the landing page offers the way back.
  const mineSlug = readMine();
  const mine = businesses.find((b) => b.slug === mineSlug && b.has_preview) || null;

  return (
    <Landing
      businesses={businesses}
      lang={lang ?? 'en'}
      onLang={setLang}
      onOpenLetter={(slug) => navigate({ page: 'letter', slug })}
      onSignIn={() => navigate({ page: 'signin' })}
      onWork={() => navigate({ page: 'work' })}
      mine={mine}
    />
  );
}

export default App;