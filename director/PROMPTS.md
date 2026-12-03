# Prompt guide for video model shots (director lane)

Kept current from what the render lanes really produce. The storyboard step reads this file on every run, so a line added here changes the next storyboard.
"Seen" = I looked at the frames (strips in RUNS/review/director/). "Prior" = known behaviour of these models, not yet confirmed on our machines.
Updated 11:40 UTC with: the blender lane's verified hero (seen: RUNS/review/blender/hero-styles.jpg), six films judged again with the stricter gate (frames seen: kaffaroastery, naritea), and the independent review of the lane.
Sources (10:47 UTC): our own renders of storyboard shots through `factory/shots.ts` (kaffaroastery s2 blockout through LTX control; kaffaroastery s4 as i2v on LTX twice and on Wan once), Wan 2.2 clips in RUNS/review/wan-serve/clips, LTX-2.3 clips in RUNS/review/ltx-serve, 9 judged Wan candidates in RUNS/learn/round1, and the lane status files.

## What the engines are
- LTX (lane ltx-serve): LTX-2.3 22B distilled with the IC-LoRA Union control on two B200s. 24 fps, 8k+1 frames (73 = 3 s, 97 = 4 s, 121 = 5 s), 720p, then upscaled. Modes: control (blockout + depth in, real scene out), i2v, t2v. Measured: 7 s of GPU per shot, 8 to 46 s wall depending on the queue.
- Wan (lane wan-serve): Wan 2.2 I2V-A14B, lightx2v 4-step, RIFE. i2v only. Measured: 69 s of GPU and 163 s wall for one 4 s shot (two attempts). Ten times slower than LTX: use it as the second take, not the first.
- Blender blockouts (lane blender): 15 presets, 8 product shapes, 11 s per 3 s shot. The preset fixes blocks and camera; the prompt decides what the blocks become.

## Rules that hold for both
1. One shot, one move. Name exactly one camera move and at most one thing that moves in the scene.
2. Describe what the camera can see, not what the ad means. Materials, light direction, what moves, how fast.
3. Never ask for text, logos, lettering or labels, and never describe what a label says. Seen (LTX t2v bottle, LTX control 916_depth: "COCL GRMES"): the model paints a label anyway and the letters are gibberish. In a blockout say "plain, unprinted surface" for every product and prop.
4. No people, faces or hands. Seen (Wan i2v, a hand holding a can): the can turns with the hand and the brand name slides off.
5. No new objects entering. Seen (Wan, "life" motion): leaves appear that were not in the first frame.
6. Every blockout and i2v prompt ends with the storyboard's look.prompt_style sentence, word for word. For i2v the style sentence must describe the light and background the photo already has: the model moves the picture toward the words (see i2v below).
7. Negative prompts are weak. Seen (LTX control): "marble" was in the negative and the tabletop still came out veined like marble. Say what the surface is ("honed black slate, no veins") in the prompt itself.

## Blockout through LTX (mode control): the route that works
Seen (kaffaroastery s2, preset tabletop-push-in, product cup, RUNS/review/director/kaffa-s2-1-blockout.jpg and kaffa-s2-2-ltx-control.jpg): the cup, the board and the wall stay exactly where the blocks are, the push-in is the blocked push-in frame for frame, the board became a walnut board with roasted beans, steam rises from the cup, the light is the dark roastery light of the prompt. It reads as a real photograph for all 3 s. No text was invented because nothing in the prompt had a label.
- Pick the preset for its camera move and its blocks, then write for exactly those blocks: the product block first, then what is left, right and behind, then the light, then the one thing that moves, then the camera move of the preset, then the style sentence. 60 to 110 words.
- Say what each block becomes ("the low board on the left is a walnut board with a heap of roasted beans"). The model sees depth, not meaning. Blocks under about 3% of the frame height are reinterpreted freely.
- The push-in presets end with the product filling the frame (seen: the cup is 80% of the frame width in the last second). Do not promise context at the end of the shot, and do not put an overlay over the middle of the frame in the second half.
- The camera in tabletop presets is at eye level: the inside of a cup or a bowl is not visible. Write steam, not "black coffee in the cup".
- The product in a blockout is a stand-in by shape: it will not be their packaging. Use blockouts for cups, loaves, bowls, vases, bouquets, beans, counters, shelves, streets. Where the product must be this exact package, give the real photo as source_image (LTX reference) and still say "plain, unprinted".
- State the light direction of the look; the blockout light is neutral.

