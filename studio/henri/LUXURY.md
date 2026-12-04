# Luxury film brief

For films about a place or an object people pay a lot for: hotels, lodges, Lapland operators, real-estate listings, watchmakers. The run sheet's director's note names this file when it applies. Written 4.12.2026 after last night's films were looked at: they are good social product ads (colour plates, capitals, badges, "SHOP NOW") and that is the wrong film for a lodge at EUR 2,480 a night.

**Where this brief and `FILM_AGENT.md` disagree, this brief wins.** It replaces section 0.3 (every word animated, no hold over 0.4 s), section 0.5 (generated shots where real footage would be) and the order "vertical first". Everything else in `FILM_AGENT.md` stays: two cuts, the business's own language, nothing invented, 12 to 20 seconds at 30 fps with sound, `verify --mix`, looking at your own frames.

## 1. The film in one paragraph

Twenty seconds that feel like the place. Six or seven real shots of their own, each held long enough to breathe, cut on the music. Almost no words. The sound of the place under a quiet score. One offer line and their name at the end. A viewer should not notice the editing; the owner should think "that is us, on our best day".

## 2. Material: their own footage first

Look in `BIZ/footage/` before anything else. The render agent fills it (`src/` the downloaded files, `SOURCES.md` where each came from and whether the owner has said yes to its use).

Order of preference:
1. Their own video: the media bank, the hero video on their site, their YouTube or Vimeo. Highest resolution there is.
2. Their own photographs, moved gently (section 4).
3. A generated shot made from one of their photographs, under the limits in section 4.

Never: stock footage, footage of another property, a generated room, view, building or landscape that is not in their own picture.

**Choosing shots.** Cut every source into its scenes and make a sheet per source (`bun REPO/studio/tools/look.ts FILE --n 24`). Pick for light and stillness, not for action. Reject a shot that has: a face a person could be recognised by (the critic stops the film for it, and nobody in it has agreed to an ad), burned-in titles, logos of others, a date, a visible shake or zoom you cannot cut around, a season that is not the one the film sells. Backs, silhouettes, hands and small figures in a wide landscape are fine. Write the choice into `MAKING.md`: source file, in and out time, why.

**Their sound is never used.** Music in their videos is licensed to them for that video. Strip every source's audio and build the sound yourself (section 6).

## 3. Shape (20 s; cut points land on the music's own phrases)

| time | what | words |
|---|---|---|
| 0 to 3 s | The widest, most striking shot they have, already moving at frame 0. The place before any person. | none |
| 3 to 6 s | Arrival or scale: a sled, a path, a door, a small figure. | at most one line |
| 6 to 13 s | Two or three shots of what it feels like inside: fire, steam, glass, linen, a table, a hand on wood. Cold outside against warm inside is the feeling to cut on. | at most one line in all |
| 13 to 16 s | The one moment they are known for (the aurora through the roof, the view from the terrace, the dial under the loupe). The longest hold of the film. | none |
| 16 to 20 s | End card over the last shot or on their own ground colour: their mark, the offer line, where to book. | section 5 |

Fewer shots held longer beats more shots. If a shot is beautiful for five seconds, give it five and drop another.

## 4. Picture

- **The wide cut (1920x1080) is the master for these films** and is finished first: it is what goes on their site, their lobby screen and their YouTube. The vertical cut is laid out again from the same shots, not cropped by default: from a 4K source a vertical window is full resolution (take 1215x2160 and follow the subject); from a 1080p source a vertical crop is soft, so there use a photograph, or the footage in a frame with their ground colour and the type beside it.
- Speed: real time or slower (80 to 100 %). No speed ramps, whips, shakes, glitches or flashes. Cuts are straight cuts or dissolves of 8 to 16 frames; one dissolve style in the whole film.
- One grade across every shot so sources from different years sit together: match black level and white balance first, then a restrained look. Do not crush snow to grey or skies to teal.
- A photograph moves by a slow push or drift of 3 to 6 % over its hold, or by depth (cut out foreground, move layers at different speeds). This is the honest way to move a still.
- **Generated video is a small touch on their own still, never a new picture.** Allowed: weather and light inside the frame they shot (snow falling, aurora drifting, steam, a flame, water) with the camera still or on a slow push. Send it image-to-video from their photograph, describe the photograph exactly, ask for one motion. Then put the take beside the photograph: anything that is in the take and not in the photograph (a window, a lamp, a second building, a person, another dial) means the take is thrown away. No text-to-video for these films.
- At least half of the picture shots must really move (the critic fails a film as a slideshow under that), so a film built from photographs alone needs depth moves or the small generated touches above on most of them.

## 5. Words

- Twelve words on screen at most before the end card, in one or two lines across the whole film. Their own line from their site, verbatim, if they have a good one.
- Their own typeface where the capture shows it; else one quiet serif or grotesk, regular weight, set small (wide cut 44 to 64 px, vertical 48 to 72 px), sentence case or their own casing. Letter-spacing only on small capitals.
- A line fades or rises 12 px in over 12 to 16 frames, holds, and leaves the same way. No plates, bars, boxes, badges, underlines, counters, typed-on text, price tags or emoji. No scrim: place the line where the picture is already calm and dark or light enough, or choose another shot.
- A price appears once, on the end card, exactly as their page states it, or not at all. Every number, date and name must be in `dossier.json` or on their captured page.
- End card: their mark as they draw it (never redrawn or generated), one offer line, the address to book at. It builds in two calm steps and then holds for 2.5 s or more.

## 6. Sound

- A score that leaves room: piano, strings, a pad, a single guitar. Slow (60 to 90 bpm), no drop, no drum kit, no riser. Ask the audio lane for it in those words and take the cut points from its phrases.
- The place itself, low under the music, on what is seen: wind over snow, runners on a trail, a fire, a door, water, a kettle, footsteps on wood. Each begins a few frames before its picture and is never louder than the music.
- Voice: none by default. A voice is right only when their own line carries the film; then one sentence, unhurried, in the film's language, in a voice that sounds like a person and not an announcer.
- The film must be complete with the sound off, and better with it on.

## 7. Before you say it is finished

Look at every second of both cuts at full size and answer in `MAKING.md`:
1. Is every shot theirs, with its source named? Is there a recognisable face anywhere?
2. Does the first second move, with nothing on it but the place?
3. Count the words. Count the fonts (one). Count the kinds of transition (two at most).
4. Is anything on screen that their own page does not say?
5. Would this look at home on their own site next to their own photography? If any shot or any line would not, take it out.
