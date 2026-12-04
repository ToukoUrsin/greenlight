// What a visitor does on the site, sent to PostHog (project "Tomorrows Studio", EU cloud). index.html loads PostHog and holds its
// settings (page views, clicks, replay, heatmaps, errors). This file adds what PostHog cannot see by itself:
//   film_play {ms_to_play, source}, film_progress {pct}, film_complete, film_loop, film_sound {on}   the film on the page (muted, looping)
//   film_watch_milestone {seconds}, film_watched {seconds, sound_seconds, max_pct, loops, stalls, stall_seconds}   time really on screen
//   film_not_playing {after_ms}, film_missing, film_error, film_buffering, film_pause, film_resume, film_seek, film_tap, film_context_menu
//   owner_visit {n, hours_since_first}, link_params {channel, recipient, variant}   who came, through which message, which time
//   first_interaction, page_engaged {seconds}, page_returned {away_seconds}, page_left {visible_seconds, max_scroll_pct, interactions}
//   buy_clicked {launch_code, label, watched_seconds}, film_download_clicked, reply_clicked, outbound_link_clicked, text_copied
//   offer_loaded (data/offer.ts)   the first read of the price, which is what the outreach counts as an "open"
// The film is the last <video> of an element with class "film-frame"; on an owner page (/v/, /how/, /studio/) any video of 160 px
// or more counts, so a new page design is tracked without a special class.
// Link parameters a message may carry: c = channel (mail, li, ig, x, wa), r = recipient key, m = text variant, plus utm_*.
// Every event also carries slug and page_kind (index.html). Nothing here may ever break the page: all of it is wrapped.

type Props = Record<string, unknown>;
interface PostHogLike {
  capture(event: string, props?: Props, opts?: Props): void;
  register?(props: Props): void;
  get_distinct_id?(): string;
  __loaded?: boolean;
}
declare global {
  interface Window {
    posthog?: PostHogLike;
  }
}

export function track(event: string, props: Props = {}, beacon = false): void {
  try {
    window.posthog?.capture(event, props, beacon ? { transport: 'sendBeacon' } : undefined);
  } catch {
    /* analytics never breaks the page */
  }
}

/** PostHog's id for this browser, once PostHog has loaded ('' before that). */
export function visitorId(): string {
  try {
    const p = window.posthog;
    return p && p.__loaded && p.get_distinct_id ? String(p.get_distinct_id() || '') : '';
  } catch {
    return '';
  }
}

interface Watch {
  page: string;
  played: boolean;
  marks: Record<number, boolean>;
  maxPct: number;
  loops: number;
  seconds: number;
  soundSeconds: number;
  lastWall: number;
  milestone: number;
  sentSeconds: number;
  stalls: number;
  stallSeconds: number;
  stallSince: number;
  pausedByUser: boolean;
  count: Record<string, number>;
}

interface Page {
  path: string;
  since: number;
  visible: number;
  mark: number;
  maxScroll: number;
  interactions: number;
  first: boolean;
  hiddenAt: number;
  checks: number;
  left: number;
}

const MILESTONES = [3, 10, 30, 60, 120, 300, 600];
const ENGAGED = [5, 15, 30, 60, 120, 300, 600];
const NOT_PLAYING_AT = [5, 15];
const lastTime = new WeakMap<HTMLVideoElement, number>();
const lastMuted = new WeakMap<HTMLVideoElement, boolean>();
let watch: Watch | null = null;
let page: Page | null = null;

const ownerPage = () => /^\/(v|studio|how)\/[^/]+/.test(location.pathname);
const round1 = (n: number) => Math.round(n * 10) / 10;

function current(): Watch {
  const path = location.pathname;
  if (!watch || watch.page !== path) {
    flush();
    watch = {
      page: path,
      played: false,
      marks: {},
      maxPct: 0,
      loops: 0,
      seconds: 0,
      soundSeconds: 0,
      lastWall: 0,
      milestone: 0,
      sentSeconds: 0,
      stalls: 0,
      stallSeconds: 0,
      stallSince: 0,
      pausedByUser: false,
      count: {},
    };
  }
  return watch;
}

/** True the first n times it is asked for one kind of event on this page, so a stuck player cannot flood. */
function few(w: Watch, kind: string, n: number): boolean {
  w.count[kind] = (w.count[kind] || 0) + 1;
  return w.count[kind] <= n;
}

