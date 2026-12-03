"""Shared pieces of the DPO trainer and its held-out test: load the official ltx-trainer model (LoRA attached, gradient
checkpointing as configured), load precomputed clips by id, build the flow-matching input with a GIVEN noise and timestep
(so a winner and a loser, or the base and the LoRA, see exactly the same draw), and save weights in the official key format.

The math mirrors packages/ltx-trainer/src/ltx_trainer/training_strategies/flexible/conditioning.py (build_modality_sample,
apply_intrinsic_condition with first_frame, process_modality, compute_modality_loss); only the random draws are passed in.
"""
import json
from pathlib import Path

import torch
import yaml
from peft import get_peft_model_state_dict, set_peft_model_state_dict
from safetensors.torch import load_file, save_file
from torch.utils.data import default_collate

from ltx_core.model.transformer.modality import Modality, TokenTimesteps
from ltx_trainer.config import LtxTrainerConfig
from ltx_trainer.datasets import PrecomputedDataset
from ltx_trainer.training_strategies import get_training_strategy
from ltx_trainer.training_strategies.flexible.conditioning import compute_modality_loss, patchify_latent_data, positions_for

CLIP_REL = 'workspace/data/ads-round1/clips'


def load_strategy(config_path):
    cfg = LtxTrainerConfig.from_dict(yaml.safe_load(open(config_path)))
    strategy = get_training_strategy(cfg.training_strategy)
    models = strategy.build_models()          # transformer (PEFT LoRA, grad ckpt per config) on cpu, embeddings processor on cuda
    tr = models.models['transformer'].to('cuda')
    return cfg, strategy, tr


def find_clip(pre_roots, cid):
    for root in pre_roots:
        lat = Path(root) / 'latents' / CLIP_REL / f'{cid}.pt'
        if lat.exists():
            return lat, Path(root) / 'conditions' / CLIP_REL / f'{cid}.pt'
    raise FileNotFoundError(cid)


def to_dev(x, dev='cuda'):
    if isinstance(x, torch.Tensor): return x.to(dev)
    if isinstance(x, dict): return {k: to_dev(v, dev) for k, v in x.items()}
    return x


@torch.no_grad()
def load_clip(strategy, pre_roots, cid):
    """One clip as a batch of 1, text connectors already applied (they are frozen, so once per clip is exact)."""
    lat_p, cond_p = find_clip(pre_roots, cid)
    lat = PrecomputedDataset._normalize_video_latents(torch.load(lat_p, map_location='cpu', weights_only=True))
    cond = torch.load(cond_p, map_location='cpu', weights_only=True)
    batch = to_dev(default_collate([{'video_latents': lat, 'conditions': cond}]))
    strategy._apply_context_connectors(batch['conditions'], strategy.models)
    data = patchify_latent_data(batch['video_latents'], 'video')
    return {'id': cid, 'data': data, 'positions': positions_for(data, 'video', strategy._video_scale_factors), 'cond': batch['conditions']}


def make_input(clip, sigma, noise_full, first_frame):
    """build_modality_sample + first_frame intrinsic condition with a given sigma [1], noise [1, Lmax, C] and decision."""
    data = clip['data']; clean = data.latents; B, L, _ = clean.shape
    noise = noise_full[:, :L].to(clean.dtype)            # same noise for every clip: latent tokens are ordered (f h w), all clips 704x1280
    s = sigma.view(-1, 1, 1)
    latents = (1 - s) * clean + s * noise
    targets = noise - clean
    timesteps = sigma.view(-1, 1).expand(B, L).clone()
    loss_mask = torch.ones(B, L, dtype=torch.bool, device=clean.device)
    hw = data.height * data.width
    if first_frame:
        mask = torch.zeros(B, L, device=clean.device); mask[:, :hw] = 1.0
        m = mask.unsqueeze(-1)
        latents = m * clean + (1 - m) * latents
        timesteps = (1 - mask) * timesteps
        loss_mask = loss_mask & (mask == 0)
    keyframes_mask = torch.zeros(B, L, 1, device=clean.device); keyframes_mask[:, :hw] = 1.0
    c = clip['cond']
    mod = Modality(enabled=True, latent=latents, sigma=sigma, timesteps=TokenTimesteps(timesteps), positions=clip['positions'],
                   context=c['video_prompt_embeds'], context_mask=c['prompt_attention_mask'], keyframes_mask=keyframes_mask)
    return mod, targets, loss_mask


def fm_loss(tr, inp):
    mod, targets, loss_mask = inp
    with torch.autocast('cuda', dtype=torch.bfloat16):
        pred, _ = tr(video=mod, audio=None, perturbations=None)
    return compute_modality_loss(pred=pred.float(), targets=targets.float(), loss_mask=loss_mask)   # [1]


def lora_state(tr):
    w = get_peft_model_state_dict(tr)
    w = {k.replace('base_model.model.', '', 1): v for k, v in w.items()}
    return {f'diffusion_model.{k}': v.detach().to('cpu', torch.bfloat16).contiguous() for k, v in w.items()}


def save_lora(tr, path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    save_file(lora_state(tr), str(path))


def load_lora(tr, path):
    """Same as FlexibleStrategy.load_model_state (official trainer keys)."""
    w = load_file(str(path))
    state = {k.replace('diffusion_model.', '', 1): v for k, v in w.items()}
    res = set_peft_model_state_dict(tr.get_base_model(), state)
    unexpected = getattr(res, 'unexpected_keys', [])
    if unexpected: raise RuntimeError(f'{len(unexpected)} unexpected keys, e.g. {unexpected[:3]}')
    return len(state)


def sample_draw(strategy, gen, L_max, C, device='cuda'):
    """One (sigma, noise, first_frame) draw from a dedicated generator: the strategy's timestep sampler and its 0.8 first-frame rate."""
    noise = torch.randn((1, L_max, C), generator=gen, device=device, dtype=torch.float32)
    state = torch.cuda.get_rng_state(); torch.cuda.manual_seed(int(torch.randint(0, 2**31 - 1, (1,), generator=gen, device=device).item()))
    sigma = strategy._timestep_sampler.sample_for(torch.zeros(1, L_max, 1, device=device))
    torch.cuda.set_rng_state(state)
    p = strategy.config.video.conditions[0].probability if strategy.config.video.conditions else 0.0
    ff = bool(torch.rand((), generator=gen, device=device).item() < p)
    return sigma, noise, ff
