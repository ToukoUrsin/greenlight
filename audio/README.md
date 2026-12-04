# audio lane

Music and sound effects from ElevenLabs, beats from All-In-One, cuts on beats, the hero reveal on the drop, every effect's peak on its cut frame.

## Commands
```
bun audio/cli.ts score     --slug S [--fast] [--seconds 18] [--mood "..."] [--bpm N] [--prompt "brief"] [--drop 7.5] [--tries 4] [--reuse] [--raw "literal prompt"]
bun audio/cli.ts remeasure --slug S [--align] [--fast]
bun audio/cli.ts grid      --slug S [--shots N] [--hero i] [--endcard 2.5] [--min 0.8]
bun audio/cli.ts sfx       --kind KIND [--prompt "..."] [--seconds 1] [--mode transient|swell|end] [--regen]
bun audio/cli.ts library   [--list] [--remeasure] [--check] [--fix]
bun audio/cli.ts mix       --slug S | --music FILE  [--cuts FILE] [--out FILE] [--report DIR] [--seconds D] [--calm] [--fx DB] [--fps 30] [--voice FILE] [--voice-at 0]
bun audio/cli.ts verify    --slug S | --mix mix.json|mix.wav|DIR      # exit 0 pass, 1 fail, 2 "NO MIX for ..."
bun audio/cli.ts proof     --slug S | --mix mix.json|DIR
bun audio/cli.ts analyze   --file X.wav [--bpm N] [--drop T] [--fast]
bun audio/cli.ts usage
```
Library: `import { score, remeasure, grid, sfx, mix, verify, proof, loadMusic, snap, design, analyze } from "../audio/index.ts"`.
The ElevenLabs key is read through `hsec exec --only ELEVENLABS_API_KEY` inside the HTTP call; nothing to export. `GL_RUNS` moves the data root, `GL_NO_ALLIN1=1` forces the fallback tracker, `GL_AUDIO_GPU` picks the machine.

Everything lands in `RUNS/biz/<slug>/audio/`: music.wav, music.mp3, music.json, grid.json, mix.wav, mix.mp3, mix.json, cuts.json, stem_music.wav, stem_sfx.wav. Caches: `RUNS/audio/music/` (takes and All-In-One results by content hash), `RUNS/audio/sfx/` (effects + index.json), `RUNS/audio/ledger.jsonl` (every ElevenLabs call).

## What each step does
- **score** builds an ElevenLabs Music v2.5 composition plan (intro, drop, outro) from storyboard.music, storyboard.look and the dossier's segment and tone. The director's brief is read in order, clause by clause: what comes before the first mention of the drop goes to the intro, then the drop, then the ending; "No X" becomes negative styles.
  - **Pre-roll.** The model does not put the drop where the plan says: it needs about 8 s to build and thinks in 2, 4 and 8 bar phrases (measured on the live runs, see status/audio.md). So the intro is asked as the first of 2, 4 or 8 bars that is at least the planned drop and at least 7.5 s, and the extra is cut off the front, sample-exact, so the drop sits on the planned time. The outro gets a bar and a half of spare music.
  - **Quick grade.** Each try is graded locally, no GPU: energy step at the drop at least 12 dB, drop within 1.1 beats of the plan, tempo within 5 % (half and double time allowed), last sound within 0.6 s of the end of the film and drive within 2 s. A weak try is thrown away and another is made, up to `--tries` (default 2). Only the kept take goes to All-In-One.
  - **Align.** If the full analysis finds the drop off the plan (up to two beats late or 0.35 s early) the track is moved once more: the front is cut, or silence is put in front.
  - The intro chunk carries extra styles that keep it nearly empty ("the full band waits for the drop"); without them a take can play the whole band from the first second and have no drop at all.
  - A cached take is graded again with the current detector each time `score` meets it.