function summary(w: Watch): Props {
  return {
    seconds: round1(w.seconds),
    sound_seconds: round1(w.soundSeconds),
    max_pct: Math.round(w.maxPct),
    loops: w.loops,
    stalls: w.stalls,
    stall_seconds: round1(w.stallSeconds),
  };
}

/** The clean stream, the marked preview, or something else. */
function sourceOf(v: HTMLVideoElement): string {
  const s = v.currentSrc || v.src || '';
  return /\/api\/film\//.test(s) ? 'clean' : /preview/.test(s) ? 'preview' : s ? 'other' : 'none';
}

/** The film an owner is looking at: the top layer of a film frame (the clean copy underneath reports nothing). */
function filmOf(target: EventTarget | null): { v: HTMLVideoElement; format: string } | null {
  if (!(target instanceof HTMLVideoElement)) return null;
  const frame = target.closest('.film-frame');
  if (frame) {
    const all = frame.querySelectorAll('video');
    if (all[all.length - 1] !== target) return null;
    return { v: target, format: frame.classList.contains('wide') ? 'wide' : 'vertical' };
  }
  if (!ownerPage()) return null;
  const r = target.getBoundingClientRect();
  if (r.width < 160 || r.height < 160) return null;
  return { v: target, format: r.width > r.height ? 'wide' : 'vertical' };
}

/** The film on the page right now, if there is one. */
function findFilm(): HTMLVideoElement | null {
  for (const v of Array.from(document.querySelectorAll('video')).reverse()) if (filmOf(v)) return v;
  return null;
}

function onScreen(v: HTMLVideoElement): boolean {
  if (document.visibilityState !== 'visible') return false;
  const r = v.getBoundingClientRect();
  return r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
}

function endStall(w: Watch) {
  if (!w.stallSince) return;
  w.stallSeconds += Math.min(120, (performance.now() - w.stallSince) / 1000);
  w.stallSince = 0;
}

function onPlaying(e: Event) {
  const f = filmOf(e.target);
  if (!f) return;
  const w = current();
  endStall(w);
  if (w.pausedByUser) {
    w.pausedByUser = false;
    if (few(w, 'resume', 5)) track('film_resume', { format: f.format, at_pct: pctOf(f.v), ...summary(w) });
  }
  if (w.played) return;
  w.played = true;
  const r = f.v.getBoundingClientRect();
  track('film_play', {
    format: f.format,
    muted: f.v.muted,
    duration: Math.round(f.v.duration || 0),
    ms_to_play: Math.round(performance.now() - (page && page.path === w.page ? page.since : 0)),
    source: sourceOf(f.v),
    video_width: f.v.videoWidth,
    video_height: f.v.videoHeight,
    shown_width: Math.round(r.width),
    shown_height: Math.round(r.height),
    top: Math.round(r.top),
    fully_on_screen: r.top >= 0 && r.bottom <= window.innerHeight,
  });
}

const pctOf = (v: HTMLVideoElement) => (v.duration ? Math.round((v.currentTime / v.duration) * 100) : 0);

function onTime(e: Event) {
  const f = filmOf(e.target);
  if (!f || !f.v.duration) return;
  const { v } = f;
  const w = current();
  endStall(w);
  const t = v.currentTime;
  const before = lastTime.get(v) ?? 0;
  lastTime.set(v, t);
  if (!onScreen(v) || v.paused) {
    w.lastWall = 0;
    return;
  }
  const wall = performance.now();
  const dt = w.lastWall ? (wall - w.lastWall) / 1000 : 0;
  w.lastWall = wall;
  if (dt > 0 && dt < 1.5) {
    w.seconds += dt;
    if (!v.muted && v.volume > 0) w.soundSeconds += dt;
  }
  const pct = (t / v.duration) * 100;
  if (pct > w.maxPct) w.maxPct = pct;
  for (const m of [25, 50, 75]) {
    if (pct >= m && !w.marks[m]) {
      w.marks[m] = true;
      track('film_progress', { pct: m, format: f.format, muted: v.muted });
    }
  }
  // the film loops, so "ended" never fires: a jump from near the end back to the start is one full play
  if (t < before - 1 && before / v.duration > 0.9) {
    w.loops += 1;
    w.maxPct = 100;
    if (w.loops === 1) track('film_complete', { format: f.format, muted: v.muted, ...summary(w) });
    else if (w.loops <= 10) track('film_loop', { format: f.format, muted: v.muted, ...summary(w) });
  }
  const next = MILESTONES[w.milestone];
  if (next && w.seconds >= next) {
    w.milestone += 1;
    track('film_watch_milestone', { ...summary(w), seconds: next, format: f.format });
  }
}

