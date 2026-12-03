// Round 3 volume hunt: Keenable search finds small businesses' own TikTok accounts (profile pages with bios, and
// "Video by NAME (@handle)" video pages), Keenable fetch reads the profile (followers, bio) when search did not show it,
// then yt-dlp --flat-playlist (metadata only, no video download) reads every video with its counters, and each video is
// labelled against the same account's median exactly like ../keenable/videos.ts (performer >= max(3x median, 10000) views,
// non_performer <= median/3, videos younger than 14 days unlabelled), with at least 8 older videos for a median.
//   bun hunt.ts            -> OUT/account-videos.jsonl (+ candidates.jsonl, skipped.jsonl, ledger.json, README.md)
import { Ledger, search as search0, fetchPages as fetchPages0 } from '../../../hunter/lib/keenable.ts';
import { OUT, now, readJsonl, append, pool, normName, retry, saveLedger, num } from './common2.ts';
import { report } from './report.ts';
const STOP = Date.parse(process.env.STOP || '2026-12-03T14:13:00Z');
const L = new Ledger();
const AV = OUT + '/account-videos.jsonl', CAND = OUT + '/candidates.jsonl', SKIP = OUT + '/skipped.jsonl';
const R1 = process.env.R1 || '/bulk3/runs/arctichack/learn/ads-round1/keenable/account-videos.jsonl';
const a = process.argv.slice(2);
const SEARCH_N = Number(process.env.SEARCH_N || 6), FETCH_N = Number(process.env.FETCH_N || 5), ACC_N = Number(process.env.ACC_N || 12);
let searchSlots = SEARCH_N, fetchSlots = FETCH_N;
async function slot<T>(kind: 's' | 'f', fn: () => Promise<T>): Promise<T> {
  while ((kind === 's' ? searchSlots : fetchSlots) <= 0) await Bun.sleep(50);
  if (kind === 's') searchSlots--; else fetchSlots--;
  try { return await fn(); } finally { if (kind === 's') searchSlots++; else fetchSlots++; }
}
const search = (q: string, site = 'tiktok.com') => slot('s', () => retry(() => search0(L, q, { max_results: 50, site })));
// profile reads are batched: up to 20 profile URLs per Keenable fetch call
const pend: { h: string; res: (s: string) => void }[] = [];
async function flusher() { while (true) { if (!pend.length) { await Bun.sleep(300); continue; } if (pend.length < 20) await Bun.sleep(700); const b = pend.splice(0, 20);
  slot('f', () => retry(() => fetchPages0(L, b.map(x => 'https://www.tiktok.com/@' + x.h), { content: { max_chars: 1500 } }))).then((f: any) => {
    const by = new Map<string, string>(); for (const p of f?.results || []) { const m = String(p.url).match(/@([\w.]+)/); if (m) by.set(m[1].toLowerCase(), p.content || ''); }
    for (const x of b) x.res(by.get(x.h) || ''); }).catch(() => { for (const x of b) x.res(''); }); } }
flusher();
const fetchProfile = (h: string) => new Promise<string>(res => pend.push({ h, res }));

