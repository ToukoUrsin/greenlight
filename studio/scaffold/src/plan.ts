// The cut plan. Frames at 30 fps. Fill CUTS from the music's beat grid (cuts.json), never by eye.
export const FPS = 30;
export const W = 1080;
export const H = 1920;
export const DURATION_FRAMES = 18 * FPS;

// One look for the whole film: the brand's own colours and type, taken from capture/site.json.
export const LOOK = {
  bg: '#111111',
  fg: '#ffffff',
  accent: '#ffffff',
  display: 'sans-serif',
  text: 'sans-serif',
};

// Scene boundaries in frames; every entry sits on a beat of the music.
export const CUTS: number[] = [0];