function onVolume(e: Event) {
  const f = filmOf(e.target);
  if (!f) return;
  const was = lastMuted.get(f.v) ?? true;
  if (was === f.v.muted) return;
  lastMuted.set(f.v, f.v.muted);
  track('film_sound', { on: !f.v.muted, format: f.format, at_pct: pctOf(f.v), ...summary(current()) });
}

function onWaiting(e: Event) {
  const f = filmOf(e.target);
  if (!f) return;
  const w = current();
  if (!w.stallSince) w.stallSince = performance.now();
  w.stalls += 1;
  if (w.stalls === 1 || w.stalls === 5) track('film_buffering', { format: f.format, count: w.stalls, at_pct: pctOf(f.v), played: w.played, ready_state: f.v.readyState });
}

function onPause(e: Event) {
  const f = filmOf(e.target);
  if (!f || document.visibilityState !== 'visible' || f.v.ended) return;
  const w = current();
  if (!w.played) return;
  w.pausedByUser = true;
  if (few(w, 'pause', 5)) track('film_pause', { format: f.format, at_pct: pctOf(f.v), ...summary(w) });
}

function onSeeking(e: Event) {
  const f = filmOf(e.target);
  if (!f || !f.v.duration) return;
  const w = current();
  const from = lastTime.get(f.v) ?? 0;
  const to = f.v.currentTime;
  if (!w.played || Math.abs(to - from) < 1.5) return;
  if (to < 1 && from / f.v.duration > 0.9) return; // the loop starting over
  if (few(w, 'seek', 5)) track('film_seek', { format: f.format, from: round1(from), to: round1(to), restart: to < 1 });
}

function onMediaError(e: Event) {
  const t = e.target;
  const v = t instanceof HTMLVideoElement ? t : t instanceof HTMLSourceElement && t.parentElement instanceof HTMLVideoElement ? t.parentElement : null;
  if (!v || !filmOf(v)) return;
  const w = current();
  if (!few(w, 'error', 3)) return;
  track('film_error', {
    code: v.error ? v.error.code : 0,
    message: v.error ? String(v.error.message || '').slice(0, 200) : '',
    source: sourceOf(v),
    file: (v.currentSrc || v.src || '').split('?')[0].split('/').slice(-2).join('/'),
    network_state: v.networkState,
    ready_state: v.readyState,
    played: w.played,
  });
}

function onContextMenu(e: Event) {
  const el = e.target instanceof Element ? e.target : null;
  if (!el || !(el.closest('.film-frame') || el instanceof HTMLVideoElement)) return;
  if (few(current(), 'menu', 3)) track('film_context_menu', {});
}

function onCopy() {
  let text = '';
  try {
    text = String(document.getSelection() || '').slice(0, 160);
  } catch {
    text = '';
  }
  if (few(current(), 'copy', 5)) track('text_copied', { text });
}

