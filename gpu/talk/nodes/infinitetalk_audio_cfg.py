# presenter lane: InfiniteTalk audio guidance for ComfyUI's native WanInfiniteTalkToVideo.
# The native node feeds the audio to the cond and the uncond pass alike, so only the text is guided (audio guidance = 1).
# InfiniteTalk's own sampler (MeiGen-AI/InfiniteTalk wan/multitalk.py) runs three passes:
#   noise = uncond + text_scale * (cond - drop_text) + audio_scale * (drop_text - uncond)
#   cond = text + audio, drop_text = negative text + audio, uncond = negative text + zero audio.
# This node adds the third pass (negative text, zero audio features through the same audio projection) and folds it into
# the cond output so ComfyUI's standard cfg (scale = text_scale) gives exactly the formula above. Model card: text 5, audio 4, 40 steps, no LoRA.
import torch
import comfy.samplers
from comfy.ldm.wan.model_multitalk import project_audio_features, MultiTalkCrossAttnPatch
from comfy_extras.nodes_wan import linear_interpolation


class _BatchAudio:
    """ComfyUI batches cond and uncond into one forward (B=2) but the native patch holds audio for B=1 (it only ever ran at cfg 1).
    Repeat the audio rows per batch item, in the (B N_t) order the attention reshapes to."""
    def __init__(self, inner): self.inner = inner
    def __call__(self, kwargs):
        to = kwargs.get("transformer_options", {})
        ae = to.get("audio_embeds"); B = kwargs["x"].shape[0]
        if ae is None or B == 1 or ae.dim() != 4 or ae.shape[0] != 1:
            return self.inner(kwargs)
        to["audio_embeds"] = ae.repeat(1, B, 1, 1)
        try:
            return self.inner(kwargs)
        finally:
            to["audio_embeds"] = ae
    def models(self): return self.inner.models()


class InfiniteTalkAudioCFG:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "model": ("MODEL",),
            "model_patch": ("MODEL_PATCH",),
            "audio_encoder_output": ("AUDIO_ENCODER_OUTPUT",),
            "length": ("INT", {"default": 81, "min": 1, "max": 4096}),
            "audio_cfg": ("FLOAT", {"default": 4.0, "min": 0.0, "max": 20.0, "step": 0.1}),
        }}
    RETURN_TYPES = ("MODEL",)
    FUNCTION = "patch"
    CATEGORY = "model/conditioning/wan/infinite talk"

    def patch(self, model, model_patch, audio_encoder_output, length, audio_cfg):
        all_layers = audio_encoder_output["encoded_audio_all_layers"]
        enc = torch.stack(all_layers, dim=0).squeeze(1)[1:]
        enc = linear_interpolation(enc, input_fps=50, output_fps=25).movedim(0, 1)
        zeros = torch.zeros((max(length, enc.shape[0]),) + tuple(enc.shape[1:]), dtype=enc.dtype, device=enc.device)
        null = project_audio_features(model_patch.model.audio_proj, [zeros], 0, length).to(model.model_dtype())
        m = model.clone()
        to0 = dict(m.model_options.get("transformer_options", {}))
        pa = dict(to0.get("patches", {}))
        pa["attn2_patch"] = [_BatchAudio(p) if isinstance(p, MultiTalkCrossAttnPatch) else p for p in pa.get("attn2_patch", [])]
        to0["patches"] = pa
        m.model_options["transformer_options"] = to0
        a = float(audio_cfg)

        def pre_cfg(args):
            out = args["conds_out"]
            conds = args["conds"]
            t = float(args["cond_scale"])
            if a == 1.0 or len(conds) < 2 or conds[1] is None or len(out) < 2:
                return out
            mo = dict(args["model_options"])
            to = dict(mo.get("transformer_options", {}))
            to["audio_embeds"] = null.to(args["input"].device)
            mo["transformer_options"] = to
            u0 = comfy.samplers.calc_cond_batch(args["model"], [conds[1]], args["input"], args["timestep"], mo)[0]
            out = list(out)
            out[0] = out[0] + ((a - 1.0) / max(t, 1e-6)) * (out[1] - u0)
            return out

        m.set_model_sampler_pre_cfg_function(pre_cfg, disable_cfg1_optimization=False)
        return (m,)


NODE_CLASS_MAPPINGS = {"InfiniteTalkAudioCFG": InfiniteTalkAudioCFG}
