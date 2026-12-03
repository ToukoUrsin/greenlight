# presenter lane: one talking clip. Runs ON arctic-3d against the local ComfyUI.
# Wan 2.2 S2V-14B (Apache-2.0) + lightx2v 4-step LoRA, wav2vec2 audio features, RIFE 4.26 x2 (16 -> 32 fps), ffmpeg to 30 fps H.264 + AAC.
# usage: python3 run_clip.py --image people/NAME/still.png --audio jobs/ID/voice.wav --out jobs/ID/out.mp4 --prompt "..." [--seed N] [--min-seconds S] [--w 720 --h 1280] [--steps 4]
#        --full: InfiniteTalk as its model card runs it at best quality: no step-distill LoRA, 40 steps, text guidance 5, audio guidance 4 (three passes,
#        node InfiniteTalkAudioCFG), shift 11 for 720p, native 720x1280. --base 480|720 picks the Wan 2.1 I2V checkpoint (card: InfiniteTalk runs on the 480P one).
#        --port P / --comfy-out DIR: which ComfyUI on a multi-GPU machine (arctic-talk1/2 run one per GPU).
import argparse, json, math, os, shutil, subprocess, time, glob
import comfy
T = "/workspace/talk"; C = T + "/ComfyUI"
a = argparse.ArgumentParser()
a.add_argument("--image", required=True); a.add_argument("--audio", required=True); a.add_argument("--out", required=True)
a.add_argument("--prompt", required=True); a.add_argument("--seed", type=int, default=7); a.add_argument("--min-seconds", type=float, default=0)
a.add_argument("--w", type=int, default=576); a.add_argument("--h", type=int, default=1024); a.add_argument("--steps", type=int, default=4)  # model size; the file is always 720x1280
a.add_argument("--lead", type=float, default=0.2); a.add_argument("--tail", type=float, default=0.45)
PRE = 0.3125  # the first 5 model frames come out darker and harsher than the rest (seen in the first clip): they are made and cut off
a.add_argument("--shift", type=float, default=0); a.add_argument("--cfg", type=float, default=1.0); a.add_argument("--lora", type=float, default=1.0)
a.add_argument("--engine", default="infinitetalk", choices=["infinitetalk", "s2v"]); a.add_argument("--audio-scale", type=float, default=1.0); a.add_argument("--sampler", default="")
a.add_argument("--full", action="store_true"); a.add_argument("--base", default="480", choices=["480", "720"]); a.add_argument("--audio-cfg", type=float, default=0)
a.add_argument("--port", type=int, default=8188); a.add_argument("--comfy-out", default="")
a.add_argument("--tripod", action="store_true")  # full mode adds a slow hand-held drift (sub-pixel, about 1 to 2 % of the frame) and light phone grain; --tripod leaves the frame locked
a = a.parse_args()
comfy.URL = "http://127.0.0.1:%d" % a.port
if a.full:
    if a.w == 576: a.w, a.h = 720, 1280
    if a.steps == 4: a.steps = 40
    if a.cfg == 1.0: a.cfg = 5.0
    if not a.audio_cfg: a.audio_cfg = 4.0
    if not a.shift: a.shift = 11.0 if a.w * a.h > 600000 else 7.0
    if not a.sampler: a.sampler = "uni_pc"