function onClick(e: Event) {
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return;
  const film = target.closest('.film-frame') || (target instanceof HTMLVideoElement && filmOf(target) ? target : null);
  if (film) {
    const v = film instanceof HTMLVideoElement ? film : film.querySelector('video');
    const w = current();
    if (few(w, 'tap', 10)) track('film_tap', { muted_before: v ? v.muted : null, paused_before: v ? v.paused : null, played: w.played, ...summary(w) });
  }
  const el = target.closest('a');
  if (!el) return;
  const href = el.getAttribute('href') || '';
  if (/(^|\/)go\/[^/?#]+/.test(href)) {
    const id = visitorId();
    // the checkout server stores this with the order, so a payment lands on the same PostHog visitor
    if (id && !/[?&]ph=/.test(href)) el.setAttribute('href', href + (href.includes('?') ? '&' : '?') + 'ph=' + encodeURIComponent(id));
    track('buy_clicked', {
      launch_code: /[?&]code=/.test(href),
      label: (el.textContent || '').trim().slice(0, 80),
      price: el.getAttribute('data-price') || undefined,
      y: Math.round(el.getBoundingClientRect().top),
      ...(page ? { visible_seconds: Math.round(page.visible), max_scroll_pct: page.maxScroll } : {}),
      ...(watch ? { watched_seconds: summary(watch).seconds, watched_loops: watch.loops, watched_max_pct: Math.round(watch.maxPct), sound_seconds: summary(watch).sound_seconds } : {}),
    });
  } else if (el.hasAttribute('download') || /\.mp4(\?|$)/.test(href)) {
    track('film_download_clicked', { file: href.split('?')[0].split('/').pop() || '' });
  } else if (/^mailto:/i.test(href)) {
    track('reply_clicked', { where: 'mailto', to: href.slice(7).split('?')[0], label: (el.textContent || '').trim().slice(0, 80) });
  } else if (/^https?:\/\//i.test(href)) {
    let host = '';
    try {
      host = new URL(href).host;
    } catch {
      host = '';
    }
    if (host && host !== location.host) track('outbound_link_clicked', { href: href.slice(0, 200), host, label: (el.textContent || '').trim().slice(0, 80) });
  }
}

/** Sends the watch summary when the visitor leaves or hides the page (by beacon, so it survives the tab closing). */
function flush() {
  const w = watch;
  if (!w || w.seconds < 0.5 || w.seconds - w.sentSeconds < 0.5) return;
  w.sentSeconds = w.seconds;
  endStall(w);
  track('film_watched', { ...summary(w), page: w.page }, true);
}

// ---- the page itself: who came through which message, how long they stayed, whether the film ever started ----

function linkParams(): Props {
  const out: Props = {};
  try {
    const q = new URLSearchParams(location.search);
    const take = (key: string, name: string) => {
      const v = (q.get(key) || '').slice(0, 80);
      if (v) out[name] = v;
    };
    take('c', 'channel');
    take('r', 'recipient');
    take('m', 'text_variant');
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) take(k, k);
    if (q.get('t')) out.buyer_token = true;
  } catch {
    /* no parameters */
  }
  return out;
}

function device(): Props {
  const out: Props = {};
  try {
    const n = navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean; downlink?: number } };
    if (n.connection) {
      out.net_type = n.connection.effectiveType;
      out.net_save_data = !!n.connection.saveData;
      out.net_downlink = n.connection.downlink;
    }
    out.touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    out.dpr = Math.round((window.devicePixelRatio || 1) * 10) / 10;
    out.reduced_motion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false;
    out.portrait = window.innerHeight >= window.innerWidth;
    // A browser that cannot play H.264 cannot show the film at all: in practice a link scanner (LinkedIn's and mail filters' headless
    // Chrome open every link in a message and follow the buy link). Such a visit is a machine, never an owner.
    out.can_play_film = !!document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"');
    out.webdriver = !!navigator.webdriver;
  } catch {
    /* whatever the browser lets us read */
  }
  return out;
}

/** Counts this browser's visits to one owner page (kept in the browser), so a second look a day later is told from the first. */
function visit(slug: string): Props {
  try {
    const key = 'ts_visits';
    const all = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, { n: number; first: number; last: number }>;
    const now = Date.now();
    const v = all[slug] || { n: 0, first: now, last: 0 };
    const sinceLast = v.last ? (now - v.last) / 3600000 : null;
    v.n += 1;
    v.last = now;
    all[slug] = v;
    localStorage.setItem(key, JSON.stringify(all));
    return {
      n: v.n,
      hours_since_first: round1((now - v.first) / 3600000),
      hours_since_last: sinceLast === null ? null : round1(sinceLast),
      pages_seen: Object.keys(all).length,
    };
  } catch {
    return { n: null };
  }
}

function startPage(): Page {
  const p: Page = { path: location.pathname, since: performance.now(), visible: 0, mark: 0, maxScroll: 0, interactions: 0, first: false, hiddenAt: 0, checks: 0, left: 0 };
  page = p;
  if (ownerPage()) {
    let slug = location.pathname.split('/')[2] || '';
    try {
      slug = decodeURIComponent(slug);
    } catch {
      /* keep the raw text */
    }
    const lp = linkParams();
    track('owner_visit', {
      ...visit(slug),
      ...lp,
      referrer_host: document.referrer ? document.referrer.split('/')[2] || '' : '',
      ...(lp.channel ? { $set: { last_channel: lp.channel }, $set_once: { first_channel: lp.channel } } : {}),
      ...(lp.recipient ? { $set_once: { first_recipient: lp.recipient, ...(lp.channel ? { first_channel: lp.channel } : {}) } } : {}),
    });
    if (Object.keys(lp).length) track('link_params', lp);
  }
  return p;
}

