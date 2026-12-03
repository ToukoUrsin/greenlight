// Props handed to the Remotion composition by editor/lib/prepare.ts. All times are frames at props.fps.
export type OverlayKind = 'quote' | 'title' | 'price' | 'stars' | 'cta' | 'none';
export interface FilmOverlay { kind: OverlayKind; text?: string; attribution?: string; rating?: number; reviewCount?: number; source?: string;
  place?: 'top' | 'bottom' }     // where the plate sits over a take (from the board's overlay.place, else the calmer band of the picture); 'card' is resolved in prepare into its own type shot
export interface FilmShot {
  id: string; from: number; dur: number;
  kind: 'video' | 'still' | 'type' | 'screen';
  src?: string;                 // path relative to the biz dir, served under props.base
  srcDur?: number;              // seconds, for video
  w?: number; h?: number;       // pixel size of the source
  camera?: string;              // push | pull | pan-left | pan-right | tilt-up | tilt-down
  fallback?: boolean;           // true when a missing i2v/3d/blockout take was replaced by a moving still
  text?: string;                // for type shots
  logo?: boolean;               // type shot that is a logo sting (brand.logo set large on the card colour)
  fill?: string;                // card colour for type shots (from the director's layout brief), else palette.bg
  overlay?: FilmOverlay;
  beatFrames?: number[];        // beat positions inside the shot (frames from shot start), for type hits
  startAt?: number;             // video: seconds into the source where this shot starts
  rate?: number;                // video: playback rate fixed in prepare (a take shared by two shots)
  span?: { off: number; total: number };   // still: this shot is frames off.. of one camera move that is total frames long
  cont?: boolean;               // the picture continues from the previous shot (same take): no cut, no settle
  hookOver?: boolean;           // opening hook set over the first take instead of a bare type card
  trans?: 'push' | 'push-up' | 'punch';   // designed transition into this shot (push: both shots slide; punch: scale hit on the drop)
  busy?: { top: number; bottom: number; mid: number };   // edge energy of the picture per band, what placement was decided from
  index: number;
}
export interface FilmProps {
  slug: string; template: 'smb-product' | 'tech-launch';
  fps: number; width: number; height: number; durationInFrames: number;
  base: string;                 // http base of the static server for RUNS/biz/<slug>/
  palette: { bg: string; fg: string; accent: string };
  fonts: { display: string; text: string; condensed: string; mono: string; displayItalic?: boolean; displayWeight?: number; displayScale?: number; displayUpper?: boolean; displayTrack?: number; capsByLook?: boolean };
  locale?: string;
  grade: { filter: string; tint: string; tintOpacity: number; vignette: number; grain: number };
  motion: 'calm' | 'snappy';
  typeMotion?: 'snap' | 'soft';  // snap: lines slide up behind a mask on the beat and hold still; soft: words rise and fade in
  brand: { name: string; url: string; logo?: string; logoW?: number; logoH?: number; logoLum?: number; logoOpaque?: number; rating?: number; reviewCount?: number; reviewSource?: string };
  shots: FilmShot[];
  end: { from: number; dur: number; headline: string; cta: string; url: string };
  beatFrame: number;            // frames per beat
  dropFrame?: number;
  posterFrame?: number;
  watermark?: boolean;
}
