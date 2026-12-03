export type RouteMode = 'map' | 'wall' | 'room';

export interface ReviewItem {
  quote: string;
  author: string;
  source: string;
  source_url: string;
}

export interface EvidenceItem {
  id: string;
  claim: string;
  quote: string;
  source: string;
  source_url: string;
  via: string;
  fetched_at: string;
}

export interface PaidRecord {
  at: string;
  test?: boolean;
  license_key?: string;
  order_id?: string;
  receipt_url?: string;
  clean_url?: string;
  wide_clean_url?: string;
}

export interface Business {
  slug: string;
  standin: boolean;
  paid: PaidRecord | null;
  created_at: string | null;
  has_preview: boolean;
  has_wide?: boolean;
  has_tile: boolean;
  has_poster: boolean;
  logo_path: string | null;
  photos: string[];
  name: string;
  url: string;
  kind: string;
  segment: string;
  city: string;
  lat: number | null;
  lon: number | null;
  language: string;
  one_liner: string;
  address: string;
  founded: string;
  headline: string;
  brand_primary: string;
  brand_accent: string;
  signals: {
    score: number;
    no_video_ads: boolean;
    why: string[];
    trigger_en: string;
    usable_photos: number;
  };
  own_ads: {
    running: number;
    has_video_ads: boolean;
    source_url: string;
  };
  keenable: {
    calls: number;
    cost_usd: number;
    features: string[];
    seconds: number;
  };
  reviews: ReviewItem[];
  evidence: EvidenceItem[];
  storyboard: {
    concept: string;
    hook: string;
    duration_s: number;
    template: string;
  } | null;
  status: {
    stage: string;
    substage: string;
    mode: string;
    note: string;
    shots_done: number;
    shots_total: number;
    updated_at: string | null;
  };
}

export interface StatEventCount {
  type: string;
  n: number;
  test?: number;
}

export interface StudioStats {
  businesses: number;
  sponsor_ads: number;
  in_production: number;
  ads: number;
  paid: number;
  revenue_eur: number;
  all_payments_test?: boolean;
  avg_seconds_per_ad?: number;
  avg_cost_usd_per_ad?: number;
  measured_ads?: number;
  events?: StatEventCount[];
  at?: string;
}

export interface SnapshotData {
  generated_at: string;
  media_base: string;
  stats: StudioStats;
  biz: Business[];
}

export interface LedgerEntry {
  id: string;
  time: string;
  name: string;
  slug: string;
  detail: string;
  test?: boolean;
}

export interface UnlockInfo {
  license_key?: string;
  order_id?: string;
  paid_at?: string;
  receipt_url?: string;
  stream?: string;
  download?: string;
  stream_wide?: string;
  download_wide?: string;
  test?: boolean;
}
