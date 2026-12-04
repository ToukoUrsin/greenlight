# Listing film brief (real estate)

For every film of a property for sale: Sotheby's, Bo LKV and every listing after them. Written 4.12.2026 14:40 EET on Touko's order. Read it after `LUXURY.md`. **Where this brief and `LUXURY.md` or a run sheet disagree about how the picture moves ("photographs only", "a slow 3 to 5 % push", "generated video is only a small touch"), this brief wins.** The client's own rules still win over everything (section 5).

## 0. Touko's words (4 Dec, 14:30 EET)

"for the realestate ones send like instruction to really get the 3d realestate pictures to use and do stuff with them and use those some how not just pictures and so on they should be epic"

"like really think about what a top realestate thing would look like like drones shots showing the buildings moving inside so on and so on"

What failed: listing photographs in a row, each with a small push. That is a slideshow, however well graded. A buyer of a EUR 4M house has seen a real listing film: a drone comes in over the water, finds the house, and a camera walks through the rooms. Ours has to be that film, and better designed.

## 1. The film is one journey through one real place

The camera never stops and never teleports: from the air, to the building, through the door, through the rooms in the order a person would walk them, out to the view, and back to the air.

| part | 15 s film | 60 s film | the shot |
|---|---|---|---|
| The place from the air | 0 to 3.5 s | 0 to 10 s | A drone high over the sea, the shore or the roofs, already moving at frame 0, flying toward the property. Where it is before what it is. |
| The building | 3.5 to 5.5 s | 10 to 18 s | The drone finds the house: a descent past the treetops, a slow arc around it, or a top-down that turns and rises. The whole building in frame. |
| Going in | 5.5 to 7 s | 18 to 24 s | The threshold: toward the door or the glass and through it. Cut on the movement so outside and inside feel like one move. |
| Through the rooms | 7 to 12 s | 24 to 48 s | A gimbal walk: forward down a hall, sideways past a door frame or a column so the foreground crosses the background, up a stair or a double-height wall, toward a window until the view opens. Two or three rooms in 15 s, the whole route in 60 s, in the order of the floor plan. |
| The one detail | (inside the above) | 48 to 52 s | Stone, a tap, oak, a fireplace: close, shallow focus, the focus travelling. |
| Out and up | 12 to 15 s | 52 to 60 s | Out onto the terrace to the view, or back from the lit house rising into the air. The widest frame is the last frame. |

Every shot has real camera travel: things near the lens move across things far from it. A flat picture that only grows is not a shot.

## 2. First get everything that has depth in it

Before any design, collect all of this into `BIZ/footage/` and list it in `SOURCES.md`. Look for it yourself; do not trust a note that says "photographs only".

1. **The listing's own film.** Most premium listings have one, with real drone shots and a real walk-through. On sothebysrealty.fi it is the "Video-esittely" link on the listing page (a youtu.be address in the page source); for other brokers look on the listing page, the broker's YouTube, Vimeo and Instagram, and the same listing on etuovi.com and oikotie.fi (there also "virtuaaliesittely": a 3D tour). YouTube refuses the box, so go through the home address: `uvx yt-dlp --proxy socks5://127.0.0.1:1084 -S "res,fps" -f "bv*" -o "BIZ/footage/src/yt-%(id)s.%(ext)s" URL` (1083 and 1082 are the other two home machines).
2. **The floor plan** ("Pohjapiirros", flagged `floorPlan: true` in the page source) into `BIZ/footage/plan/`. It is the map of the journey and the scale of the rooms.
3. **Every photograph at the largest size**, the aerial ones and the plan-like ones too.
4. **Where it stands:** the coordinates are in the page source (`lat`, `lon`). The cities publish a photographic 3D mesh of every building, tree and shoreline as open data: Helsinki https://hri.fi/data/en_GB/dataset/helsingin-3d-kaupunkimalli (CC BY 4.0), Espoo https://hri.fi/data/en/dataset/espoon-verkkomalli. Take the tiles around the address. The credit the licence asks for goes in `MAKING.md` and in the delivery note, never on screen.

