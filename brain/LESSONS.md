# Lessons from the critics (proposed additions to studio/FILM_AGENT.md)

Written by `bun brain/cli.ts cycle`. Every critic must-fix (blocker or major) across all films is clustered; a problem seen in two or more films becomes a rule. The studio lane decides what goes into the brief. Rules are append-only and keep their id (BL-01, BL-02, ...), so a film agent's prompt can be checked for which rules it had.

Source today: 400 must-fixes from 37 films (studio-revise-note, studio-critic, pipeline-critic). Signal: critic score, the stand-in for sales until real owners watch and pay.

## 2026-12-03 11:24 UTC, cycle 2

**BL-01. Build every product shot as image-to-video from a real product photo in assets, never from a blockout scene or a people photo. Ask only for a slow push-in and light or steam, with no new objects and the product's shape, colour and material unchanged.**
- Why: Critics kept seeing invented or generic products: a backpack the shop does not sell, a plain white cup, made-up buns, a floating bottle, a ribbed party cup, a brass hoop, a generic pint. Seen as a must-fix in 19 films (38 notes): ekberg, glasshousehelsinki, goodio, jadelino, kaisancafe, kaiuku, kakkugalleria, leipomovayrynen, levain, lumikajo, naritea, opalwhiteatelier, piilola, slurp, stadinpanimo, studiomuoto, teetao, vegaliciouspastry, xocolab.
- Check before you call it done: Put the first, middle and last frame of each generated shot next to its source photo, and regenerate if the product differs in shape, colour or material, if anything new appears, or if anything floats.
- Status: in the brief since 11:53 UTC (studio/FILM_AGENT.md points every film agent at brain/LESSONS.brief.md).

**BL-02. Before you build, write down the look: the brand typefaces, the accent colour hex, the background and the light direction. Use only these in every shot, including the URL typeface, and keep one grade from first shot to last.**
- Why: Critics kept seeing serif and monospace type in place of the brand fonts, a teal accent where the palette says gold #B08D57, white packshots in dark films, dark amber shots in white films, and an orange tint. Seen as a must-fix in 21 films (38 notes): ekberg, glasshousehelsinki, goodio, goodlifecoffee, helsinkiflowerstudio, kaffaroastery, kaisancafe, kaiuku, kakkugalleria, leipomovayrynen, lumikajo, muroleceramics, myomy, naritea, opalwhiteatelier, papu, piilola, slurp, stadinpanimo, studiomuoto, teetao.
- Check before you call it done: List every font and colour hex in your code against the look, then lay one frame from each shot side by side and confirm they share the same background tone, light direction and grade.
- Status: in the brief since 11:53 UTC (studio/FILM_AGENT.md points every film agent at brain/LESSONS.brief.md).

**BL-03. Never put type, a price pill or a gradient over the product or its label. Frame the product in one part of the frame and set the type in the empty part, for example the upper third between 15% and 40% of frame height, or on a flat band in a look colour.**
- Why: Critics kept seeing dark or white gradients that buried the product, and lines of type sitting on vases, cakes, bags and labels. Seen as a must-fix in 10 films (15 notes): ekberg, glasshousehelsinki, kaffaroastery, kaisancafe, kakkugalleria, kukkagarden, lumikajo, myomy, studiomuoto, vegaliciouspastry.
- Check before you call it done: On every frame with type, mark the product and the type and confirm they do not touch, and that no gradient darkens or washes out the product.
- Status: in the brief since 11:53 UTC (studio/FILM_AGENT.md points every film agent at brain/LESSONS.brief.md).

**BL-04. Keep the whole product and its full name in frame for the whole shot. Do not scale a photo past its own pixels: place a small photo at about 75% of frame width on a look-colour ground, and keep the push-in to 4 to 6% (15% at most).**
- Why: Critics kept seeing tight crops of small photos (1200x806) that turned cakes into soft brown texture, and crops that cut a sign to 'YOMYM' or pushed a product name off the bottom. Seen as a must-fix in 14 films (27 notes): cafetoria, goodlifecoffee, kaisancafe, kaiuku, kakkugalleria, klaush, leipomovayrynen, lumikajo, myomy, slurp, stadinpanimo, studiomuoto, vegaliciouspastry, xocolab.
- Check before you call it done: On the first and last frame of each product shot, confirm that the full outline and the full name are visible and sharp, and that the photo's scale in your code is not above 100% of its native size.
- Status: in the brief since 11:53 UTC (studio/FILM_AGENT.md points every film agent at brain/LESSONS.brief.md).

