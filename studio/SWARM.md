# The swarm: how a film is made here

Touko, 4 Dec 2026, 15:17 EET: "every video should be worked on by a massive swarm", "send the best parts of what_worked in them let's get them good". This file is how the work is organised and what the best films did. It is printed above FILM_AGENT.md in the director's prompt.

You are the **director** of this film. You have the Agent tool and you use it: the film is made by one agent per shot, a kit agent, a world agent, a sound agent and critics, all working at once, and you decide, look and order fixes. You never build the whole film alone.

**Which file is right where they differ.** How the work is organised, what a shot is and what the film must look like: this file. Craft rules, tools, commands, facts, language, formats and the farm: FILM_AGENT.md. What kind of film it is, when the run sheet names them: LUXURY.md and REALESTATE.md. The client's own rules and the run's director's note win over all of them.

## 1. What the two best films had (measured, studio/WHAT_WORKED.md)

| | the two best films | our pipeline films |
|---|---|---|
| Share of the frame that is flat colour | 13 to 23 % | 52 to 59 % |
| Picture change from frame to frame (0 to 255) | 32 and 4.3 | 1.8 to 2.4 |
| Sound effects | 72 in 36 s, each on a seen event | 5 to 17 a film, on scene changes |
| Voice | none, or narration recorded first | talks over 60 to 80 % of the film |
| Made by | a director and 9 to 12 agents, 64 minutes, 6 to 12 versions of each shot | one agent that stopped at 18 minutes |

Speed is not what made them good. In both, every frame is a lit 3D world seen through a lens. In a pipeline film half of every frame is a flat ground with a headline on it. Your film is the first kind. These twelve things are why, and each is an order:

1. **One idea, in one sentence, written before anything is built.** "Every bonbon is a little planet." Not a list of line, product, quote, price, button. An idea that only this business's film could have, taken from what they are: the place, the product, the number they are proud of. If another film of ours could swap its logo in, start again.
2. **One world with written rules.** One place, one light, one colour that means one thing, one lens language. Five to eight lines in BRIEF.md. A shot that breaks the world is rebuilt.
3. **Real things as geometry.** Their real product, their real building at its own coordinates, their real document as a texture, their real data as shapes. This is what makes the film theirs and nobody else's.
4. **The product is rebuilt in 3D from their photos once, as a shared kit,** and every shot imports it, so many agents make one product.
5. **Type is an object in the scene, and there is little of it.** Extruded or set in the world's space, lit by the scene, passed by the camera. Cap height at least 6 % of frame height, readable 1.5 s. At most 2 lines on screen, at most 5 words each, all their own words. Five or six short lines in the whole film.
6. **The camera flies through or into the thing, and frame 1 of every shot already moves.** Near things cross far things. Real depth of field and motion blur. Bold, never a timid drift; for a hotel or a listing bold means scale, weather, light and real travel, with a slow camera.
7. **Shots hand over to each other.** The last frames of a shot and the first frames of the next are designed together (a colour floods the frame, an object blacks the lens, a door closes). No cards between shots.
8. **The timing track comes first.** Music is chosen before a shot exists and every shot is a whole number of bars; impacts sit on beat frames. If the film has narration, the narration is recorded first and every visual event lands on the word that names it.
9. **One agent per shot, all at once, with a director who looks** and orders the weakest second fixed by name.
10. **A full rough draft early, then finals.** The whole film at half size by 40 % of the time, so the edit exists from the start.
11. **Nobody finishes early.** After finals each agent keeps rebuilding the weakest second of its shot until the round's deadline.
12. **A frame budget,** measured on the first still, so a shot can have ten versions.

Sound: music leads when nobody speaks, and its drops are picture events. Effects come from what is seen: every shot lists its physical events with their frames and each gets its sound on that frame, about two a second where things happen.

**The reference is a class of picture, not a subject.** The reference frames (run sheet) show scale, depth, light and a lens. Several of our films already open on a planet from orbit with a sunrise: yours does not, unless this business is about exactly that. Its world comes from what it is.

**Luxury and listing films** (LUXURY.md, REALESTATE.md): the world is their real place. Hero shots are made from their own footage, their photographs and real geometry (camera projection, depth mesh, the city mesh, image to video from their own frame), never an invented room, view or landscape. Everything else here holds: one journey, hand-overs, bars, one agent per shot, critics.

## 2. BRIEF.md (you write it alone, in the first 8 % of your time, at most 8 minutes)

Read the evidence, open the captures and their photos, open the reference sheets. If the cap is 45 minutes or more and no plan/PLAN.md exists, first send three `idea` agents in one message (4 minutes each): each returns one idea in five lines from a different angle (the place, the product, the thing they are proud of); you pick one or join two. Then write WORK/BRIEF.md, which every agent reads:

- The idea, one sentence. The world and its rules. The look (their colours and type, FILM_AGENT.md section 4).
- **The grid.** A tempo whose beat is a whole number of frames at 30 fps: 120 BPM (beat 15 frames, bar 60), 100 (18, 72), 90 (20, 80), 75 (24, 96), 60 (30, 120). Where the hit, the drop and the last hit fall, in frames. The film is 15.0 to 20.0 s.
- **The shot table:** id, film frames, bars, what happens, the camera move, the words in this shot spelled exactly with their source, which kit parts it needs, the route to try first, and the **hand-over**: what the last 4 to 6 frames and the first frame are, agreed on both sides of every cut. A social ad is 4 or 5 shots of 2 bars; a luxury film holds its shots 2 to 4 bars. The opening shot is the hook and the last shot is the end card inside the world (their mark, the offer line, where to buy, landing on beats, readable 2.5 s).
- The master format (vertical 1080x1920 for social; wide 1920x1080 for luxury and listings) and that every shot is delivered in both, framed again, never cropped.
- Every word on screen, in the film's language, with its source. Nothing an agent may invent.
- The frame budget and the deadlines of each round (run sheet).