## Image-to-video from a real photo (mode i2v)
Seen (kaffaroastery s4, a foil coffee bag packshot on white, the same photo three times):
- LTX, prompt with a dark style sentence and "slow push-in of about 8 percent" (kaffa-s4-ltx-i2v-packshot.jpg): the label stayed sharp and readable for 4 s, but the white background faded to grey and then black, and the camera pulled back instead of pushing in.
- LTX, prompt saying the background stays white and the same push-in (kaffa-s4-ltx-i2v-pushin-garbled.jpg): the camera crashed into the bag within a second and the small print turned into invented letters. Unusable.
- Wan, the first prompt (kaffa-s4-wan-i2v-packshot.jpg): the bag stayed small in a tall frame, a warm beam of light crossed a wall that darkened from white to grey, the big name stayed right, the small print changed (a "3" became an "8"), the red shifted toward orange.
What follows from that:
- A packshot on white or on a flat colour is not an i2v source for the hero. Three takes gave three different films, and none kept both the background and the label. Use mg for it: the real photo cut out on the palette background with a designed move and a light sweep. The label is then pixel-true. Name i2v only as the alt.
- i2v is for photos that already sit in a real scene with real light (a table, a counter, a shelf, a shop). Then the style sentence agrees with the photo and nothing has to change.
- Never write "push-in" for LTX i2v on a product with print. Write "the camera is locked off; the product fills the same part of the frame from the first frame to the last" and let light, steam or a pour be the motion.
- Large type on packaging survives 4 s when the camera does not approach; small print does not survive any take. Do not frame a shot around small print.
- Describe the photo's own background and light in the prompt. Words about another background or grade are executed: the model repaints the scene toward them over the clip.
- Seen (Wan, 9 judged clips): "orbit" pulls far back and invents a new background. No orbits in i2v; an orbit is a blockout.
- Seen (Wan): dark, low-contrast photos come out murky. Pick bright, clean photos; the grade is the editor's job.
- Source photo: at least 800 px on the short side, subject large, no hands or faces, and a 9:16 crop that keeps the whole product with air around it.
- 3 to 4 s. Shorter is safer. Always plan two takes for an i2v shot (alt route or a second seed); `bun director/cli.ts pick SLUG SHOT_ID` keeps the better one.

## What the gate caught in our first four real films (apply to every storyboard)
From `bun director/cli.ts critique` on kaffaroastery, ekberg, kakkugalleria and opalwhiteatelier, 10:32 to 10:50 UTC:
1. A hook quote that names a thing must be paid off. Seen (ekberg): the quote promises korvapuusti and no cinnamon roll appears in the film. Pick a quote whose subject is in a photo we use, or pick another quote.
2. A price or a product name sits on a shot that shows that product. Seen (opalwhiteatelier): a price card for pearl earrings and no earrings anywhere.
3. A type-only hook on a blank field gives a thumb nothing (hook scored 4). Put the words over a moving image of the product, or cut the image in under the card inside the first second.
4. A blockout product must really be one of the eight silhouettes. Seen (opalwhiteatelier): an opal ring through a blockout came out as an eyeball on a stick. Jewellery, flowers, garments, detailed pastry and anything small or intricate are never the product block: use i2v from their photo or mg.
5. A blockout with nothing of theirs in it reads as stock footage. Seen (kaffaroastery s2): three seconds on a generic black cup. At most one such shot per film, at most 3 s, and prefer a blockout that takes their real photo as reference.
6. i2v shots came back almost frozen (ekberg hero, kakkugalleria hook). With the camera locked, the one motion must be named, visible and start at frame 0: "a soft highlight crosses the glaze from left to right within the first 1.5 seconds", "steam already rising drifts to the right".
7. Reflective floors repeat the label as garbled print. Seen (kaffaroastery hero): "290g" in the reflection of a 250 g bag. Write "on a matte surface with no reflection" in every i2v and blockout prompt with packaging.
8. Do not use the same photo in two shots (ekberg used one room twice; it read as filler).
9. Overlays never sit over the product, and the end card says the business name once (logo or type, not both).
From the second round, 11:28 UTC (ekberg, kaffaroastery template and studio cuts, naritea, muroleceramics, creem), with the stricter gate:
10. A blockout hero invents the product. Seen (naritea s5): the hero cup came out as a ribbed plastic party cup with a lace collar; (muroleceramics s4): the vase silhouette drifted taller in an invented sunlit set. The hero is always the real photo (i2v or 3d).
11. Wan i2v with a moving camera changes the object. Seen (naritea s4): a plain white bowl became a patterned cup with a handle while the camera tilted. Lock the camera; let steam or light move.
12. A photo that shows another product than the one the film sells breaks the film. Seen (kaffaroastery s2): the blue Aina bag on orange inside a red Christmas-coffee film. One product line per film; every photo is of it or of the place.
13. Their own campaign line in Finnish ("JOULUKAHVI ON TÄÄLLÄ!") on screen with no English fails the gate. Give the English next to it, or use the product name alone.
14. A rating count that the dossier states twice with different numbers (3552 and 3,643) is rejected by the claims check. Show the rating without the count.