Already on disk (fetched 4.12. 14:36 EET):
- `hiiralankaari-24`: `footage/src/yt-OpiBtrHXlNU.webm`, their own film, 60 s, 3840x2160, 25 fps: drone over the sea and Westend, drone down to the house, courtyard, a gimbal through the living hall, kitchen, gallery, bedroom, terrace. Their logo lies over the first and the last seconds. Plan: `footage/plan/plan-1.jpg`. 60.15954505, 24.79827067 (Espoo).
- `krogiuksentie-16`: `footage/src/yt-o61Do8RH2ww.mp4`, their own film, 61 s, 3840x2160, 30 fps: terrace to the sea, top-down drone over the jetty and the house, hall, kitchen, stair, bedrooms, spa, a closing aerial of the Kuusisaari shore. Logo cards first and last. Plan: `footage/plan/plan-1.jpg`. 60.1841748, 24.8624739 (Helsinki).
- `liisankatu-27`, `laajasalontie-67` (Bo LKV): no film found on the listing page or by search; photographs only so far. Look once more on etuovi, oikotie and Bo's channels, then build the air and the walk as section 3 says.

## 3. How each shot is made (take the highest rung that exists for that shot)

**A. Their real drone and gimbal footage of this property.** Nothing beats it. Cut it into its shots (`look.ts FILE --n 24`, then per shot `--motion`), take the seconds without a logo, a title or a person, stabilise, grade, and run it at real time or slower. A 25 fps source goes to 30 fps by interpolated frames, never by repeated ones; look at the result for tearing on window bars and railings.

**B. A new move that starts from a real frame.** When the footage lacks the move the journey needs (the drone going on down to the door, the push through the glass, the rise at the end), make it on LTX-2.5 image-to-video (`--engine ltx25 --mode i2v --priority high`) from a frame of their film or from their photograph: name the camera move first, describe the frame exactly, ask for nothing new. Truth check in section 4, every take.

**C. Real 3D from a photograph.** For a room that exists only as a still, build the room and move the camera in it, on the farm or arctic-3d, never on the box:
- Camera projection (best for rooms): solve the photograph's camera from its vanishing lines, lay in the floor, walls, ceiling and the big furniture as simple geometry at the scale the floor plan gives, project the photograph onto it, and paint in what the foreground hid. Straight lines stay straight, and the camera can travel a metre or more.
- Depth mesh (best for terraces, gardens, views): depth from Depth Anything V2 (the Large model; arctic-3d already runs the Small one in `blender/kit/prep.py`), a dense mesh displaced by it in Blender or three.js, the background painted in behind every foreground edge. Keep the arc small. A stretched edge, a bent window bar or a rubber wall means the shot is thrown away.

**D. A room rebuilt from their walk-through.** Frames of a gimbal move see the same room from many places: reconstruct it (structure from motion, then Gaussian splats, on a GPU machine) and fly a path they never shot. Worth it for the one room the film is about; only after a complete film exists from A to C.

**E. The air when they have no drone footage.** Load the city mesh around the coordinates into Blender and fly the real approach over the real shore and roofs. From high and far, with haze, a long lens and a grade, it holds. It is from aerial photographs of an earlier year and turns soft close up, so end the move before the building fills a third of the frame and go into their real exterior photograph (as C) on a matched move. Use their own aerial photograph as the colour reference.

Rungs A and B together already give a full film for the two Sotheby's listings. C and E carry the two Bo listings.

## 4. True to the property, checked every time

- Nothing is in the picture that is not on the property: put every made shot (B to E) beside their photographs, their film and the floor plan and count: storeys, windows, doors, columns, stairs, the trees and the neighbours, the shoreline. One thing added, moved or missing and the take is thrown away. No invented room, furniture, view or season. The sky, the air and the hour may be directed, as section 8 says and no further.
- One season and one kind of light across the film (hiiralankaari's film is summer, krogiuksentie's is autumn): do not mix their summer drone with a snowy photograph.
- No recognisable person, no number plate, no readable name on a door or a boat.
- Their logo cards and titles are never in our film.

## 5. The client's rules win

