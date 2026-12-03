# kit/type: animated type for Greenlight films

Copy the files you need into `WORK/film/src/kit/type/`. Each file is self-contained (only `remotion` + React), typed, driven by
`useCurrentFrame`, with every timing in frames, colours and fonts as props. Works at 1080x1920 and 1920x1080 (pass the font size
for the format: wide headlines 110-200 px, vertical 120-220 px). Inside a `<Sequence>` all frames are relative to the Sequence.
`at` is the beat frame; see each line for whether the move STARTS or LANDS on it. Words must come verbatim from PLAN.md / DEEP.md.

| component | usage | what it looks like |
|---|---|---|
| MaskReveal | `<MaskReveal text={'Sharp.'} at={30} fontSize={200} fontFamily={F} color={RED} exitAt={80} />` (`by="line"` for lines, `accentWords={[2]}`) | Each word (or line) rises out of a hard mask with a small settling tilt, expo-out; first unit LANDS on `at`, then every `stagger` frames. Optional exit: units drop out upward from `exitAt`. |
| MaskReveal `variant="blurDrop"` | `<MaskReveal variant="blurDrop" text="..." at={10} stagger={3} fontSize={100} />` | No mask: each word drops from just above with a blur, 5 f each, 3 f apart (the social-ad word build from motion-notes/3.md R2). |
| Captions | `<Captions words={vo.words} at={0} fontSize={84} color="#fff" activeColor="#111" plateColor="#ffd400" />` | Voice captions, word by word from transcribe's `{word, from, to}` (seconds). Short pages (4 words / 18 chars / pause). Each word pops up with a little back-ease as it is spoken, the spoken word is lit on a tilted plate, the page lifts away when the next starts. |
| Captions `mode` | `mode="cut"` / `mode="pill"` | cut: each word cuts on (1 frame, no motion) on its voice word and the line builds, then the phrase cuts away (motion-notes/1.md recipe 1). pill: the phrase sits in one rounded `plateColor` pill that comes in with blur 8->0 and scale 0.9->1 in 3 f, cut per phrase: for a person speaking on screen. |
| PushHeadline | `<PushHeadline mode="track" items={[{text:'Sharp.',at:12},{text:'Rhubarb\\nCurd.',at:40}]} fontSize={170} height={380} />` | One slot, a run of headlines. Each comes in (track: from wide letter-spacing and blur; scale: from 160 % big; push: from below) and LANDS on its `at`; the next one shoves it up and out (quint in-out), like a strip of film. |
| Counter | `<Counter to={6.95} decimals={2} prefix="£" at={20} dur={32} fontSize={280} />` | Number counts with expo-out, tabular digits (no jitter), a vertical smear while fast, a damped pop when it lands. STARTS at `at`, lands at `at+dur`. Only numbers the plan states; for a price use PriceFlip (a count-up shows false prices on the way). Good for years, counts, percentages. |
| TypeOn | `<TypeOn text="A very good use of rhubarb!" at={10} cps={18} fontSize={90} cursorColor={RED} />` | Typed with a human rhythm (uneven, pauses after punctuation), each glyph lands with a 3-frame pop, a bar/block cursor solid while typing and blinking when idle. Optional `eraseAt` backspaces. `typeOnDoneFrame(...)` returns the frame it finishes. |
| DrawMark | `A very <DrawMark kind="circle" at={8} dur={18} color={RED}>good</DrawMark> use` | Wrap words: a hand-drawn underline / double / strike / circle draws itself (SVG stroke, in-out ease), or `kind="highlight"` swipes a marker block behind them (`textColorTo` flips the word colour as it passes). STARTS at `at`. `dimTo` dims struck words. |
| PriceFlip | `<PriceFlip value="£6.95" at={45} fontSize={200} color="#efe8df" cardColor="#2a1a14" />` | Split-flap price: each character on its own card, the top leaf falls and the bottom leaf lands with a damped bounce, through 2 fast spin digits, right to left, punctuation pops in between cards. The LAST card LANDS on `at` (put the clack sfx there). `from` = an earlier published price only. |
| TextRing | `<TextRing text="RYE CHOCOLATES · RHUBARB CURD · " at={8} radius={420} fontSize={58} color={PAPER}><Img .../></TextRing>` | A ring of their own words around the product (children in the middle): draws clockwise from the top in a conic wipe (expo out) while turning, then keeps turning `degPerSec`. Text is stretched to fill the circle exactly. STARTS at `at`. |
| Smear | `<Smear at={30} color={RED} exitAt={70}><div style={{fontSize:190,color:RED}}>Sharp.</div></Smear>` | A word, line or logo smears in from the side in 6 f (expo out) with ghost streaks, blur and skew that die as it stops, and smears out the other way in 8 f. LANDS on `at`. `color` = the text colour (hex) for the streak. |

Easing used throughout: expo out `bezier(0.16,1,0.3,1)` for entrances, quint in-out `bezier(0.83,0,0.17,1)` for pushes, back-out only on
small pops (caption words, counter landing). Nothing linear.

Tested: stills at four frames and a clip per component in both formats, plus a combined 6 s test (PushHeadline scale -> MaskReveal
-> eased photo wipe -> PriceFlip -> MaskReveal -> DrawMark underline) in `/bulk3/runs/arctichack/review/motionkit/type/out/`
(`clip-Showcase-v.mp4`, `clip-Showcase-w.mp4`); test source with real layouts at 1080x1920 and 1920x1080: `.../motionkit/type/src/Tests.tsx`.

Notes from the tests:
- On a light paper panel use the brand's dark ink or accent; never white type over a light part of a photo, and no dark scrim.
- DrawMark highlight with `textColorTo`: keep `swipe` at 0.98 so the whole word sits on the swipe once it turns light.
- PriceFlip spins at 4 frames per flip so the in-between digits never read as a price; only the real price holds.
- Captions: pass word times from `transcribe`; set `at` to the frame the voice starts in the Sequence (the vo's adelay in frames).
- Wide (1920x1080): put type in a panel x 960-1824 beside the picture, or across a full-bleed picture; sizes 0.9x the vertical ones.
