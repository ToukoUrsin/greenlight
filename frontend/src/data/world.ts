// The day's own records, as the team's lanes wrote them from RUNS/ (world/public/data, copied to
// public/data/world by tools/sync_world.sh). Every loader answers null when its file is not there,
// and the console then shows what the snapshot alone can show.

export type CityKey = 'helsinki' | 'new-york' | 'boston';
export const CITIES: { key: CityKey; label: string }[] = [
  { key: 'helsinki', label: 'Helsinki' },
  { key: 'new-york', label: 'New York' },
  { key: 'boston', label: 'Boston' },
];

/** One pinned business: found, placed on a map, and at least researched. */
export interface WorldBiz {
  slug: string;
  name: string;
  city: CityKey;
  lat: number;
  lon: number;
  segment: string;
  url: string;
  foundAt: string;
  status: 'researched' | 'planned' | 'filmed';
  working: string;
  ownAds: { running: number; hasVideo: boolean; source: string } | null;
  film: { seconds: number } | null;
}

/** One thing that happened to one business, with its real time. */
export interface DayEvent {
  t: string;
  kind: 'found' | 'page' | 'researched' | 'film';
  slug: string;
  city: string;
}

export interface CityTotals {
  found: number;
  researched: number;
  films: number;
  runsAds: number;
  videoAds: number;
  adsChecked: number;
}

export interface Day {
  generatedAt: string;
  firstHuntAt: string;
  totals: {
    found: number;
    researched: number;
    pagesRead: number;
    keenableCalls: number;
    films: number;
    runsAds: number;
    videoAds: number;
    adsChecked: number;
    paid: number;
    perCity: Record<CityKey, CityTotals>;
  };
  events: DayEvent[];
  sources: Record<string, string>;
}

/** One step of a hunt. `t` is milliseconds from the hunt's start. */
export interface FindEvent {
  t: number;
  k: 'q' | 'r' | 'tm' | 'ads' | 'drop' | 'keep' | 'mon' | 'sel';
  x: string;
  why?: string;
  n?: number;
  src: string;
}

export interface Find {
  city: string;
  from: string;
  to: string;
  span_s: number;
  note: string;
  totals: Record<string, { n: number; via: string; src: string }>;
  pipes: { stages: { id: string; label: string; count: number; unit?: string; src: string }[] };
  events: FindEvent[];
}

/** What a lane did for one business, in order: a lookup, a review kept, a storyboard, a shot, a critique, a film. */
export interface Step {
  kind: 'keenable' | 'review' | 'storyboard' | 'shot' | 'critique' | 'film' | string;
  at: string;
  source?: string;
  feature?: string;
  url?: string;
  query?: string;
  quote?: string;
  author?: string;
  site?: string;
  shot?: string;
  score?: number;
  [key: string]: unknown;
}

export interface Extra {
  address?: string;
  borough?: string | null;
  keenableCalls?: number;
  reviewsKept?: number;
  segmentLabel?: string;
}

export interface People {
  people: { name: string; role_show?: string; role?: string; host?: string; src?: string; note?: string }[];
  channels: { type: string; label: string; value: string; person?: string; note?: string }[];
  chosen: { person: string; role_show?: string; role?: string; label: string; value: string; why: string };
  message: { form: string; to: string; to_name: string | null; subject: string; text: string; language: string; sent: boolean };
  checked_facts?: number;
}

export interface Research {
  own?: { checked: boolean; running: number; hasVideo: boolean; source: string; count?: number };
  competitors?: { brand: string; domain?: string; days: number; running: boolean; format?: string; source?: string; sells?: string }[];
  takeaway?: { text: string }[];
}

export interface Lines {
  candidates?: { key: string; name: string; school?: string; text: string; score?: number }[];
  chosen?: { text: string; name?: string; why?: string; by?: string };
  cut?: { text: string; why: string }[];
  script?: { text: string }[];
  reviews?: { round: number; at: string; seats: { seat: string; by: string; score: number; shipsAt?: number; notes?: string[] }[] }[];
  events?: { at: string; kind: string; text: string }[];
}

const BASE = '/data/world';

async function read<T>(file: string): Promise<T | null> {
  try {
    const res = await fetch(`${BASE}/${file}`);
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export interface World {
  businesses: WorldBiz[];
  day: Day | null;
  extra: Record<string, Extra>;
  steps: Record<string, Step[]>;
  /** The files that exist, so a business's deeper records are asked for only when they are there. */
  files: Set<string>;
}

/** Everything the console needs at once. Null when the day's records are not on this machine. */
export async function loadWorld(): Promise<World | null> {
  const [files, businesses, day, extra, steps] = await Promise.all([
    read<string[]>('manifest.json'),
    read<WorldBiz[]>('businesses.json'),
    read<Day>('day.json'),
    read<Record<string, Extra>>('extra.json'),
    read<Record<string, Step[]>>('screens.json'),
  ]);
  if (!Array.isArray(businesses)) return null;
  return {
    businesses: businesses.filter((b) => b && typeof b.slug === 'string' && typeof b.lat === 'number'),
    day: day && Array.isArray(day.events) ? day : null,
    extra: extra || {},
    steps: steps || {},
    files: new Set(Array.isArray(files) ? files : []),
  };
}

const cache = new Map<string, Promise<unknown>>();
const once = <T,>(file: string): Promise<T | null> => {
  if (!cache.has(file)) cache.set(file, read<T>(file));
  return cache.get(file) as Promise<T | null>;
};

export const loadFind = (city: CityKey) => once<Find>(`find-${city}.json`);
export const loadPeople = (slug: string) => once<People>(`people-${slug}.json`);
export const loadResearch = async (slug: string) => (await once<{ bySlug: Record<string, Research> }>('research.json'))?.bySlug?.[slug] ?? null;
export const loadLines = async (slug: string) => (await once<{ bySlug: Record<string, Lines> }>('lines.json'))?.bySlug?.[slug] ?? null;

/** What the studio has learned, from the brain lane's own page (brain/LOOP.md). */
export interface Learning {
  written_at: string | null;
  decisions: { decision: string; policy: string; signal: string; evidence: string }[];
  faults: { id: string; fault: string; films: number }[];
  learned: string[];
}

export const loadLearning = () => once<Learning>('learning.json');

/** The pitch's measured numbers (demo/numbers.json): each has a value and says where it was read from. */
export interface Numbers {
  measured_at: string;
  tokens: Record<string, { value: string | null; source?: string }>;
}

export const loadNumbers = () => once<Numbers>('numbers.json');

/** How long a revision and a re-render really took (world/public/data/studio/revision.json). */
export interface Revisions {
  totals: { reviseRuns: number; medianMinutes: number; minMinutes: number; maxMinutes: number; films: number; source: string };
  editor: { seconds: number; minSeconds: number; maxSeconds: number; renders: number; source: string };
}

export const loadRevisions = () => once<Revisions>('revision.json');
