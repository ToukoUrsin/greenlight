import { Composition } from 'remotion';
import { Film } from './Film';
import { FilmWide } from './FilmWide';
import { FPS, W, H, DURATION_FRAMES } from './plan';

export const Root = () => (
  <>
    <Composition id="Film" component={Film} width={W} height={H} fps={FPS} durationInFrames={DURATION_FRAMES} />
    <Composition id="FilmWide" component={FilmWide} width={1920} height={1080} fps={FPS} durationInFrames={DURATION_FRAMES} />
  </>
);
