# Agent GAMMA: truthful camera motion from real photographs

*Started 2026-12-04 14:50 EET (UTC+2). Research agent GAMMA for Tomorrows Studio, slice: the technique. Siblings: AGENT_ALPHA_REAL_ESTATE.md (business and brand standards), AGENT_BETA_HOSPITALITY.md (hospitality). Research only: no GPU jobs, no ssh, no edits outside this file. Sourced claims carry a URL or a code path; judgement is marked as such. Load-bearing claims carry T (uncertainty, 0-100) and A (value if right, 0-100).*

The question: a luxury listing has 20-40 professional photographs (often 6720x4480, many portrait, interiors) and no footage. The film must feel filmed (slow gimbal moves, real parallax, straight verticals) and stay true to the property (no added window, lamp or doorway). What is the best recipe for truthful camera motion from real photographs, available now?

## Status log
- 14:50 header written; reading HIGH_PRODUCTION.md, server25.py done; next remote.sh, shots.ts, ltx-serve.md, blender README, kit/picture.

- 15:10 LTX section written (read the public LTX-2 code at commit c3a7efb, which is exactly the commit our servers run, plus the Lightricks model list on Hugging Face and our own 2.3 server).

---

## 1. LTX-2 / LTX-2.5 conditioning: last-frame anchors and camera control

### 1.1 What the public code supports (sourced)

The public `Lightricks/LTX-2` HEAD on 2026-12-04 is commit `c3a7efb18256cba2d76cc32f5b47811d7c9ad642`, the same commit `status/ltx-serve.md` names for our 2.5 servers, so everything below applies to our running code without an upgrade.

- **Two image bindings, any frame.** `ImageConditioningInput.replace(path, frame_idx, strength)` and `ImageConditioningInput.guide(path, frame_idx, strength)` (`packages/ltx-pipelines/src/ltx_pipelines/utils/types.py`, lines 80-135). `replace` writes the encoded still into the latent at that position (`VideoConditionByLatentIndex`) and must sit on a causal-latent start: pixel frame 0 or 1+8k (1, 9, 17 ... 89). `guide` appends the still as extra clean tokens whose positional embedding is shifted to `frame_idx` (`VideoConditionByKeyframeIndex`, `ltx-core/.../conditioning/types/keyframe_cond.py`), and accepts any frame. Source: https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/docs/conditioning.md
- **Keyframe interpolation is an official use of exactly our pipeline.** `docs/pipelines.md` section 6: "Use TI2VidTwoStagesPipeline with explicit keyframe-guide image bindings ... construct each image with `ImageConditioningInput.guide(path, frame_idx, strength)`"; on the CLI `--image PATH FRAME_IDX STRENGTH guide`. Source: https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/docs/pipelines.md
- **The anchors survive stage 2.** `spatially_upsample_chunks` passes the conditioning factory through unchanged ("audio and factories pass through", `chunks/operators.py` line 151), so the guides are re-encoded at full size and applied in the refine stage too. *Sourced from code reading; T15.*
- **Generated keyframe slots** (`generated_keyframes=N`, LTX-2.5 only) add model-made interior keyframes that relax the 8x temporal compression where motion is fast. Not an anchor of ours; useful only if a glide shows temporal smear. Cost +31 % tokens at 1088x1920.
- **Masked conditioning exists in ltx-core but no pipeline exposes it spatially.** `VideoConditionByMask(latent, mask, strength)` (`ltx-core/.../types/mask_cond.py`) keeps masked latent cells clean and lets the model denoise only the rest; `RetakePipeline` (`retake.py`) already encodes a whole source video and denoises only a masked region, but its mask is temporal (`TemporalRegionMask`). Swapping that one conditioning for `VideoConditionByMask` gives "keep these pixels, invent only those": the exact tool for filling disocclusions of a depth-warped render and nothing else (section 2.4). The trainer even ships `configs/video_inpainting_lora.yaml` and `video_outpainting_lora.yaml`. *Sourced (files exist); the pipeline swap is my proposal, T35.*

### 1.2 Camera control: what exists (sourced from the Hugging Face model list, author=Lightricks, read 15:00 EET)

