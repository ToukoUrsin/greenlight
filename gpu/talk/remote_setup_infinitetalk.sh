#!/bin/bash
# presenter lane: InfiniteTalk weights (Wan 2.1 I2V 480p 14B + InfiniteTalk single patch + chinese-wav2vec2-base + lightx2v I2V LoRA). Runs ON arctic-3d.
export PATH=/root/.local/bin:$PATH HF_XET_HIGH_PERFORMANCE=1
M=/workspace/talk/models; cd /workspace/talk
dl() { nice -n 10 uvx --from 'huggingface_hub[hf_xet]' hf download "$@" --local-dir $M/$(echo $1 | tr / _) ; }
dl Comfy-Org/Wan_2.1_ComfyUI_repackaged split_files/diffusion_models/wan2.1_i2v_480p_14B_fp16.safetensors split_files/clip_vision/clip_vision_h.safetensors split_files/model_patches/wan2.1_infiniteTalk_single_fp16.safetensors &
dl Kijai/wav2vec2_safetensors wav2vec2-chinese-base_fp16.safetensors &
dl Kijai/WanVideo_comfy Lightx2v/lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors &
wait
cd $T/ComfyUI/models 2>/dev/null || cd /workspace/talk/ComfyUI/models
for f in $(find $M/Comfy-Org_Wan_2.1_ComfyUI_repackaged -name '*.safetensors'); do d=$(basename $(dirname $f)); mkdir -p $d; ln -sf $f $d/; done
ln -sf $M/Kijai_wav2vec2_safetensors/wav2vec2-chinese-base_fp16.safetensors audio_encoders/
ln -sf $M/Kijai_WanVideo_comfy/Lightx2v/lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors loras/
ls -laL diffusion_models clip_vision model_patches audio_encoders loras | grep safetensors
echo DL2_DONE
