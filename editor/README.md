# editor lane

Assembles the finished ad: Remotion motion graphics and typography, cuts on the audio lane's beat grid, one grade, mix at -14 LUFS, watermarked preview, poster.
Code: `editor/cli.ts`, `editor/lib/core.ts` (prepare, plan, render, join), `editor/lib/synth.ts` (stand-in audio), `editor/remotion/src/` (the film).
Remotion 4.0.543 + React 19, Bun CLI, ffmpeg. Status and measured numbers: `status/editor.md`.

## Run it
```
cd /home/ubuntu/work/arctichack/editor && bun install          # once (downloads Remotion's Chrome headless shell on first render)

bun editor/cli.ts render SLUG [--draft] [--score] [--chunks=N] [--concurrency=N]
    # reads RUNS/biz/SLUG/{storyboard.json, dossier.json, shots/*.mp4, assets/, audio/}
    # writes RUNS/biz/SLUG/final.mp4 (1080x1920, 30 fps, H.264 + AAC, -14 LUFS), preview.mp4 (720x1280, watermarked), poster.jpg
    # and RUNS/biz/SLUG/film/ (props.json, cuts.json, grid.json, plan.json, parts/, media/, render.json). JSON report on stdout.
    # --draft: half-size frames, upscaled in the join (look and timing check). --score: ask the audio lane for music first if there is none.
    # exit 3 and "ok": false in the report when the self-check finds near-black or near-empty frames (see "Self-check")
bun editor/cli.ts check SLUG|FILE                    # the same self-check on any film; exit 3 when it fails
bun editor/cli.ts plan SLUG [--draft] [--chunks=N]   # JSON for fleet fan-out: each chunk has absolute cmd, argv, cwd and needs (files it reads);
    # top level: shared (RUNS and REPO, which a machine must see at the same paths), bundle, prepare, join
bun editor/cli.ts chunk SLUG I                       # one chunk of the plan -> film/parts/part-II.mp4
bun editor/cli.ts join SLUG [--draft]                # parts + mix -> final.mp4, preview.mp4, poster.jpg, self-check (exit 3 when it fails)
bun editor/cli.ts frames SLUG [f1,f2,...] [--out=FILE] [--scale=0.4]   # review sheet of stills (one per shot + end card) without rendering the film
bun editor/cli.ts watermark IN.mp4 OUT.mp4           # any video: long side 1280, repeating diagonal GREENLIGHT PREVIEW + corner mark, audio kept
bun editor/cli.ts loudness FILE                      # integrated LUFS and true peak
bun editor/cli.ts music                              # stand-in mood cache: RUNS/prod/editor/music/index.json (8 moods, bpm, beats, drop)
bun editor/cli.ts bundle                             # the Remotion bundle for the current source (RUNS/prod/editor/bundle-<hash>)
```
Environment: `GL_RUNS` (default /bulk3/runs/arctichack), `GL_FARM` (farm lane: Remotion chunks and x264 encodes run on the Verda machines through
`factory/farm.ts`; on by default when that file exists, `GL_FARM=0` renders on the box), `GL_CHUNKS` (12 on the farm, 6 on the box),
`GL_CONCURRENCY` (Chrome tabs per chunk, 4), `GL_NICE` (10), `GL_GRADE=0` (measuring knob: no vignette or grain),
`GL_BUSY` (9: edge energy above which a band of the picture is too busy for a line).

## How a render works
1. **prepare**: storyboard + dossier -> `film/props.json`. Every shot gets its take: `shot.file`, `shots/<id>.mp4`, or the best-scored candidate.
   Takes are conformed once with ffmpeg (1080x1920 cover crop, 30 fps) and stills scaled to what the frame needs, both with the film's colour chain
   baked in (`film/media/`), so the browser only draws picture, type, vignette and grain. A missing i2v / 3d / blockout take becomes a moving still
   of `source_image` or the next dossier photo, with a note in `render.json`: a render never fails for a missing take.
