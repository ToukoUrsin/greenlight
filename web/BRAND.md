# Greenlight brand tokens

Owner: web lane. The demo and editor lanes follow this file. Written 10:12 UTC, 3 Dec 2026.

## The idea
A green light is a go signal on a film set and a traffic signal. The whole identity is one lit dot on a dark stage. Everything else stays quiet so the ads (which carry each business's own brand) are the colour on screen.

## Colour
| Token | Hex | Use |
|---|---|---|
| `--ink` | `#0B0D0C` | page background, near-black with a little green in it |
| `--ink-2` | `#121514` | raised surface (panels, tiles) |
| `--ink-3` | `#1B1F1D` | hover, wells, meter tracks |
| `--line` | `#262B28` | 1px hairlines; the only border colour |
| `--paper` | `#F3F1EA` | primary text, off-white |
| `--paper-2` | `#A9ADA6` | secondary text (7.9:1 on ink) |
| `--paper-3` | `#737A74` | tertiary text, labels, units (4.6:1 on ink; never smaller than 11px) |
| `--go` | `#2BE47A` | the one accent: the dot, live state, paid, primary action |
| `--go-ink` | `#04140B` | text on a green fill |
| `--go-dim` | `#14402A` | green at rest: meter fills behind the live edge, map pin halo |
| `--warn` | `#E4B62B` | only for "stand-in / test data / replay" labels and failed jobs |

Rules: green means live, done or go, and nothing else. No second accent, no gradients on text, no glow halos except the one on the logo dot and a live pin. Status that is not "go" is drawn in paper tones, not in new colours. On the light version (print, slides): paper `#F3F1EA` background, ink text, the dot stays `#2BE47A` with an ink ring.

## Logo
A filled green circle followed by the wordmark "Greenlight" in Schibsted Grotesk 700, tracking -0.02em, sentence case, one word. Dot diameter = x-height of the wordmark x 1.1, sits on the baseline, gap = 0.38em. The dot may pulse (opacity 1 → 0.55 → 1, 2.4 s, ease-in-out) only where something is live. Clear space: one dot diameter on all sides. Minimum wordmark size 14px. Never outline the dot, never put the wordmark in green.

```html
<span class="gl-logo"><i></i>Greenlight</span>
```
```css
.gl-logo{font:700 20px/1 "Schibsted Grotesk",sans-serif;letter-spacing:-.02em;color:#F3F1EA;display:inline-flex;align-items:baseline;gap:.38em}
.gl-logo i{width:.58em;height:.58em;border-radius:50%;background:#2BE47A;box-shadow:0 0 .7em rgba(43,228,122,.55)}
```

## Type
- Display and text: **Schibsted Grotesk** (variable 400 to 900, OFL, a Nordic grotesk). Display 700 to 800, tracking -0.02 to -0.03em, line-height 1.0 to 1.1. Text 400/500, line-height 1.5.
- Data: **IBM Plex Mono** 400/500 (OFL). Only for things that are measured or machine-made: clocks, counts, prices, ids, source hosts, timestamps, license keys. Tabular numerals, uppercase labels at 11px with +0.08em tracking.
- Files: `web/public/fonts/*.woff2` (self-hosted). Remotion: `@remotion/google-fonts/SchibstedGrotesk` and `/IBMPlexMono`.
- Scale (px): 11 label, 13 data, 15 body, 18 lead, 24 h3, 36 h2, 56 h1, 88 display (console and film titles only).

## Shape and space
- Spacing on a 4px grid: 4 8 12 16 24 32 48 72.
- Radius: 2px on data chips and meters, 10px on panels and video frames, full round only on the dot, pins and the primary button.
- Elevation is the hairline, not shadow. One shadow in the system: the video frame on the preview page (0 24px 60px -20px rgba(0,0,0,.7)).
- Video frames are always 9:16 with a 10px radius and a 1px `--line` edge.

## Motion
- Ease: `cubic-bezier(.16,1,.3,1)` (expo out). Durations 160ms (state), 420ms (enter), 900ms (the reveal).
- The signature move is "the light comes on": a green hairline sweeps, and what it passes becomes live (pin drop ring, stage change, watermark wipe on payment). Use it once per moment.
- Respect `prefers-reduced-motion`: sweeps become cross-fades.

## Voice
Plain, short, specific. Say what happened and show the source. "Made for Kaffa Roastery. Nobody briefed us." "Greenlight it, EUR 99." No exclamation marks, no emoji, no em dashes. Numbers are measured or absent. Test data is always labelled in small type: "stand-in", "test payment", "replay of a real run, 8x".

## Watermark (for the editor lane's preview.mp4)
The wordmark with its dot, paper at 22% opacity, repeated on a 30 degree diagonal, plus a solid "PREVIEW · greenlight" chip bottom-left. The page wipes it off with the green sweep on payment by cross-wiping to the clean file, so keep preview.mp4 and final.mp4 frame-identical apart from the watermark (same length, fps and cut).
