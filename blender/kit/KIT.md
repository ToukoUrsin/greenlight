# Greenlight film kit (blender/kit/) in five minutes

For finished Blender shots where the real product must stay pixel-exact. Blender 5.2.3 Python. `bun blender/cli.ts hero` and `sting` render their Cycles frames on the farm GPU machine (arctic-cycles) with `bun factory/farm.ts blender --gpu --in blender/blockout/ -- -b --factory-startup -P blender/kit/hero.py -- ARGS` (the kit folder ships with the script, same absolute paths there); your own kit script runs the same way. The older route is Cycles on the A100 of `arctic-3d`
(`/workspace/blender/blender`, kit synced to `/workspace/gl/kit` by `bun blender/cli.ts hero` or by
`rsync -az blender/blockout blender/kit root@x.x.x.x:/workspace/gl/`). The box is not for renders.
Layout and camera only (grey blocks for LTX)? That is the blockout renderer: blender/README.md.

Conventions (shared with the blockout renderer): metres, Z up, the product stands at the origin facing -Y, the floor is z = 0,
camera azimuth 0 = camera on the -Y side, positive azimuth = camera to its right. Colours are `#rrggbb` strings.

## A shot is one script
```python
import sys; sys.path.insert(0, '/workspace/gl/kit'); import kit
scene = kit.new_scene(1080, 1920, fps=30, frames=90)
prod  = kit.relief('cutout.png', 'depth.png', height=0.30)       # the real photo as a relief (files from prep.py)
kit.shadow_body(prod)                                            # unseen block behind it: a real footprint shadow
kit.sweep('#efe7da')                                             # studio cove
L = kit.three_point(accent='#c4572f')                            # world ambient + key + fill + accent glow on the backdrop
kit.light_sweep(scene)                                           # strip light crossing in front: the glint that runs over the product
kit.rig(scene, [prod], rig='orbit', lens=70, frm=dict(az=-10, elev=6, fill=.50), to=dict(az=10, elev=6, fill=.54), ease='ease-in-out', fstop=2.8)
kit.render_setup(scene, samples=16)                              # Cycles, OptiX on the A100, denoised, Standard view (colours stay true); view='AgX' for metal and bright lights
kit.render_frames(scene, '/workspace/jobs/x/frames')             # 0001.png ...
```
Run: `/workspace/blender/blender -b --factory-startup -P shot.py`, then
`ffmpeg -framerate 30 -i frames/%04d.png -c:v libx264 -crf 14 -pix_fmt yuv420p shot.mp4`.
Look at a still first: `kit.render_still(scene, 'still.png', frame=45)` takes about 3 s at 540x960.
Working example: `blender/kit/hero.py` (three styles), driven by `blender/kit/hero_job.py`.

## What is in kit.py
| Area | Functions | State |
|---|---|---|
| Scene | `new_scene(w, h, fps, frames)` | used in every hero render |
| Sets | `sweep(colour)`, `pedestal(colour, radius, height)` (top at z = 0), `tabletop(colour)`, `daylight_window()` | sweep and pedestal rendered and looked at; tabletop and window written, not yet looked at |
| Lights | `three_point(accent, key, fill, glow, world_strength)`, `light_sweep(scene)`, `fade_light(scene, light, t0, t1)`, `area_light(...)` | rendered and looked at. Watts are small on purpose (key 9 W): Standard view clips fast |
| Real product | `relief(cutout, depth)`, `card(image)`, `shadow_body(prod)`, `label(obj, image)` (front projection onto a primitive), `mat_photo(image, keep)` | relief + shadow_body verified; card and label written, not yet looked at |
| Primitives | `kit.B.prim_bottle / can / jar / cup / plate / tube / bag / pbox / box / cylinder / sphere / cone / wedge / sweep`, `kit.B.loft(name, rings)`; then `kit.smooth(ob)` and `kit.assign(ob, mat)` | geometry verified in blockouts; low-poly (16 sides): pass `dict(seg=64)` for finished shots |
| Materials | `mat_plain, mat_backdrop, mat_ceramic, mat_kraft, mat_metal, mat_foil, mat_glass, mat_liquid, mat_emission` | backdrop, ceramic, metal and foil (gold) rendered and looked at; the rest are Principled presets not yet looked at |
| Camera | `rig(scene, [objs], rig, lens, frm, to, ease, fstop)`: push-in, orbit, crane, macro-sweep, top-down, static, dolly, keys | verified (same code as the blockout rigs); keyed on every frame, focus locked on the product |
| Type and logos | `text3d(text, size, depth, material, font)`, `logo_extrude(svg, width, depth, material)` | both rendered and looked at in the sting (text in metal and gold; one SVG logo extruded, stills only) |
| Render | `render_setup(scene, samples, gpu, view, look, exposure)`, `render_frames`, `render_still` | verified on the A100 (OptiX). CPU works with `gpu=False`. `view='Standard'` keeps photo colours exact (hero); `view='AgX', look='AgX - Medium High Contrast'` rolls highlights off instead of clipping (sting) |

