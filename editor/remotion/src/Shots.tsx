import React from 'react';
import { AbsoluteFill, Img, interpolate, useCurrentFrame } from 'remotion';
import { Video } from '@remotion/media';
import type { FilmProps, FilmShot } from './types';
import { clamp, contrast, easeInOut, easeOut, fitSize, inkPair, lum, mix, onColor, rgba, SAFE } from './util';
import { cardText, poster } from './layout';
import { Line, Stack, useFit } from './Type';

const url = (p: FilmProps, src?: string) => (src ? (src.startsWith('http') ? src : `${p.base}/${src}`) : '');

// A short settle after every cut: the picture lands instead of just appearing.
const CutSettle: React.FC<{ p: FilmProps; shot: FilmShot; children: React.ReactNode }> = ({ p, shot, children }) => {
  const frame = useCurrentFrame();
  if (shot.cont || shot.trans === 'push' || shot.trans === 'push-up') return <AbsoluteFill>{children}</AbsoluteFill>;
  const punch = shot.trans === 'punch';      // the hero lands on the drop with a hit
  const len = punch ? 10 : p.motion === 'snappy' ? 8 : 14;
  const amt = punch ? 1.13 : p.motion === 'snappy' ? 1.045 : 1.022;
  return (
    <AbsoluteFill style={{ scale: interpolate(frame, [0, len], [amt, 1], { ...clamp, easing: easeOut }) }}>{children}</AbsoluteFill>
  );
};

const VideoShot: React.FC<{ p: FilmProps; shot: FilmShot; ext: number }> = ({ p, shot, ext }) => {
  const need = (shot.dur + ext) / p.fps;
  const have = shot.srcDur ?? need;
  // never run past the end of a take: slow it (down to 0.5x) instead of freezing
  const rate = shot.rate ?? (have >= need ? 1 : Math.max(0.5, (have - 0.04) / need));
  return (
    <Video src={url(p, shot.src)} muted playbackRate={rate} trimBefore={shot.startAt ? Math.round(shot.startAt * p.fps) : undefined} objectFit="cover" style={{ width: '100%', height: '100%' }} />
  );
};

