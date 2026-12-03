# presenter lane: one portrait still from a TEXT description (never from a photo or a name). Z-Image-Turbo (Apache-2.0) through local ComfyUI.
# usage: python3 still.py --prompt "..." --seed N --out /workspace/talk/people/NAME/still.png [--w 720 --h 1280]
import argparse, json, os, shutil, time
import comfy
a = argparse.ArgumentParser(); a.add_argument("--prompt", required=True); a.add_argument("--seed", type=int, default=1); a.add_argument("--out", required=True)
a.add_argument("--w", type=int, default=720); a.add_argument("--h", type=int, default=1280); a.add_argument("--steps", type=int, default=9)
# --full: Z-Image (the undistilled base, Apache-2.0) as its model card recommends: 28 to 50 steps, guidance 3 to 5, with a negative prompt; 1088x1920 by default
a.add_argument("--full", action="store_true"); a.add_argument("--cfg", type=float, default=4.0); a.add_argument("--neg", default="")
a.add_argument("--port", type=int, default=8188); a.add_argument("--comfy-out", default="/workspace/talk/ComfyUI/output")
a = a.parse_args()
comfy.URL = "http://127.0.0.1:%d" % a.port
if a.full and a.steps == 9: a.steps = 50
if a.full and a.w == 720: a.w, a.h = 1088, 1920
NEG = a.neg or "cartoon, illustration, 3d render, CGI, painting, airbrushed skin, plastic skin, waxy skin, beauty filter, retouched, glamour, studio portrait, professional model, perfect symmetrical face, oversaturated, HDR, bokeh overload, text, watermark, logo, label, deformed hands, extra fingers, blurry, low quality"
comfy.wait_up()
wf = {
 "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "z_image_turbo_bf16.safetensors", "weight_dtype": "default"}},
 "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen_3_4b.safetensors", "type": "lumina2", "device": "default"}},
 "3": {"class_type": "VAELoader", "inputs": {"vae_name": "ae.safetensors"}},
 "4": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["1", 0], "shift": 3}},
 "5": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": a.prompt}},
 "6": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["5", 0]}},
 "7": {"class_type": "EmptySD3LatentImage", "inputs": {"width": a.w, "height": a.h, "batch_size": 1}},
 "8": {"class_type": "KSampler", "inputs": {"model": ["4", 0], "seed": a.seed, "steps": a.steps, "cfg": a.cfg if a.full else 1, "sampler_name": "res_multistep", "scheduler": "simple", "positive": ["5", 0], "negative": ["6", 0], "latent_image": ["7", 0], "denoise": 1}},
 "9": {"class_type": "VAEDecode", "inputs": {"samples": ["8", 0], "vae": ["3", 0]}},
 "10": {"class_type": "SaveImage", "inputs": {"images": ["9", 0], "filename_prefix": "talk_still/s"}},
}
if a.full:
    wf["1"]["inputs"]["unet_name"] = "z_image_bf16.safetensors"
    wf["6"] = {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": NEG}}
t = time.time()
out = comfy.run(wf, 600)
im = out["10"]["images"][0]
src = os.path.join(a.comfy_out, im.get("subfolder", ""), im["filename"])
os.makedirs(os.path.dirname(a.out), exist_ok=True)
shutil.move(src, a.out)
print(json.dumps({"ok": True, "out": a.out, "seconds": round(time.time() - t, 1), "seed": a.seed}))