## The 3d hero (Blender relief of the real photo): the route for packshots
Seen (RUNS/review/blender/hero-styles.jpg, a black foil coffee bag with a gradient label, three styles): the label is the photo's own pixels and stays sharp and correct in every frame, the foil keeps its real creases, the bag stands in a cove in the palette colour with a soft floor glow, and the small arc gives real parallax. It reads as a studio product shot. The fourth strip (a group photo of people) shows the failure: the cutout takes whatever is the subject, so people float in a void.
- Use it for one packaged product, whole in frame, on a plain background: bags, boxes, bottles that are not transparent, tins, jars with a label, a tea brick, a loaf on white.
- Never for people, rooms, food on a plate seen from above, several products, glass or liquids.
- Styles: studio-orbit (the safest: about 12 degrees each way), pedestal-reveal (dark set, the product comes out of shadow: good on the drop for a dark look), macro-sweep (starts close on the label: only when the label is large and sharp in the photo).
- 3 s, about 85 s to render when the A100 is free: one or two per film, not five.
- This replaces "packshot hero as mg" for packaged goods. mg with the cutout stays the alt.

## A packshot in motion graphics (mg)
Seen (naritea s2 and s3, jadelino s3): the photo sat as a small white rounded card with a drop shadow on a pale page. It read as a web page thumbnail, and the gate marked it down.
- Write the mg prompt as: the product cut out of its photo, FULL BLEED on the look's background colour, 60 to 70% of the frame height, a soft contact shadow under it, one slow light sweep, scale 100% to 106% over the shot.
- If the cutout would leave a white fringe (hair-thin leaves, lace), say "multiply the photo onto the background colour" instead of a cutout.
- Never a framed tile, a rounded card or a polaroid.

## The first second (the gate scores the hook 4 or less otherwise)
Seen (kaffaroastery studio cut, 0.0 to 2.0 s): the quote in huge yellow type on a black card, not moving for two seconds, beans only at 2.0 s. The type is strong and the card still gives a thumb nothing to watch. Seen (ekberg): the words still building at 1 s over flat green.
- Shot 1 is moving footage of the real product: i2v from a real scene photo, or the 3d hero of the packshot.
- The hook words are an overlay on that shot from frame 0, complete by 0.6 s, in the image's own negative space (overlay.place top or bottom).
- The product the words name is in that shot. A hook about cinnamon buns opens on the cinnamon bun.
- No type-only card before the product. A type card may come later, as a turn.

## The pour preset and other self-moving objects
Seen (naritea s1, blockout preset pour, no photo, RUNS/review/director/naritea-critique-first-second.jpg): the room, the table, the light and the stream of tea look real, and the pouring vessel is a black bottle that hangs in the air and tilts by itself for 1.5 s before any tea falls. With hands forbidden, a vessel that pours has nothing holding it.
- In a pour, the vessel enters from the top edge and is cropped by it, already tilted at frame 0, with the stream already falling. Never a whole vessel in mid-air.
- Or let the stream alone enter from the top edge ("a thin stream of tea falls from above the frame into the cup").
- The same holds for anything that would need a hand: a lid lifting, a bag tipping, a knife cutting. Do not ask for it.

## Which route for which shot
- Hook (shot 1): i2v from the most striking real scene photo of the product the hook is about, the words over it from frame 0. For a packaged product with only packshots: the 3d hero as shot 1 is allowed, with the words in the top third.
- Hero on the drop: 3d for a packshot; i2v from a real scene photo with the camera locked for food, drinks, ceramics, flowers and rooms.
- Atmosphere: blockout through LTX for the place (the table, the counter, the shelf, the street), with their real photo as source_image when the product is in it, or "product_visible": false when it is only the place.
- Proof and end card: Remotion. A price or a rating needs 1.5 s; the end card 2.5 s or more.
- At most one still. Never the same photo twice.

## Words that have worked in our prompts
slow, steady; locked off; rigid; keeps its exact shape; already rising; from the left; shallow depth of field; matte; plain, unprinted surface; nothing else moves.
## Words to avoid
push-in (i2v on packaging), orbit (i2v), cinematic masterpiece, 8k, epic, dynamic, fast, spins, transforms, reveals, appears, text, sign, logo, label reads, and any background or grade the photo does not have (i2v).
