# What worked on the best films

Written 4.12.2026 from the working files of the two films Touko named, against 20 pipeline films of the same day (14 picked at random from the night run, 6 made after rule 0.7). Every number below is measured from the files. Contact sheets and the measuring script: `RUNS/review/what-worked/`.

The two films:
- **Before the tender** (PromptHack Viran, 28 to 29 Nov): 261 s, all Blender Cycles. Files: `~/work/prompthack-viran/hackathon/film3d/` (BRIEF.md, kit/), frames in `/bulk2/runs/prompthack-viran/film3d/`.
- **Stick With Me Sweets, all 3D** (3 Dec, `/bulk3/runs/bonkers/`): 36 s, all Blender Cycles. `candy-16s-logo.mp4` is its 16.5 s cut with our logo at the end. `studio/epic-reference.jpg` is its first frame.

## The difference in numbers

| | Sweets 3D | Before the tender (60 s cut) | 14 night films (median) | 6 films after rule 0.7 (median) |
|---|---|---|---|---|
| Share of the frame that is flat colour | 13 to 23 % | 41 % (black space) | 52 % | 59 % |
| Picture change from frame to frame (0 to 255) | 32 | 4.3 | 2.4 | 1.8 |
| Sound effects | 72 in 36 s | cue list per sequence | 5 to 11 per film, or the default set | 8 to 17 |
| Voice | none | narration, recorded first | speaks 9 to 13 s of 15 to 17 s | speaks 11 to 16 s of 17 to 20 s |
| Who made it | director + 9 shot agents + kit agent + farm agent, 64 minutes | director + 8 lanes, one night | one agent, 18 minutes of a 70 minute cap | one agent, 30 to 43 minutes |
| 3D | every frame: 10,299 Cycles frames rendered, 6,293 of them full HD | every frame | Blender used in 2 of 14, three.js in none | Blender used in 1 of 6, three.js in none |

Speed is not what makes a film epic: Before the tender moves as slowly as a pipeline film. What both best films share is that every frame is a lit 3D world seen through a lens. In a pipeline film half of every frame is a flat ground with a headline on it.

## What both best films did