| Control | Base model | Fits our 2.5 22B dev? |
|---|---|---|
| Camera LoRAs: Dolly-In, Dolly-Out, Dolly-Left, Dolly-Right, Jib-Up, Jib-Down, Static (`Lightricks/LTX-2-19b-LoRA-Camera-Control-*`) | LTX-2 **19B** | **No.** Different base (19B), will not load on 22B. The card's only advice: "describe the destination of the movement". |
| IC-LoRA Union-Control (canny + depth + pose), ref 0.5 | LTX-2.3 22B (distilled pipeline) | No, but it is **live on arctic-cycles** (`--engine ltx --mode control --depth`). Our own measurement: "every block and the whole camera move hold (push-in, orbit, turntable)" (`status/ltx-serve.md` Learnings). |
| IC-LoRA Motion-Track-Control (sparse point trajectories drawn as coloured splines) | LTX-2.3 22B | No; not on our disks. Card: tracks "drawn manually" or from SpatialTrackerV2. |
| IC-LoRA In-Outpainting | LTX-2.3 22B | No; gated (401 to an unauthenticated read). |
| IC-LoRA Layout-To-Render, Refine-Details, Restore, Clean-Plate, Pixel-Spatial-Upscaler, Ingredients | LTX-2.5 22B | Same base, but `ICLoraPipeline` is "Distilled checkpoint only" (pipelines.md section 5). Layout-To-Render was tested on 3.12: a restyle of a clay render that needs a finished look frame. |
| Slow-Motion-Control LoRA, Cinemagraph LoRA | LTX-2.5 22B | Loads as a plain LoRA through our `lora` param. Cinemagraph (still scene, small motion) is worth one look for "nothing moves but the light". *T50 A30.* |

So **there is no camera LoRA for 2.5**, and the only camera-path control we can run today is the 2.3 depth IC-LoRA on arctic-cycles. *T10 A60.*

### 1.3 The idea that falls out: keyframes ARE the camera control on 2.5 (judgement, T35 A80)

On 2.5 the camera move can be specified geometrically without any LoRA: frame 0 = the photograph (`replace`), frame n-1 = **the same photograph re-rendered from the end camera pose** by the depth projection of section 2 (`guide`), and optionally a weak guide at the middle frame. Two views of one scene that differ by a known camera translation leave the model one job, which is the move between them. The end frame is built only from the photograph's own pixels, so the model is pinned to the truth at both ends; the 3.12 Layout-To-Render test already showed that a first+last look "holds layout, camera and label, no flicker, nothing invented" (`status/ltx-serve.md` lines 71-72), and the 2.3 server pins first+last for its product shots and scores the hold at 0.98-0.99. This is the same pattern moved from products to rooms: **truth pinned at both ends, geometry constrains the middle**.

The same mechanism, with frame n-1 = a **second real photograph** of the same room or the next room, is door 2 of HIGH_PRODUCTION.md: the two-photo glide.

### 1.4 The server25.py change (proposal only; not applied)

(a) a last-frame anchor and (b) optional interior guides, as a second upload `image_last` and a JSON list of mid guides. About 20 lines; the client (`factory/shots.ts`) needs one more field (`image_last`, `last_strength`) passed through the existing multipart upload loop (line ~201: add `['image_last', req.image_last]`).