// ---- query matrix: segment words per language x cities of that language
type Lang = { cities: [string, string][]; segs: [string, string][]; generic: string[] };
export const LANGS: Record<string, Lang> = {
  en: { cities: [['London', 'GB'], ['Manchester', 'GB'], ['Bristol', 'GB'], ['Leeds', 'GB'], ['Glasgow', 'GB'], ['Edinburgh', 'GB'], ['Dublin', 'IE'], ['New York', 'US'], ['Brooklyn', 'US'], ['Los Angeles', 'US'], ['Chicago', 'US'], ['Austin', 'US'], ['Houston', 'US'], ['Atlanta', 'US'], ['Seattle', 'US'], ['Portland', 'US'], ['Denver', 'US'], ['Philadelphia', 'US'], ['Nashville', 'US'], ['San Diego', 'US'], ['Miami', 'US'], ['Toronto', 'CA'], ['Vancouver', 'CA'], ['Calgary', 'CA'], ['Sydney', 'AU'], ['Melbourne', 'AU'], ['Brisbane', 'AU'], ['Perth', 'AU'], ['Auckland', 'NZ'], ['Singapore', 'SG'], ['Cape Town', 'ZA'], ['Copenhagen', 'DK'], ['Oslo', 'NO'], ['Prague', 'CZ'], ['Budapest', 'HU'], ['Tallinn', 'EE']],
    segs: [['cafe', 'coffee shop'], ['cafe', 'cafe'], ['coffee-roastery', 'coffee roaster'], ['bakery', 'bakery'], ['bakery', 'patisserie'], ['bakery', 'cake shop'], ['bakery', 'donut shop'], ['icecream', 'ice cream shop'], ['icecream', 'gelato'], ['chocolate', 'chocolate shop'], ['restaurant', 'small restaurant'], ['restaurant', 'pizzeria'], ['street-food', 'food truck'], ['craft-brewery', 'craft brewery'], ['distillery', 'distillery'], ['tea', 'tea shop'], ['florist', 'florist'], ['ceramics', 'pottery studio'], ['candles', 'candle shop'], ['jewellery', 'handmade jewelry'], ['skincare', 'soap shop'], ['skincare', 'skincare brand'], ['fashion', 'clothing boutique'], ['homeware', 'homeware shop']],
    generic: ['small business', 'smallbusiness', 'shop local', 'owner day in the life', 'new opening'] },
  fi: { cities: [['Helsinki', 'FI'], ['Tampere', 'FI'], ['Turku', 'FI'], ['Oulu', 'FI'], ['Jyväskylä', 'FI'], ['Kuopio', 'FI'], ['Lahti', 'FI'], ['Espoo', 'FI']],
    segs: [['bakery', 'leipomo'], ['cafe', 'kahvila'], ['coffee-roastery', 'kahvipaahtimo'], ['bakery', 'konditoria'], ['icecream', 'jäätelö'], ['chocolate', 'suklaa'], ['restaurant', 'ravintola'], ['street-food', 'katuruoka'], ['craft-brewery', 'panimo'], ['distillery', 'tislaamo'], ['florist', 'kukkakauppa'], ['ceramics', 'keramiikka'], ['candles', 'kynttilät'], ['jewellery', 'korut'], ['skincare', 'saippua'], ['skincare', 'luonnonkosmetiikka'], ['fashion', 'vaatekauppa'], ['homeware', 'sisustusliike']],
    generic: ['pienyrittäjä', 'pienyritys', 'yrittäjä'] },
  sv: { cities: [['Stockholm', 'SE'], ['Göteborg', 'SE'], ['Malmö', 'SE'], ['Uppsala', 'SE'], ['Helsingfors', 'FI'], ['Lund', 'SE']],
    segs: [['bakery', 'bageri'], ['cafe', 'kafé'], ['coffee-roastery', 'kafferosteri'], ['bakery', 'konditori'], ['icecream', 'glassbar'], ['chocolate', 'choklad'], ['restaurant', 'restaurang'], ['craft-brewery', 'bryggeri'], ['distillery', 'destilleri'], ['tea', 'tehandel'], ['florist', 'blomsterhandel'], ['ceramics', 'keramik'], ['candles', 'ljus handgjorda'], ['jewellery', 'smycken'], ['skincare', 'tvål'], ['fashion', 'klädbutik'], ['homeware', 'inredningsbutik']],
    generic: ['småföretag', 'egenföretagare'] },
  de: { cities: [['Berlin', 'DE'], ['Hamburg', 'DE'], ['München', 'DE'], ['Köln', 'DE'], ['Frankfurt', 'DE'], ['Leipzig', 'DE'], ['Stuttgart', 'DE'], ['Düsseldorf', 'DE'], ['Wien', 'AT'], ['Graz', 'AT'], ['Zürich', 'CH'], ['Basel', 'CH']],
    segs: [['bakery', 'Bäckerei'], ['cafe', 'Café'], ['coffee-roastery', 'Kaffeerösterei'], ['bakery', 'Konditorei'], ['icecream', 'Eiscafé'], ['chocolate', 'Chocolaterie'], ['restaurant', 'Restaurant'], ['street-food', 'Streetfood'], ['craft-brewery', 'Brauerei'], ['distillery', 'Brennerei'], ['tea', 'Teeladen'], ['florist', 'Blumenladen'], ['ceramics', 'Töpferei'], ['candles', 'Kerzen Manufaktur'], ['jewellery', 'Schmuck handgemacht'], ['skincare', 'Naturkosmetik'], ['skincare', 'Seifenmanufaktur'], ['fashion', 'Boutique'], ['homeware', 'Concept Store']],
    generic: ['Kleinunternehmen', 'Familienbetrieb', 'Neueröffnung'] },
  nl: { cities: [['Amsterdam', 'NL'], ['Rotterdam', 'NL'], ['Utrecht', 'NL'], ['Den Haag', 'NL'], ['Eindhoven', 'NL'], ['Antwerpen', 'BE'], ['Gent', 'BE']],
    segs: [['bakery', 'bakkerij'], ['cafe', 'koffiebar'], ['coffee-roastery', 'koffiebranderij'], ['bakery', 'patisserie'], ['icecream', 'ijssalon'], ['chocolate', 'chocolatier'], ['restaurant', 'restaurant'], ['street-food', 'foodtruck'], ['craft-brewery', 'brouwerij'], ['distillery', 'distilleerderij'], ['tea', 'theewinkel'], ['florist', 'bloemenwinkel'], ['ceramics', 'keramiek'], ['candles', 'kaarsen'], ['jewellery', 'sieraden'], ['skincare', 'zeep'], ['fashion', 'boetiek'], ['homeware', 'woonwinkel']],
    generic: ['ondernemer', 'kleine ondernemer', 'familiebedrijf'] },
  fr: { cities: [['Paris', 'FR'], ['Lyon', 'FR'], ['Marseille', 'FR'], ['Bordeaux', 'FR'], ['Lille', 'FR'], ['Nantes', 'FR'], ['Toulouse', 'FR'], ['Bruxelles', 'BE'], ['Montréal', 'CA'], ['Genève', 'CH'], ['Lausanne', 'CH']],
    segs: [['bakery', 'boulangerie'], ['cafe', 'café'], ['coffee-roastery', 'torréfacteur'], ['bakery', 'pâtisserie'], ['icecream', 'glacier'], ['chocolate', 'chocolatier'], ['restaurant', 'restaurant'], ['street-food', 'food truck'], ['craft-brewery', 'brasserie artisanale'], ['distillery', 'distillerie'], ['tea', 'salon de thé'], ['florist', 'fleuriste'], ['ceramics', 'céramique'], ['candles', 'bougies artisanales'], ['jewellery', 'bijoux artisanaux'], ['skincare', 'savonnerie'], ['fashion', 'boutique'], ['homeware', 'concept store']],
    generic: ['petite entreprise', 'artisan', 'entrepreneur'] },
  es: { cities: [['Madrid', 'ES'], ['Barcelona', 'ES'], ['Valencia', 'ES'], ['Sevilla', 'ES'], ['Bilbao', 'ES'], ['Málaga', 'ES'], ['Ciudad de México', 'MX'], ['Guadalajara', 'MX'], ['Buenos Aires', 'AR'], ['Bogotá', 'CO'], ['Medellín', 'CO'], ['Santiago', 'CL'], ['Lima', 'PE']],
    segs: [['bakery', 'panadería'], ['cafe', 'cafetería'], ['coffee-roastery', 'tostador de café'], ['bakery', 'pastelería'], ['icecream', 'heladería'], ['chocolate', 'chocolatería'], ['restaurant', 'restaurante'], ['street-food', 'food truck'], ['craft-brewery', 'cervecería artesanal'], ['distillery', 'destilería'], ['tea', 'tetería'], ['florist', 'floristería'], ['ceramics', 'cerámica'], ['candles', 'velas artesanales'], ['jewellery', 'joyería artesanal'], ['skincare', 'jabones artesanales'], ['fashion', 'tienda de ropa'], ['homeware', 'tienda de decoración']],
    generic: ['emprendimiento', 'negocio local', 'pequeño negocio'] },
  it: { cities: [['Roma', 'IT'], ['Milano', 'IT'], ['Napoli', 'IT'], ['Torino', 'IT'], ['Bologna', 'IT'], ['Firenze', 'IT'], ['Palermo', 'IT'], ['Bari', 'IT'], ['Verona', 'IT']],
    segs: [['bakery', 'panificio'], ['cafe', 'caffetteria'], ['coffee-roastery', 'torrefazione'], ['bakery', 'pasticceria'], ['icecream', 'gelateria'], ['chocolate', 'cioccolateria'], ['restaurant', 'trattoria'], ['street-food', 'street food'], ['craft-brewery', 'birrificio artigianale'], ['distillery', 'distilleria'], ['tea', 'sala da tè'], ['florist', 'fioraio'], ['ceramics', 'ceramica artigianale'], ['candles', 'candele artigianali'], ['jewellery', 'gioielli artigianali'], ['skincare', 'saponi artigianali'], ['fashion', 'boutique'], ['homeware', 'negozio arredamento']],
    generic: ['piccola impresa', 'attività locale', 'artigiano'] },
  pt: { cities: [['Lisboa', 'PT'], ['Porto', 'PT'], ['Braga', 'PT'], ['São Paulo', 'BR'], ['Rio de Janeiro', 'BR'], ['Belo Horizonte', 'BR'], ['Curitiba', 'BR'], ['Porto Alegre', 'BR']],
    segs: [['bakery', 'padaria'], ['cafe', 'cafeteria'], ['coffee-roastery', 'torrefação'], ['bakery', 'confeitaria'], ['bakery', 'pastelaria'], ['icecream', 'gelataria'], ['icecream', 'sorveteria'], ['chocolate', 'chocolataria'], ['restaurant', 'restaurante'], ['street-food', 'food truck'], ['craft-brewery', 'cervejaria artesanal'], ['distillery', 'destilaria'], ['tea', 'casa de chá'], ['florist', 'floricultura'], ['ceramics', 'cerâmica'], ['candles', 'velas artesanais'], ['jewellery', 'joias artesanais'], ['skincare', 'sabonetes artesanais'], ['fashion', 'loja de roupa'], ['homeware', 'loja de decoração']],
    generic: ['pequeno negócio', 'empreendedor', 'loja local'] },
  pl: { cities: [['Warszawa', 'PL'], ['Kraków', 'PL'], ['Wrocław', 'PL'], ['Gdańsk', 'PL'], ['Poznań', 'PL'], ['Łódź', 'PL'], ['Katowice', 'PL']],
    segs: [['bakery', 'piekarnia'], ['cafe', 'kawiarnia'], ['coffee-roastery', 'palarnia kawy'], ['bakery', 'cukiernia'], ['icecream', 'lodziarnia'], ['chocolate', 'czekoladziarnia'], ['restaurant', 'restauracja'], ['street-food', 'food truck'], ['craft-brewery', 'browar rzemieślniczy'], ['distillery', 'destylarnia'], ['tea', 'herbaciarnia'], ['florist', 'kwiaciarnia'], ['ceramics', 'ceramika'], ['candles', 'świece sojowe'], ['jewellery', 'biżuteria handmade'], ['skincare', 'mydło naturalne'], ['fashion', 'butik'], ['homeware', 'sklep wnętrzarski']],
    generic: ['mała firma', 'lokalny biznes', 'rzemiosło'] },
};
// second wave (EXTRA=1): more cities per language
const EXTRA_CITIES: Record<string, [string, string][]> = {
  en: [['Liverpool', 'GB'], ['Birmingham', 'GB'], ['Cardiff', 'GB'], ['Belfast', 'GB'], ['Brighton', 'GB'], ['Cork', 'IE'], ['Boston', 'US'], ['San Francisco', 'US'], ['Oakland', 'US'], ['Minneapolis', 'US'], ['Detroit', 'US'], ['Dallas', 'US'], ['Phoenix', 'US'], ['Charlotte', 'US'], ['Pittsburgh', 'US'], ['New Orleans', 'US'], ['Salt Lake City', 'US'], ['Ottawa', 'CA'], ['Montreal', 'CA'], ['Adelaide', 'AU'], ['Gold Coast', 'AU'], ['Wellington', 'NZ'], ['Christchurch', 'NZ'], ['Kuala Lumpur', 'MY'], ['Manila', 'PH'], ['Johannesburg', 'ZA'], ['Nairobi', 'KE'], ['Dubai', 'AE'], ['Reykjavik', 'IS'], ['Riga', 'LV']],
  fi: [['Vantaa', 'FI'], ['Pori', 'FI'], ['Rovaniemi', 'FI'], ['Joensuu', 'FI'], ['Vaasa', 'FI'], ['Hämeenlinna', 'FI'], ['Porvoo', 'FI'], ['Seinäjoki', 'FI']],
  sv: [['Västerås', 'SE'], ['Örebro', 'SE'], ['Linköping', 'SE'], ['Helsingborg', 'SE'], ['Norrköping', 'SE'], ['Umeå', 'SE']],
  de: [['Dresden', 'DE'], ['Hannover', 'DE'], ['Nürnberg', 'DE'], ['Bremen', 'DE'], ['Bonn', 'DE'], ['Münster', 'DE'], ['Freiburg', 'DE'], ['Salzburg', 'AT'], ['Innsbruck', 'AT'], ['Bern', 'CH'], ['Mainz', 'DE'], ['Heidelberg', 'DE']],
  nl: [['Groningen', 'NL'], ['Haarlem', 'NL'], ['Leiden', 'NL'], ['Maastricht', 'NL'], ['Nijmegen', 'NL'], ['Brugge', 'BE'], ['Leuven', 'BE']],
  fr: [['Nice', 'FR'], ['Strasbourg', 'FR'], ['Montpellier', 'FR'], ['Rennes', 'FR'], ['Reims', 'FR'], ['Liège', 'BE'], ['Québec', 'CA'], ['Annecy', 'FR']],
  es: [['Zaragoza', 'ES'], ['Granada', 'ES'], ['Palma', 'ES'], ['San Sebastián', 'ES'], ['Monterrey', 'MX'], ['Puebla', 'MX'], ['Quito', 'EC'], ['Montevideo', 'UY'], ['Córdoba', 'AR'], ['San José', 'CR']],
  it: [['Genova', 'IT'], ['Venezia', 'IT'], ['Padova', 'IT'], ['Lecce', 'IT'], ['Catania', 'IT'], ['Parma', 'IT'], ['Trieste', 'IT']],
  pt: [['Coimbra', 'PT'], ['Faro', 'PT'], ['Recife', 'BR'], ['Salvador', 'BR'], ['Fortaleza', 'BR'], ['Brasília', 'BR'], ['Florianópolis', 'BR'], ['Goiânia', 'BR']],
  pl: [['Lublin', 'PL'], ['Szczecin', 'PL'], ['Bydgoszcz', 'PL'], ['Toruń', 'PL'], ['Rzeszów', 'PL'], ['Białystok', 'PL']],
};
if (process.env.EXTRA) for (const [k, cs] of Object.entries(EXTRA_CITIES)) LANGS[k].cities.push(...cs);
// accent-insensitive business vocabulary: every segment word of every language plus generic shop words
const SEGWORDS: [string, RegExp][] = [], SEGSTRICT: [string, RegExp][] = [], SEGLONG: RegExp[] = [];
{ const by: Record<string, Set<string>> = {}; for (const l of Object.values(LANGS)) for (const [s, w] of l.segs) (by[s] ||= new Set()).add(normName(w).replace(/ /g, ''));
  const extra: Record<string, string[]> = { bakery: ['bakes', 'bakehouse', 'bakeshop', 'boulangerie', 'baker', 'cookie', 'cookies', 'donut', 'doughnut', 'bagel', 'sourdough', 'cake', 'cakes', 'cupcake', 'cupcakery', 'cakery', 'cheesecake', 'creperie', 'crepes', 'waffle', 'churros', 'pastry', 'pastries', 'macarons', 'brownie', 'croissant', 'patisserie', 'leipomo', 'bageri', 'backerei', 'backstube', 'bakkerij', 'panaderia', 'pasteleria', 'padaria', 'confeitaria', 'pasticceria', 'forno', 'piekarnia', 'cukiernia', 'konditori', 'konditorei'], cafe: ['cafe', 'coffee', 'espresso', 'kahvila', 'kafe', 'koffie', 'cafeteria', 'caffe', 'kawiarnia', 'brunch', 'matcha'], 'coffee-roastery': ['roaster', 'roasters', 'roastery', 'roasting', 'paahtimo', 'rosteri', 'rosterei', 'branderij', 'torrefacteur', 'torrefazione', 'torrefacao', 'tostadores', 'palarnia'], icecream: ['icecream', 'creamery', 'gelato', 'gelateria', 'jaatelo', 'glassbar', 'eiscafe', 'eisdiele', 'ijs', 'helado', 'heladeria', 'sorvete', 'lody', 'glacier', 'glace', 'softserve'], chocolate: ['chocolate', 'chocolatier', 'chocolaterie', 'choco', 'cacao', 'cocoa', 'suklaa', 'choklad', 'schokolade', 'chocolade', 'cioccolato', 'czekolada', 'pralines', 'bonbons', 'confectionery', 'sweets', 'candy'], restaurant: ['restaurant', 'ristorante', 'restaurante', 'ravintola', 'restaurang', 'restauracja', 'trattoria', 'osteria', 'bistro', 'brasserie', 'pizzeria', 'pizza', 'kitchen', 'eatery', 'diner', 'grill', 'taqueria', 'ramen', 'sushi', 'burger', 'bbq', 'smokehouse', 'deli', 'pierogi', 'tapas', 'kebab'], 'street-food': ['foodtruck', 'streetfood', 'truck', 'katuruoka'], 'craft-brewery': ['brewery', 'brewing', 'brewco', 'brauerei', 'brouwerij', 'bryggeri', 'panimo', 'cerveceria', 'cervejaria', 'birrificio', 'browar', 'taproom', 'brewhouse', 'brewpub', 'alehouse', 'brewers', 'cidery', 'meadery', 'winery'], distillery: ['distillery', 'distilling', 'spirits', 'gindistillery', 'tislaamo', 'destilleri', 'brennerei', 'distillerie', 'destileria', 'distilleria', 'destylarnia'], tea: ['tea', 'teahouse', 'teashop', 'tearoom', 'tearooms', 'tearoom', 'chai', 'thee', 'tehandel', 'teeladen', 'tetería', 'herbaciarnia', 'kombucha'], florist: ['florist', 'floral', 'florals', 'flower', 'flowers', 'blooms', 'bouquet', 'kukka', 'kukkakauppa', 'blomster', 'blumen', 'bloemen', 'bloemist', 'fleuriste', 'fleurs', 'floreria', 'floristeria', 'fioraio', 'fiori', 'floricultura', 'kwiaciarnia', 'kwiaty'], ceramics: ['ceramic', 'ceramics', 'pottery', 'potter', 'clay', 'stoneware', 'keramiikka', 'keramik', 'keramiek', 'ceramique', 'poterie', 'ceramica', 'ceramika', 'topferei', 'ceramista'], candles: ['candle', 'candles', 'candleco', 'wax', 'kynttila', 'ljus', 'kerzen', 'kaarsen', 'bougies', 'bougie', 'velas', 'candele', 'swiece', 'wosk'], jewellery: ['jewelry', 'jewellery', 'jewels', 'jeweller', 'goldsmith', 'silversmith', 'korut', 'smycken', 'schmuck', 'sieraden', 'bijoux', 'joyeria', 'joyas', 'gioielli', 'joias', 'bizuteria', 'earrings'], skincare: ['skincare', 'soap', 'soaps', 'soapery', 'soapworks', 'soapco', 'soapshop', 'apothecary', 'botanicals', 'cosmetics', 'saippua', 'tval', 'seife', 'naturkosmetik', 'zeep', 'savon', 'savonnerie', 'jabon', 'jabones', 'sapone', 'saponi', 'sabonete', 'mydlo', 'kosmetyki', 'bodycare', 'balm'], fashion: ['boutique', 'clothing', 'apparel', 'vintage', 'butik', 'boetiek', 'vaatekauppa', 'klader', 'moda', 'atelier', 'knitwear', 'tailor'], homeware: ['homeware', 'interiors', 'decor', 'deco', 'conceptstore', 'giftshop', 'gifts', 'sisustus', 'inredning', 'wohnen', 'woonwinkel', 'decoracao', 'decoracion', 'arredamento', 'wnetrza'] };
  for (const [s, ws] of Object.entries(extra)) for (const w of ws) (by[s] ||= new Set()).add(normName(w));
  for (const [s, set] of Object.entries(by)) { SEGWORDS.push([s, new RegExp('(^|[^a-z])(' + [...set].filter(w => w.length >= 3).map(w => w.replace(/ /g, '')).join('|') + ')', 'i')]);
    SEGSTRICT.push([s, new RegExp('(^|[^a-z])(' + [...set].filter(w => w.length >= 3).map(w => w.replace(/ /g, '')).join('|') + ')(s|es)?([^a-z]|$)', 'i')]); }
  for (const set of Object.values(by)) SEGLONG.push(new RegExp('(' + [...set].filter(w => w.length >= 5).map(w => w.replace(/ /g, '')).join('|') + ')', 'i'));
  const ORDER = ['coffee-roastery', 'icecream', 'chocolate', 'craft-brewery', 'distillery', 'florist', 'ceramics', 'candles', 'jewellery', 'skincare', 'bakery', 'tea', 'cafe', 'street-food', 'restaurant', 'fashion', 'homeware'];
  SEGSTRICT.sort((p, q) => ORDER.indexOf(p[0]) - ORDER.indexOf(q[0])); }
