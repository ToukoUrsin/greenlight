// Compositions: Film (the whole film) and s1 to s5 (each scene alone, for its builder). Only the director or the assembler edits this file.
import React from 'react';
import { Composition } from 'remotion';
import { Film, SCENE_COMPONENTS } from './Film';
import { FPS, W, H, DURATION_FRAMES, PLAN } from './plan';

export const Root = () => (
  <>
    <Composition id="Film" component={Film} width={W} height={H} fps={FPS} durationInFrames={DURATION_FRAMES} />
    {PLAN.scenes.map((s) => (
      <Composition key={s.id} id={s.id} component={SCENE_COMPONENTS[s.id]} width={W} height={H} fps={FPS} durationInFrames={s.frames} />
    ))}
  </>
);