t0 = time.time()
comfy.wait_up()
def sh(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0: raise SystemExit("failed: %s\n%s" % (" ".join(cmd)[:300], r.stderr[-1500:]))
    return r.stdout
# the voice file carries 0.1 to 0.3 s of silence at each end from the TTS: cut it, so speech_from_s and speech_to_s are where speech really is
trimmed = os.path.join(os.path.dirname(os.path.abspath(a.audio)), "voice_trim.wav")
try:
    sh(["ffmpeg", "-y", "-loglevel", "error", "-i", a.audio, "-af", "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.06,areverse", trimmed])
    if float(sh(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", trimmed]).strip()) > 0.5: a.audio = trimmed
except SystemExit:
    pass
dur = float(sh(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", a.audio]).strip())
IT = a.engine == "infinitetalk"
FPS = 25 if IT else 16   # InfiniteTalk works at 25 fps, Wan 2.2 S2V at 16
if not a.shift: a.shift = 3.0 if IT else 8.0
if IT: PRE = 0.08 if a.full else 0.0   # InfiniteTalk starts on the still itself: no dark first frames (looked at exp_it_576); in full mode frame 0 is the still in its own colours and frame 1 on is the model's (a one-frame colour flash, f_mira_fi_v2 14:40): cut the first 0.08 s of picture and voice together
WIN = 89            # one InfiniteTalk window: trained at 81 frames, 89 still holds; longer lines get a second window
frames = math.ceil((PRE + max(dur + a.lead + a.tail, a.min_seconds)) * FPS)
length = 4 * math.ceil((frames - 1) / 4) + 1
if IT and PRE and length > 153:   # no room for the cut in the longest lines: keep frame 0
    PRE = 0.0; frames = math.ceil((PRE + max(dur + a.lead + a.tail, a.min_seconds)) * FPS); length = 4 * math.ceil((frames - 1) / 4) + 1
if IT and length > 153: raise SystemExit("line too long for two InfiniteTalk windows (%d frames at 25 fps, max 153 = 6.1 s)" % length)
gen_s_len = length / FPS
clip_s = gen_s_len - PRE
job = "%d_%d" % (int(time.time() * 1000), os.getpid())
jd = os.path.dirname(os.path.abspath(a.out)); os.makedirs(jd, exist_ok=True)
# the voice exactly as long as the picture: silence before (mouth starts closed) and after (the look holds)
padded = "%s/input/talk_%s.wav" % (C, job)
sh(["nice", "-n", "10", "ffmpeg", "-y", "-loglevel", "error", "-i", a.audio, "-af", "adelay=%d:all=1,apad,atrim=0:%.4f" % (int((PRE + a.lead) * 1000), gen_s_len), "-ar", "48000", "-ac", "1", padded])
img = "talk_%s.png" % job
sh(["nice", "-n", "10", "ffmpeg", "-y", "-loglevel", "error", "-i", a.image, "-vf", "scale=%d:%d:force_original_aspect_ratio=increase:flags=lanczos,crop=%d:%d" % (a.w, a.h, a.w, a.h), "-frames:v", "1", "%s/input/%s" % (C, img)])
NEG = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"
wf = {
 "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "wan2.2_s2v_14B_bf16.safetensors", "weight_dtype": "default"}},
 "2": {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": "wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors", "strength_model": a.lora}},
 "3": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["2", 0], "shift": a.shift}},
 "4": {"class_type": "CLIPLoader", "inputs": {"clip_name": "umt5_xxl_fp16.safetensors", "type": "wan", "device": "default"}},
 "5": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["4", 0], "text": a.prompt}},
 "6": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["4", 0], "text": NEG}},
 "7": {"class_type": "VAELoader", "inputs": {"vae_name": "wan_2.1_vae.safetensors"}},
 "8": {"class_type": "AudioEncoderLoader", "inputs": {"audio_encoder_name": "wav2vec2_large_english_fp16.safetensors"}},
 "9": {"class_type": "LoadAudio", "inputs": {"audio": os.path.basename(padded)}},
 "10": {"class_type": "AudioEncoderEncode", "inputs": {"audio_encoder": ["8", 0], "audio": ["9", 0]}},
 "11": {"class_type": "LoadImage", "inputs": {"image": img}},
 "12": {"class_type": "WanSoundImageToVideo", "inputs": {"positive": ["5", 0], "negative": ["6", 0], "vae": ["7", 0], "width": a.w, "height": a.h, "length": length, "batch_size": 1, "audio_encoder_output": ["10", 0], "ref_image": ["11", 0]}},
 "13": {"class_type": "KSampler", "inputs": {"model": ["3", 0], "seed": a.seed, "steps": a.steps, "cfg": a.cfg, "sampler_name": "uni_pc", "scheduler": "simple", "positive": ["12", 0], "negative": ["12", 1], "latent_image": ["12", 2], "denoise": 1}},
 "14": {"class_type": "VAEDecode", "inputs": {"samples": ["13", 0], "vae": ["7", 0]}},
 "15": {"class_type": "FrameInterpolationModelLoader", "inputs": {"model_name": "rife_v4.26.safetensors"}},
 "16": {"class_type": "FrameInterpolate", "inputs": {"interp_model": ["15", 0], "images": ["14", 0], "multiplier": 2}},
 "17": {"class_type": "SaveImage", "inputs": {"images": ["16", 0], "filename_prefix": "talk_job/%s/f" % job}},
}
if IT:
    # InfiniteTalk (Apache-2.0) on Wan 2.1 I2V 14B 480p + lightx2v step-distill LoRA. Windows of 81 frames; a second window continues from the last 9 frames.
    L1 = length if length <= WIN else 81
    wf["1"]["inputs"]["unet_name"] = "wan2.1_i2v_%sp_14B_fp16.safetensors" % (a.base if a.full else "480")
    wf["2"]["inputs"]["lora_name"] = "lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors"
    wf["8"]["inputs"]["audio_encoder_name"] = "wav2vec2-chinese-base_fp16.safetensors"
    wf["18"] = {"class_type": "CLIPVisionLoader", "inputs": {"clip_name": "clip_vision_h.safetensors"}}
    wf["19"] = {"class_type": "CLIPVisionEncode", "inputs": {"clip_vision": ["18", 0], "image": ["11", 0], "crop": "none"}}
    wf["20"] = {"class_type": "ModelPatchLoader", "inputs": {"name": "wan2.1_infiniteTalk_single_fp16.safetensors"}}
    def talk(length_, prev=None):
        i = {"mode": "single_speaker", "model": ["3", 0], "model_patch": ["20", 0], "positive": ["5", 0], "negative": ["6", 0], "vae": ["7", 0], "width": a.w, "height": a.h, "length": length_,
             "clip_vision_output": ["19", 0], "start_image": ["11", 0], "audio_encoder_output_1": ["10", 0], "motion_frame_count": 9, "audio_scale": a.audio_scale}
        if prev: i["previous_frames"] = prev
        return {"class_type": "WanInfiniteTalkToVideo", "inputs": i}
    if a.full:
        wf["3"]["inputs"]["model"] = ["1", 0]   # no step-distill LoRA
        del wf["2"]
    def sampler(n, seed, L=81):
        m = [n, 0]
        if a.full and (a.audio_cfg != 1.0 or a.cfg > 1.0):
            wf[n + "a"] = {"class_type": "InfiniteTalkAudioCFG", "inputs": {"model": [n, 0], "model_patch": ["20", 0], "audio_encoder_output": ["10", 0], "length": L, "audio_cfg": a.audio_cfg}}
            m = [n + "a", 0]
        return {"class_type": "KSampler", "inputs": {"model": m, "seed": seed, "steps": a.steps, "cfg": a.cfg, "sampler_name": a.sampler or "euler", "scheduler": "simple", "positive": [n, 1], "negative": [n, 2], "latent_image": [n, 3], "denoise": 1}}
    wf["12"] = talk(L1); wf["13"] = sampler("12", a.seed, L1)
    final = ["14", 0]
    if length > WIN:
        L2 = length - 72
        wf["22"] = talk(L2, ["14", 0]); wf["23"] = sampler("22", a.seed + 1, L2)
        wf["24"] = {"class_type": "VAEDecode", "inputs": {"samples": ["23", 0], "vae": ["7", 0]}}
        wf["25"] = {"class_type": "ImageFromBatch", "inputs": {"image": ["24", 0], "batch_index": 9, "length": L2 - 9}}
        wf["26"] = {"class_type": "ImageBatch", "inputs": {"image1": ["14", 0], "image2": ["25", 0]}}
        final = ["26", 0]
    wf["16"]["inputs"]["images"] = final
