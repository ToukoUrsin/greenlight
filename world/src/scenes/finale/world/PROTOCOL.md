# gl:* protocol: the finale shell and the Times Square build

Beat 'world' of the finale shows Veikka's Times Square (a static vite build) in a same-origin iframe.
The shell is `WorldLayer.tsx`; the other side is `public/ts/gl-host.js`, one script that `tools/finale/ts-sync.sh`
adds to OUR copy of his `index.html` (before his module). His repository needs no change.

## How it is put together

- One iframe for the whole life of the page, in a fixed dock on `<body>` (never moved in the DOM, `inert`, hidden while idle).
- While the beat is not on screen the iframe renders nothing: gl-host wraps `requestAnimationFrame` and holds his loop's
  callbacks; all videos are paused.
- On screen the shell does not show the iframe itself. After each of his frames gl-host calls `afterFrame` and the shell copies
  his canvas into its own 2D canvas (the mirror). His HUD or any other DOM of his can therefore never show.
- The camera is ours: gl-host takes it with his `ctx.possess({id:'gl-finale'})` and asks the shell for the pose each frame.

## Messages, shell to iframe (`iframe.contentWindow.postMessage`)

| type | fields | what it does |
|---|---|---|
| `gl:billboard` | `src`, `t`, `slug`, `play?` | puts the film on the hero screen (One Times Square north face, cell `ots-n-2`: a 16:9 quad on a black backing) at time `t` seconds. Without `src`: only `play`/`t` of the film already there |
| `gl:fly` | `at?`, `stationAt?` | opens the frame gate and flies the camera along the shell's path, clock starting at `at` seconds |
| `gl:park` | `at?` | same camera, one pose, no clock (warm-up, review stills) |
| `gl:play` / `gl:pause` | | frame gate open / closed (closed: zero frames, videos paused; also ends a native ride) |
| `gl:mute` | `muted?` | his sound off (default) or on. It is muted at start: the hero music is the only sound |
| `gl:warm-ride` | | only a build with `window.__subway`: shows its station to the GPU once, then runs his whole ride hidden on a 4x clock and comes back to the spawn (answers `gl:warm-ride {ok, ms}`) |
| `gl:playmode` | `on` | play mode: his player gets the camera and the keys (on), or goes back to the street and his spawn (off) |
| `gl:release` | | gives the camera back to his game without the keys (warm-up) |
| `gl:ride` | `hold?`, `rate?` | only a build with `window.__subway`: releases our camera and starts his own subway -> ISS ride (answers `gl:ride {ok}`). `rate` runs his clock that much faster while the ride lasts (his `performance.now()`; 1.56 turns his 12.5 s into 8 s). `gl:station` comes at his `space:enter` (the white peak), or `hold` seconds later to show his ISS window |

## Messages, iframe to shell (`parent.postMessage`)

| type | fields | when |
|---|---|---|
| `gl:ready` | `native`, `hero {id,w,h}` | the world is built, the hero screen exists, the ad atlases decode |
| `gl:station` | `from?` | the ride has reached the station (ride mode), or Enter was pressed in play mode (`from:'Enter'`): the shell calls `onStation()` (the finale moves to beat 'orbit') |
| `gl:key` | `key` | play mode: PageDown or PageUp was pressed inside the iframe (the presenter's clicker) |

## Direct hooks (same origin): `iframe.contentWindow.__glHost`

`path(t, aspect, hero, plane)` returns `{pos, look, fov, roll}` in his world metres (x east, y up, z south); `clock()` returns the
beat's seconds; `onFrame({t, ndc[8], behind})` reports the billboard's four screen corners before he renders (the shell's own
copy of the film rides them for the first two seconds, so the cut has no jump); `afterFrame()` runs right after he rendered;
`frames` counts rendered frames; `canvas` is his canvas.

## The clock of the beat (`WORLD_TIMING`, ms after the cut)

0 hold on the film, 1000 pull back, 4200 sweep of the square, 8600 dive to the subway stairs, 10020 fade to black,
10400 the ride (`subway.ts`, 3.6 s), 14000 `onStation()` (the music drops its drums there).

## Play mode (the default: `WORLD_MODE = 'play'` in `WorldLayer.tsx`; `?world=ride` is the scripted ride, `?world=play` forces play)

Uses `public/ts-next`. 0 to 1 s the film holds on the hero billboard, 1 to 3 s (`PLAY_MS`) one pull back up the square that ends
exactly on his player's own camera (gl-host records it in `__glHost.cam` on every frame he drives it himself), then the hand-over:
`gl:playmode {on:true}` releases our camera, the dock comes to the front (`z-index 2147483000`, pointer events on, not `inert`), the
iframe gets the focus (`allow="autoplay; pointer-lock; fullscreen"`), and the store's `hold` is set, so the shell ignores arrows and
Space. From then on his game has every key except three, taken in the capture phase by gl-host: **Enter** posts
`gl:station {from:'Enter'}`, **PageDown / PageUp** post `gl:key {key}` (PageDown and Enter: `onStation()`, the finale moves to
'orbit'; PageUp: back to 'pay'), and **M** (his mute toggle) is swallowed. His subway ride ends in his space station and stays
there; nothing leaves by itself. On any way out the shell takes the focus back, releases the pointer lock, makes the dock `inert`
again, clears `hold`, sends `gl:playmode {on:false}` (his player goes back to the street and to his spawn) and closes the frame
gate 24 frames later. None of his interface shows: gl-host injects a style sheet that hides everything in his `<body>` except the
canvas, `#fade`, `#subway-flash` and `#ride-tint`.

`preloadWorld()` in play mode: the build is loaded, the station is shown to the GPU once, his real ride runs hidden on a 4x clock
(`gl:warm-ride`: tunnel, train, white, one second of his space scene, back to the street and the spawn), his own camera at the
spawn is recorded, and the opening's views are rendered once. About 17 s on the dev server on an idle GPU.

## Query flags of the shell

- `?tsargs=day,webgpu,...`: flags for his page (default: `nohud nocityaudio notitle webgl night`).
- `?ts=next`: loads `public/ts-next` (a newer build beside the working one; `GL_TS_NAME=ts-next tools/finale/ts-sync.sh <built dir>`).
- `?ts=next&tsride=native`: after the dive his own ride runs instead of `subway.ts`, 1.56 times faster (`?tsrate=1`: his own pace); the
  station comes at his white flash, about 19.8 s after the cut instead of 14.0.
- `?ts=ours`: forces `public/ts` + `subway.ts` whatever `TS_DEFAULT` in `WorldLayer.tsx` says (that constant is the one-word switch).
- `?glt=<seconds>`: freezes the beat clock (review stills; `window.__glWorldSeek(t)`).

## A build that drives itself

If his page sets `window.__glNative = { fly(m) {...} }` before gl-host is ready, `gl:fly` is handed to it and he posts
`{type:'gl:station'}` to `parent` himself. The film still arrives as `gl:billboard`.
