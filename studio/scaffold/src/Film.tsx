import React from 'react';
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { CUTS, DURATION_FRAMES, LOOK } from './plan';
import { MaskWords } from './lib/Type';

// Starter only. Replace with the film: one <Sequence> per scene, boundaries from CUTS, sound from public/.
const HAS_MIX = false; // set true once public/mix.wav (music + effects, peaks on the cuts) exists

export const Film: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: LOOK.bg, color: LOOK.fg, fontFamily: LOOK.display }}>
      <Sequence from={CUTS[0]} durationInFrames={DURATION_FRAMES}>
        <AbsoluteFill style={{ justifyContent: 'center', padding: 96 }}>
          <MaskWords text={'Scaffold\nrenders.'} at={12} style={{ fontSize: 180, fontWeight: 700, letterSpacing: '-0.03em' }} />
          <div style={{ marginTop: 40, fontSize: 40, opacity: 0.6 }}>frame {frame}</div>
        </AbsoluteFill>
      </Sequence>
      {HAS_MIX ? <Audio src={staticFile('mix.wav')} /> : null}
    </AbsoluteFill>
  );
};