function leave(p: Page, why: string) {
  if (p.visible < 0.5 || p.visible - p.left < 1) return;
  p.left = p.visible;
  const w = watch && watch.page === p.path ? watch : null;
  track(
    'page_left',
    {
      why,
      page: p.path,
      visible_seconds: Math.round(p.visible),
      max_scroll_pct: p.maxScroll,
      interactions: p.interactions,
      film_played: w ? w.played : false,
      ...(w ? { film_seconds: summary(w).seconds, film_loops: w.loops } : {}),
    },
    true,
  );
}

function tick() {
  let p = page;
  if (!p || p.path !== location.pathname) {
    if (p) leave(p, 'navigated');
    p = startPage();
  }
  if (document.visibilityState !== 'visible') return;
  p.visible += 1;
  try {
    const doc = document.documentElement;
    const depth = Math.round(((window.scrollY + window.innerHeight) / Math.max(1, doc.scrollHeight)) * 100);
    if (depth > p.maxScroll) p.maxScroll = Math.min(100, depth);
  } catch {
    /* no layout yet */
  }
  const next = ENGAGED[p.mark];
  if (next && p.visible >= next) {
    p.mark += 1;
    const w = watch && watch.page === p.path ? watch : null;
    track('page_engaged', { seconds: next, max_scroll_pct: p.maxScroll, interactions: p.interactions, film_seconds: w ? summary(w).seconds : 0, film_played: w ? w.played : false });
  }
  // an owner who sees a still picture and no film is the worst case: say so, with what the player reports
  const due = NOT_PLAYING_AT[p.checks];
  if (ownerPage() && due && p.visible >= due) {
    p.checks += 1;
    const w = watch && watch.page === p.path ? watch : null;
    if (!w || !w.played) {
      const v = findFilm();
      if (!v) track('film_missing', { after_ms: due * 1000 });
      else
        track('film_not_playing', {
          after_ms: due * 1000,
          ready_state: v.readyState,
          network_state: v.networkState,
          paused: v.paused,
          source: sourceOf(v),
          error: v.error ? v.error.code : 0,
          on_screen: onScreen(v),
        });
    }
  }
}

function onInteract(e: Event) {
  const p = page;
  if (!p) return;
  p.interactions += 1;
  if (p.first) return;
  p.first = true;
  const el = e.target instanceof Element ? e.target : null;
  track('first_interaction', {
    type: e.type,
    after_ms: Math.round(performance.now() - p.since),
    on: el ? (el.closest('.film-frame') || el instanceof HTMLVideoElement ? 'film' : el.closest('a') ? 'link' : el.closest('button') ? 'button' : el.tagName.toLowerCase()) : '',
  });
}

function onVisibility() {
  const p = page;
  if (document.visibilityState === 'hidden') {
    flush();
    if (p) {
      p.hiddenAt = Date.now();
      leave(p, 'hidden');
    }
  } else if (p && p.hiddenAt) {
    const away = (Date.now() - p.hiddenAt) / 1000;
    p.hiddenAt = 0;
    if (away >= 5) track('page_returned', { away_seconds: Math.round(away), visible_seconds: Math.round(p.visible) });
  }
}

let started = false;
export function initAnalytics(): void {
  if (started || typeof document === 'undefined') return;
  started = true;
  try {
    try {
      let embedded = true; // the landing page shows one owner page in a frame: that is not an owner looking at their film
      try {
        embedded = window.self !== window.top;
      } catch {
        embedded = true;
      }
      window.posthog?.register?.({ ...device(), embedded });
    } catch {
      /* the stub may not know register */
    }
    // media events do not bubble, so they are caught on the way down
    document.addEventListener('playing', onPlaying, true);
    document.addEventListener('timeupdate', onTime, true);
    document.addEventListener('volumechange', onVolume, true);
    document.addEventListener('waiting', onWaiting, true);
    document.addEventListener('pause', onPause, true);
    document.addEventListener('seeking', onSeeking, true);
    document.addEventListener('error', onMediaError, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('copy', onCopy, true);
    for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove']) document.addEventListener(type, onInteract, { capture: true, passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', () => {
      flush();
      if (page) leave(page, 'closed');
    });
    startPage();
    window.setInterval(() => {
      try {
        tick();
      } catch {
        /* analytics never breaks the page */
      }
    }, 1000);
  } catch {
    /* analytics never breaks the page */
  }
}
