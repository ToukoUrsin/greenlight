// Greenlight audio lane. import { score, grid, sfx, mix } from "../audio/index.ts"
export { score, remeasure, loadMusic, buildPrompt, plan, type ScoreOpts } from "./score.ts";
export { grid, gridFrom, snap, type Grid, type Cut, type GridShot } from "./grid.ts";
export { analyze, allin1, type MusicInfo, type Section } from "./analyze.ts";
export { sfx, buildLibrary, library, KINDS, type SfxEntry } from "./sfx.ts";
export { mix, verify, design, type MixInfo, type MixEvent, type CutIn } from "./mix.ts";
export { proof } from "./proof.ts";
export { findPeak, loudness, type PeakInfo } from "./dsp.ts";
