// Loads PLAN.json. Only the director or the assembler edits this file.
// FPS and DURATION_FRAMES stay literal numbers: REPO/studio/tools/render.ts reads them from this file by pattern.
// After a change to PLAN.json run `touch src/plan.ts` so the farm bundles again (the bundle hash covers src/ and public/ only).
import PLAN_JSON from '../PLAN.json';
export const FPS = 30;
export const W = 1920;
export const H = 1080;
export const DURATION_FRAMES = 3540;
export const PLAN = PLAN_JSON;
if (PLAN.total_frames !== DURATION_FRAMES || PLAN.fps !== FPS) throw new Error('src/plan.ts and PLAN.json disagree on length or fps');
export type SceneId = 's1' | 's2' | 's3' | 's4' | 's5';
export const SCENE_IDS: SceneId[] = ['s1', 's2', 's3', 's4', 's5'];
export const scene = (id: SceneId) => { const s = PLAN.scenes.find((x) => x.id === id); if (!s) throw new Error('no scene ' + id); return s; };
/** Absolute film frame to the local frame of a scene. PLAN.json gives every at_frame as an absolute film frame. */
export const local = (id: SceneId, absFrame: number) => absFrame - scene(id).start_frame;
/** Seconds in the film (as in SCRIPT.md) to the local frame of a scene. */
export const at = (id: SceneId, filmSeconds: number) => Math.round(filmSeconds * FPS) - scene(id).start_frame;
/** A measured number by name; null means not measured: show nothing. */
export const num = (name: string): string | number | null => PLAN.numbers.find((n) => n.name === name)?.value ?? null;
export const OUT_POINT = PLAN.out_point_frame;
/** The frame of the Kaffa ad where the whole review sentence and its attribution are set: s1 freezes on it, s2 starts on it and lands the match cut on it. */
export const AD_MATCH_FRAME = PLAN.ad.match_frame;
export const BEAT = PLAN.music.beat_frames;
export const BAR = PLAN.music.bar_frames;
// Kept for the scaffold's lib/ helpers.
export const LOOK = { bg: PLAN.theme.colours.ink, fg: PLAN.theme.colours.paper, accent: PLAN.theme.colours.go, display: 'Schibsted Grotesk', text: 'Schibsted Grotesk' };
export const CUTS: number[] = PLAN.scenes.map((s) => s.start_frame);