- **remeasure** runs the analysis again on the music already on disk (after a detector change) and with `--align` moves a late drop onto the plan. No credits.
- **analyze** = All-In-One on the Verda GPU (`remote/analyze.py`, called over ssh, cached by content hash) for beats, downbeats, tempo, sections; our TypeScript tracker for cross-check and fallback; our drop detector; energy curve; loudness.
  - **Drop detector** (`findDrop` in dsp.ts): at every beat between 20 % and 72 % of the track, the level of the 2 s after against the 2 s before plus the 0.4 s after against the 0.4 s before, low band counted double. Levels are medians, so a single loud pickup note cannot decide. A downbeat wins a near tie. The time is refined to the full-band onset within 45 ms. The size of the drop (`jump_db`) is the larger of the median figure and the same 2 s comparison at the 80th percentile, because a sparse pulse (hits less than half of the time) is invisible to a median.
  - When a clear drop (20 dB or more) is not beat 1 by All-In-One's count, the bar lines move so that it is (4/4 assumed).
  - **End hit**: the last beat that still has an attack, confirmed by an All-In-One section boundary when there is one. The end card goes there.
- **grid** places the cuts: with a storyboard, each shot's planned start is mapped onto the measured track and snapped to the nearest beat, the hero on the drop; without one, an even split by dynamic programming with a preference for downbeats and the end card on the end hit. Times are frame-exact (30 fps).
- **sfx** generates one effect and measures its sync point: `transient` = the envelope peak right after the strongest rise; `swell` = the maximum of the 40 ms loudness envelope; `end` = where the build stops (last moment within 6 dB of its maximum). 26 kinds in `sfx.ts`; any other words become a custom effect. A file that comes back peaking under -36 dBFS is generated again (twice at most).
- **mix** places every effect so its peak is on the cut frame (sample offset = cut − peak), stops risers 30 ms after the cut, starts room tones on the cut as a bed, ducks the music 3.5 dB under hard hits and 12 dB under the voice (see "Voice" below), then masters to −14 LUFS with a look-ahead limiter until ffmpeg's EBU R128 meter reads true peak under −1 dB. Effect levels follow the music (see "Added in stage 2"). It measures each placed effect again and writes the error per effect into `mix.json`. Cut list: `--cuts`, else the editor's `film/cuts.json`, else `audio/grid.json`.
- **verify** re-reads the files and prints the worst case (pass: worst placed peak under one frame from its cut, within 0.5 LU of −14, true peak under −0.95 dB); **proof** renders the flash clip and stills into `RUNS/review/audio/`.