`fill` in a rig = the fraction of the frame height the product takes; `y_frac` 0.53 puts it a little below centre.
Keep relief shots to small arcs (about +-12 degrees) and no top views: it is a photo with depth, not a model.
The photo material emits 92 % of the image, so the label is exact whatever the lights do; lights change the floor, the backdrop and the glint.

## Prep (cutout + depth) on arctic-3d
`/workspace/prep/bin/python /workspace/gl/kit/prep.py --image photo.jpg --out DIR` writes cutout.png (BiRefNet matte, cropped, colour bled past the edge),
depth.png (Depth Anything V2 Small, 16-bit, white = near, rounded at the rim) and prep.json (mode relief or card, mean product colour, timings).
prep.py is a client: the first call starts `prep.py --serve` (the models stay loaded on 127.0.0.1:8791, about 3 GB of GPU memory, one instance, exits after 40 idle minutes), so a call is 1 to 2 s after the first (12 to 15 s). `--inline` loads the models in the call itself.
The guard (`--guard product`, the default) refuses photos with people, with several separate subjects, or with a subject under 5 % or over 80 % of the frame: it prints `PREP_ERROR: reason` and exits 3. `--guard off` takes anything.

## The real photo in a blockout camera (label-true pass)
`bun blender/cli.ts composite --scene BLOCKOUT_DIR --image PHOTO [--plate TAKE.mp4]` or `bun blender/cli.ts blockout ... --image PHOTO`: the relief stands where the product proxy stood (`place_real_product` in blender/blockout/blockout.py), everything else is a holdout, and the pass comes out with alpha (product_rgba.webm, product.mp4 + matte.mp4). Files and limits: blender/README.md.

## Hero shot from one photo
`bun blender/cli.ts hero --image PHOTO --out X.mp4 [--style studio-orbit|pedestal-reveal|macro-sweep] [--palette bg,accent] [--samples 16] [--still 45] [--force]`
3 s, 1080x1920, 30 fps. A photo the guard refuses ends with `hero rejected: reason` (exit 1) before any render. Keeps X.hero/ with poster.png, first.png, last.png, cutout.png, meta.json. Timings and what photos work: status/blender.md.

## Logo sting
`bun blender/cli.ts sting --text "Name" [--logo logo.svg|png] [--font BRAND.ttf] --out X.mp4 [--material metal|gold|glass] [--palette bg,accent] [--still 60] [--sweep 1.0] [--view AgX|Standard] [--exposure 0.15]`
2 s, 1080x1920, 30 fps. AgX view; an SVG logo gets a rougher copy of the material and 0.3 of the crossing light, because a flat logo face is one big mirror and clipped to white. Working example of text3d, logo_extrude, metal, a reflective sweep and a light sweep: `blender/kit/sting.py`.
A dark set swallows light: sting.py multiplies its lamps by 3.2 when the background is dark, and turns `visible_glossy` on for key and fill so the metal has something to mirror.

## Farm
Frame ranges are independent: `hero.py ... --frames 31-60` renders one range (hero_job.py already runs four ranges side by side on the one GPU, and renders once more any frames a dead process left out).
Blockouts: `blender/blockout/job.py --chunk a-b` then `--encode-only` (blender/README.md).