const SHOPWORD = /(shop|store|studio|co$|company|market|bar$|house|haus|huset|laden|tienda|loja|negozio|sklep|kauppa|butik|official|oficial|ufficiale|familybusiness|family owned|since \d{4}|dal \d{4}|seit \d{4}|depuis \d{4}|desde \d{4}|od \d{4}|sedan \d{4}|vuodesta)/i;
const PLACE = /(📍|📌|address|adres|adresse|indirizzo|direccion|endereco|osoite|ul\.|via |rue |calle |rua |straße|strasse|str\.|gatan|katu|tie |open |aperto|abierto|geöffnet|avoinna|öppet|otwarte|order|bestel|bestell|commande|ordina|pedidos|zamów|tilaa|beställ|shipping|wysyłka|versand|livraison|envios|delivery|dm for|www\.|https?:|\.com|\.fi|\.se|\.de|\.nl|\.fr|\.es|\.it|\.pt|\.pl|linktr|link:)/i;
export const NOTBIZ = /(guide|explorer|explores|foodie|food ?blog|blogger|review|reviews|travel|creator|ugc|influencer|mukbang|asmr|eats$|eats |hungry|tasting|vlog|recipes|recipe|homecook|home cook|chef at home|mom|mama|dad|student|fan ?page|memes|news|magazine|tv$|radio|podcast|wholesale|grossist|supplier|fornitore|machines|equipment|franchise|software|agency|marketing|academy|school|course|kurs|corso)/i;
export const CHAIN = /(starbucks|mcdonald|dunkin|krispy|crumbl|tim ?hortons|costa ?coffee|pret|greggs|subway|kfc|burger ?king|wendy|chipotle|domino|pizza ?hut|nando|lush|bath ?& ?body|yankee ?candle|pandora|laduree|lindt|godiva|ben ?& ?jerry|haagen|baskin|cold ?stone|insomnia ?cookies|nothing ?bundt|fazer|espresso ?house|joe ?& ?the ?juice|ikea|zara|primark|sephora|tous|badiani|venchi|grom|amorino|paul ?bakery|five ?guys|shake ?shack|wingstop|panera|tesco|lidl|aldi|carrefour|biedronka|zabka|hesburger|k-?market|s-?market|rituals|kiehl|loccitane|l.occitane|swarovski|pandora|sostrene|tiger|flying ?tiger|hema|action|gail.?s|black ?sheep|blank ?street|caffe ?nero|le ?pain ?quotidien|eric ?kayser|boulangerie ?paul|sieci?|largest chain|najwieksza siec|locations|lokalizacji|filialen|stores across|sedi in tutta|tiendas en)/i;
const HANDLE_RE = /tiktok\.com\/@([\w.]+)(\/video\/\d+)?\/?(\?.*)?$/i;
// segment: strict word match in name/handle first, then in the bio, else the segment of the search that found it
export function segOf(text: string, fallback: string, bio = '') { for (const t of [normName(text), normName(bio)]) for (const [s, re] of SEGSTRICT) if (re.test(t)) return s; return fallback; }
// whole words in the name / split handle; inside a joined handle only words of 5+ letters at its start or after a separator
export function isBizName(name: string, handle: string) { const t = normName(name) + ' ' + normName(handle.replace(/[._]/g, ' ')); if (SEGSTRICT.some(([, re]) => re.test(t))) return true;
  const j = handle.toLowerCase().replace(/[^a-z0-9]/g, ''); return SEGLONG.some(re => re.test(j)); }
