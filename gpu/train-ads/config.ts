// The training recipe of an ads round, as the official ltx-trainer config (copied from learn/round.ts trainConfig so an
// ads LoRA and a gl-ltx LoRA are the same kind of file, then made lighter: fewer steps, two frame buckets, no mid-run videos).
//   bun gpu/train-ads/config.ts --rdir /workspace/runs/ads-round1_p --steps 600 [--rank 32] [--lr 1e-4] [--no-grad-ckpt] > config.json
import { arg, flag } from '../../learn/lib.ts';

export const BASE = { family: 'LTX-2.3', train_ckpt: '/workspace/models/ltx-2.3/ltx-2.3-22b-dev.safetensors', gen_ckpt: '/workspace/models/ltx-2.3/ltx-2.3-22b-distilled-1.1.safetensors', gemma: '/workspace/models/gemma3' };
export const TARGETS = ['attn1.to_k', 'attn1.to_q', 'attn1.to_v', 'attn1.to_out.0', 'attn2.to_k', 'attn2.to_q', 'attn2.to_v', 'attn2.to_out.0'];

export function trainConfig(o: { rdir: string; steps: number; rank: number; lr: number; gradCkpt: boolean; ckptEvery?: number; seed?: number; from?: string }) {
  return {
    training_strategy: {
      name: 'flexible',
      model: { model_path: BASE.train_ckpt, text_encoder_path: BASE.gemma, load_text_encoder_in_8bit: false },
      training_mode: 'lora',
      // video branch only (self-attention and text cross-attention), the same modules as gl-ltx-v1: the audio branch is not touched
      lora: { rank: o.rank, alpha: o.rank, dropout: 0.0, target_modules: TARGETS },
      quantization: null,
      // real ad shots are 3 s when the shot allows it and 2 s otherwise: two buckets, batch 1
      data: { preprocessed_data_root: `${o.rdir}/pre`, dataset_file: `${o.rdir}/dataset.json`, num_dataloader_workers: 2, resolution_buckets: [[704, 1280, 73], [704, 1280, 49]], skip_audio: true },
      // the factory uses the model image-to-video, so most steps train with a clean first frame
      video: { is_generated: true, latents_dir: 'latents', conditions: [{ type: 'first_frame', probability: 0.8 }] },
      optimizer: { learning_rate: o.lr, optimizer_type: 'adamw', scheduler_type: 'linear', scheduler_params: {}, gradient_checkpointing: o.gradCkpt },
      timestep_sampling: { timestep_sampling_mode: 'shifted_logit_normal', timestep_sampling_params: {} },
      validation: { samples: [], negative_prompt: 'worst quality, inconsistent motion, blurry, jittery, distorted', video_dims: [544, 960, 49], frame_rate: 24.0, seed: 42, inference_steps: 20, video_cfg_scale: 3.0, video_stg_scale: 1.0, stg_blocks: [28], guidance_rescale: 0.7, generate_audio: false },
    },
    optimization: { steps: o.steps, batch_size: 1, gradient_accumulation_steps: 1, max_grad_norm: 1.0, mixed_precision_mode: 'bf16' },
    validation: { interval: null, skip_initial_validation: true },   // evaluation is the held-out side-by-side, not mid-run samples
    // from: start from the weights of a shared LoRA (trained on both labels) instead of from zero, so P and N move from the same point
    checkpoints: { interval: o.ckptEvery ?? Math.max(100, Math.round(o.steps / 3)), keep_last_n: -1, precision: 'bfloat16', ...(o.from ? { load_checkpoint: o.from, no_resume: true } : {}) },
    wandb: { enabled: false },
    seed: o.seed ?? 42,
    output_dir: `${o.rdir}/out`,
  };
}

if (import.meta.main) console.log(JSON.stringify(trainConfig({ rdir: arg('rdir')!, steps: Number(arg('steps', '600')), rank: Number(arg('rank', '32')), lr: Number(arg('lr', '1e-4')), gradCkpt: !flag('no-grad-ckpt'), ckptEvery: arg('ckpt-every') ? Number(arg('ckpt-every')) : undefined }), null, 1));
