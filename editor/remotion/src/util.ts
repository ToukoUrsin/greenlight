import { Easing, interpolate } from 'remotion';

export const SAFE = { top: 230, bottom: 430, left: 72, right: 150 };   // 1080x1920: room for Reels / TikTok / Shorts chrome
export const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
export const easeOut = Easing.bezier(0.16, 1, 0.3, 1);
export const easeInOut = Easing.bezier(0.45, 0, 0.55, 1);

export const hexToRgb = (hex: string): [number, number, number] => {
  let h = (hex || '#000').replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [0, 0, 0];
};
export const lum = (hex: string) => { const [r, g, b] = hexToRgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
export const rgba = (hex: string, a: number) => { const [r, g, b] = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; };
export const mix = (a: string, b: string, t: number) => { const A = hexToRgb(a), B = hexToRgb(b); const c = A.map((v, i) => Math.round(v + (B[i] - v) * t)); return `rgb(${c[0]},${c[1]},${c[2]})`; };
// the darker and lighter of bg/fg: on footage, type is always light on a dark scrim
export const inkPair = (p: { bg: string; fg: string }) => (lum(p.bg) < lum(p.fg) ? { dark: p.bg, light: p.fg } : { dark: p.fg, light: p.bg });
// readable text colour on a flat fill
export const onColor = (fill: string, p: { bg: string; fg: string }) => { const { dark, light } = inkPair(p); return contrast(fill, light) >= contrast(fill, dark) ? light : dark; };

export const rise = (frame: number, at: number, len = 10, dist = 26) => ({
  opacity: interpolate(frame, [at, at + len * 0.7], [0, 1], clamp),
  translate: `0px ${interpolate(frame, [at, at + len], [dist, 0], { ...clamp, easing: easeOut })}px`,
});
export const fitSize = (text: string, steps: [number, number][], fallback: number) => { const n = text.length; for (const [max, size] of steps) if (n <= max) return size; return fallback; };
