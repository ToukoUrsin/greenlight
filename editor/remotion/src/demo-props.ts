import type { FilmProps } from './types';
// Only so the composition opens in Remotion Studio without a bundle; real props come from editor/cli.ts.
export const demoProps: FilmProps = {
  slug: 'demo', template: 'smb-product', fps: 30, width: 1080, height: 1920, durationInFrames: 150, base: '',
  palette: { bg: '#14110f', fg: '#f4efe6', accent: '#d9a441' },
  fonts: { display: 'Fraunces', text: 'Inter Tight', condensed: 'Barlow Condensed', mono: 'JetBrains Mono' },
  grade: { filter: 'contrast(1.05) saturate(1.04)', tint: '#d9a441', tintOpacity: 0.06, vignette: 0.35, grain: 0.05 },
  motion: 'calm', brand: { name: 'Demo', url: 'example.com' },
  shots: [{ id: 't1', index: 0, from: 0, dur: 90, kind: 'type', text: 'Type shot for Studio' }],
  end: { from: 90, dur: 60, headline: 'Headline', cta: 'Call to action', url: 'example.com' },
  beatFrame: 15,
};
