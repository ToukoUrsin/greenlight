// The whole film: s1 to s5 in sequence, lengths from PLAN.json, one audio track. Only the director or the assembler edits this file.
import React from 'react';
import { AbsoluteFill, Audio, Sequence, getStaticFiles, staticFile } from 'remotion';
import { PLAN } from './plan';
import { C } from './theme';
import { Scene as S1 } from './scenes/s1';
import { Scene as S2 } from './scenes/s2';
import { Scene as S3 } from './scenes/s3';
import { Scene as S4 } from './scenes/s4';
import { Scene as S5 } from './scenes/s5';

export const SCENE_COMPONENTS: Record<string, React.FC> = { s1: S1, s2: S2, s3: S3, s4: S4, s5: S5 };
const MIX = 'audio/mix.wav';
const hasMix = () => { try { return getStaticFiles().some((f) => f.name === MIX); } catch { return false; } };

export const Film: React.FC = () => (
  <AbsoluteFill style={{ background: C.ink }}>
    {PLAN.scenes.map((s) => {
      const Comp = SCENE_COMPONENTS[s.id];
      return (
        <Sequence key={s.id} name={s.id + ' ' + s.title} from={s.start_frame} durationInFrames={s.frames}>
          <Comp />
        </Sequence>
      );
    })}
    {hasMix() ? <Audio src={staticFile(MIX)} /> : null}
  </AbsoluteFill>
);
