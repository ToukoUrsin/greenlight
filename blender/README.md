# blender lane

Four things live here: the **blockout renderer** (layout and camera for the LTX control route), the **label-true composite** (the real product photo as its own pass with alpha in the blockout's camera, to lay over an LTX take), the **hero shot and logo sting** (finished Cycles shots where the real product photo stays pixel-exact) and the **kit** they are built from (kit/KIT.md).
Blockouts, the composite pass and the photo prep run on machine `arctic-3d` over ssh (Blender 5.2.3 at /workspace/blender, code synced to /workspace/gl/blockout and /workspace/gl/kit on every call). The Cycles frames of hero and sting render on the farm's GPU machine `arctic-cycles` through `bun factory/farm.ts blender --gpu` (four frame ranges side by side, encode on the farm too), because arctic-3d's GPU is shared with other lanes' models; `--where 3d` (or GL_BLENDER_CYCLES=3d) keeps them on arctic-3d, and they go there by themselves when the farm GPU does not take the job. The box is not for renders.
State, review sheets and what is weak: status/blender.md.

## Blockout: run
```
bun blender/cli.ts presets                                    # the 15 presets, with one line each
bun blender/cli.ts blockout --preset cafe-counter --product cup --palette "#efe7da,#2a2420,#c4572f" --out RUNS/biz/SLUG/blockout/s2
bun blender/cli.ts preset cafe-counter --product cup > scene.json   # a preset as editable scene.json
bun blender/cli.ts blockout --scene scene.json --out DIR      # your own scene
bun blender/cli.ts blockout --script scene.py --out DIR       # custom bpy scene (see below)
bun blender/cli.ts blockout --preset cafe-counter --product cup --lens 85 --add '{"name":"sign","prim":"box","size":[0.3,0.02,0.2],"pos":[0.25,0.3,0],"color":"$fg"}' --out DIR   # a custom block and the lens
bun blender/cli.ts gallery --out ROOT --product bag --palette bg,fg,accent     # every preset + ROOT/sheet.jpg
bun blender/cli.ts sheet ROOT                                 # contact sheet over the blockout folders in ROOT
bun blender/cli.ts validate scene.json                        # one line per problem, exit 1 when it would not render; nothing is rendered
bun blender/cli.ts blockout --scene scene.json --out DIR --cached          # returns at once when DIR already holds a render of exactly this scene and these flags
bun blender/cli.ts blockout --preset pedestal-orbit --product bag --image PHOTO --out DIR   # the real product photo stands where the proxy stood (true silhouette in blockout, depth, edges)
bun blender/cli.ts stale [ROOT] [--fix]                       # blockout folders under ROOT (default RUNS/biz) whose scene.json changed after the render; --fix renders them again
```
**Errors are one line.** A scene that cannot render stops before anything is sent to the machine: `blockout failed: scene.json invalid: objects[1] (cup).size: must be a number or [x, y, z] in metres, got 'big'`, exit 1. A failure inside Blender comes back as `blockout failed: <reason>` too (the full log is DIR/blender.log). `validate` prints every problem, one per line (`error:` stops a render, `warning:` does not).
**A render knows its scene.** meta.json has `scene_sha` (sha1 of the scene.json that was rendered) and `render_key` (scene + flags + photo). `--cached` compares them; `stale` lists folders where they differ or scene.json is newer than blockout.mp4. Callers should not skip a render because blockout.mp4 exists: call with `--cached`.
Flags: `--aspect 9:16|16:9|1:1` (720x1280, 1280x720, 960x960), `--size WxH`, `--seconds 4`, `--fps 24`, `--depth disparity|linear`, `--jobs 6`, `--keep-frames` (PNG sequences), `--blend` (scene.blend), `--where here` (run on the current machine: a fleet worker with blender and ffmpeg).
`--palette` is `bg,fg,accent` (storyboard.palette); products: bottle, bag, box, cup, jar, can, tube, plate. `--add JSON` appends one object or a list of objects (scene.json object fields, default role prop); `--lens MM` sets the camera lens; both work on `--preset` and `--scene`.
A `--scene` file without an `objects` list (the director's first shape: set{preset,color}, product{proxy,size_cm,at,color,note}, props[{shape,size_cm,at,color,stands_for}], camera{move,from,to,look_at,lens_mm}) is translated: `size_cm` is width, depth, height in cm and `at` is the centre in metres. With `camera.from` and `camera.to` the scene is built as written (its own sizes, places and camera path, a floor and a back wall added when the props have none); without them it is built on the nearest preset and a prop that would stand inside the product is moved sideways until it is clear. The translated scene is DIR/scene.json (`translated_from` says which way it went).
From code: `import { blockout } from '../blender/cli.ts'; await blockout({ preset: 'pour', product: 'bottle', palette: '#..,#..,#..', out: dir })` returns the file paths and timings.

## Blockout: output (per shot folder)
| file | what |
|---|---|
| blockout.mp4 | flat-colour low-poly render (Workbench), h264 yuv420p |
| depth.mp4 | 8-bit grey, **near = white**, far and empty = black, inverse depth (1/z) normalised over one near..far range for the whole shot |
| edges.mp4 | Canny, white on black, from a smooth-shaded shadowless render |
| frame0.png, frame_mid.png, frame_last.png, depth0.png, edges0.png | stills |
| meta.json | fps, frames, size, depth near_m / far_m, engine, timings, prompt_hint, `scene_sha`, `render_key`, `warnings`, and `track`: per frame the camera position, quaternion, lens, the product's screen box (x0,y0,x1,y1 in 0..1 from the top-left) and `product_visible` (0..1, the share of the product the camera really sees: ray casts, so a product behind a wall or in the dark counts as 0). Top level: `first_visible_f` (1-based frame where the product is first in view), `first_visible_s`, `product_box` (the box at that frame, clipped to the frame), `i2v_ok` (true when frame 0 already shows the product) |
| scene.json | the scene that was rendered |
Default 24 fps, 97 frames for 4 s (8n+1). This is the convention status/ltx-serve.md asks for; feed it with
`bun factory/shots.ts --engine ltx --mode control --control DIR/blockout.mp4 --depth DIR/depth.mp4 --prompt "..."`.

## scene.json
Metres, Z up. The product stands at the origin and faces -Y. Camera azimuth 0 = camera on the -Y side looking +Y, positive azimuth = camera moves to its right.
```
{ "name": "my-shot", "aspect": "9:16", "fps": 24, "seconds": 4,
  "palette": { "bg": "#efe7da", "fg": "#2a2420", "accent": "#c4572f" },
  "world": { "color": "$bg" },
  "light": { "dir": [-55, 45], "shadow": true, "shadow_intensity": 0.5 },          // azimuth, elevation of the key light
  "prompt_hint": "what the LTX prompt should say about this layout and move",
  "objects": [
    { "name": "table", "prim": "box", "size": [1.7, 0.9, 0.05], "pos": [0, 0.1, -0.05], "rot": [0, 0, 0], "color": "$bg*0.8", "role": "set" },
    { "name": "product", "prim": "bottle", "size": [0.075, 0.075, 0.26], "pos": [0, 0, 0], "color": "$accent", "color2": "$white", "role": "product",
      "anim": [ { "t": 0, "pos": [-0.7, 0, 0] }, { "t": 1.5, "pos": [0, 0, 0], "ease": "ease-out" } ] } ],
  "camera": { "rig": "push-in", "lens": 50, "ease": "ease-out",
              "from": { "az": 12, "elev": 13, "fill": 0.30 }, "to": { "az": 7, "elev": 10, "fill": 0.52 } } }
```
- **prim**: box, cylinder, cone (`top` = top radius fraction), sphere, plane, wedge (awning, ramp), sweep (studio cove); product proxies bottle, can, jar, cup, plate, tube, bag, pbox (product box). Every prim has its origin at the centre of its base; `size` is the bounding box in metres.
- **color**: `#hex`, a palette role (`$bg $fg $accent $white $black $grey`), a shade `$bg*0.8`, or a mix `$bg>$fg@0.4`. `color2` is the cap / lid / liquid of a product proxy. Product proxies are plain by default (no label band: a white band made LTX write fake text on it); `"label_band": true` paints the band in `color2`.
- **role**: product | set | prop. The camera frames the bounding box of the product objects.
- **anim**: keys with `t` in seconds and any of `pos`, `rot` (degrees), `scale`; the `ease` of a key shapes the segment arriving at it (linear, ease-in, ease-out, ease-in-out, ease-out-back). `parent`: name of another object.
- **camera.rig**: push-in, orbit, crane, macro-sweep, top-down, static (all take `from` / `to` with `az`, `elev`, `fill` or `dist`, `roll`, `lens`, `target` [x,y,z] or `target_z` 0..1 up the product, `y_frac`), dolly (`from.pos`, `to.pos`, and `look_at`: "product" or [x,y,z], or a fixed `dir`), keys (`keys`: [{t, pos, look_at, lens, roll}]).
  `fill` = the fraction of the frame height the product takes, so one scene frames the same in 9:16 and 16:9. `subject`: [[x,y,z],[x,y,z]] frames that box instead of the product. `frame_at`: seconds, for a product that moves.
- A rig name with no `from` / `to` uses sensible defaults: `{"rig": "orbit"}` works.

## Custom bpy scene (`--script scene.py`)
The script runs inside Blender with `B` (blender/blockout/blockout.py: `B.add_object(dict, palette)`, `B.loft`, `B.material`, `B.build_camera`, `B.build(spec)`) and `bpy`. It must leave a scene with a camera and frame_start..frame_end set; tag product objects with `ob["role"] = "product"`. Optional globals: `PROMPT_HINT`, `LIGHT`. The same three passes and meta.json come out.

## Farm (frames over many machines)
`python3 blender/blockout/job.py --scene scene.json --out DIR --chunk 1-24` renders one frame range anywhere Blender runs (CPU-only machines included: depth falls back to Cycles, no GL needed for it; the Workbench pass needs GL or llvmpipe). Gather the `beauty/ edgesrc/ depth/` folders into one DIR, then `python3 blender/blockout/job.py --scene scene.json --out DIR --encode-only`.

## Label-true composite (the real product over an LTX take)
```
bun blender/cli.ts composite --scene BLOCKOUT_DIR --image PHOTO [--out DIR] [--plate TAKE.mp4] [--lay stand|flat] [--yaw-clamp 22] [--force]
```
`--scene` is a blockout folder (its scene.json, and seconds / fps / size from its meta.json) or a scene.json. Default `--out` is the blockout folder itself (the pass files land next to blockout.mp4; meta.json is not touched, the pass writes composite.json). With `--plate` the pass is rendered at the take's own size when the shape matches (LTX takes are 1080x1920).
What it does on arctic-3d: the photo is cut out (BiRefNet) and given relief (Depth Anything V2), and stands exactly where the product proxy stood, scaled to the proxy and turned toward the camera by at most `--yaw-clamp` degrees (a photo has no sides). Everything else in the scene is a holdout, so props in front of the product cut it correctly. EEVEE, transparent film, the photo's own pixels emitted (Standard view: no light, no tone curve changes the label).
| file | what |
|---|---|
| product_rgba.webm | VP9 with alpha (yuva420p): the real product alone, frame-aligned with blockout.mp4 and with a take made from it |
| product.mp4 + matte.mp4 | the same as colour on black and a white-on-black matte, for tools that do not read alpha |
| product0.png, product_mid.png | RGBA stills (product0 is the first frame where the product is in view) |
| comp.mp4, comp_sheet.jpg | only with `--plate`: the product laid over the take, and a sheet of 3 frames before / after to look at |
| composite.json | the blockout meta fields (track, first_visible_f, product_box) plus `real_product`: lay, size, view angles, `warnings` |
| prep/cutout.png, prep/prep.json | the cutout that was used: look at it when the result is wrong |
Editor: `ffmpeg -i take.mp4 -c:v libvpx-vp9 -i product_rgba.webm -filter_complex overlay=format=auto ...` (the decoder must be libvpx-vp9 for the alpha to be read), or product.mp4 with matte.mp4 through `alphamerge`.
Limits, printed as `warnings`: a camera that goes more than the clamp round the product (the label stays frontal while the set turns), a camera more than 50 degrees above a standing product (reads as a flat card), a flat-laid photo seen from under 35 degrees. `--lay flat` lays the photo on the proxy (top-down shots); auto picks it when the proxy is lower than 0.3 of its width (plate).
The take must have its product where the block was. The surest way: render the blockout itself with `--image PHOTO` (same pass, plus blockout / depth / edges with the real silhouette), give that to LTX, then composite over the take.
The photo goes through the same guard as the hero (below); `--force` turns it off.

## Hero shot (the real photo, pixel-exact, in a studio)
```
bun blender/cli.ts hero --image PHOTO --out X.mp4 [--style studio-orbit|pedestal-reveal|macro-sweep] [--palette bg,accent] [--seconds 3] [--samples 16] [--light 1.0] [--depth-scale 0.22] [--force]
bun blender/cli.ts hero --image PHOTO --out X.mp4 --still 45 --size 540x960     # one frame first, about 12 s
```
3 s, 1080x1920, 30 fps. Steps: on arctic-3d `kit/prep.py` (BiRefNet matte, Depth Anything V2 depth: cutout.png, depth.png, prep.json; a client of the warm model server, below), `kit/hero.py` (relief mesh with the photo as an emissive material, cove, lights, light sweep, camera arc; Cycles OptiX on the farm GPU, 16 samples, four frame ranges side by side; frames a dead process left out are rendered once more), ffmpeg on the farm. `--where 3d` runs all three steps on arctic-3d through `kit/hero_job.py`. Next to X.mp4: X.hero/ with poster.png, first.png, last.png, cutout.png, meta.json (timings).
Styles: studio-orbit (-10 to +10 degrees, the safe one), pedestal-reveal (pedestal, lights fade up, push-in; for dark palettes), macro-sweep (100 mm pass over the label).
Input: one product, whole in frame, simple background. **The guard refuses the rest with one line and exit 1** (prep.py itself exits 3), before any render: `hero rejected: people in the photo (6 found): a hero or composite needs a packshot of the product alone`, `hero rejected: no single product found: the subject covers 2 % of the photo (need 5 to 80 %); give one whole product on a plain background`, `hero rejected: 3 separate subjects in the photo: a hero or composite needs one product` (from `composite` and `blockout --image` the same lines start with `blockout failed: photo rejected:`). Checks: a person detector (yolos-tiny) on the photo, the matte's area (5 to 80 %, up to 97 % for a photo that already has alpha) and the number of large separate pieces. `--force` skips it. Pipeline: on `hero rejected:` fall back to i2v for that photo.
**Warm models:** `kit/prep.py --serve` keeps BiRefNet, Depth Anything and the person detector loaded on arctic-3d (127.0.0.1:8791, about 3 GB of GPU memory, one instance by file lock, exits by itself after 40 idle minutes). The first call starts it (12 to 15 s once); after that prep is 1 to 2 s instead of 8 to 14 s. `prep.py --inline` runs without the server.
From code: `import { hero } from '../blender/cli.ts'; await hero({ image, out: 'x.mp4', style: 'studio-orbit', palette: '#efe7da,#c4572f' })`.

## Logo sting
```
bun blender/cli.ts sting --text "Greenlight" --out X.mp4 [--logo logo.svg|logo.png] [--font BRAND.ttf] [--material metal|gold|glass] [--palette bg,accent] [--seconds 2] [--samples 48] [--sweep 1.0] [--view AgX|Standard] [--exposure 0.15]
bun blender/cli.ts sting --logo logo.svg --out X.mp4 --still 60 --size 540x960  # one frame, 3 s
```
2 s, 1080x1920, 30 fps. `|` in the text splits lines. An SVG logo is extruded in a rougher copy of the same material; a PNG becomes a flat card (weak). Works best on a dark palette. The view is AgX (Medium High Contrast) so the light crossing the logo rolls off instead of clipping to white; `--sweep 0` takes the crossing light off, `--sweep 2` doubles it. X.sting/ keeps first.png, mid.png, poster.png, meta.json.

## Measured (arctic-3d, A100 + 22 cores, 3 Dec)
Blockout, one 4 s 720p shot (97 frames x 3 passes + 3 encodes): 10.7 s wall alone, about 22 s each with three running at once; at most 3 run at a time per machine (others queue; GL_BLOCKOUT_SLOTS). About USD 0.008 per shot at USD 2.545/h.
Stage 2 numbers (12:05 to 12:09 UTC, arctic-3d shared with two other lanes' models, GPU at 100 %):
Blockout 4 s 720p: 21 s wall alone, 31 s with three at once. Blockout with `--image`: about 59 s with four at once. Composite pass 81 frames 1080x1920 over a take: 30.5 s wall (prep 1.1, render 16.9, encode 9.6), USD 0.022.
Hero, 3 s 1080x1920, 16 samples, farm GPU: 67.8 s wall (prep 2.4 on arctic-3d, render 45.1, encode 20.2 with stored PNGs; PNGs are compressed since 12:08) and 69.1 s with a second hero and a sting running (one range queued 42 s for a GPU slot), USD 0.058. On the shared arctic-3d the same shot did not finish in 17 minutes.
Sting, 2 s 1080x1920, 48 samples, farm GPU: 46.4 s wall (render 42.3, encode 4.2), USD 0.039; 55.5 s for a wordmark alone before the PNG change. On the shared arctic-3d: 183 and 227 s.
Stage 1 numbers (arctic-3d free): hero 83.9 s, sting 89.4 s, blockout 10.7 s.
Every call appends seconds and cost to RUNS/gpu/usage.jsonl (lane blender).

## Files
`cli.ts` (CLI + ssh to arctic-3d), `blockout/blockout.py` (scene builder, rigs, passes; runs in Blender), `blockout/presets.py` (15 presets, pure Python), `blockout/job.py` (frame-range processes + ffmpeg, standard library), `blockout/validate.py` (scene check, pure Python), `blockout/sheet.py` (contact sheet), `kit/kit.py` (sets, lights, materials, relief, text, rigs, render; guide in kit/KIT.md), `kit/prep.py` (cutout + depth + photo guard; server and client), `kit/hero.py` + `kit/hero_job.py`, `kit/sting.py` + `kit/sting_job.py`, `remote/setup_c.sh` (machine setup).
