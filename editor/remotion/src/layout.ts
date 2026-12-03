// Pure layout helpers shared by the Remotion components and editor/lib/core.ts (so the cut list knows when each line lands).
export interface Poster { lines: string[]; size: number }
// average glyph advance in em for caps set in the poster faces, measured generously so a nowrap line never overflows
export const CAP_W: Record<string, number> = { Anton: 0.46, 'Barlow Condensed': 0.47, 'Archivo Black': 0.74, Archivo: 0.64, 'Space Grotesk': 0.66, 'Inter Tight': 0.6, Fraunces: 0.66, 'Instrument Serif': 0.52, 'JetBrains Mono': 0.62,
  Inter: 0.68, 'DM Sans': 0.66, 'Cormorant Garamond': 0.62, Montserrat: 0.74, Poppins: 0.74, 'Nunito Sans': 0.66, Assistant: 0.6, Oswald: 0.52, Jost: 0.64, 'Open Sans': 0.68, 'Source Sans 3': 0.6, Raleway: 0.68, 'Josefin Sans': 0.62, Karla: 0.62, Lato: 0.64, Nunito: 0.68, 'Libre Baskerville': 0.74, 'Alegreya Sans': 0.6, Ubuntu: 0.68, 'Bebas Neue': 0.43, 'Playfair Display': 0.68, 'EB Garamond': 0.62, Outfit: 0.66, 'Work Sans': 0.68, Rubik: 0.68, 'DM Serif Display': 0.64, 'League Gothic': 0.37,
  Syncopate: 0.92, 'Bodoni Moda': 0.68, Geist: 0.66, Murecho: 0.7, 'Gasoek One': 0.86, Vidaloka: 0.66, 'Funnel Display': 0.66, 'Instrument Sans': 0.66, 'Source Serif 4': 0.64, Newsreader: 0.62, Gelasio: 0.66, Roboto: 0.66, Arimo: 0.68, Antonio: 0.47, Grandstander: 0.7, 'DM Mono': 0.62, 'Mr De Haviland': 0.36, 'Stack Sans Headline': 0.68, 'Stack Sans Text': 0.66 };

export function breakBalanced(text: string, n: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (n <= 1 || words.length <= 1) return [words.join(' ')];
  n = Math.min(n, words.length);
  // minimise the longest line over all ways to cut the words into n runs (texts are short, so brute force)
  let best: string[] = [], bestLen = Infinity;
  const rec = (start: number, left: number, acc: string[]) => {
    if (left === 1) { const l = [...acc, words.slice(start).join(' ')]; const m = Math.max(...l.map((x) => x.length)); if (m < bestLen) { bestLen = m; best = l; } return; }
    for (let e = start + 1; e <= words.length - (left - 1); e++) rec(e, left - 1, [...acc, words.slice(start, e).join(' ')]);
  };
  rec(0, n, []);
  return best;
}
// Largest stacked setting of a short line of copy: tries 1..maxLines lines and keeps the one that sets biggest, preferring fewer lines when close.
export function poster(text: string, o: { width: number; family: string; cap: number; maxLines?: number; min?: number; track?: number; maxH?: number; lh?: number; low?: boolean }): Poster {
  const cw = (CAP_W[o.family] ?? 0.6) + (o.track ?? 0); let best: Poster = { lines: [text], size: 0 };
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  for (let n = 1; n <= Math.min(o.maxLines ?? 4, words); n++) {
    const lines = breakBalanced(text, n); const longest = Math.max(...lines.map((l) => l.length));
    const size = Math.min(o.cap, Math.floor(o.width / (Math.max(longest, 3) * cw)), o.maxH ? Math.floor(o.maxH / (n * (o.lh ?? 1))) : Infinity);
    // low (plates over a picture): every line past the second has to earn more size, so the block stays wide and low instead of tall
    if (size > best.size * (o.low && n > 2 ? 1.18 + 0.08 * (n - 2) : 1.18)) best = { lines, size };
  }
  if (o.min && best.size < o.min) best.size = Math.max(best.size, Math.min(o.min, Math.floor(o.width / (Math.max(...best.lines.map((l) => l.length)) * cw))));
  return best;
}
// Mixed-case copy sets narrower than the caps widths above; the real size is then measured in the browser (Type.tsx useFit).
export const LOWER = 0.76;
export function fitLines(text: string, o: { width: number; family: string; cap: number; maxLines?: number; track?: number; maxH?: number; lh?: number; low?: boolean }): Poster {
  return poster(text, { ...o, width: text === text.toUpperCase() ? o.width : o.width / LOWER });
}
export const CARD_W = 1080 - 72 - 150 + 40;
// What a type card sets: shared by the TypeCard component and the cut list (one type hit per line as it lands).
export function cardText(p: { template: string; fonts: { display: string; condensed: string; displayUpper?: boolean; capsByLook?: boolean; displayTrack?: number } }, kind: string | undefined, raw0: string) {
  const tech = p.template === 'tech-launch';
  const raw = (raw0 || '').trim().replace(/^["“”'«»]+|["“”'«»]+$/g, '').replace(/\s*\.*(?:\.{3}|…)[.…]*/g, '…');
  const sentenceQuote = kind === 'quote' && !!p.fonts.capsByLook;     // caps asked for by the look are for headlines; a quote stays readable
  const posterFace = tech || (!!p.fonts.displayUpper && !sentenceQuote);
  const family = tech ? p.fonts.condensed : p.fonts.display;
  const track = tech || sentenceQuote ? undefined : p.fonts.displayTrack;
  const up = (s: string) => (posterFace ? s.toUpperCase() : s);
  const pr = kind === 'price' ? splitPrice(raw) : null;
  const cap = tech ? 320 : posterFace ? (track ? 170 : 290) : 210;
  const main = fitLines(up(pr ? pr.name || pr.price : raw), { width: CARD_W, family, cap, maxLines: kind === 'quote' && !tech ? 6 : 4, track });
  return { raw, tech, posterFace, family, track, pr, cap, main, second: pr && pr.name ? up(pr.price) : null };
}
// "Product name 13.50 EUR" -> name + price. The price is the whole amount with its currency mark: thousands written with a space
// ("alk. 1 450 €") stay one number, and a leading "from" word (alk., from, fr., ab, à partir de) stays with the price.
export function splitPrice(raw: string): { name: string; price: string } {
  const NUM = String.raw`\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{3})*(?:[.,]\d{1,2})?`;
  const FROM = String.raw`(?:(?:alk\.?|alkaen|from|fr\.?|från|ab|starting at|à partir de)\s+)?`;
  const re = new RegExp(String.raw`^(.*?)[\s·|,:–-]*(` + FROM + String.raw`(?:(?:€|EUR|\$|£)\s?(?:` + NUM + String.raw`)|(?:` + NUM + String.raw`)\s?(?:€|EUR|eur|e|\$|£|kr|SEK)))\s*$`, 'i');
  const m = raw.trim().match(re);
  return m ? { name: m[1].trim(), price: m[2].trim() } : { name: '', price: raw.trim() };
}
