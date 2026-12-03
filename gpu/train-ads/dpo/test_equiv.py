"""Check make_input against the official process_modality on a fake clip (CPU): same sigma/noise/first-frame -> identical tensors."""
import sys, torch
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from dpo_common import make_input
from ltx_trainer.training_strategies.flexible import conditioning as C
from ltx_trainer.training_strategies.flexible.config import ModalityConfig
from ltx_trainer.timestep_samplers import SAMPLERS

torch.manual_seed(0)
lat = {'latents': torch.randn(1, 128, 7, 40, 22), 'num_frames': torch.tensor([7]), 'height': torch.tensor([40]), 'width': torch.tensor([22]), 'fps': torch.tensor([24.0])}
cond = {'video_prompt_embeds': torch.randn(1, 16, 32), 'prompt_attention_mask': torch.ones(1, 16)}
batch = {'video_latents': lat, 'conditions': cond}
mc = ModalityConfig.model_validate({'is_generated': True, 'latents_dir': 'latents', 'conditions': [{'type': 'first_frame', 'probability': 0.8}]})
data = C.patchify_latent_data(lat, 'video'); L = data.latents.shape[1]
for ff in (True, False):
    sigma = torch.tensor([0.37]); noise = torch.randn(1, L + 500, 128)
    class S:  # sampler returning our sigma
        def sample_for(self, x): return sigma
    orig_rl, orig_r = torch.randn_like, torch.rand
    torch.randn_like = lambda x, **k: noise[:, :L].to(x.dtype)
    torch.rand = lambda *a, **k: torch.zeros(1) if ff else torch.ones(1)
    try:
        off = C.process_modality(mc, batch, 'video', S(), None)
    finally:
        torch.randn_like, torch.rand = orig_rl, orig_r
    clip = {'data': data, 'positions': C.positions_for(data, 'video'), 'cond': cond}
    mod, tg, lm = make_input(clip, sigma, noise, ff)
    o = off.modality
    checks = dict(latent=torch.equal(o.latent, mod.latent), timesteps=torch.equal(o.timesteps.values, mod.timesteps.values),
                  positions=torch.equal(o.positions, mod.positions), keyframes=torch.equal(o.keyframes_mask, mod.keyframes_mask),
                  targets=torch.equal(off.targets, tg), loss_mask=torch.equal(off.loss_mask, lm), sigma=torch.equal(o.sigma, mod.sigma))
    print('first_frame', ff, checks, 'ALL_EQUAL' if all(checks.values()) else 'MISMATCH')
