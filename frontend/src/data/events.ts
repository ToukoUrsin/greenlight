// What happens on an owner's page, told to the live site: the page opened, the film played (and with
// sound), half of it and nearly all of it watched, a buy button pressed. POST /api/events on
// greenlight-arctic (web/server.ts) takes { slug, type, value?, session, t } and keeps an event only
// when t is the page token its own buyer page printed (data/offer.ts reads it), so events wait here
// until that token is known. Nothing here throws, waits on the network, or changes what the page does:
// no token, no events.

export type PageEventType = 'open' | 'play' | 'progress' | 'complete' | 'checkout_start' | 'download';

const SESSION_KEY = 'ts.session';
let memorySession = '';

/** One id per browser tab, kept across reloads of that tab. Not a cookie and not shared between tabs. */
export function sessionId(): string {
  try {
    const kept = window.sessionStorage.getItem(SESSION_KEY);
    if (kept) return kept;
  } catch {
    // storage refused (private mode): the id lives as long as this page
  }
  if (!memorySession) {
    const rnd =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
        : Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
    memorySession = `ts-${rnd}`;
  }
  try {
    window.sessionStorage.setItem(SESSION_KEY, memorySession);
  } catch {
    // as above
  }
  return memorySession;
}

/** Our own machines: events sent from them are marked as tests, so rehearsals do not count as owners. */
const ownMachine = () => /^(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(window.location.hostname);

function post(body: string): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      // text/plain keeps the beacon a simple request; the server reads the body as text either way.
      if (navigator.sendBeacon('/api/events', new Blob([body], { type: 'text/plain;charset=UTF-8' }))) return;
    }
    fetch('/api/events', { method: 'POST', body, keepalive: true, headers: { 'content-type': 'text/plain;charset=UTF-8' } }).catch(() => {});
  } catch {
    // never the page's problem
  }
}

export interface PageBeacon {
  /** The page token arrived (or turned out to be absent: null). Sends 'open' and whatever waited. */
  setToken(token: string | null): void;
  /** Send an event, at most once per key on this page view (default key: the type). */
  once(type: PageEventType, value?: number, key?: string): void;
}

/** The events of one view of one owner's page. */
export function pageBeacon(slug: string): PageBeacon {
  const sent = new Set<string>();
  let token: string | null | undefined; // undefined: not known yet
  let waiting: { type: PageEventType; value?: number }[] = [];
  const session = sessionId();
  const test = ownMachine();
  const send = (type: PageEventType, value?: number) => {
    if (!token) return;
    post(JSON.stringify({ slug, type, ...(value === undefined ? {} : { value }), session, t: token, ...(test ? { test: true } : {}) }));
  };
  return {
    setToken(next) {
      if (token !== undefined) return;
      token = next;
      const queued = waiting;
      waiting = [];
      if (!token) return;
      send('open');
      for (const e of queued) send(e.type, e.value);
    },
    once(type, value, key = type) {
      if (sent.has(key)) return;
      sent.add(key);
      if (token === undefined) {
        // Keep the queue small: a page that never learns its token sends nothing anyway.
        if (waiting.length < 20) waiting.push({ type, value });
        return;
      }
      send(type, value);
    },
  };
}
