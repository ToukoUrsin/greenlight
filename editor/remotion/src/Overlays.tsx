import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import type { FilmProps, FilmShot } from './types';
import { clamp, contrast, easeInOut, easeOut, fitSize, lum, mix, onColor, rgba, rise, SAFE } from './util';
import { LogoMark } from './Shots';
import { Line, Stack, useFit, type StackStyle } from './Type';
import { fitLines, poster, splitPrice, type Poster } from './layout';

const W = 1080 - SAFE.left - SAFE.right;
const PAD_X = 40, PAD_Y = 30, OUT = 16;
const TW = W + OUT - 2 * PAD_X;          // widest line of type inside a plate
const isSnap = (p: FilmProps) => p.typeMotion === 'snap' || p.template === 'tech-launch';
const dsc = (p: FilmProps) => p.fonts.displayScale ?? 1;
const isPoster = (p: FilmProps) => p.template === 'tech-launch' || !!p.fonts.displayUpper;
const face = (p: FilmProps) => (p.template === 'tech-launch' ? p.fonts.condensed : p.fonts.display);
const dweight = (p: FilmProps) => (p.template === 'tech-launch' ? 400 : (p.fonts.displayWeight ?? (isPoster(p) ? 400 : 600)));
// appear: snap = a 3-frame cut-in that then holds still; soft = rise and fade
const appear = (p: FilmProps, frame: number, at: number, dist = 22) => (isSnap(p) ? { opacity: interpolate(frame, [at, at + 3], [0, 1], clamp), translate: `0px ${interpolate(frame, [at, at + 5], [dist * 0.6, 0], { ...clamp, easing: easeOut })}px` } : rise(frame, at, 12, dist));
// Type over a picture never sits on a scrim (director 13:05): it sits on a small solid plate in the film's own page colour, sized to the
// text block, in the calmer band of the picture (top or bottom, decided in prepare or by the board's overlay.place).
const plateInk = (p: FilmProps) => { const fill = p.palette.bg; const ink = onColor(fill, p.palette); return { fill, ink, accent: contrast(fill, p.palette.accent) >= 2.2 ? p.palette.accent : ink }; };

export const Stars: React.FC<{ rating: number; size: number; color: string; dim: string; frame: number; at: number }> = ({ rating, size, color, dim, frame, at }) => (
  <div style={{ display: 'flex', gap: size * 0.14 }}>
    {[0, 1, 2, 3, 4].map((i) => {
      const fill = Math.max(0, Math.min(1, rating - i));
      const a = at + i * 2.5;
      return (
        <div key={i} style={{ width: size, height: size, position: 'relative', opacity: interpolate(frame, [a, a + 4], [0, 1], clamp), scale: interpolate(frame, [a, a + 9], [0.5, 1], { ...clamp, easing: easeOut }) }}>
          <svg viewBox="0 0 24 24" width={size} height={size} style={{ position: 'absolute' }}><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" fill={dim} /></svg>
          <svg viewBox="0 0 24 24" width={size} height={size} style={{ position: 'absolute', clipPath: `inset(0 ${(1 - fill) * 100}% 0 0)` }}><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" fill={color} /></svg>
        </div>
      );
    })}
  </div>
);


const Plate: React.FC<{ p: FilmProps; shot: FilmShot; children: React.ReactNode }> = ({ p, shot, children }) => {
  const frame = useCurrentFrame();
  const top = shot.overlay?.place === 'top';
  const k = shot.from === 0 ? 1 : interpolate(frame, [0, isSnap(p) ? 5 : 9], [0, 1], { ...clamp, easing: easeOut });
  return (
    <div style={{ position: 'absolute', left: SAFE.left - OUT, ...(top ? { top: SAFE.top + 10 } : { bottom: SAFE.bottom }), width: 'fit-content', maxWidth: W + OUT, boxSizing: 'border-box', background: plateInk(p).fill, padding: `${PAD_Y}px ${PAD_X}px ${PAD_Y + 6}px`, borderRadius: 6, clipPath: `inset(0 ${((1 - k) * 100).toFixed(2)}% 0 0)` }}>
      {children}
    </div>
  );
};