2. **grid**: cut times come from the audio lane (`audio/grid.json` or `music.json`: beats, downbeats, drop). Cuts snap to beats, the cut nearest the
   drop moves onto it. Without audio-lane files a stand-in grid and synth track are used (`grid: standin-synth` in the report).
   `film/cuts.json` (kinds cut, drop, end_card, type_hit) goes to the audio lane; `bun audio/cli.ts mix` runs while the chunks render and returns
   `film/mix.wav` with every effect peak on its cut.
3. **bundle** once per source hash, then **chunks** in parallel (`remotion render <bundle> Ad --frames=a-b`), chunk edges on cuts where one is near.
4. **join**: ffmpeg concat (stream copy), one static gain to -14 LUFS plus a limiter (peaks under -1 dBTP), AAC 192k; then the preview, the
   poster (a product frame with the hook on it, `props.posterFrame`) and the self-check, which runs beside the preview encode.

## Self-check
`checkFilm` in `lib/core.ts` decodes the finished film at 108x192 gray. A run of 6 frames or more after frame 6 that is near-black (mean under 18
and under 2 % of pixels away from the background) or near-empty (under 0.4 %) is a problem: `"ok": false`, exit 3, the stretch in
`render.json` under `check.problems`. Stretches of 1 s or more with no change between frames are listed under `check.static` (a warning).
It does not judge the picture: wrong photo, clipped type and type over a product are not found by it.

## Cuts and motion
Nothing is held still: type cards, the logo sting and the end card drift with a light that crosses the page, stills move linearly to their last
frame. Up to 3 cuts are a push (both shots move, 7 frames snappy, 11 calm), the cut on the drop is a punch-in, and the end card pushes up or wipes
in over the last shot, which keeps moving under it. An opening bare type card is drawn on a plate over the first take, which plays on under it,
so the first second always has a picture. Push and punch cuts are named in `film/cuts.json` (`note`).

## Templates
- `smb-product`: review quote as the hook, product title on a plate (see "Type over pictures"), price card, stars only when the dossier has a rating, end card
  with the business's own logo, URL and CTA.
- `tech-launch`: website captures in a browser card on the page colour (scroll + slight 3D tilt), logo sting on the drop, condensed caps, snappy cuts.
Both read `storyboard.look` and `palette`: fonts are picked from the look's words, the grade from its light and mood, type motion is `snap`
(masked line slide on the beat, then dead still) or `soft` (words rise and fade). Type and mg shots without a photo are pure typography; an mg
shot whose `source_image` is the logo is a logo sting; a hex colour in the director's layout brief sets the card colour.
`look.type_style` is also read for case, tracking and weight: if it names capitals / uppercase before sentence case, titles are set in caps
("tracking" adds letter spacing); "light" or "regular" without "bold" sets weight 400. Quotes stay in sentence case; quote cards use up to 6 lines.
On the opening shot the plate behind the type is on screen from frame 0. An end card with a squarish logo mark keeps the business name under it.
Safe areas (Reels / TikTok UI): top 230, bottom 430, left 72, right 150 px. Quote attribution is always on screen with the quote, small and legible.