elif a.sampler:
    wf["13"]["inputs"]["sampler_name"] = a.sampler
t1 = time.time()
out = comfy.run(wf, 7200 if a.full else 1500)
t2 = time.time()
fd = "%s/talk_job/%s" % (a.comfy_out or C + "/output", job)
n = len(glob.glob(fd + "/f_*.png"))
if n < 8: raise SystemExit("no frames came out (%d)" % n)
HAND = "perspective=x0='18+(10*sin(2*PI*(on/30)*0.31)+5*sin(2*PI*(on/30)*0.83+1.3))':y0='32+(14*sin(2*PI*(on/30)*0.23+2.1)+6*sin(2*PI*(on/30)*0.97+0.4))+(3*sin(2*PI*(on/30)*0.19+0.7))':x1='W-18+(10*sin(2*PI*(on/30)*0.31)+5*sin(2*PI*(on/30)*0.83+1.3))':y1='32+(14*sin(2*PI*(on/30)*0.23+2.1)+6*sin(2*PI*(on/30)*0.97+0.4))-(3*sin(2*PI*(on/30)*0.19+0.7))':x2='18+(10*sin(2*PI*(on/30)*0.31)+5*sin(2*PI*(on/30)*0.83+1.3))':y2='H-32+(14*sin(2*PI*(on/30)*0.23+2.1)+6*sin(2*PI*(on/30)*0.97+0.4))+(3*sin(2*PI*(on/30)*0.19+0.7))':x3='W-18+(10*sin(2*PI*(on/30)*0.31)+5*sin(2*PI*(on/30)*0.83+1.3))':y3='H-32+(14*sin(2*PI*(on/30)*0.23+2.1)+6*sin(2*PI*(on/30)*0.97+0.4))-(3*sin(2*PI*(on/30)*0.19+0.7))':interpolation=cubic:eval=frame" + ",noise=alls=3:allf=t,"
# RIFE x2 frames (50 or 32 fps) -> 30 fps, voice at -16 LUFS, exact length
sh(["nice", "-n", "10", "ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS * 2), "-start_number", "1", "-ss", "%.4f" % PRE, "-i", fd + "/f_%05d_.png", "-ss", "%.4f" % PRE, "-i", padded,
    "-vf", "scale=720:1280:flags=lanczos,fps=30," + (HAND if a.full and not a.tripod else "") + "format=yuv420p", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000", "-c:v", "libx264", "-preset", "medium", "-crf", "15", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-t", "%.4f" % clip_s, "-movflags", "+faststart", a.out])
sh(["ffmpeg", "-y", "-loglevel", "error", "-ss", "%.4f" % PRE, "-i", padded, "-t", "%.4f" % clip_s, os.path.join(jd, "voice_padded.wav")])
shutil.rmtree(fd, ignore_errors=True)
for f in (padded, "%s/input/%s" % (C, img)):
    try: os.remove(f)
    except OSError: pass
print(json.dumps({"ok": True, "out": a.out, "clip_s": round(clip_s, 3), "speech_s": round(dur, 3), "speech_from_s": a.lead, "speech_to_s": round(a.lead + dur, 3), "model_frames": length, "frames_interpolated": n, "engine": a.engine, "model_fps": FPS, "steps": a.steps,
                  "width": 720, "height": 1280, "model_size": "%dx%d" % (a.w, a.h), "fps": 30, "seed": a.seed, "image": os.path.basename(a.image), "full": a.full, "handheld": bool(a.full and not a.tripod), "base": (a.base if a.full else "480") + "p", "cfg": a.cfg, "audio_cfg": a.audio_cfg or 1.0, "shift": a.shift, "sampler": a.sampler or "euler", "port": a.port, "gen_s": round(t2 - t1, 1), "total_s": round(time.time() - t0, 1)}))
