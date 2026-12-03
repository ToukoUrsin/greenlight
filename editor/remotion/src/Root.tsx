import React from 'react';
import { Composition, Still } from 'remotion';
import { Ad } from './Ad';
import { Watermark } from './Watermark';
import type { FilmProps } from './types';
import { demoProps } from './demo-props';

export const Root: React.FC = () => (
  <>
    <Composition
      id="Ad"
      component={Ad as unknown as React.FC<Record<string, unknown>>}
      width={1080}
      height={1920}
      fps={30}
      durationInFrames={450}
      defaultProps={demoProps as unknown as Record<string, unknown>}
      calculateMetadata={({ props }) => {
        const p = props as unknown as FilmProps;
        return { durationInFrames: p.durationInFrames, fps: p.fps, width: p.width, height: p.height };
      }}
    />
    <Still id="Watermark" component={Watermark as unknown as React.FC<Record<string, unknown>>} width={720} height={1280} defaultProps={{ label: 'GREENLIGHT PREVIEW' }} />
  </>
);