export function bizVerdict(name: string, handle: string, bio: string): string | null {
  const nh = name + ' ' + handle; if (CHAIN.test(normName(nh)) || CHAIN.test(normName(bio))) return 'chain';
  if (NOTBIZ.test(nh) || NOTBIZ.test(normName(handle.replace(/[._]/g, ' ')))) return 'not a business (name)';
  const nameBiz = isBizName(name, handle) || SHOPWORD.test(nh);
  const bioBiz = SEGSTRICT.some(([, re]) => re.test(normName(bio))) && PLACE.test(bio);
  if (nameBiz && (PLACE.test(bio) || SEGSTRICT.some(([, re]) => re.test(normName(bio))) || isBizName(name, handle))) return null;
  if (bioBiz && !NOTBIZ.test(bio)) return null;
  return 'not a business (no shop words)';
}
function parseProfile(text: string) { const m = String(text || '').match(/([\d.,]+[KMB]?) followers · ([\d.,]+[KMB]?) likes · ([\d.,]+[KMB]?) videos/); return m ? { followers: num(m[1]), likes: num(m[2]), videos: num(m[3]) } : null; }

// ---- state
const r1 = new Set(readJsonl(R1).map(r => String(r.handle || '').toLowerCase()).filter(Boolean));
const seen = new Set<string>([...r1]);
for (const r of readJsonl(CAND)) seen.add(r.handle);
const done = new Set<string>([...readJsonl(OUT + '/skipped-remote.jsonl').filter(r => r.why !== 'yt-dlp failed').map(r => r.handle), ...readJsonl(OUT + '/done.jsonl').map(r => r.handle).filter(Boolean), ...readJsonl(AV).map(r => String(r.handle || '').toLowerCase()), ...readJsonl(SKIP).map(r => r.handle)]);
const queue: any[] = readJsonl(CAND).filter(c => !done.has(c.handle)); if (process.env.REVERSE) queue.reverse(); // box takes the list from the end, arctic-ads4 from the start
const stats: any = { queries: 0, queries_failed: 0, candidates: queue.length, accounts_ok: 0, accounts_labelled: 0, videos: 0, labelled: 0, skipped: {} as Record<string, number>, ytdlp_fail: 0 };
const skip = (c: any, why: string, extra: any = {}) => { stats.skipped[why] = (stats.skipped[why] || 0) + 1; append(SKIP, [{ handle: c.handle, name: c.name, why, ...extra, at: now() }]); };

