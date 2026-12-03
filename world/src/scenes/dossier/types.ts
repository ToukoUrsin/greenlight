// Shape of public/data/dossier/<slug>.json, written by world/tools/dossier/build.ts
export interface Call { at: string; tool: string; endpoint: string; arg: string; ms: number; ok: boolean }
export interface Item { kind: 'review' | 'product' | 'brand' | 'own_ads' | 'comp_ad' | 'trigger' | 'history'; at: string; [k: string]: any }
export interface Person { name: string; role: string; src: string; also: string[]; found_at: string | null; note: string }
export interface Channel { type: string; value: string; person: string | null; src: string; found_at: string | null; note: string }
export interface Dossier {
  slug: string; name: string; url: string; city: string; lat: number; lon: number; segment: string; one_liner: string
  area: string; address: string | null; founded: string | null; created_at: string; refreshed_at: string | null
  keenable: { calls: number; cost_usd: number | null; seconds: number | null; features: string[]; logged: number; src: string }
  evidence_count: number
  calls: Call[]; items: Item[]
  reviews: { quote: string; author: string | null; source: string; src: string; sentiment: string }[]; review_total: number; review_sources?: { source: string; n: number }[]
  products: { name: string; price: string | null; img: string; src: string; name_from?: string }[]
  photos: { img: string; note: string; src: string }[]
  brand: { colors: string[]; tone: string | null; feel: string[]; font: { family: string | null; site_font: string | null; exact: boolean; files: { weight: number; style: string; url: string }[]; src: string | null }; at: string; screenshot: string | null }
  own_ads: { running: number; has_video: boolean; formats: string[]; oldest: string | null; src: string | null; at: string | null }
  comp_total?: number
  comp_ads: { advertiser: string; sells: string; days: number; started: string; format: string; img: string | null; src: string; at: string | null }[]
  trigger: { text: string; raw: string; src: string | null; at: string | null } | null
  score: number | null; why: string[]
  history: { as_of: string; headline: string; note: string; src: string; at: string | null }[]
  people: null | {
    from: string; people: Person[]; channels: Channel[]
    chosen: { person: string; role?: string; channel: string; value: string; why: string } | null
    message: { channel: string; to: string; subject: string; text: string; text_en: string; language: string; sent: false }
    alternatives: { person: string; channel: string; value: string | null }[]
    checked_facts: number; not_found: unknown
  }
  warm: string[]
}