- Sotheby's (Soile Goodall, 4.12.): no text of any kind, no speech, no people; exactly 15.0 s; music and quiet room sound only.
- Bo LKV `liisankatu-27`: no voice, no people; at most the address as one small line on the last shot.
- Everything else in `LUXURY.md` stays: wide master first, one grade, straight cuts or one kind of dissolve, no ramps, whips or effects, the sound of the place, masters at 3840x2160 and 2160x3840.

## 6. Before you say it is finished

1. Is the opening from the air and moving at frame 0? Is the last frame the widest?
2. In every `look.ts --motion` strip, does the foreground cross the background? A shot where the picture only scales is rebuilt or cut. At most one held detail, 1.5 s or shorter.
3. Does the order of rooms follow the floor plan?
4. Put your film beside their own listing film (or the best listing film of that broker). Which one looks more real, and which one more designed? Ours must not lose the first and must win the second. Write the answer in `MAKING.md`.
5. Section 4 passed for every made shot, with the source frame named in `MAKING.md`.

## 7. Show it off (Touko, 4 Dec, 14:55 EET)

His words: "add like some extra stuff to our things so they really show it off maybe some music and other stuff no ai voice porpably". Where this section and `LUXURY.md` section 6 disagree ("a score that leaves room", "voice only when"), this section wins. Nothing here may delay a round: the journey of section 1 is complete first, then these go in, the ones a viewer notices first.