1. **One idea, written before anything is built.** Sweets: "every bonbon is a little planet" (fall from orbit into the shop, bonbons rain on Manhattan, the Earth turns out to be a bonbon in their box). Before the tender: "a narrator explains, the picture shows it in 3D; every sequence is a physical thing you can understand with the sound off". The pipeline films have a list instead: line, product, quote, price, button.
2. **One world with written rules.** Before the tender: a black glossy table, time is a rail of light, one colour (#E4FF3A) that means one thing only, one key light, no fill. Sweets: their coral, their bonbons, the real city. A shot that breaks the world is rebuilt.
3. **Real things as geometry.** NASA Earth textures, 38,000 real Manhattan buildings from NYC Open Data placed at the shop's own coordinates, the real document as a texture on a sheet, the real waveform of the real meeting. This is what makes the film theirs and nobody else's.
4. **The product is rebuilt in 3D from their photos, once, as a shared kit.** One agent made 26 bonbon designs matched to their photos, the book box, the logo traced from their own file, their fonts (`/bulk3/runs/bonkers/kit/`, manual KIT.md). Every shot imports it, so nine agents made one product.
5. **Type is an object in the scene, and there is little of it.** Extruded letters with dark sides flying down Fifth Avenue ahead of the camera; cap height at least 6 % of frame height; readable 1.5 s. The 36 s film has five short lines, all the shop's own words. Before the tender: at most 2 labels on screen, at most 5 words each, no sentences.
6. **The camera flies through or into the thing, and frame 1 already moves.** Speed ramps, dolly-zooms, shake on impacts, real depth of field and motion blur. Rule in the brief: "bold, never a timid drift".
7. **Shots hand over to each other.** The dive ends inside the coral glow and the next shot starts on a coral frame; a dark bonbon blacks the lens and the next shot opens from black; the box cover shuts to red and the logo lands on red. There are no cards between shots.
8. **The timing track comes first and the picture is built to it.** Sweets: the music was chosen before a single shot existed; every shot is exactly 4.0 s = 2 bars = 96 frames; impacts sit on beat frames (1, 13, 25, ...). Before the tender: the narration was recorded first with a start time for every word, and every visual event lands on the word that names it.
9. **One agent per shot, all at once, with a director who looks.** The director writes the idea, the shot table and the hand-over frames, then reads the sheets and orders the weakest second fixed by name (BOARD.md 15:08: "a small Earth pinned in the middle of flat black with type under it ... Earth at least 75 % of frame height, off-centre, the camera never still"). Nobody finishes early: after finals each agent keeps re-rendering the weakest second of its own shot until WRAP. Shots went through 6 to 12 versions.
10. **A full rough draft early, then finals.** Whole shot at half size and 16 samples by minute 30, so the edit exists from the start; then stills of every look change; then finals. Each agent opens every still it renders.
11. **A render farm sized for looking, not for one render.** Sweets: 5 rented GPU machines (USD 24.57 an hour together) plus arctic-cycles, 4 s a frame, 96 frames back in under a minute, peak 265 frames a minute, through one command (`rr anim shot.py 1-96 OUT`). Before the tender: 24 Fly machines, at most 60 s a frame. Fast frames are what allow 10 versions of a shot.
12. **A frame budget.** At most 8 s a frame (Sweets) or 60 s (Before the tender), measured on the first still; motion computed in Python and keyframed, no baked simulations.

## Sound

1. **Music leads when nobody speaks.** Sweets has no voice. One track, picked from several candidates (French filter house, 120 BPM, ElevenLabs Music v2.5): hit on frame 0, drop at 8 s (24.7 dB step), break and riser 20 to 24 s, second and bigger drop at 24 s (40.5 dB step), final hit at 32 s, ring-out. Each drop is a picture event: the bonbon burst, the rain on Manhattan.
2. **Effects come from what is seen.** Every shot agent wrote `events.json` with the frame of each physical event ("f49: dome slams down in front of the lens, hit hardest here"). The mix placed 72 of them in 36 s, two a second: braams on the three big hits, a tick for each of 12 bonbons landing in the box, a swish for each brush stroke, impacts for each giant bonbon.
3. **In a pipeline film the voice talks over 60 to 80 % of the running time and the music is held 12 dB under it,** so the drop is never heard at full level. The effects are a tick or a whoosh on scene changes.
4. **When there is narration (Before the tender), the picture is cut to the words**, and each sequence gives a cue list of its sound moments for the mix.

## Why the pipeline films come out as slide decks

1. **The brief asks for one.** FILM_AGENT.md section 6 is a table of cards (claim, product, proof, price, end card). Section 2 says "a plain complete film beats a beautiful half" and "stop early if the film is good; do not fiddle". Section 5 says "Effects: few ... nothing on every cut". 0.4 asks for 25 to 40 spoken words. Rule 0.7 (epic) sits on top of these and they still stand, so agents follow the table.
2. **The material is their website.** The agent starts from screenshots, their button and their page colours, and gives back the page with motion. There is no shared 3D kit to start from, so 3D means starting from zero inside 18 minutes.
3. **One agent, and it stops.** Median 18 minutes of a 70 minute cap and 49,000 tokens out, against 12 agents for 64 minutes.
4. **The critic passes them.** 1,694 of 1,932 judged films passed, median score 7.71. Its words for a film of photos in boxes: "a restrained, on-brand film built from real photos with every claim backed ... it ships as it is". The slideshow rule fires when under half the shots move, and a slow push on a photo counts as moving. The critic never sees a best film next to the one it judges.
5. **Generated shots are small.** The LTX takes are a product photo that breathes, placed in a box under a headline. None is a full-frame hero shot.

## Making a pipeline film the same way

1. A director agent per film writes the one idea, a table of 4 s shots on bar lines with hand-over frames, and picks the music first.
2. A shared 3D kit in the repo, lifted from `/bulk3/runs/bonkers/kit` and the Viran kit: Earth, a real city from building footprints at the business's own coordinates, a studio table and light rig, 3D type and a logo traced from their file. Per business only the product is new.
3. One agent per shot in parallel, a board, and no finishing before the cap.
4. No voice, or one line of under 8 words; effects from each shot's events.json.
5. The critic judges the film's contact sheet beside the Sweets sheet, and fails a film whose frames are mostly flat ground (measured: over 35 %) unless the idea needs it.
6. Cost per film as measured on Sweets: about 13 agent hours and about USD 25 of rented GPU for 36 s. The night run made 170 films an hour with one agent each; this is for the films that matter (warm leads, the hero, the ones we post).
