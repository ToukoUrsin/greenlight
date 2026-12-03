import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { Plate } from './Plate';
import { Underline } from './DrawLine';
import { EndCard } from './EndCard';

// FilmWide example: ONE film written once, laid out twice. Register the same component twice in Root.tsx:
//   <Composition id="Film"     component={KitExample} width={1080} height={1920} fps={30} durationInFrames={180} />
//   <Composition id="FilmWide" component={KitExample} width={1920} height={1080} fps={30} durationInFrames={180} />
// Timing (at, out, cuts) is shared: the two films cut on the same beats. Only the layout table L differs.
// 9:16: picture fills the frame, type stacks in the lower half. 16:9: picture moves to the right 58 %,
// type gets its own column on the left (never a crop of the vertical, never pillarbox).
// Safe areas: 9:16 x 72..1008, y 220..1700; 16:9 x 96..1824, y 60..1020.

const ease = Easing.bezier(0.16, 1, 0.3, 1);

const layout = (w: number, h: number) => {
  const wide = w > h;
  return wide
    ? { wide, photo: { left: w * 0.42, top: 0, width: w * 0.58, height: h }, x: 96, y: 290, head: 190, line: 58, lineW: 620, logo: 440 }
    : { wide, photo: { left: 0, top: 0, width: w, height: h }, x: 72, y: 1040, head: 230, line: 54, lineW: 700, logo: 560 };
};

export type KitExampleProps = {
  photo?: string; logo?: string; logoW?: number; logoH?: number;
  head?: string; line1?: string; line2?: string; offer?: string; where?: string;
  bg?: string; fg?: string; accent?: string; ink?: string; font?: string;
};

export const KitExample: React.FC<KitExampleProps> = ({
  photo = 'photo-08.jpg', logo = 'logo.png', logoW = 354, logoH = 300,
  head = 'Sharp', line1 = 'rhubarb curd rippled through', line2 = '72% Ecuadorian dark chocolate.',
  offer = 'Rhubarb Curd Dark Chocolate Bar', where = 'ryechocolates.co.uk',
  bg = '#e6dfd6', fg = '#1b1715', accent = '#e46f57', ink = '#ffffff', font = 'Montserrat',
}) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const L = layout(width, height);
  // the picture is alive: it pushes in and travels (in wide it also slides in from the right on the first beat)
  const push = interpolate(frame, [0, 110], [1.14, 1.0], { extrapolateRight: 'clamp', easing: Easing.bezier(0.33, 0, 0.2, 1) });
  const slide = L.wide ? interpolate(frame, [0, 18], [L.photo.width * 0.25, 0], { extrapolateRight: 'clamp', easing: ease }) : 0;
  return (
    <AbsoluteFill style={{ background: bg, fontFamily: font }}>
      <Sequence durationInFrames={110}>
        <div style={{ position: 'absolute', ...L.photo, overflow: 'hidden', transform: `translateX(${slide}px)` }}>
          <Img src={staticFile(photo)} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${push}) translateY(${(push - 1) * -8}%)` }} />
        </div>
        <Plate at={16} out={92} from="left" color={accent} slant={6} /* in a brand where the photo is the same colour, use fg here */ style={{ left: L.x, top: L.y, padding: `${L.head * 0.12}px ${L.head * 0.3}px ${L.head * 0.18}px` }}>
          <div style={{ fontSize: L.head, fontWeight: 700, color: ink, letterSpacing: '-0.035em', lineHeight: 1 }}>{head}</div>
        </Plate>
        <Plate at={26} out={88} from="left" color={bg} style={{ left: L.x, top: L.y + L.head * 1.42, padding: `${L.line * 0.3}px ${L.line * 0.55}px` }}>
          <div style={{ fontSize: L.line, fontWeight: 700, color: fg, whiteSpace: 'nowrap' }}>{line1}</div>
        </Plate>
        <Plate at={32} out={86} from="left" color={fg} style={{ left: L.x, top: L.y + L.head * 1.42 + L.line * 1.75, padding: `${L.line * 0.3}px ${L.line * 0.55}px` }}>
          <div style={{ fontSize: L.line, fontWeight: 700, color: bg, whiteSpace: 'nowrap', position: 'relative' }}>
            {line2}
            <Underline at={48} out={84} w={L.lineW * 0.36} width={L.line * 0.12} bow={L.line * 0.12} color={accent} style={{ left: 0, top: L.line * 1.02 }} />
          </div>
        </Plate>
      </Sequence>
      <Sequence from={90}>
        <EndCard logo={logo} logoW={logoW} logoH={logoH} at={20} offer={offer} offerAt={34} where={where} whereAt={50}
          bg={bg} fg={fg} accent={accent} font={font} logoSize={L.logo} />
      </Sequence>
    </AbsoluteFill>
  );
};