```diff
--- gpu/ltx/server25.py
+++ gpu/ltx/server25.py (proposal)
@@ def run_job(jid: str) -> None:
     images = []
     if mode == "i2v":
         img = d / "image_fit.png"
         prep_image(Path(job["image"]), img, gw, gh, str(p.get("fit", "cover")), p.get("focus"))
         images.append(ImageConditioningInput.replace(str(img), 0, float(p.get("image_strength", 1.0))))
+        # Last-frame anchor (official keyframe interpolation, pipelines.md section 6): a guide at the last pixel frame.
+        # Either a second real photograph (two-photo glide) or the photograph re-rendered from the end camera pose.
+        if job.get("image_last"):
+            last = d / "image_last_fit.png"
+            prep_image(Path(job["image_last"]), last, gw, gh, str(p.get("fit", "cover")), p.get("focus_last") or p.get("focus"))
+            images.append(ImageConditioningInput.guide(str(last), n - 1, float(p.get("last_strength", 1.0))))
+        # Interior guides: [{"file": "image_mid0", "frame": 48, "strength": 0.5}, ...] uploaded as image_mid0..image_mid3
+        for g in p.get("guides") or []:
+            src = job.get(g["file"])
+            if src:
+                gi = d / f"{g['file']}_fit.png"
+                prep_image(Path(src), gi, gw, gh, str(p.get("fit", "cover")), p.get("focus"))
+                images.append(ImageConditioningInput.guide(str(gi), min(n - 1, int(g["frame"])), float(g.get("strength", 0.5))))
@@ async def create(params: str = Form(...), image: UploadFile | None = File(None),
-                 control_video: UploadFile | None = File(None), depth_video: UploadFile | None = File(None)):
+                 control_video: UploadFile | None = File(None), depth_video: UploadFile | None = File(None),
+                 image_last: UploadFile | None = File(None), image_mid0: UploadFile | None = File(None),
+                 image_mid1: UploadFile | None = File(None), image_mid2: UploadFile | None = File(None)):
@@
     if image is not None:
         ...
         job["image"] = str(dst)
+    for key, up in (("image_last", image_last), ("image_mid0", image_mid0), ("image_mid1", image_mid1), ("image_mid2", image_mid2)):
+        if up is not None:
+            dst = d / f"{key}{Path(up.filename or 'x.png').suffix or '.png'}"
+            with dst.open("wb") as f:
+                shutil.copyfileobj(up.file, f)
+            job[key] = str(dst)
@@ def get_job(jid: str):
-    out = {k: job.get(k) for k in ("id", "status", ... "steps", "cfg")}
+    out = {k: job.get(k) for k in ("id", "status", ... "steps", "cfg", "image_last")}
```

