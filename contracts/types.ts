// Greenlight contracts. Authoritative. Additive changes only (new optional fields); log them in status/CONTRACT-CHANGES.md.
// Runtime data lives outside git: RUNS = /bulk3/runs/arctichack

export type Kind = 'smb' | 'tech';

export interface Evidence { id: string; claim: string; quote?: string; source_url: string; source: string; fetched_at: string; via: 'keenable-search' | 'keenable-fetch' | 'keenable-time-machine' | 'keenable-select' | 'keenable-monitor' }

export interface Dossier {            // RUNS/biz/<slug>/dossier.json   (lane: hunter)
  slug: string; name: string; url: string; kind: Kind;
  segment: string;                    // bandit arm, e.g. 'coffee-roastery', 'bakery', 'craft-brewery', 'ceramics', 'sauna', 'skincare', 'florist', 'bike-shop', 'tech-launch'
  city?: string; country?: string; lat?: number; lon?: number; language: string;
  one_liner: string;                  // what they sell, in plain words
  brand: { colors: string[]; logo?: string; tone?: string; font_hint?: string };   // file paths are relative to the biz dir
  products: { name: string; price?: string; url?: string; image?: string }[];
  images: { file: string; source_url: string; kind: 'product' | 'place' | 'people' | 'screenshot' | 'logo'; w: number; h: number; note?: string }[];
  reviews: { quote: string; author?: string; rating?: number; source: string; source_url: string; date?: string; evidence_id: string }[];
  competitor_ads: { advertiser: string; started?: string; days_running?: number; text?: string; format?: string; source_url: string; evidence_id: string }[];
  own_ads: { running: number; has_video_ads: boolean; source_url?: string; evidence_id?: string };
  history: { as_of: string; headline?: string; note: string; evidence_id: string }[];      // Keenable Time Machine: what the site said over the years
  signals: { rating?: number; review_count?: number; no_video_ads?: boolean; trigger?: string; score: number; why: string[] };   // score 0..100 = how likely to buy
  contact?: { email?: string; source_url?: string };
  evidence: Evidence[];
  keenable: { calls: number; cost_usd?: number; features: string[]; seconds: number };
  created_at: string;
}

export interface Shot {
  id: string; t0: number; dur: number;                 // seconds
  type: 'blockout' | 'i2v' | '3d' | 'mg' | 'still' | 'type' | 'screen';
  // blockout: low-poly Blender blockout (layout + camera) pushed through LTX on Verda to look real. i2v: LTX or Wan 2.2 from a real photo. 3d: finished Blender shot.
  // mg: Remotion motion graphics. type: kinetic typography (Remotion). screen: website capture (tech). still: moving still.
  engine?: 'ltx' | 'wan' | 'blender' | 'remotion';     // which route made the chosen take
  blockout?: string;                                    // RUNS/biz/<slug>/blockout/<id>/scene.json (the Blender blockout this shot was guided by)
  beats?: number;                                       // length in beats of the music; the editor snaps t0/dur to the audio lane's beat grid
  candidates?: { engine: string; file: string; score?: number; note?: string }[];   // takes from different routes; the judge keeps the best
  source_image?: string; prompt?: string; camera?: string;
  overlay?: { kind: 'quote' | 'title' | 'price' | 'stars' | 'cta' | 'none'; text?: string; attribution?: string; evidence_id?: string; place?: 'top' | 'bottom' | 'card' };   // place: where the line sits; never over the product (editor, 11:20 UTC)
  file?: string;                                        // RUNS/biz/<slug>/shots/<id>.mp4 once rendered
}

export interface Storyboard {         // RUNS/biz/<slug>/storyboard.json   (lane: director)
  slug: string; template: 'smb-product' | 'tech-launch'; aspect: '9:16'; fps: 30; duration_s: number;   // 12..20
  concept: string; hook: string;
  why: { decision: string; evidence_id: string }[];    // every creative decision points at dossier evidence
  palette: { bg: string; fg: string; accent: string }; fonts?: { display?: string; text?: string };
  look?: { summary: string; lighting: string; materials: string; grade: string; motion: string; type_style: string; prompt_style: string };   // one art direction for every shot type so Blender, LTX and Remotion match the brand
  music: { mood: string; bpm?: number; file?: string; prompt?: string; beats_file?: string; drop_s?: number };   // ElevenLabs music; beats/downbeats/sections from the audio lane
  vo?: { voice?: string; lines: { t: number; text: string }[]; file?: string };
  shots: Shot[];
  end_card: { headline: string; cta: string; url: string };
  model: { video: string; lora: string };              // e.g. 'wan2.2-i2v-a14b', 'gl-v1'
}

export interface Status {             // RUNS/biz/<slug>/status.json   (lane: pipeline) and POSTed to web /api/status
  slug: string; stage: 'queued' | 'dossier' | 'storyboard' | 'shots' | 'edit' | 'published' | 'failed';
  started_at: string; updated_at: string; error?: string;
  timings_s: Record<string, number>; costs_usd: Record<string, number>;
  shots_done?: number; shots_total?: number; preview_url?: string;
  substage?: 'dossier' | 'storyboard' | 'music' | 'shots' | 'pick' | 'edit' | 'critique' | 'fix' | 'publish';   // finer step than stage (pipeline, 10:13 UTC)
  stages?: Record<string, { state: 'pending' | 'running' | 'done' | 'skipped' | 'standin' | 'failed'; seconds?: number; cost_usd?: number; note?: string }>;
  standins?: string[];                 // stages that ran on a stand-in; the UI says so in small type
  mode?: 'fast' | 'normal' | 'studio'; minutes?: number; cost_total_usd?: number;
}

// Finished bundle in RUNS/biz/<slug>/: dossier.json storyboard.json status.json assets/* shots/*.mp4 final.mp4 (clean, 1080x1920) preview.mp4 (watermarked) poster.jpg

export type EventType = 'open' | 'play' | 'progress' | 'complete' | 'evidence_click' | 'checkout_start' | 'paid' | 'download';
export interface GLEvent { slug: string; type: EventType; value?: number; session: string; at: string; test?: boolean }