// Moving still: a slow, eased camera move on the real photo. Large photos go full-bleed; small ones are set on the brand colour so they are never upscaled into mush.
const StillShot: React.FC<{ p: FilmProps; shot: FilmShot; ext: number }> = ({ p, shot, ext }) => {
  const frame = useCurrentFrame();
  // linear in the middle so the photo is moving on the first and the last frame of the shot (an eased move reads as a held still at both cuts)
  const t = interpolate(frame + (shot.span?.off ?? 0), [0, (shot.span?.total ?? shot.dur) + ext], [0, 1], clamp);
  const w = shot.w ?? 1080, h = shot.h ?? 1920;
  const aspect = w / h;
  const cam = shot.camera || ['push', 'pan-right', 'pull', 'pan-left', 'tilt-up'][shot.index % 5];
  const coverScale = Math.max(1080 / w, 1920 / h);
  const small = coverScale > 1.9;       // would be upscaled more than about 2x
  const s0 = cam === 'pull' ? 1.2 : 1.04, s1 = cam === 'pull' ? 1.04 : cam === 'push' ? 1.2 : 1.13;
  if (small) {
    // with a line on the shot the photo card leaves the plate's band free: the line sits on the page itself, in real negative space
    const lined = !!shot.overlay && (!!shot.overlay.text || shot.overlay.kind === 'stars');
    const cardW = 1080 - 2 * 64, cardH = Math.min(cardW / aspect, lined ? 800 : 1180);
    const cardTop = !lined ? (1920 - cardH) / 2 - 90 : shot.overlay?.place === 'top' ? 1920 - SAFE.bottom - cardH + 40 : SAFE.top - 20;
    return (
      // light pages stay the flat page colour with a short soft shadow (critic, naritea: a tinted gradient and heavy shadows drift from the look)
      <AbsoluteFill style={{ background: lum(p.palette.bg) > 0.55 ? p.palette.bg : `radial-gradient(120% 80% at 50% 38%, ${mix(p.palette.bg, p.palette.accent, 0.1)} 0%, ${p.palette.bg} 70%)` }}>
        <div style={{ position: 'absolute', left: 64, top: cardTop, width: cardW, height: cardH, borderRadius: 28, overflow: 'hidden', boxShadow: lum(p.palette.bg) > 0.55 ? '0 16px 44px rgba(30,24,16,.12)' : '0 40px 90px rgba(0,0,0,.38)', scale: interpolate(t, [0, 1], [0.96, 1.02]), translate: `0px ${interpolate(t, [0, 1], [18, -18])}px` }}>
          <Img src={url(p, shot.src)} style={{ width: '100%', height: '100%', objectFit: 'cover', scale: interpolate(t, [0, 1], [s0, s1]) }} />
        </div>
      </AbsoluteFill>
    );
  }
  // full-bleed cover; wide photos pan across their width so the move shows more than a centre crop would
  const wide = aspect > 0.8;
  const px0 = cam === 'pan-left' ? 68 : cam === 'pan-right' ? 32 : 50, px1 = cam === 'pan-left' ? 32 : cam === 'pan-right' ? 68 : 50;
  const py0 = cam === 'tilt-up' ? 62 : cam === 'tilt-down' ? 38 : 50, py1 = cam === 'tilt-up' ? 38 : cam === 'tilt-down' ? 62 : 50;
  const panning = wide && (cam.startsWith('pan'));
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: p.palette.bg }}>
      <Img
        src={url(p, shot.src)}
        style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${interpolate(t, [0, 1], [px0, px1])}% ${interpolate(t, [0, 1], [py0, py1])}%`, scale: panning ? interpolate(t, [0, 1], [1.03, 1.08]) : interpolate(t, [0, 1], [s0, s1]) }}
      />
    </AbsoluteFill>
  );
};

// Website capture in a browser card that scrolls and settles from a slight 3D tilt.
const ScreenShot: React.FC<{ p: FilmProps; shot: FilmShot }> = ({ p, shot }) => {
  const frame = useCurrentFrame();
  const w = shot.w ?? 1440, h = shot.h ?? 900;
  const cardW = 980, imgH = (cardW * h) / w, viewH = Math.min(imgH, 1280);
  const scroll = Math.max(0, imgH - viewH);
  const t = interpolate(frame, [6, shot.dur], [0, 1], { ...clamp, easing: easeInOut });
  const enter = interpolate(frame, [0, 16], [0, 1], { ...clamp, easing: easeOut });
  const { dark } = inkPair(p.palette);
  const page = p.palette.bg, lightPage = lum(page) > 0.55;      // the capture sits on the film's own page colour: one look per ad
  return (
    <AbsoluteFill style={{ background: `radial-gradient(110% 70% at 50% 30%, ${mix(page, lightPage ? '#ffffff' : p.palette.accent, lightPage ? 0.28 : 0.2)} 0%, ${page} 72%)`, perspective: 2200 }}>
      <div style={{ position: 'absolute', left: (1080 - cardW) / 2, top: 300, width: cardW, borderRadius: 26, overflow: 'hidden', boxShadow: lightPage ? '0 50px 110px rgba(20,16,40,.28), 0 0 0 2px rgba(0,0,0,.85)' : '0 60px 140px rgba(0,0,0,.55), 0 0 0 1.5px rgba(255,255,255,.12)', transform: `rotateX(${interpolate(enter, [0, 1], [16, 3])}deg) rotateY(${interpolate(t, [0, 1], [-7, 4])}deg) translateY(${interpolate(enter, [0, 1], [140, 0])}px) scale(${interpolate(t, [0, 1], [0.97, 1.03])})`, transformOrigin: '50% 40%' }}>
        <div style={{ height: 58, background: mix(dark, '#ffffff', 0.1), display: 'flex', alignItems: 'center', padding: '0 22px', gap: 11 }}>
          {[0, 1, 2].map((i) => (<div key={i} style={{ width: 15, height: 15, borderRadius: 8, background: 'rgba(255,255,255,.22)' }} />))}
          <div style={{ marginLeft: 18, flex: 1, height: 32, borderRadius: 16, background: 'rgba(255,255,255,.08)', color: 'rgba(255,255,255,.7)', fontFamily: p.fonts.mono, fontSize: 19, display: 'flex', alignItems: 'center', padding: '0 18px' }}>{p.brand.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</div>
        </div>
        <div style={{ height: viewH, overflow: 'hidden', background: '#fff' }}>
          <Img src={url(p, shot.src)} style={{ width: cardW, height: imgH, display: 'block', translate: `0px ${-scroll * t}px` }} />
        </div>
      </div>
    </AbsoluteFill>
  );
};

// The brand's own logo, set as large as its pixels allow (at most 2.5x), never cropped. On a light page a white logo box is multiplied away.
export const LogoMark: React.FC<{ p: FilmProps; maxW: number; maxH: number; cap?: number; style?: React.CSSProperties }> = ({ p, maxW, maxH, cap = 2.5, style }) => {
  const w0 = p.brand.logoW, h0 = p.brand.logoH;
  const light = lum(p.palette.bg) > 0.55;
  // a see-through logo whose own colour is close to the page (white mark on cream, dark mark on black) gets a plate it can be read on
  const ll = p.brand.logoLum, see = (p.brand.logoOpaque ?? 1) < 0.92;
  const lost = see && ll != null && (Math.max(ll, lum(p.palette.bg)) + 0.05) / (Math.min(ll, lum(p.palette.bg)) + 0.05) < 1.9;
  const blend = light && !lost ? { mixBlendMode: 'multiply' as const } : {};
  const { dark, light: lite } = inkPair(p.palette);
  const img = !w0 || !h0
    ? <Img src={url(p, p.brand.logo)} style={{ maxWidth: maxW, maxHeight: maxH, objectFit: 'contain', ...blend, ...(lost ? {} : style) }} />
    : <Img src={url(p, p.brand.logo)} style={{ width: Math.round(w0 * Math.min((maxW - (lost ? 140 : 0)) / w0, maxH / h0, cap)), height: Math.round(h0 * Math.min((maxW - (lost ? 140 : 0)) / w0, maxH / h0, cap)), display: 'block', ...blend, ...(lost ? {} : style) }} />;
  return lost ? <div style={{ background: (ll ?? 1) > 0.5 ? dark : lite, padding: '56px 70px', borderRadius: 18, ...style }}>{img}</div> : img;
};

// Logo sting: the mark punches in on the cut and settles.
const LogoSting: React.FC<{ p: FilmProps; shot: FilmShot }> = ({ p, shot }) => {
  const frame = useCurrentFrame();
  const fill = shot.fill || p.palette.bg;
  // punch in on the cut, then a steady drift to the end of the shot (never a held frame)
  const s = frame < 7 ? interpolate(frame, [0, 7], [1.18, 1], { ...clamp, easing: easeOut }) : interpolate(frame, [7, Math.max(8, shot.dur + 14)], [1, 1.16], clamp);
  const gx = interpolate(frame, [0, shot.dur + 14], [18, 82], clamp);   // a soft light crosses the page behind the mark
  return (
    <AbsoluteFill style={{ background: `radial-gradient(90% 55% at ${gx.toFixed(2)}% 46%, ${mix(fill, '#ffffff', lum(fill) > 0.55 ? 0.42 : 0.14)} 0%, ${fill} 72%)`, alignItems: 'center', justifyContent: 'center' }}>
      <LogoMark p={p} maxW={860} maxH={640} cap={3.2} style={{ scale: String(s), marginTop: -100 }} />
    </AbsoluteFill>
  );
};

// Type card: pure typography on a brand colour. Quote cards carry the attribution, price cards stack name and price.
export const TypeShot: React.FC<{ p: FilmProps; shot: FilmShot }> = (props) => (props.shot.logo && props.p.brand.logo ? <LogoSting {...props} /> : <TypeCard {...props} />);
const TypeCard: React.FC<{ p: FilmProps; shot: FilmShot }> = ({ p, shot }) => {
  const frame = useCurrentFrame();
  const kind = shot.overlay?.kind;
  const c = cardText(p, kind, shot.text || shot.overlay?.text || '');
  const { tech, posterFace, family, pr } = c;
  const snap = p.typeMotion === 'snap' || tech;
  const fill = shot.fill || (tech && shot.index % 2 === 1 ? p.palette.accent : p.palette.bg);
  const ink = onColor(fill, p.palette);
  const accent = contrast(fill, p.palette.accent) >= 2.2 ? p.palette.accent : ink;
  const o = shot.overlay;
  const by = kind === 'quote' ? [o?.attribution, o?.source].filter(Boolean).join(' · ') : '';
  const lines = kind === 'quote' ? c.main.lines.map((l, i) => (i === 0 ? '“' : '') + l + (i === c.main.lines.length - 1 ? '”' : '')) : c.main.lines;
  const st = { family, weight: tech ? 400 : (p.fonts.displayWeight ?? (posterFace ? 400 : 600)), italic: !tech && !!p.fonts.displayItalic && !posterFace, track: posterFace ? (c.track ?? 0.004) : -0.02, lh: posterFace ? (c.track ? 1.1 : 0.98) : 1.07 };
  // the hook fills the measure: sized to the full safe width in the real font, and to the safe height when it is long
  const boxH = 1920 - SAFE.top - SAFE.bottom + 80;
  const width = 1080 - SAFE.left - SAFE.right + 40;
  const main = useFit(lines, st, { est: c.main.size, maxW: width, maxH: boxH - (by ? 130 : 0) - (c.second ? 280 : 0), cap: c.cap });
  const sec = useFit([c.second ?? ' '], st, { est: main.size, maxW: width, cap: Math.round(main.size * 1.3) });
  const step = Math.max(4, Math.min(p.beatFrame, (shot.dur * 0.5) / Math.max(1, lines.length)));
  const first = shot.from === 0 ? -6 : -2;                     // type is on the card from its first frame: never an empty card
  const after = first + lines.length * step;
  // nothing is frozen: the block drifts in slowly and a soft light crosses the card
  const drift = interpolate(frame, [0, shot.dur], [1, snap ? 1.028 : 1.04], clamp);
  const gx = interpolate(frame, [0, shot.dur], [22, 78], clamp);
  const lightFill = lum(fill) > 0.55;
  return (
    <AbsoluteFill style={{ background: fill }}>
      <AbsoluteFill style={{ background: `radial-gradient(85% 55% at ${gx.toFixed(2)}% 42%, ${lightFill ? mix(fill, '#ffffff', 0.5) : mix(fill, '#ffffff', 0.085)} 0%, ${rgba(fill, 0)} 72%)` }} />
      <div style={{ position: 'absolute', left: SAFE.left, right: SAFE.right - 40, top: SAFE.top, bottom: SAFE.bottom - 80, display: 'flex', flexDirection: 'column', justifyContent: 'center', scale: String(drift), transformOrigin: '0% 50%' }}>
        {main.probe}{sec.probe}
        <Stack lines={lines} size={main.size} st={st} snap={snap} at={first} step={step} color={kind === 'quote' ? accent : ink} lastColor={!pr && kind !== 'quote' ? accent : undefined} />
        {c.second ? (
          <div style={{ marginTop: main.size * 0.08 }}>
            <Stack lines={[c.second]} size={sec.size} st={st} snap={snap} at={after} step={step} color={accent} />
          </div>
        ) : null}
        {by ? (
          <div style={{ marginTop: 44, display: 'flex', alignItems: 'center', gap: 22, opacity: interpolate(frame, [first + step, first + step + (snap ? 3 : 10)], [0, 1], clamp) }}>
            <div style={{ width: 44, height: 4, background: accent, flex: 'none' }} />
            <div style={{ fontFamily: p.fonts.text, fontWeight: 500, fontSize: 42, letterSpacing: '0.02em', color: rgba(ink, 0.95) }}>{by}</div>
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};

export const ShotView: React.FC<{ p: FilmProps; shot: FilmShot; ext?: number }> = ({ p, shot, ext = 0 }) => {
  if (shot.kind === 'type') return <TypeShot p={p} shot={shot} />;
  return (
    <CutSettle p={p} shot={shot}>
      {shot.kind === 'video' ? <VideoShot p={p} shot={shot} ext={ext} /> : shot.kind === 'screen' ? <ScreenShot p={p} shot={shot} /> : <StillShot p={p} shot={shot} ext={ext} />}
    </CutSettle>
  );
};
export { url as assetUrl, rgba, fitSize, Line };