// ---- discovery
function buildQueries() {
  const qs: { q: string; seg: string; cc: string | null; lang: string }[] = [];
  for (const [lang, l] of Object.entries(LANGS)) {
    for (const [seg, w] of l.segs) { for (const [c, cc] of l.cities) qs.push({ q: w + ' ' + c, seg, cc, lang }); for (const g of l.generic) qs.push({ q: w + ' ' + g, seg, cc: null, lang }); }
  }
  // shuffle so every snapshot is spread across niches and countries
  for (let i = qs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [qs[i], qs[j]] = [qs[j], qs[i]]; }
  return qs;
}
const doneQ = new Set(readJsonl(OUT + '/queries.jsonl').map(r => r.q));
async function discover() {
  const qs = buildQueries().filter(x => !doneQ.has(x.q)); console.error('queries', qs.length);
  await pool(qs, SEARCH_N, async (x) => {
    if (Date.now() > STOP) return;
    const r: any = await search(x.q).catch(e => { stats.queries_failed++; return null; }); stats.queries++;
    let added = 0;
    for (const res of r?.results || []) {
      const m = String(res.url).match(HANDLE_RE); if (!m) continue; const handle = m[1].toLowerCase(); if (seen.has(handle)) continue;
      const sn = String(res.snippet || ''); let name = '', bio = '', profile = null, kind = '';
      if (!m[2]) { kind = 'profile'; const hm = sn.match(/^#\s*(.+?)\s*\(@[\w.]+\)/); name = hm ? hm[1] : String(res.title || '').replace(/\s*\(@.*$/, ''); profile = parseProfile(sn); bio = sn.replace(/^#.*?\n/, '').replace(/[\d.,]+[KMB]? following · .*?videos( · Verified)?/, ''); }
      else { kind = 'video'; const vm = sn.match(/Video by (.+?) \(@([\w.]+)\)/); if (!vm || vm[2].toLowerCase() !== handle) continue; name = vm[1]; if (!isBizName(name, handle)) continue; }
      if (CHAIN.test(normName(name + ' ' + handle))) continue;
      if (kind === 'profile' && bizVerdict(name, handle, bio)) continue;
      seen.add(handle); added++;
      const c = { handle, name, kind, bio: bio.slice(0, 400), profile, segment: segOf(name + ' ' + handle.replace(/[._]/g, ' '), x.seg, bio), query_segment: x.seg, country: x.cc, lang: x.lang, discovered_by: x.q, at: now() };
      append(CAND, [c]); queue.push(c); stats.candidates++;
    }
    append(OUT + '/queries.jsonl', [{ q: x.q, n: r?.results?.length ?? null, added, at: now() }]);
  });
}

// ---- per account: profile check + yt-dlp + labels
const dur = (s: number | null) => s == null ? null : Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
async function ytdlp(url: string, end = 200): Promise<any> {
  const p = Bun.spawn(['timeout', '150', ...(process.env.YTDLP ? [process.env.YTDLP] : ['uv', 'tool', 'run', '--with', 'curl_cffi', 'yt-dlp']), '--impersonate', 'chrome', '--flat-playlist', '-J', '--playlist-end', String(end), '--no-warnings', url], { stdout: 'pipe', stderr: 'pipe' });
  const [o, e] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); await p.exited;
  let j: any = null; try { j = JSON.parse(o); } catch {} if (!j) throw new Error('yt-dlp: ' + e.slice(-300)); return j;
}
export function labelRows(vids: any[], base: any) {
  const fetchedAt = now(); const old = vids.filter(x => !x.date || Date.now() - Date.parse(x.date) > 14 * 86400000);
  const sorted = old.map(x => x.views).sort((p, q) => p - q); const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
  return vids.map(x => {
    let label: string | null = null, basis: string | null = null; const age = x.date ? Math.round((Date.now() - Date.parse(x.date)) / 86400000) : null;
    if ((age == null || age > 14) && old.length >= 8 && median != null) { basis = 'median'; if (x.views >= Math.max(3 * median, 10000)) label = 'performer'; else if (x.views <= median / 3) label = 'non_performer'; }
    return { ...base, ...x, age_days: age, account_videos_read: vids.length, account_old_videos: old.length, account_median_views: median, label, label_basis: basis, fetched_at: fetchedAt };
  });
}
async function account(c: any) {
  let profile = c.profile, bio = c.bio || ''; c.name = String(c.name || '').replace(/\s*\|\s*TikTok$/, '').replace(/^@[\w.]+$/, '') || c.handle;
  if (!profile || c.kind === 'video') {
    const pc = await fetchProfile(c.handle);
    profile = parseProfile(pc); if (pc) { bio = pc.replace(/^#.*?\n+/, '').replace(/[\d.,]+[KMB]? following · .*?videos( · Verified)?/, '').trim(); const hm = pc.match(/^#\s*(.+?)\s*\(@/); if (hm && !c.name) c.name = hm[1]; }
    if (!profile) return skip(c, 'profile unreadable');
    const v = bizVerdict(c.name, c.handle, bio); if (v) return skip(c, v, { bio: bio.slice(0, 200) });
  }
  { c.segment = segOf(c.name + ' ' + c.handle.replace(/[._]/g, ' '), c.query_segment, bio);
  }
  { const v = bizVerdict(c.name, c.handle, bio); if (v) return skip(c, v, { bio: bio.slice(0, 200) }); }
  if ((profile.followers || 0) > 500000) return skip(c, 'over 500K followers', { profile });
  if ((profile.videos || 0) < 8) return skip(c, 'under 8 videos', { profile });
  let j: any; try { j = await ytdlp('https://www.tiktok.com/@' + c.handle); } catch (e) { stats.ytdlp_fail++; fails++;
    if ((c.tries = (c.tries || 0) + 1) < 3) { c.profile = profile; c.bio = bio; c.kind = 'profile'; queue.push(c); done.delete(c.handle); return; }
    return skip(c, 'yt-dlp failed', { error: String(e).slice(0, 200) }); }
  fails = 0;
  const vids = (j.entries || []).filter((e: any) => e && e.view_count != null).map((e: any) => ({
    url: 'https://www.tiktok.com/@' + c.handle + '/video/' + e.id, platform: 'tiktok', name: e.channel || c.name,
    date: e.timestamp ? new Date(e.timestamp * 1000).toISOString().slice(0, 10) : null, duration: dur(e.duration),
    views: e.view_count, likes: e.like_count ?? null, comments: e.comment_count ?? null, shares: e.repost_count ?? null, saves: e.save_count ?? null,
    counter_line: e.view_count + ' views · ' + (e.like_count ?? '?') + ' likes · ' + (e.comment_count ?? '?') + ' comments · ' + (e.repost_count ?? '?') + ' shares · ' + (e.save_count ?? '?') + ' saves',
    caption: String(e.description || e.title || '').replace(/\s+/g, ' ').trim().slice(0, 300) }));
  if (vids.length < 8) return skip(c, 'under 8 readable videos', { read: vids.length });
  const avgLikes = profile.videos ? Math.round((profile.likes || 0) / profile.videos) : null;
  const rows = labelRows(vids, { advertiser_key: 'tt:' + c.handle, advertiser: c.name, segment: c.segment, country: c.country, country_basis: c.country ? 'search city' : null, handle: c.handle });
  for (const r of rows) Object.assign(r, { profile, avg_likes_per_video: avgLikes, bio: bio.slice(0, 200), lang: c.lang, discovered_by: c.discovered_by, source: 'keenable-search + yt-dlp flat-playlist' });
  append(AV, rows);
  const lab = rows.filter(r => r.label); stats.accounts_ok++; stats.videos += rows.length; stats.labelled += lab.length; if (lab.length) stats.accounts_labelled++;
}
let fails = 0;
async function accounts(discoveryDone: () => boolean) {
  await Promise.all(Array.from({ length: ACC_N }, async () => {
    while (Date.now() < STOP) {
      if (fails > Number(process.env.FAILS_MAX || 15)) { const ps = Number(process.env.BLOCK_PAUSE || 60); console.error(now(), 'yt-dlp failing in a row, pausing ' + ps + 's'); fails = 0; await Bun.sleep(ps * 1000); }
      const c = queue.shift(); if (!c) { if (discoveryDone()) return; await Bun.sleep(1000); continue; }
      if (done.has(c.handle)) continue; done.add(c.handle);
      try { await account(c); } catch (e) { skip(c, 'error', { error: String(e).slice(0, 200) }); }
    }
  }));
}
if (import.meta.main) {
  let dd = false;
  const tick = setInterval(() => { saveLedger(L, 'hunt'); if (!process.env.NO_REPORT) try { report(); } catch (e) { console.error('report', e); } console.error(now(), JSON.stringify({ ...stats, queue: queue.length, calls: L.calls, usd: L.cost })); }, 60000);
  const disc = a.includes('--no-discover') ? Promise.resolve() : discover();
  disc.then(() => { dd = true; console.error('discovery done'); });
  await accounts(() => dd);
  clearInterval(tick); saveLedger(L, 'hunt'); if (!process.env.NO_REPORT) report(); console.error('END', JSON.stringify({ ...stats, calls: L.calls, usd: L.cost }));
}
