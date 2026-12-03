import React from 'react';
import { Film } from './Film';

// The wide film, 1920x1080: the same scenes, music, voice and cuts as Film (same DURATION_FRAMES and FPS).
// Each scene lays itself out for the frame it is in:  const { width, height } = useVideoConfig(); const wide = width > height;
// Wide: picture and type side by side, or type across a full-bleed picture; headline 110 to 200 px; safe area x 96 to 1824, y 60 to 1020.
// Never a crop of the vertical, never pillarbox or blurred sides.
// Render: bun REPO/studio/tools/render.ts WORK/film WORK/out/next-16x9.mp4 --comp FilmWide
export const FilmWide: React.FC = () => <Film />;
