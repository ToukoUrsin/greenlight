# keel deck (deck2)

Eight presses and an end card, one continuous 3D scene. Works offline from this folder: no network, no CDN.

## Open

    google-chrome deck2/index.html            # file:// works
    # or
    cd deck2 && python3 -m http.server 8000   # then http://localhost:8000/

Press F for fullscreen. If the laptop drops frames, open `index.html?lite=1`:
no bloom, no multisampling, one area light instead of three, half-size floor reflection, pixel ratio 1.
Without it the deck still lowers its own pixel ratio, then drops bloom, when a frame takes longer than 19.5 ms.

Fallback when nothing renders: `keel-deck2.pdf` (one page per press, 1920x1080).

## Keys

| key | does |
|---|---|
| Right, Space, PageDown | next |
| Left, PageUp | back |
| Home / End | first / last |
| Enter | proof overlay for this step: claim ids, raw values, the command that reproduces them |
| P | the recorded pair of agents (newest live/demo/card.json): the fallback if the live run misbehaves |
| Q | Q&A cards: the script's questions, each with at most three numbers. Inside: arrows or 1-8 pick a card, Enter shows its proof, Q or Esc leaves |
| V | the real terminal clip for this stop (checker, machine, resume), muted, looped. On the machine stop V again plays the other-host clip |
| N | speaker notes window: the script's words for this step, the next step, a clock. It follows the deck and takes the same keys. N again closes it |
| T | restart the notes clock at 0:00 |
| Esc | close any overlay |
| F | fullscreen |

`?step=N` opens at press N (1-9).

`?present=1`: the first key press (or N at any time) opens the notes window. Drag it to the laptop screen, click the deck, press F.
The clock starts on the first press forward, at the time the script gives that step, so it reads like the script's clock column.

## The path

1. keel, with the line "The tool call is the unit, not the VM." (held before he starts)
2. 91%
3. tests: 3 of 161
4. the checker stays loaded
5. a machine in 12 ms, on another host in 93 ms (one press; the camera glides from the clone row to the far host)
6. resumed mid-run
7. 10 and 100 agents, plain against keel, the cost line and where it loses
8. Now live. (it stays up while he is on the desktop and the "your edit" tab)
9. end card: keel, "Boat: a fork that carries memory."

The order is the order of docs/pitch-script.md. The build prints `script order matches the deck` or says where it does not.

## Numbers

Nothing on a slide is typed by hand. `python3 deck2/build.py` reads `claims/claims.json`
(and `live/demo/card.json` for the P card; `docs/pitch-script.md` for the notes and the Q&A questions)
and writes `js/data.js`. It prints every figure it put on a slide. Run it again after the claims change and reload.

Rules the build applies: the 10-agent bar uses memo.micro_w3_20 only once its verdict is no longer "unverified", else race.n10_14large;
the 100-agent bar and the cost line use race.final2_* when those claims exist, else race.final_*.

## Check it

    python3 deck2/tools/shoot.py            # every press at 1920x1080 -> shots/, shots/contact.png, keel-deck2.pdf
    python3 deck2/tools/shoot.py --small    # 1366x768 -> shots/small-*.png
    python3 deck2/tools/shoot.py --steps 3,7
    python3 deck2/tools/drive.py --lite     # presses every key in a live page: JS errors, overlays, notes window, draw calls

On the shared box put `nice -n 15 taskset -c 0-3` in front and run one at a time: software GL takes every core it is given.
Needs python playwright and Pillow. Its timings say nothing about frame rate on a real GPU.

## Inside

- `index.html`, `css/deck.css`, `js/deck.js` (slides, keys, overlays, notes), `js/scene.js` (the scene and camera)
- `js/three.bundle.js`: three.js r170 and the few addons used, bundled once from `vendor/three` (`python3 deck2/build.py --bundle`)
- `vendor/fonts`: Cal Sans, Geist, Geist Mono
- `clips/`: terminal clips copied from keel-video/takes by the build