// Display copy for a plate: explicit lines (so the plate hugs them), caps for poster faces and looks that ask for capitals.
const dstyle = (p: FilmProps, quote = false): { st: StackStyle; upper: boolean; track?: number } => {
  const tech = p.template === 'tech-launch';
  const upper = isPoster(p) && !(quote && !!p.fonts.capsByLook);     // caps asked for by the look are for headlines; a quote stays in sentence case
  const track = upper && !tech && !(quote && p.fonts.capsByLook) ? p.fonts.displayTrack : undefined;
  return { upper, track, st: { family: face(p), weight: dweight(p), italic: !tech && !!p.fonts.displayItalic, track: upper ? (track ?? 0.004) : -0.018, lh: upper ? (track ? 1.12 : 0.98) : 1.07 } };
};
const plateLines = (p: FilmProps, text: string, o: { cap: number; maxLines: number; maxH: number; quote?: boolean }): Poster & { st: StackStyle; cap: number; maxH: number } => {
  const { st, upper, track } = dstyle(p, o.quote);
  const po = fitLines(upper ? text.toUpperCase() : text, { width: TW, family: st.family, cap: o.cap, maxLines: o.maxLines, track, maxH: o.maxH, lh: st.lh, low: true });
  const lines = o.quote ? po.lines.map((l, i) => (i === 0 ? '“' : '') + l + (i === po.lines.length - 1 ? '”' : '')) : po.lines;
  return { lines, size: po.size, st, cap: o.cap, maxH: o.maxH };
};
const lineStep = (p: FilmProps, shot: FilmShot, n: number) => (isSnap(p) ? Math.max(3, Math.min(p.beatFrame / 2, 8)) : Math.max(5, Math.min(p.beatFrame, (shot.dur * 0.45) / Math.max(1, n))));
const PlateText: React.FC<{ p: FilmProps; L: Poster & { st: StackStyle; cap: number; maxH: number }; at: number; step: number; color: string }> = ({ p, L, at, step, color }) => {
  const { size, probe } = useFit(L.lines, L.st, { est: L.size, maxW: TW, maxH: L.maxH, cap: L.cap });
  return (<>{probe}<Stack lines={L.lines} size={size} st={L.st} snap={isSnap(p)} at={at} step={step} color={color} /></>);
};
const clean = (s?: string) => (s || '').replace(/^["“”'«»]+|["“”'«»]+$/g, '').trim().replace(/\s*\.*(?:\.{3}|…)[.…]*/g, '…');

// The hook: a real customer quote in large type, with a small, legible attribution.
const Quote: React.FC<{ p: FilmProps; shot: FilmShot }> = ({ p, shot }) => {
  const frame = useCurrentFrame();
  const o = shot.overlay!;
  const { ink, accent } = plateInk(p);
  const L = plateLines(p, clean(o.text), { cap: 132, maxLines: 5, maxH: 520, quote: true });
  const step = lineStep(p, shot, L.lines.length), at = shot.from === 0 ? -5 : 3;
  const done = Math.max(0, at + L.lines.length * step);
  const by = [o.attribution, o.source].filter(Boolean).join(' · ');
  return (
    <Plate p={p} shot={shot}>
      <PlateText p={p} L={L} at={at} step={step} color={ink} />
      {by || o.rating ? (
        <div style={{ marginTop: 24, display: 'flex', alignItems: 'center', gap: 20, ...appear(p, frame, done, 14) }}>
          {o.rating ? <Stars rating={o.rating} size={34} color={accent} dim={rgba(ink, 0.25)} frame={frame} at={done} /> : <div style={{ width: 44, height: 4, background: accent, flex: 'none' }} />}
          <div style={{ fontFamily: p.fonts.text, fontWeight: 500, fontSize: fitSize(by, [[26, 42], [34, 39]], 36), lineHeight: 1.15, letterSpacing: '0.02em', color: rgba(ink, 0.95) }}>{by}</div>
        </div>
      ) : null}
    </Plate>
  );
};

const Title: React.FC<{ p: FilmProps; shot: FilmShot }> = ({ p, shot }) => {
  const frame = useCurrentFrame();
  const { ink, accent } = plateInk(p);
  const L = plateLines(p, (shot.overlay!.text || '').trim(), { cap: p.template === 'tech-launch' ? 180 : 150, maxLines: 3, maxH: 420 });
  const at = shot.from === 0 ? -5 : 3;
  return (
    <Plate p={p} shot={shot}>
      <div style={{ width: interpolate(frame, [1, isSnap(p) ? 6 : 16], [shot.from === 0 ? 96 : 0, 96], { ...clamp, easing: easeOut }), height: 6, background: accent, marginBottom: 22 }} />
      <PlateText p={p} L={L} at={at} step={lineStep(p, shot, L.lines.length)} color={ink} />
    </Plate>
  );
};

const Price: React.FC<{ p: FilmProps; shot: FilmShot }> = ({ p, shot }) => {
  const frame = useCurrentFrame();
  const { name, price } = splitPrice(shot.overlay!.text || '');
  const { ink, accent } = plateInk(p);
  const pill = onColor(accent, p.palette);
  const L = plateLines(p, name || ' ', { cap: 112, maxLines: 2, maxH: 260 });
  const step = lineStep(p, shot, L.lines.length);
  const done = name ? 3 + L.lines.length * step : 2;
  return (
    <Plate p={p} shot={shot}>
      {name ? <div style={{ marginBottom: 24 }}><PlateText p={p} L={L} at={3} step={step} color={ink} /></div> : null}
      <div style={{ display: 'inline-flex', alignItems: 'baseline', padding: '14px 34px 16px', borderRadius: 999, background: accent, color: pill, fontFamily: p.fonts.text, fontWeight: 700, fontSize: 58, letterSpacing: '-0.01em', whiteSpace: 'nowrap', scale: interpolate(frame, [done, done + (isSnap(p) ? 5 : 12)], [0.8, 1], { ...clamp, easing: easeOut }), opacity: interpolate(frame, [done, done + 3], [0, 1], clamp), transformOrigin: '0% 50%' }}>{price}</div>
    </Plate>
  );
};

const StarsCard: React.FC<{ p: FilmProps; shot: FilmShot }> = ({ p, shot }) => {
  const frame = useCurrentFrame();
  const o = shot.overlay!;
  const rating = o.rating ?? p.brand.rating;
  if (!rating) return o.text ? <Title p={p} shot={shot} /> : null;     // stars only when the dossier has a rating
  const { ink, accent } = plateInk(p);
  const count = o.reviewCount ?? p.brand.reviewCount;
  const src = o.source || p.brand.reviewSource;
  const comma = /^(fi|sv|de|fr|et|nb|da|nl|es|it)/.test(p.locale ?? '') && !/\d\.\d/.test(o.text ?? '');   // one way of writing the number per card
  // when the director's line already says the count or the source, do not print them twice
  const said = !!o.text && ((count != null && o.text.replace(/[\s,.]/g, '').includes(String(count))) || (!!src && o.text.toLowerCase().includes(String(src).toLowerCase().split(/[ .]/)[0])));
  const sub = said ? '' : [count ? `${count} reviews` : null, src].filter(Boolean).join(' · ');
  return (
    <Plate p={p} shot={shot}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 30 }}>
        <div style={{ fontFamily: face(p), fontWeight: dweight(p), fontSize: 168, lineHeight: 0.9, letterSpacing: isPoster(p) ? '0' : '-0.03em', color: ink, ...appear(p, frame, 2, 40) }}>{comma ? rating.toFixed(1).replace('.', ',') : rating.toFixed(1)}</div>
        <div>
          <Stars rating={rating} size={60} color={accent} dim={rgba(ink, 0.25)} frame={frame} at={6} />
          {sub ? <div style={{ marginTop: 14, fontFamily: p.fonts.text, fontWeight: 500, fontSize: 34, letterSpacing: '0.02em', color: rgba(ink, 0.9), ...appear(p, frame, 18, 12) }}>{sub}</div> : null}
        </div>
      </div>
      {o.text ? <div style={{ marginTop: 26, maxWidth: TW, fontFamily: p.fonts.text, fontWeight: 500, fontSize: 44, lineHeight: 1.15, color: ink, ...appear(p, frame, 14) }}>{o.text}</div> : null}
    </Plate>
  );
};