- **No voice.** No generated voice on any listing film, also where the client would allow speech.
- **Music made for this film, with a shape.** Not a bed under pictures. Three parts on the journey: the air (one held note, wide and almost empty), the arrival (a piano figure or a low pulse comes in as the building fills the frame and carries through the door), the view (the fullest moment, exactly where the window opens to the sea or the widest frame begins), and a last chord that rings out inside the film's length. `bun REPO/audio/cli.ts score --slug SLUG --seconds 15 --bpm 70 --drop T --tries 4 --prompt "..."` with `--drop` at the second the view opens; write the three parts in that order in the prompt and end it with "No drums. No riser. No vocals." Cut on its phrases (`grid`). Keep the take whose swell lands on the view; a take that plays everything from second 0 is thrown away. The 60 s film gets its own score (`--seconds 60`), not the short one stretched.
- **The sound of the place, shot by shot** (`audio/cli.ts sfx`, placed by `mix`): in the air high wind and far water; coming down the shore itself, water on stone, a far gull; at the threshold a door or the glass sliding, and on that cut the outside air closes into room tone: this one change is what makes the viewer feel they went in. Inside: room air, wood under the move, a fire, water in the spa. On the terrace the wind in the trees opens again. A soft pass of air when a column or a door frame crosses close to the lens. Never a drone motor. Each starts a few frames before its picture and stays under the music.
- **Light as an event, only light that is in their material.** The sun breaking past the roof edge or through the pines, with a real flare where the sun really is in the frame; light crossing a floor; water reflected on a ceiling. If they have a dusk photograph or dusk footage with the rooms lit, end on it: day into the lit house at dusk is the strongest ending a listing film has. How far the sky and the hour may be directed: section 8.
- **A lens.** Focus that travels on the detail shot; haze and a long lens in the air; a soft bloom on glass and water; motion blur on every made shot; one fine grain over everything so footage, 3D and generated shots sit together as one film.
- **Slow motion where something really moves:** water, a curtain, leaves, a flame, at half speed with interpolated frames.
- **One signature move that no other film has,** chosen from what this house is: the top-down drone turning as it comes down until the roof matches the floor plan and we are inside; the camera going through the glass wall from the terrace into the hall without a cut; a rise up the double-height stair hall and on out over the roof to the sea. One per film, and it is the shot the broker will talk about.
- **Where the client allows type (never on a Sotheby's film):** the facts as thin type standing in the picture's own space and tracked to the camera: the address on the last shot; living area, plot and the distance to the shore, each once and small, exactly as the listing states them; a hairline that traces the edge of the plot from the air. On a Sotheby's film nothing is written or drawn over the picture.
- **More to hand over, after the film is approved:** a 6 to 8 s seamless loop of the best shot for the listing page and a story, and five graded stills from the film at 3840 px, in `out/` and listed in `MAKING.md`.

Add to the checks of section 6: with the sound off the film is complete; with it on, the swell is on the view and the door is heard; there is no voice.

## 8. Ten-million-dollar production (Touko, 4 Dec, 15:10 EET)

His words: "and like crazy 10 million dollar production value should look like best hollywood movie out of this world too much, crazy".

This is the bar for the hero cut of every listing film. It wins over every "quiet", "calm", "restrained", "slow", "real time or slower" and "no ramps" in `LUXURY.md` and in sections 1 to 7 above. Two things do not move: the client's rules (section 5) and the property itself (section 4).

**What is ours to direct and what is not.** The camera, the sky, the air, the hour and the sound are ours: any move at any height and speed, cloud, haze, the angle of the sun, golden hour, dusk with the rooms glowing (brokers buy that as "virtual twilight"). The property and what surrounds it are not: no building, room, object, tree, shore or view that is not there, and one season. Every shot with a directed sky or hour is named in `MAKING.md`, and the delivery note to Henri says so in one line, so the broker is never surprised.

**Study first (10 minutes).** Four of the best listing films are in `/bulk3/runs/arctichack/learn/listing-refs/` with sheets and a README: two one-take FPV tours of USD 16M and 79M houses, a golden-hour-to-dusk film of a USD 27M house, and one from Sotheby's International Realty's own channel. Look at them frame by frame and write five lines in `MAKING.md`: what moves, what the light does, how it ends. Then beat them.

1. **Open out of this world.** From orbit: the curve of the Earth, the sun breaking over it with a long horizontal flare, the Baltic and the coast of Finland below (this is Touko's reference frame, `studio/epic-reference.jpg`, pointed at the house). Then one unbroken dive: through the cloud deck, the archipelago, the shore, this roof. About 3 s in the 15 s film, 8 s in the 60 s film. Built as real 3D on the farm: the globe from NASA's Blue Marble and night-lights pictures, the coast from Copernicus Sentinel-2, the last kilometre from the city mesh (section 2), landing in their own aerial frame; real atmosphere at the limb, cloud layers the camera goes through, motion blur. Credits for the data go in `MAKING.md` and the delivery note.
2. **Then one take.** From the end of the dive the camera does not visibly cut. It skims the water low and fast, lifts over the jetty and the trees, drops to the door, goes through it, floats through the rooms, climbs the stair or the tall hall, bursts out over the terrace and pulls up into the sky. Fast between places, slow inside them: speed changes inside the move are the grammar of this film. Join the pieces (their footage, generated moves, 3D) on hidden cuts: a pass through cloud, a column or a door frame wiping the lens, a whip that both sides share.
3. **Light like a set with a lighting truck.** Shafts of sun through the pines and the tall glass with dust in them, a low sun rimming every edge, water light moving on ceilings, wet stone that mirrors the sky, and at the end blue hour: every window glowing, the paths lit, the sea still bright.
4. **Scale in every frame.** Something passes close to the lens (a branch, a railing, a column) while the far distance holds; a long lens stacks the house against the sea; one wide where the house is small in its landscape; one macro where a tap or a grain of stone fills the screen.
5. **Finished like a feature.** One grade with deep blacks that keep their detail, warm highlights and clean colour separation; anamorphic character (oval highlights, a horizontal flare where the sun is) with the frame still full, no black bars; halation, fine grain, shutter blur. Made at 4K.
6. **Scored like a feature.** A full orchestra: low strings and brass under the orbit, half a second of near silence before the dive, low drums and sub-bass as the camera breaks through the cloud, a theme that lifts through the house, the full swell on the last rise. This replaces "No drums" in section 7; still no voice, no vocals, no stock riser. Sound at the same scale: the rush of air in the dive, water at speed, the hush the moment the camera is inside.
7. **Burn the compute.** Every hero shot in six takes or more, the best one kept. After every render three critic passes that put your frames beside the four references and Touko's frame and answer: "would this frame sit in a film that cost ten million, and what gives it away?" Rebuild what gives it away. Tokens and GPUs are not the limit.

**Two cuts go to Henri:** the hero cut made to this section, and the calmer cut you already have as the fallback, each named for what it is. Henri chooses per client. A Sotheby's hero cut still has no text, no speech and no people and is exactly 15.0 s. A round that is due is handed in as it is; the hero cut is built beside it and never holds it up.