## Added in stage 2 (11:10 to 11:40 UTC)
- **Voice** (4 Dec 2026, after a film went out with speech nobody could hear): lines come as a `"voice"` list in the cut list, `[{file, at | at_frame, from?, to?, speed?, gain_db?, text}]` with `"lang"` beside it, or as one file with `--voice FILE --voice-at T`. Every file is brought to the same speech level, high-passed at 90 Hz, lifted 2.5 dB from 3.5 kHz, compressed 3:1, limited, and set 1 dB over the music's loud part. While a line is spoken the music is held 12 dB under it (side-chain: 100 ms ahead of the word, 0.2 s back up; the distance is set on what is measured per line, not on a fixed duck) and effects go down half as far. mix.json `voice_mix` has every line with `over_music_db`; `stem_voice.wav` is the voice alone. `verify` fails when a line is silent, the middle line is under 10 dB or the quietest under 8 dB over the music, or (lines with `text`) when ElevenLabs Scribe on the finished mix gives back under 80 % of the words (`speech.json`).
- **Studio films** (studio/FILM_AGENT.md 5.5): `mix --music WORK/audio/music.wav --cuts WORK/audio/cuts.json --out WORK/film/public/mix.wav --seconds N` reads the film agent's cut list `{bpm, beats_frames, downbeats_frames, drop_frame, cuts_frames, scenes[], sfx?[{kind|file, at_frame, gain_db?}]}` and writes mix.json, the stems and mix.design.json next to the cut list (or into `--report`), never into the bundle and never over the agent's cuts.json. Without an `sfx` list: riser + hit + sub drop on drop_frame, soft whoosh on the other scene starts, soft hit on the last scene (`fromStudio` in mix.ts).
- **`score --fast`** (live orders): no All-In-One, no ssh. `fastGrid` in analyze.ts takes the plan's tempo (ElevenLabs holds it within 0.2 %), finds the beat phase with a comb over low-band onsets refined on full-band onsets, also tries the grid half a beat later (wins only with a drop step 6 dB larger, steps compared up to 40 dB), picks the drop among those beats and lays an even 4/4 grid through it. `analyzer: "fast-grid"`. 6.5 s for a new take.
- **Take gate**: energy step at the drop at least 12 dB, drop within 1.1 beats of the plan, tempo within 5 %, last sound within 0.6 s of the film's end and drive within 2 s. A passing take always wins over a failing one. `music.json`: `audible_end_s`, `quality.silent_tail_s`.
- **Effect checks** (`quality` in sfx.ts, `library --check`): noise floor (quietest tenth of 10 ms windows), peak over floor at least 30 dB, attack (20 dB under the peak to the peak) at most 12 ms for hits, no repeat after a single hit, no sound before it, a short hit dies away 15 dB within its tail. A take that fails is made again, three takes at most; results are stamped in index.json. `findPeak` puts a transient's sync point on the first crest within 3 dB of the maximum (a low thud's highest cycle can come 26 ms after its start).
- **Mix**: a single hit (hit, hit-soft, thump, pop, click, tick, snap, clap) plays only from where its attack starts, and is cut 2 ms before a repeat. Effect levels: RMS around the peak against the music's RMS around the cut (never lower than 8 dB under the track's loud part), hard hits 4 dB under, the rest 5 to 6 dB under, beds 12 dB under; `--fx DB` moves all of them; a film agent's `gain_db` adds on top. mix.json per effect: `attack_starts_ms`, `vs_music_db`, `vs_local_music_db`, `file_head_not_played_ms`; per mix: `music_audible_end_s`, `film_runs_past_music_s`, `warning`.
- **verify** measures the heard onsets again from mix.wav and the effects stem (±120 ms), says when the steepest rise is a drum of the track and not the effect ("music beat"), and prints the range of effect levels against the music.
- **grid**: the end card is at least 2.5 s (director's rule).

## Files
paths.ts (roots, ledger), el.ts (ElevenLabs calls), dsp.ts (FFT, onset flux, beat tracker, drop and peak finders, loudness), analyze.ts, score.ts, grid.ts, sfx.ts, mix.ts, proof.ts, more.ts + cli.ts (CLI), index.ts (exports), remote/ (GPU side).

## GPU setup (arctic-3d, done)
`remote/install_allin1.sh` (uv venv, torch 2.6 cu124, natten 0.17.5 wheel, madmom from git, allin1), then `remote/patch_natten.py`, and `remote/analyze.py` copied to /workspace/audio/. Took 4 minutes.

## Known limits
Nobody has listened: every check is a measurement. Musical taste is not graded. 4/4 is assumed. Fast mode is wrong on tracks without a clear drop (2 of 33 against All-In-One). A short track is not extended. Effects made from storyboard words are not checked for a sound before their hit. The fallback tracker can sit on the off-beat of a hat-heavy track (seen once, 240 ms). Voice ducking is tested only with a synthetic signal. See `status/audio.md` for today's numbers.

## Credits
All-In-One: Taejun Kim and Juhan Nam, "All-In-One Metrical and Functional Structure Analysis with Neighborhood Attentions on Demixed Audio" (github.com/mir-aidj/all-in-one, MIT). Demucs (Meta), NATTEN (SHI Labs), madmom (CPJKU). ElevenLabs Music and Sound Effects APIs. ffmpeg for decoding and the loudness meter.