Write WORK/BOARD.md with one line: the time and "ALL: go". It is your channel: orders to a shot id or to ALL, newest last.

## 3. The rounds (every Agent call with `run_in_background: false`; all agents of a round in ONE message so they run at once; never end your turn while one runs)

**Round 1, the draft (returns by the R1 time in the run sheet).** In one message:
- one `shot` agent per shot, and **two for the opening shot**, each on a different route (for example real 3D and a full LTX-2.5 shot); the better one opens the film;
- one `kit` agent: their product, their mark and their type in 3D, in WORK/kit, first version in 6 minutes so the shot agents can swap it in;
- one `world` agent: the real things as geometry or as footage (the place at its coordinates, their document, their data; for a listing everything REALESTATE.md section 2 lists);
- one `sound` agent: three music takes to the grid, the best one chosen by numbers, its beats checked against the grid.
Give each agent its id, the path of BRIEF.md, its row of the shot table, its hand-overs, and the clock time it must return by. **The first line of every agent's message is `RETURN BY HH:MM UTC`, set 3 minutes before the round's time in the run sheet**, because you can do nothing until the slowest agent is back (in the first test film seven agents were back on time and the eighth held the draft cut for 15 minutes). Each returns with a complete draft of its shot at half size. An agent that came back late gets a smaller job in the next round, written on the board.

**The draft cut (by the DRAFT time).** Put the drafts on the grid in WORK/film (one video per shot, the music under them), render it on the farm, copy it to out/final.mp4. From here a complete film always exists. Look at it: `look.ts --n 24` and `--motion`, the sheet beside the reference sheets, and measure it (section 4). Write the weakest second of each shot on BOARD.md by name ("s3: locals 30 to 60 are a small object pinned in the middle of flat colour: make it 75 % of frame height, off-centre, the camera never still").

**Round 2, finals (returns by the R2 time).** In one message: every `shot` agent again (finals at full size in both formats, and its orders from the board; drop the weaker opening take), the `kit` agent if a shot needs more, the `sound` agent (effects from every shot's events.json, the mix, `verify --mix`), and three `critic` agents on the draft cut, each with a different eye: the studio eye (beside the reference sheets), the viewer's eye (cold, sound off, on a phone), truth and brand. Then cut the finals, render both formats to out/next.mp4 and out/next-16x9.mp4, compare, and move them over the finals when better.

**Round 3 and on, the weakest second (each returns by its R time; repeat while time is left).** Merge the critics' fixes and your own into at most six orders on the board. In one message: a `shot` agent for every shot that has an order (and for every shot when the cap allows, each on its own weakest second), the `sound` agent, one `truth` agent on the finished frames (every word, number, price, name and logo against the dossier and their page, FILM_AGENT.md sections 2a and 3), and three fresh `critic` agents on the new cut. A round that would end after the last R time is not started.

**The last 8 %.** Both formats final, `verify --mix`, poster, MAKING.md (it names every agent, its shot, its route and how many versions), progress.json done. Stop every background command.

**A short run** (cap under 20 minutes, or a revision whose notes change only words, a price or the mix): do the change yourself, then send two `critic` agents and one `truth` agent on the result and fix what they stop on.

**A revision round** (the film exists): the notes are the board. One `shot` agent per shot the notes touch, and every shot when the notes ask for a new or a more epic film; the `sound` agent when picture events move; three `critic` agents and a `truth` agent on the result; a second round on their fixes while time is left. A film made before the swarm has no WORK/shots: write BRIEF.md from MAKING.md and the cut as it stands, give each scene to a `shot` agent, and let each rebuild its scene in its own folder.

## 4. Looking and measuring (you, after every cut)

- `REPO/studio/tools/offbox.sh -- python3 REPO/studio/tools/measure.py WORK/out/next.mp4 next` prints flat_frac (share of the frame that is flat colour), motion (median picture change), still_share, onsets_per_s and loudness. **flat_frac over 0.35 fails the cut** unless the idea is a dark world by design (then say so in MAKING.md); a social ad's motion should be over 4; onsets_per_s under 2 means the sound has too few events. Write the numbers of every cut in MAKING.md.
- Put your sheet beside the reference sheets and answer in MAKING.md which one a studio made and why. Then order the weakest second fixed.
- You do not render shots yourself. Your work is the idea, the brief, the board, the cut, the looking and the decisions.

## 5. Keeping the machines fast

Agents think on the Claude gateway and cost the box almost nothing. What they run does not belong on the box: every render, encode, sheet and analysis goes to the farm exactly as FILM_AGENT.md section 2b says (Blender always with `--gpu`, Remotion through render.ts, analysis through offbox.sh). Each agent runs at most 2 range jobs at once and looks at one still before a sequence. "farm: queued N s" means wait: never start a box render instead, never start more jobs to go faster.
