import { continueRender, delayRender, staticFile } from 'remotion';
import manifest from './fonts-manifest.json';

// Local fonts only (OFL families copied from @fontsource into public/fonts). Loaded once per page.
const RANGES: Record<string, string> = {
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext': 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
};
let started = false;
let done: Promise<unknown> = Promise.resolve();
// resolves when every face asked for is registered: text measured after this is measured in the real font
export const fontsReady = () => done;
export const ensureFonts = (families: string[]) => {
  if (started || typeof document === 'undefined') return;
  started = true;
  const want = new Set(families);
  const handle = delayRender('fonts');
  const jobs = (manifest as { family: string; weight: string; style: string; subset: string; file: string }[])
    .filter((f) => want.has(f.family))
    .map(async (f) => {
      const face = new FontFace(f.family, `url(${staticFile(f.file)}) format('woff2')`, { weight: f.weight, style: f.style, unicodeRange: RANGES[f.subset], display: 'block' });
      await face.load();
      document.fonts.add(face);
    });
  done = Promise.all(jobs).then(() => document.fonts.ready).catch((e) => { console.error('font load failed', e); });
  done.then(() => continueRender(handle));
};