export const Overlay: React.FC<{ p: FilmProps; shot: FilmShot }> = ({ p, shot }) => {
  const k = shot.overlay?.kind;
  if (!k || k === 'none' || shot.kind === 'type') return null;
  if (k === 'quote') return shot.overlay?.text ? <Quote p={p} shot={shot} /> : null;
  if (k === 'price') return <Price p={p} shot={shot} />;
  if (k === 'stars') return <StarsCard p={p} shot={shot} />;
  if (k === 'title' || k === 'cta') return shot.overlay?.text ? <Title p={p} shot={shot} /> : null;
  return null;
};

// End card: logo or name, headline, call to action, URL. Elements land one per beat; soft looks wipe the panel up over the last shot.
export const EndCard: React.FC<{ p: FilmProps }> = ({ p }) => {
  const frame = useCurrentFrame();
  const { end } = p;
  const snap = isSnap(p);
  const fill = p.palette.bg;
  const ink = onColor(fill, p.palette);
  const accent = contrast(fill, p.palette.accent) >= 2.2 ? p.palette.accent : ink;
  const ctaInk = onColor(accent, p.palette);
  const wipe = snap ? 0 : interpolate(frame, [0, 13], [100, 0], { ...clamp, easing: easeOut });
  // nothing on the end card is frozen: the block drifts in slowly and a soft light crosses the page
  const drift = interpolate(frame, [0, Math.max(30, end.dur)], [1, 1.035], clamp);
  const gx = interpolate(frame, [0, Math.max(30, end.dur)], [34, 66], clamp);
  const lightPg = lum(fill) > 0.55;
  const url = end.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const b = Math.max(8, Math.min(p.beatFrame, end.dur / 5));
  const hasLogo = !!p.brand.logo;
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  // a wide logo is a wordmark and already says the name; a squarish mark alone does not (critic, jadelino), so the name stays under it
  const sameAsLogo = hasLogo && norm(end.headline) === norm(p.brand.name) && (p.brand.logoW ?? 3) / (p.brand.logoH ?? 1) >= 1.8;
  // with a logo the headline is a quiet line under it; without one it is the display line
  const po = !hasLogo && isPoster(p) ? poster(end.headline.toUpperCase(), { width: 1080 - 2 * SAFE.left, family: face(p), cap: 190, maxLines: 3, track: p.fonts.displayTrack }) : null;
  return (
    <AbsoluteFill style={{ clipPath: `inset(${wipe}% 0 0 0)` }}>
      <AbsoluteFill style={{ background: `radial-gradient(95% 60% at ${gx.toFixed(2)}% 36%, ${lightPg ? mix(fill, '#ffffff', 0.45) : mix(fill, p.palette.accent, 0.09)} 0%, ${fill} 74%)` }} />
      <div style={{ position: 'absolute', left: SAFE.left, right: SAFE.left, top: SAFE.top + 60, bottom: SAFE.bottom - 60, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', scale: String(drift) }}>
        {hasLogo ? (
          <LogoMark p={p} maxW={720} maxH={460} style={{ marginBottom: 64, ...appear(p, frame, -8, 20) }} />
        ) : (
          <div style={{ fontFamily: p.fonts.text, fontWeight: 600, fontSize: 40, letterSpacing: '0.22em', textTransform: 'uppercase', color: rgba(ink, 0.82), marginBottom: 56, ...appear(p, frame, -8, 20) }}>{p.brand.name}</div>
        )}
        {sameAsLogo ? null : hasLogo ? (
          <div style={{ fontFamily: p.fonts.text, fontWeight: 500, fontSize: fitSize(end.headline, [[30, 46], [44, 40]], 34), lineHeight: 1.2, letterSpacing: '0.01em', color: rgba(ink, 0.92), maxWidth: 820, textWrap: 'balance' as never, ...appear(p, frame, b * 0.5, 14) }}>{end.headline}</div>
        ) : po ? (
          <div style={{ fontFamily: face(p), fontWeight: dweight(p), fontSize: po.size, lineHeight: p.fonts.displayTrack ? 1.12 : 0.98, letterSpacing: `${p.fonts.displayTrack ?? 0.004}em`, color: ink, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            {po.lines.map((l, i) => (<Line key={i} at={2 + i * Math.min(b / 2, 6)} snap={snap}>{l}</Line>))}
          </div>
        ) : (
          <div style={{ fontFamily: p.fonts.display, fontStyle: p.fonts.displayItalic ? 'italic' : 'normal', fontWeight: p.fonts.displayWeight ?? 600, fontSize: Math.round(fitSize(end.headline, [[14, 150], [24, 128], [40, 104], [60, 84]], 68) * dsc(p)), lineHeight: 1.04, letterSpacing: '-0.022em', color: ink, textWrap: 'balance' as never }}>
            {end.headline.split(/\s+/).map((w, i) => (<span key={i} style={{ display: 'inline-block', marginRight: '0.22em', ...rise(frame, 9 + i * 2.2, 12, 34) }}>{w}</span>))}
          </div>
        )}
        <div style={{ width: interpolate(frame, [b, b + (snap ? 6 : 20)], [0, 120], { ...clamp, easing: snap ? easeOut : easeInOut }), height: 5, background: accent, margin: '54px 0 50px' }} />
        <div style={p.template === 'tech-launch' ? { fontFamily: p.fonts.mono, fontSize: 42, letterSpacing: '0.01em', color: rgba(ink, 0.9), marginBottom: 46, ...appear(p, frame, b, 12) } : { fontFamily: p.fonts.text, fontWeight: 500, fontSize: 46, letterSpacing: '0.03em', color: ink, marginBottom: 46, ...appear(p, frame, b, 12) }}>{url}</div>
        {end.cta ? <div style={{ padding: '28px 62px 31px', borderRadius: 999, background: accent, color: ctaInk, fontFamily: p.fonts.text, fontWeight: 700, fontSize: fitSize(end.cta, [[18, 60], [28, 50]], 40), letterSpacing: '-0.005em', opacity: interpolate(frame, [b * 2, b * 2 + 3], [0, 1], clamp), scale: interpolate(frame, [b * 2, b * 2 + (snap ? 6 : 14)], [snap ? 0.92 : 0.86, 1], { ...clamp, easing: easeOut }) }}>{end.cta}</div> : null}
      </div>
    </AbsoluteFill>
  );
};
