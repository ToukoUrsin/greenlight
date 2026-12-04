// Built-in partner pages: the distribution partners from sales/OPPS_DISTRIBUTION_SHOPIFY_APPS.md and
// sales/OPPS_DISTRIBUTION_COMMUNITIES.md, so /p/<tag> is a finished co-branded page the moment the server is up.
// A stored config (POST /api/admin/partner, kv 'partner:<tag>') overrides any field here; sales/seed_partners.ts
// writes this same list into a server that is already running.
//
// sampleSlugs for an app are stores we rendered whose live storefront was fingerprinted with that app (the dossier's
// section 0 table). An app with no fingerprinted overlap (Billo, Foreplay) shows stores that run static-only Meta ads
// and says so in samplesTitle; it never claims those stores as its own merchants.

export type PartnerPreset = {
  displayName: string;
  kind: 'app' | 'community' | 'closer';
  code: string;
  headline?: string;
  sampleSlugs?: string[];
  samplesTitle?: string;
  splitPct?: number;
  priceEur?: number;
  cutoffIso?: string;
};

const STATIC_ADS_TITLE = 'Recent commercials for stores running static-only Meta ads';

export const PARTNER_PRESETS: Record<string, PartnerPreset> = {
  // ---- Shopify apps and DTC tools ----
  kaching: {
    displayName: 'Kaching Bundles', kind: 'app', code: 'TODAY49',
    headline: 'Holiday video commercials for Kaching Bundles merchants — 50% off today',
    sampleSlugs: ['halcen', 'tryravine', 'solagarden', 'tupelogoods', 'ochrehandcrafted'],
  },
  judgeme: {
    displayName: 'Judge.me', kind: 'app', code: 'TODAY49',
    headline: 'Holiday video commercials for Judge.me stores — 50% off today',
    sampleSlugs: ['rivetcoffee', 'brittanymyra', 'zenimals'],
  },
  instafeed: {
    displayName: 'Mintt Instafeed', kind: 'app', code: 'TODAY49',
    headline: 'Turn your Instafeed shoppable slots into real video commercials today',
    sampleSlugs: ['handfuel', 'labougieluxe', 'roseatejewelry', 'atwaterskin', 'sandybottomswimwear'],
  },
  tolstoy: {
    displayName: 'Tolstoy', kind: 'app', code: 'TODAY49',
    headline: 'Fill your Tolstoy video widgets with finished studio commercials today',
    sampleSlugs: ['atwaterskin', 'apothekeco', 'angelacaglia'],
  },
  omnisend: {
    displayName: 'Omnisend', kind: 'app', code: 'TODAY49',
    headline: 'A finished holiday video for your Omnisend December campaigns — 50% off today',
    sampleSlugs: ['2amkickoff', 'katrinleblond', 'gooseandpebble'],
  },
  triplewhale: {
    displayName: 'Triple Whale', kind: 'app', code: 'TODAY49',
    headline: 'Holiday video commercials for Triple Whale brands — 50% off today',
    sampleSlugs: ['halcen', 'tryravine', 'tupelogoods', 'atwaterskin', 'solagarden'],
  },
  loox: {
    displayName: 'Loox', kind: 'app', code: 'TODAY49',
    headline: 'Holiday video commercials for Loox stores — 50% off today',
    sampleSlugs: ['coreenergybelt', 'halcen', 'cosmody', 'solagarden'],
  },
  upcart: {
    displayName: 'UpCart', kind: 'app', code: 'TODAY49',
    headline: 'Holiday video commercials for UpCart stores — 50% off today',
    sampleSlugs: ['halcen', 'cosmody', 'tryravine'],
  },
  billo: {
    displayName: 'Billo', kind: 'app', code: 'TODAY49',
    headline: 'Pair your Billo creator videos with a finished studio commercial — 50% off today',
    sampleSlugs: ['cosmody', 'halcen', 'tryravine'], samplesTitle: STATIC_ADS_TITLE,
  },
  foreplay: {
    displayName: 'Foreplay', kind: 'app', code: 'TODAY49',
    headline: 'Turn your Foreplay swipe file into a finished video commercial today',
    sampleSlugs: ['cosmody', 'halcen', 'tryravine'], samplesTitle: STATIC_ADS_TITLE,
  },

  // ---- Paid communities and creators (one code each: CREEM counts redemptions per code) ----
  heath: {
    displayName: 'Meta Ads Academy', kind: 'community', code: 'HEATH49',
    headline: 'A finished studio commercial for your store today — a Meta Ads Academy member perk',
  },
  kamal: {
    displayName: 'MHI Media', kind: 'community', code: 'KAMAL49',
    headline: 'A finished studio commercial for your brand today — an MHI Media client perk',
  },
  foxwell: {
    displayName: 'Foxwell Founders', kind: 'community', code: 'FOXWELL49',
    headline: 'A finished studio commercial for your brand today — a Foxwell Founders member perk',
  },
  faris: {
    displayName: 'AJF Growth', kind: 'community', code: 'FARIS49',
    headline: 'A finished studio commercial for your brand today — for the AJF Growth audience',
  },
  origins: {
    displayName: 'Origins', kind: 'community', code: 'ORIGINS49',
    headline: 'A finished studio commercial for your store today — an Origins member perk',
  },
  marclou: {
    displayName: 'Indie Founders', kind: 'community', code: 'MARC49',
    headline: 'A finished launch commercial for your product today — 50% off for indie founders',
  },
};

// Other spellings that are already out in tracked links (the dossier's openers use ?s=partner-mintt) land on the
// same page and the same earnings board.
export const PARTNER_ALIASES: Record<string, string> = {
  mintt: 'instafeed',
  'judge-me': 'judgeme',
  'triple-whale': 'triplewhale',
  marc: 'marclou',
};

/** The discount codes the presets rely on besides TODAY49, e.g. ['HEATH49', ...]. */
export const PARTNER_CODES: string[] = [...new Set(Object.values(PARTNER_PRESETS).map(p => p.code).filter(c => c !== 'TODAY49'))];