**BL-05. Start on the real product at frame 0, already in its final crop and grade and already moving. Do not open on a bare type card, a flat colour or raw photo frames, and make the motion clear within 1.5 s, for example a light sweep or a 5% push-in.**
- Why: Critics kept seeing first seconds that were a flat green card, a bare type card, a hook that looked like a still photo, or a jump at 0.2 s that read as a glitch. Seen as a must-fix in 20 films (28 notes): cafetoria, ekberg, goodlifecoffee, heavenlytreats, helsinkiflowerstudio, kaiuku, kakkugalleria, keenable, leipomovayrynen, lumikajo, opalwhiteatelier, papu, piilola, ryechocolates, slurp, stadinpanimo, studiomuoto, vegaliciouspastry, verda, xocolab.
- Check before you call it done: Export frames at 0.0, 0.2, 0.5 and 1.0 s and confirm that the product is in all four, that crop and exposure do not jump between 0.0 and 0.2 s, and that 0.0 and 1.0 s look clearly different.
- Status: in the brief since 11:53 UTC (studio/FILM_AGENT.md points every film agent at brain/LESSONS.brief.md).

**BL-06. Make the end card at least 2.5 s long with the business name spelled out in type, the URL at 44 px or larger, and the CTA. Bring all three in on the first beat and hold them still for at least 2 s, with white or near-black text at strong contrast (2.3 to 1 failed, so aim for 4.5 to 1 or more).**
- Why: Critics kept seeing end cards with only a logo mark or a faint script logo, a CTA readable for under a second, and pill text at about 2.3 to 1 contrast. Seen as a must-fix in 16 films (33 notes): cafetoria, ekberg, goodlifecoffee, helsinkiflowerstudio, jadelino, kaffaroastery, kaisancafe, kaiuku, leipomovayrynen, lumikajo, piilola, stadinpanimo, studiomuoto, teetao, vegaliciouspastry, xocolab.
- Check before you call it done: On the frame 2 s before the film ends, confirm the name, URL and CTA are all fully visible, then measure the URL height in pixels and the text-to-background contrast.
- Status: in the brief since 11:53 UTC (studio/FILM_AGENT.md points every film agent at brain/LESSONS.brief.md).

**BL-07. Use the exact photo the storyboard names for each shot, and use each photo in one shot only. If you must swap a photo, change the storyboard and the line of copy with it.**
- Why: Critics kept seeing shots built from a different photo than planned, so lines landed on the wrong subject and the same product or room showed up twice. Seen as a must-fix in 11 films (16 notes): cafetoria, glasshousehelsinki, heavenlytreats, helsinkiflowerstudio, kaiuku, kukkagarden, myomy, perhonpanimo, piilola, ryechocolates, stadinpanimo.
- Check before you call it done: Write a table of shot to source file from your code, compare it line by line with the storyboard, and confirm that no file appears twice.
- Status: in the brief since 11:53 UTC (studio/FILM_AGENT.md points every film agent at brain/LESSONS.brief.md).

**BL-08. Give every shot motion you can see for its whole length: a slow eased push-in of about 5% scale, or a light band moving across the product. For photos with people, do not use a video model: add a 3% push-in and a small sideways drift in the edit.**
- Why: Critics kept seeing shots that sat still for 2 to 6 seconds and read as a slideshow, including image-to-video clips whose frames were identical. Seen as a must-fix in 28 films (69 notes): boat, cafetoria, ekberg, glasshousehelsinki, goodio, goodlifecoffee, heavenlytreats, helsinkiflowerstudio, kaiuku, kakkugalleria, keramiina, klaush, kukkagarden, leipomovayrynen, levain, lumikajo, muroleceramics, myomy, papu, perhonpanimo, piilola, ryechocolates, slurp, sokeritahti, stadinpanimo, studiomuoto, teetao, xocolab.
- Check before you call it done: Compare three frames from each shot about 1.3 s apart and add an editor push-in if they look the same.
- Status: in the brief since 11:53 UTC (studio/FILM_AGENT.md points every film agent at brain/LESSONS.brief.md).

