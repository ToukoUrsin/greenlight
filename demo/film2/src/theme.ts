// The one look of the film, from REPO/web/BRAND.md through PLAN.json theme. Only the director or the assembler edits this file.
import { staticFile } from 'remotion';
import { loadFont } from '@remotion/fonts';
import { PLAN } from './plan';

export const C = PLAN.theme.colours;           // ink, ink2, ink3, line, paper, paper2, paper3, go, goInk, goDim, warn, theirs
export const SIZE = PLAN.theme.type_scale_px;  // label 22, data 28, body 36, lead 48, h2 72, h1 112, display 168
export const FONT = { display: 'Schibsted Grotesk', text: 'Schibsted Grotesk', mono: 'IBM Plex Mono' };
export const MARGIN = PLAN.theme.layout.margin; // 96
export const AD = PLAN.theme.layout.ad_frame;   // the vertical ad at full height: 608 x 1080, radius 10
export const DUR = PLAN.theme.motion.frames;    // state 5, enter 13, reveal 27 (frames)
export const EASE: [number, number, number, number] = [0.16, 1, 0.3, 1]; // Easing.bezier(...EASE); lib/motion.ts ease.out is the same curve

const face = (family: string, file: string, weight: string) => loadFont({ family, url: staticFile('fonts/' + file), weight }).catch((e) => console.error('font', file, e));
face(FONT.display, 'schibsted-grotesk-latin-wght-normal.woff2', '400 900');
face(FONT.mono, 'ibm-plex-mono-latin-400-normal.woff2', '400');
face(FONT.mono, 'ibm-plex-mono-latin-500-normal.woff2', '500');
face(FONT.mono, 'ibm-plex-mono-latin-600-normal.woff2', '600');
// Finnish text (ä, ö) is in the latin file; add the latin-ext file in public/fonts only if a glyph is missing.

export const type = {
  display: { fontFamily: FONT.display, fontWeight: 800, fontSize: SIZE.display, letterSpacing: '-0.03em', lineHeight: 1.0, color: C.paper },
  h1: { fontFamily: FONT.display, fontWeight: 700, fontSize: SIZE.h1, letterSpacing: '-0.03em', lineHeight: 1.05, color: C.paper },
  h2: { fontFamily: FONT.display, fontWeight: 700, fontSize: SIZE.h2, letterSpacing: '-0.02em', lineHeight: 1.1, color: C.paper },
  lead: { fontFamily: FONT.text, fontWeight: 500, fontSize: SIZE.lead, lineHeight: 1.25, color: C.paper },
  body: { fontFamily: FONT.text, fontWeight: 400, fontSize: SIZE.body, lineHeight: 1.4, color: C.paper2 },
  data: { fontFamily: FONT.mono, fontWeight: 500, fontSize: SIZE.data, fontVariantNumeric: 'tabular-nums', color: C.paper },
  label: { fontFamily: FONT.mono, fontWeight: 400, fontSize: SIZE.label, letterSpacing: '0.08em', textTransform: 'uppercase' as const, color: C.paper3 },
  source: { fontFamily: FONT.mono, fontWeight: 400, fontSize: SIZE.label, color: C.paper3 }, // host · date · evidence id, under every artefact
} as const;
