// A stand-in dossier written from the contract types so the director can run before the hunter lane delivers.
// NOT a real business. Every quote, price and number in it is a placeholder and says so. Never publish anything made from it.
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import type { Dossier } from '../contracts/types.ts'
import { bizDir, sh, writeJson } from './lib.ts'

export function writeStandin(): string {
  const slug = 'standin-roastery'
  const dir = bizDir(slug)
  mkdirSync(join(dir, 'assets'), { recursive: true })
  const card = (file: string, w: number, h: number, color: string, label: string) =>
    sh('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=' + color + ':s=' + w + 'x' + h, '-frames:v', '1', '-update', '1', '-vf', "drawtext=text='" + label + "':fontcolor=white:fontsize=" + Math.round(w / 18) + ':x=(w-text_w)/2:y=(h-text_h)/2', join(dir, 'assets', file)])
  card('bag.jpg', 1200, 1600, '0x5b3a29', 'STAND-IN photo  coffee bag on a wooden counter')
  card('pour.jpg', 1600, 1200, '0x2f2a26', 'STAND-IN photo  pour-over with steam')
  card('shop.jpg', 1600, 1067, '0x8a7f72', 'STAND-IN photo  shop front with window')
  const now = new Date().toISOString()
  const ev = (id: string, claim: string, quote?: string) => ({ id, claim, quote, source_url: 'https://example.invalid/standin', source: 'STAND-IN (not real)', fetched_at: now, via: 'keenable-fetch' as const })
  const d: Dossier = {
    slug, name: 'STAND-IN Roastery (not a real business)', url: 'https://standin-roastery.example', kind: 'smb', segment: 'coffee-roastery', city: 'Helsinki', country: 'FI', lat: 60.17, lon: 24.94, language: 'fi',
    one_liner: 'STAND-IN: a small coffee roastery that roasts in the shop and sells beans by the bag and coffee by the cup.',
    brand: { colors: ['#5b3a29', '#f3ece2', '#c8742b'], tone: 'warm, plain, a little dry', font_hint: 'a sturdy grotesque' },
    products: [{ name: 'STAND-IN house espresso 250 g', price: 'EUR 0.00 (stand-in)', image: 'assets/bag.jpg' }, { name: 'STAND-IN filter roast 250 g', image: 'assets/bag.jpg' }],
    images: [
      { file: 'assets/bag.jpg', source_url: 'https://example.invalid/standin', kind: 'product', w: 1200, h: 1600, note: 'STAND-IN placeholder card, not a photo' },
      { file: 'assets/pour.jpg', source_url: 'https://example.invalid/standin', kind: 'product', w: 1600, h: 1200, note: 'STAND-IN placeholder card, not a photo' },
      { file: 'assets/shop.jpg', source_url: 'https://example.invalid/standin', kind: 'place', w: 1600, h: 1067, note: 'STAND-IN placeholder card, not a photo' },
    ],
    reviews: [
      { quote: 'Stand-in quote: you can smell the roast from the tram stop, and the flat white is worth getting off for.', author: 'Stand-in A.', rating: 5, source: 'STAND-IN review', source_url: 'https://example.invalid/standin', evidence_id: 'ev-r1' },
      { quote: 'Stand-in quote: they ground the beans for my moka pot and told me exactly how long to brew it.', author: 'Stand-in B.', rating: 5, source: 'STAND-IN review', source_url: 'https://example.invalid/standin', evidence_id: 'ev-r2' },
      { quote: 'Stand-in quote: small place, queue out the door on Saturdays.', source: 'STAND-IN review', source_url: 'https://example.invalid/standin', evidence_id: 'ev-r3' },
    ],
    competitor_ads: [{ advertiser: 'STAND-IN competitor', started: '2026-04-01', days_running: 246, text: 'Stand-in ad text: Fresh roast every Tuesday. Order by Monday, at your door by Thursday. Shop the roast.', format: 'video', source_url: 'https://example.invalid/standin', evidence_id: 'ev-c1' }],
    own_ads: { running: 0, has_video_ads: false, source_url: 'https://example.invalid/standin', evidence_id: 'ev-o1' },
    history: [{ as_of: '2021-05-01', headline: 'Stand-in headline: Roasted here, this week', note: 'STAND-IN: the homepage has led with roasting in the shop since 2021.', evidence_id: 'ev-h1' }],
    signals: { rating: 4.8, review_count: 0, no_video_ads: true, score: 0, why: ['STAND-IN'] },
    evidence: [
      ev('ev-r1', 'STAND-IN customer review', 'Stand-in quote: you can smell the roast from the tram stop, and the flat white is worth getting off for.'),
      ev('ev-r2', 'STAND-IN customer review', 'Stand-in quote: they ground the beans for my moka pot and told me exactly how long to brew it.'),
      ev('ev-r3', 'STAND-IN customer review', 'Stand-in quote: small place, queue out the door on Saturdays.'),
      ev('ev-c1', 'STAND-IN competitor video ad running 246 days'), ev('ev-o1', 'STAND-IN: no ads running'), ev('ev-h1', 'STAND-IN: homepage has led with in-shop roasting since 2021'),
    ],
    keenable: { calls: 0, features: [], seconds: 0 },
    created_at: now,
  }
  ;(d as any).stand_in = true
  writeJson(join(dir, 'dossier.json'), d)
  return join(dir, 'dossier.json')
}