**BL-09. Make every line of copy match the picture under it. If a line names a product, a number or a press mention, show that product and put the source and the business name on screen with it.**
- Why: Critics kept seeing copy that did not fit the shot: a latte quote over a filter pour and a bag not on the product list, and a press mention that never said the cafe was on the list. Seen as a must-fix in 7 films (9 notes): heavenlytreats, helsinkiflowerstudio, kaffaroastery, kaisancafe, kakkugalleria, lumikajo, stadinpanimo.
- Check before you call it done: For each line, point to the thing in the frame it talks about and to the evidence behind it, and change the line or the shot if you cannot.
- Status: in the brief since 11:53 UTC (studio/FILM_AGENT.md points every film agent at brain/LESSONS.brief.md).

## 2026-12-03 11:41 UTC, cycle 6

**BL-10. Hold no shot or card longer than about 3 s: keep the end card to about 3 s, a quote or proof card to about 2 s, and give the saved time to one more real product photo. After the drop, cut at least as fast as the hook did and never leave one line of type unchanged for more than 3.5 s.**
- Why: Critics kept seeing end cards of 4 to 5.2 s, quote cards of 4 to 4.5 s and one card filling 7.5 s, so the middle and the tail dragged. Seen as a must-fix in 9 films (13 notes): creem, ekberg, goodlifecoffee, kakkugalleria, klaush, leipomovayrynen, lumikajo, slurp, xocolab.
- Check before you call it done: List the length of every shot and card from your cut frames and shorten any over 3 s, then check that the holds after the drop are no longer than the holds in the hook.
- Status: in the brief since 11:53 UTC (studio/FILM_AGENT.md points every film agent at brain/LESSONS.brief.md).

**BL-11. Put every cut and reveal on a beat you can hear, with the hit within 1 frame of the picture change. End the film on a hit that rings out, not on silence or a cut-off loop, and mix to about -14 LUFS with true peak under -1 dB.**
- Why: Critics kept finding hits half a second away from the cut, cuts landing on silence, a dead last second, and tracks nobody had listened to. Seen as a must-fix in 14 films (39 notes): cafetoria, ekberg, goodlifecoffee, kaiuku, kakkugalleria, leipomovayrynen, lumikajo, piilola, slurp, stadinpanimo, studiomuoto, teetao, vegaliciouspastry, xocolab.
- Check before you call it done: Measure per-frame RMS on the final mix: each main cut frame should jump by 10 dB or more, no stretch should read as silence, and the last 0.3 s should hold a hit, then play the whole track through once.
- Status: in the brief since 11:53 UTC (studio/FILM_AGENT.md points every film agent at brain/LESSONS.brief.md).

**BL-12. Set every word to be read on a phone: no text under 28 px tall, lines of copy at 56 px or more, and screen captures cropped to about three lines at 100% of their pixels. Keep type inside 90 px side margins and below y 520, and when the picture behind it is busy, put it on a solid plate in a look colour.**
- Why: Critics kept seeing 18 px terminal text, tiny attributions, headlines running into the top app zone and lines lost over a busy photo. Seen as a must-fix in 10 films (18 notes): cafetoria, goodio, goodlifecoffee, kakkugalleria, lumikajo, piilola, stadinpanimo, teetao, vegaliciouspastry, xocolab.
- Check before you call it done: Shrink each type frame to phone size (about 360 px wide) and read every word, then measure the smallest text height, the side margins and the top edge on the full-size frame.
- Status: in the brief since 11:53 UTC (studio/FILM_AGENT.md points every film agent at brain/LESSONS.brief.md).

## Did it work

First-round critic score, films whose prompt carried no lesson against films whose prompt carried at least one:
- before: 37 films, mean 6.6 {"studio-critic":{"films":14,"first_round_mean":6.54},"pipeline-critic":{"films":23,"first_round_mean":6.65}}
- after: 0 films, mean n/a {}
- verdict: not measurable yet: the rules went into the film agent brief at 11:53 UTC; 7 film agents have read them since, and none of those films has a first-round critic score yet.