## Fonts (all local in `remotion/public/fonts/`, copied from @fontsource, latin + latin-ext, no network at render time)
- House set (the look's words pick one when the storyboard names no family we have): Archivo, Archivo Black, Inter Tight, Space Grotesk, Fraunces,
  Instrument Serif, Anton, Barlow Condensed, JetBrains Mono.
- Named set (used when `storyboard.fonts.display` / `.text` names it, so the film is set in the business's own web font or its open look-alike):
  Inter, DM Sans, Cormorant Garamond, Montserrat, Poppins, Nunito Sans, Assistant, Oswald, Jost, Open Sans, Source Sans 3, Raleway, Josefin Sans,
  Karla, Lato, Nunito, Libre Baskerville, Alegreya Sans, Ubuntu, Bebas Neue, Playfair Display, EB Garamond, Outfit, Work Sans, Rubik,
  DM Serif Display, League Gothic, Syncopate, Bodoni Moda, Geist, Murecho, Gasoek One, Vidaloka, Funnel Display, Instrument Sans, Source Serif 4,
  Newsreader, Gelasio, Roboto, Arimo, Antonio, Grandstander, DM Mono, Mr De Haviland, Stack Sans Headline, Stack Sans Text.
  55 families, 367 files, 6.9 MB. Every `fonts.display` / `fonts.text` name in the storyboards under RUNS/biz at 11:06 UTC is covered.
- Licences (from each package's package.json): SIL Open Font License 1.1 for all of them, except Ubuntu (Ubuntu Font Licence 1.0) and
  Syncopate (Apache 2.0).
- `tech-launch` sets quotes and headlines in the condensed caps face (Anton) whatever the display family; the named family is used for the rest.
- Adding a family: `cd editor && bun add @fontsource/<slug>`, copy its `files/<slug>-latin{,-ext}-{400,500,600,700}-normal.woff2` into
  `remotion/public/fonts/`, add the entries to `remotion/src/fonts-manifest.json`, the name to `NAMED` in `lib/core.ts` and its cap width to
  `CAP_W` in `remotion/src/layout.ts`. Serifs also go in `SERIF`, caps-only poster faces in `POSTER`, single-weight faces in `D_WEIGHT`, very narrow
  or very wide faces in `D_SCALE`. Then look at one board that names it: `bun editor/cli.ts frames SLUG`.

## Type over pictures
There is no scrim. A line over a picture sits on a small solid plate in the film's own page colour, sized to its text (a light brand gets a
light plate with dark ink, a dark brand a dark one). Where it goes:
- `overlay.place` in the storyboard is honoured: `'top'`, `'bottom'`, or `'card'` (the line gets its own type card after the take).
- Without it, prepare measures the take (edge energy of the top and bottom bands) and uses the calmer band. When both are busy the take is
  shortened on a beat and the line goes on its own card (not on the opening shot, not for stars); a note in `render.json` says so.
- Small photos set on the page move out of the plate's band, so the line sits on the page itself.
Lines are measured in the real font in the browser (`Type.tsx` `useFit`) and sized to the safe width, or the safe height when long. A see-through logo that would vanish on the page (white mark on cream) is set on a plate of the brand's ink colour; a logo on
a white box is multiplied into a light page. Prices keep their whole amount and any "from" word on one line ("alk. 1 450 €").

## Remotion licence
Remotion's free licence covers "individuals and companies of up to 3 people" (https://www.remotion.dev/docs/license/pricing, read 3 Dec 2026).
A hackathon team of 3 qualifies. A team or company of 4 or more needs a company licence before this is used commercially: Remotion for Automators
is $0.01 per render (blocks of 1,000 renders for $10), minimum $100 per month; Remotion for Creators is $25 per seat per month. Nothing has been bought.

## Stand-ins and test bundles (all under RUNS/biz, names start with `_editor-`)
- `_editor-kaffa`: copy of the real kaffaroastery bundle (storyboard, takes, audio-lane music): the reference render for this lane.
- `_editor-papu`, `-naritea`, `-kaisancafe`, `-levain`, `-jadelino`, `-lehmusroastery`, `-glasshousehelsinki`, `-myomy`, `-opalwhiteatelier`, `-opal`:
  copies of real bundles (storyboard, dossier, assets, shots, audio) for template tests; the real slugs belong to the pipeline.
- `_editor-creem`: copy of the creem storyboard and captures, for `tech-launch`.
- `_editor-standin`, `_editor-standin-video`: the first stand-in storyboards on real product photos; their copy is placeholder text, never for the demo.
- `lib/synth.ts` music and effects are stand-ins, used only when the audio lane has left no music or mix for the slug.