Notes on the diff: `guide` at `n - 1` is legal for any n (only `replace` needs 1+8k); with 97 frames the last frame is 96. The 2.3 server already does exactly this (`gpu/ltx/server.py` lines 482 and 548, `ImageConditioningInput.guide(str(fl), n - 1, last_strength)`), so the pattern is proven in our own stack. Prompt for a two-photo glide: describe the destination of the move (the camera LoRA card's advice) and both rooms as they are. Test on one GPU only, outside production, as HIGH_PRODUCTION.md door 2 says.

**(b) A controlled dolly / truck / pedestal**, ranked:
1. **Now, 2.5, no new weights:** frame 0 = photo, frame n-1 = photo re-rendered at the end pose (section 2), mid guide at strength 0.3-0.5 from the same render if the path drifts. The move is whatever the Blender camera did. *T35 A80.*
2. **Now, 2.3 on arctic-cycles, live:** `--engine ltx --mode control --depth DEPTH.mp4 --image PHOTO` where DEPTH.mp4 is the depth pass of the projected photograph rendered along the exact camera path (Blender's own depth output, near = white, as `blender/README.md` specifies). This is the route that already holds a camera move in our tests; the new part is only that the depth video comes from the photograph instead of a grey blockout. Add `image_mode: "first"` so the photo is frame 0, and a last-frame guide (same diff on server.py's i2v branch). *T30 A70.*
3. **Not available on 2.5:** camera LoRAs (19B only), Motion-Track (2.3 only). A camera LoRA for 2.5 trained by us with the LTX trainer is possible but is a day of work, not two hours.


---

## 2. Truthful 2.5D from one photograph

### 2.1 Depth model: pick by licence first, then by interiors (sourced licences, read on Hugging Face 15:20 EET)

| Model | Output | Licence of the weights | Use for client work? |
|---|---|---|---|
| **MoGe-2** (`Ruicheng/moge-2-vitl-normal`) and **MoGe-3** (`Ruicheng/moge-3-vitl`, `-vitg`, July 2026, "fine-grained point map geometry") | metric point map, depth, **normals, camera intrinsics (FOV)** in one pass | **MIT** (HF tag; code MIT, https://github.com/microsoft/MoGe) | **Yes. First choice.** |
| **Depth Anything 3** `DA3MONO-LARGE` (relative, predicts depth not disparity) and `DA3METRIC-LARGE` | depth; Metric gives metres via focal | **Apache-2.0** (README table, https://github.com/ByteDance-Seed/Depth-Anything-3). Note: `DA3-LARGE`, `DA3-GIANT` and the Nested series are **CC BY-NC 4.0** | Yes, the Mono/Metric checkpoints only. Second opinion. |
| Depth Anything V2 Small (what `blender/kit/prep.py` line 28 uses today) | relative disparity | Apache-2.0 (Small); the Large is CC BY-NC | Yes, but it is the weakest of these; upgrade. |
| Marigold v1.1 (`prs-eth/marigold-depth-v1-1`) | affine depth, diffusion-based, sharp | OpenRAIL++ (commercial with use restrictions) | Possible; slow, and no intrinsics. |
| Apple **Depth Pro** (2024) | metric depth + focal | HF tag `apple-amlr`, GitHub LICENSE a permissive Apple sample-code licence: contradictory | Only after a licence read. *T50.* |
| Apple **Depth Pro 2** (Nov 2026, sharp and temporally consistent) and Apple **SHARP** (single photo to 3D Gaussians in under a second) | metric depth / Gaussians | **apple-amlr: "exclusively for Research Purposes", non-commercial** (LICENSE_MODEL) | **No.** |

Why MoGe for rooms (judgement, T25 A55): a camera projection needs three things right: the **field of view** (else walls bend when the camera moves), **planarity of walls, floor and ceiling**, and **sharp depth edges** at door frames and furniture. MoGe returns the intrinsics and normals with the depth, so the projection geometry is self-consistent, and MoGe-2's paper trains on real data with cleaned boundaries (https://arxiv.org/abs/2507.02546). A November 2026 study finds metric models "still fail in everyday scenes, mostly on scale" (https://arxiv.org/pdf/2611.20518): scale does not matter to us (the camera's travel is set relative to the room's median depth), shape does. When the JPEG keeps EXIF, the photographer's focal length beats any estimate; Ovi may strip it (to check on the four photos).

Three interior specifics, all judgement: windows read as either the glass plane or the view beyond, and both are acceptable because a push toward a window wants the view to move less than the frame; mirrors are estimated at the virtual depth of the reflection, which is what a moving camera would actually see, so leave them; thin things (chandelier arms, chair legs, railings) are where flying pixels and "rubber sheet" stretch appear, so the mesh must be torn at depth edges (2.3).

### 2.2 The rendering: projection on a torn mesh, inside the original frustum (recipe, judgement built on sourced pieces)

The Blender lane already does half of this: `blender/kit/kit.py` `relief()` turns a photo plus a depth map into a displaced mesh with the photo as an emissive material (Standard view, so the pixels stay the photographer's), rendered on arctic-cycles with OptiX. A room is the same thing without the cut-out and with the camera inside.

1. **Geometry.** Unproject the MoGe point map into a grid mesh, one vertex per 3-4 source pixels (about 2 M vertices for 6720x4480, fine for Blender), UVs = the pixel coordinates of the original. Camera = the photo's camera: origin, MoGe or EXIF focal length, sensor fit to the photo's aspect.
2. **Tear at depth edges.** Delete triangles whose three depths differ by more than a threshold in log depth (the classic layered-depth trick of 3D Photo Inpainting, Shih et al. CVPR 2020, https://arxiv.org/abs/2004.04727, and 3D Ken Burns, Niklaus et al. 2019, https://arxiv.org/abs/1909.05483). This turns stretched "rubber" into honest holes, and the holes are now measurable.
3. **Material.** Emission of the original JPEG at full 30 MP, no lights, Standard view transform, film transparent: every visible pixel is a pixel of the photograph.
4. **Render.** EEVEE (emission only, no sampling noise) at 3840x2160 or 2160x3840 straight from the 30 MP source, 24 or 25 fps. Two passes per frame: the colour, and **the coverage alpha**. Where alpha is below 1, no photograph pixel exists: that is the **disocclusion mask, per frame, for free**. It is both the truth audit (percentage of the frame that is not the photograph) and the inpainting mask. Expected time: seconds per frame on the RTX PRO 6000 for an emission-only scene; about 2-4 minutes for a 5-second 4K shot. *T35.*
5. **Camera path: the frustum rule.** Every frame's view must stay inside the original photo's frustum, so no frame ever needs content beyond the photo's border. A dolly-in satisfies it automatically. A lateral slide or a pedestal satisfies it if it starts already pushed in by about 10-15 % and travels within that margin; a 30 MP photograph has 1.75x headroom over a 4K width and 3.5x over 1080p, so the push costs no sharpness. A **pull-back is a dolly-in played backwards**: it ends on the full photograph instead of revealing what lies outside it. This one rule removes the borders as a source of invention; only disocclusions behind foreground objects remain. *T20 A70.*
6. **Straight verticals.** Keep the virtual camera level (no pitch, no roll) and frame up or down with Blender's **lens shift** (`camera.data.shift_y`), which is an architectural shift lens: a pedestal rise to a painted ceiling is a vertical translation plus a growing `shift_y`, and verticals stay exactly parallel. Professional interior photographs are usually already vertical-corrected (shift lens or keystone in post), which means the effective principal point is off-centre; the horizon line in the photo (where horizontal lines converge) marks its height, and placing the Blender principal point there keeps verticals true during the move. *T30 A45.*

### 2.3 How far the camera can move (sourced rule of thumb plus judgement)

The published single-image systems keep the camera within a small fraction of scene depth: 3D Ken Burns synthesises "a small amount of camera motion"; 3D Photo Inpainting fills the reveal behind each depth edge with a learned inpainter and its demos move roughly 5-10 % of scene depth. HIGH_PRODUCTION.md section 7.5 already sets 5-10 % of the room's depth. My judgement for luxury interiors, where a seam on a cornice is a visible flaw: **about 3 % of the median depth with no inpainting, up to about 8 % when the holes are filled from another photograph or a small texture fill, never more from a single photograph**. In a 7 m salon that is 20-55 cm of travel over 4-5 seconds, which is a real, slow gimbal dolly; combined with a gentle focal change (a 1.0 to 1.08 dolly-zoom), it reads larger. The coverage alpha makes this a measured limit instead of a guess: a shot is accepted when no frame has more than, say, 0.5 % uncovered pixels before filling and no hole is wider than about 12 px at 4K. *T30 A60.*

### 2.4 Filling the disocclusions, ranked by truth

1. **Nothing to fill.** Choose the move so the holes stay under the threshold, close them with a texture stretch (OpenCV Telea on the alpha mask), and nothing invented is visible at walking speed. Truth risk near zero.
2. **Another real photograph fills them.** The listing has 20-40 photographs, several of the same room from other points. Register them into one scene (Pi3 is BSD-2 per its HF tag; DA3-BASE is Apache-2.0 and estimates poses; VGGT-1B is CC BY-NC and its `-Commercial` variant is gated; MASt3R is CC BY-NC-SA), project the second photo onto the same geometry, and use its real pixels where the first has none. Truth risk: none for content, small for exposure mismatch (professional sets are graded consistently). *T40 A75. This is the strongest idea in this section: the listing's own other photographs are the inpainting.*
3. **LaMa** (big-lama, Apache-2.0) on thin slivers: continues wall, parquet and plaster texture and rarely invents an object in a band a few pixels wide. Risk low for slivers, real for large holes.
4. **LTX masked retake** (section 1.1): encode the 2.5D render as the source video, keep every latent cell the coverage alpha calls covered, let LTX-2.5 denoise only the hole cells. Temporally coherent, and the model sees the true room around each hole. Caveat: the LTX VAE cell is 32x32 px by 8 frames, so the kept area is re-synthesised at cell level and the mask must be dilated; text and fine ornament near holes may soften. About 60 lines adapted from `retake.py`. Risk moderate; it must pass the section 5 check. *T45 A65.*
5. A generic diffusion inpainter (Flux Fill and the like) on large holes: plausible, and plausible is exactly the risk (a lamp that was never there). Not for listings.

