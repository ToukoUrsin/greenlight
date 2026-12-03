import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { Business, StudioStats } from './types';
import { fetchLiveStats, loadSnapshot, subscribeLiveStream } from './data/live';
import { STUDIO, type Lang } from './copy';
import type { Brief } from './data/facts';
import { Offer } from './pages/Offer';
import { Landing } from './pages/Landing';
import { Portfolio } from './pages/Portfolio';
import { Trail } from './pages/Trail';
import { NoSuchPage, SignIn } from './pages/SignIn';
import { readMine } from './data/demo';

// Our own console is a different piece of software from the owner's pages, with its own map library.
// It loads only when somebody opens it.
const Portal = lazy(() => import('./pages/Portal'));

// Three doors for three readers. The landing page is for an owner or a stranger. The owner's page is for
// one owner: their link opens it, and the sign-in page opens it with the code from our message. The studio
// is ours: every business, and one business's file (the paper trail lives there).
// Nothing on the landing page or an owner's page links into the studio.
type Route =
  | { page: 'landing' }
  | { page: 'signin' }
  | { page: 'work' }
  | { page: 'letter'; slug: string }
  | { page: 'studio' }
  | { page: 'trail'; slug: string };

function parseLocation(): Route {
  const path = window.location.pathname;
  const letter = path.match(/^\/v\/([^/]+)/);
  if (letter) return { page: 'letter', slug: decodeURIComponent(letter[1]) };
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
  if (route.page === 'letter') return `/v/${encodeURIComponent(route.slug)}`;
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
  const [ready, setReady] = useState(false);
  const [briefs, setBriefs] = useState<Record<string, Brief>>({});
  const [route, setRoute] = useState<Route>(parseLocation);
  // null until someone picks: a letter then opens in the business's own language.
  const [lang, setLang] = useState<Lang | null>(null);
  const [lastSlug, setLastSlug] = useState(() => {
    const r = parseLocation();
    return r.page === 'letter' || r.page === 'trail' ? r.slug : 'kaffaroastery';
  });
  const [wipingSlug, setWipingSlug] = useState<string | null>(null);

  const navigate = useCallback((next: Route) => {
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

  // The snapshot is on disk and loads at once; live counts replace its counts when they answer.
  useEffect(() => {
    let live = true;
    loadSnapshot()
      .then((snap) => {
        if (!live) return;
        setBusinesses(snap.biz);
        setStats(snap.stats);
        setReady(true);
        fetchLiveStats().then((s) => {
          if (live && s && typeof s.businesses === 'number') setStats(s);
        });
        // The brief lane's file. No file, or one that does not parse, means no briefs.
        fetch('/data/briefs.json')
          .then((r) => (r.ok ? r.json() : {}))
          .then((all: unknown) => {
            if (live && all && typeof all === 'object') setBriefs(all as Record<string, Brief>);
          })
          .catch(() => {});
      })
      .catch((err) => console.error('Snapshot failed to load:', err));
    return () => {
      live = false;
    };
  }, []);

  // A payment landed: mark the business bought and let the green line cross its film.
  const markPaid = useCallback((slug: string, payload?: { at?: string; test?: boolean; license_key?: string }) => {
    setWipingSlug(slug);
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
    window.setTimeout(() => setWipingSlug((curr) => (curr === slug ? null : curr)), 1250);
  }, []);

  // Real CREEM payments arrive on the live site's event stream.
  useEffect(() => subscribeLiveStream((slug, payload) => markPaid(slug, payload)), [markPaid]);

  // Stage keys. Nothing on screen mentions them.
  // 1 landing, 2 studio, 3 letter, 4 that business's file, W test payment on the open letter, R back to unpaid.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === '1') navigate({ page: 'landing' });
      else if (key === '2') navigate({ page: 'studio' });
      else if (key === '3') navigate({ page: 'letter', slug: lastSlug });
      else if (key === '4') navigate({ page: 'trail', slug: lastSlug });
      else if (route.page === 'letter' && key === 'w') {
        const b = businesses.find((x) => x.slug === route.slug);
        if (b && !b.paid) markPaid(b.slug, { test: true });
      } else if (route.page === 'letter' && key === 'r') {
        setWipingSlug(null);
        setBusinesses((prev) => prev.map((b) => (b.slug === route.slug ? { ...b, paid: null } : b)));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [route, lastSlug, businesses, navigate, markPaid]);

  const subject = route.page === 'letter' || route.page === 'trail' ? businesses.find((b) => b.slug === route.slug) || null : null;

  // The letter titles itself in the owner's language.
  useEffect(() => {
    if (route.page === 'letter') return;
    document.title = subject ? `${subject.name} · ${STUDIO.name}` : STUDIO.name;
  }, [subject, route.page]);

  if (!ready) {
    return (
      <div className="page" style={{ display: 'grid', placeItems: 'center' }}>
        <span className="mark">
          <img className="logo" src="/brand/tomorrow-studio-logo-ink.svg" alt={STUDIO.name} />
        </span>
      </div>
    );
  }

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

  // A private link that leads nowhere says so; it does not quietly turn into the front page.
  if (route.page === 'letter') {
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
