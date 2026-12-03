#!/usr/bin/env python
"""Offline DiffusionNFT LoRA on real ad outcomes (Zheng et al. 2025, arXiv 2509.16117, Eq. 5-6 / Alg. 1, offline: the data are
real ad clips, not samples from the policy). Copied from gpu/train-ads/pref/train_slider.py and changed in the loss only.

Per sample with a soft label r in [0, 1] (real outcome within the brand, see labels.py; no language model):
  v_old   = base velocity, LoRA scale 0, no grad;  v_theta = LoRA scale 1, with grad;  same noise, same t, same conditioning
  Delta   = v_theta - v_old;  v_plus = v_old + b * Delta;  v_minus = v_old - b * Delta
  L       = r * ||v_plus - v||^2 + (1 - r) * ||v_minus - v||^2
over exactly the tokens the official loss counts (first-frame conditioning tokens excluded by the trainer's loss mask, same
masked mean as compute_modality_loss). The saved LoRA is the +1 direction (v_plus at b = 1 is the LoRA at scale 1).

Runs the official ltx-trainer untouched (patches FlexibleStrategy in this process only):
  cd /workspace/LTX-2/packages/ltx-trainer && uv run python train_nft.py CONFIG.yaml LABELS.json [B] [--check]
  LABELS.json: {"<clip id = video file stem>": r}
  --check: on the 50th batch (non-zero LoRA) also compute the official loss (LoRA scale 1) and the slider loss at scale -1 and log the
  differences to NFT at r = 1 and r = 0 (b = 1), then go on training.
"""
import json, os, random, sys, time
from pathlib import Path

import yaml
import torch
from torch.utils.data import DataLoader, Sampler

from ltx_trainer import progress as _progress
from ltx_trainer.config import LtxTrainerConfig
from ltx_trainer.datasets import PrecomputedDataset
from ltx_trainer.trainer import LtxvTrainer
from ltx_trainer.training_strategies.flexible.strategy import FlexibleStrategy
from ltx_trainer.training_strategies.flexible.conditioning import compute_modality_loss
from ltx_trainer.training_strategies.types import MetricValue
from peft.tuners.lora import LoraLayer


class Shuffle(Sampler):
    """Batches of one labelled index, reshuffled every pass with a fixed seed (nft and nft_r see the same order)."""
    def __init__(self, idx, seed=42):
        self.idx, self.rng = list(idx), random.Random(seed)
    def __len__(self):
        return len(self.idx)
    def __iter__(self):
        p = self.idx[:]; self.rng.shuffle(p)
        for i in p: yield [i]


def masked(pred, targets, loss_mask):
    """The tokens compute_modality_loss counts: last len(targets) tokens, loss mask as float [B, T, 1]."""
    T = targets.shape[1]
    return pred[:, -T:, :], loss_mask[:, -T:].unsqueeze(-1).float()


def mmean(x, m):
    """compute_modality_loss's reduction: masked mean over (seq, channels), [B,]."""
    return (x * m).mean(dim=[-2, -1]) / m.mean(dim=[-2, -1]).clamp(min=1e-8)


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    check = '--check' in sys.argv
    cfg_path, labels_path = Path(args[0]), Path(args[1])
    b = float(args[2]) if len(args) > 2 else 1.0
    labels = {k: float(v) for k, v in json.load(open(labels_path)).items()}
    cfg = yaml.safe_load(open(cfg_path))
    out = Path(cfg.get('output_dir', 'outputs')); out.mkdir(parents=True, exist_ok=True)
    log = open(out / 'loss.jsonl', 'a', buffering=1)
    t0 = time.time(); state = {'step': 0, 'm': {}}
    idx_label = {}

    def build_dataloader(self, batch_size):
        assert batch_size == 1, 'NFT training uses batch 1 (r is per sample)'
        ds = PrecomputedDataset(self.config.data.preprocessed_data_root, data_sources=self.config.get_data_sources())
        files = ds.sample_files[next(iter(ds.sample_files))]
        for i, f in enumerate(files):
            r = labels.get(Path(f).stem)
            if r is not None: idx_label[i] = r
        print(f'[nft] {len(idx_label)} labelled clips, {len(files) - len(idx_label)} without label (unused), b={b}', flush=True)
        nw = self.config.data.num_dataloader_workers
        return DataLoader(ds, batch_sampler=Shuffle(sorted(idx_label)), num_workers=nw, pin_memory=nw > 0, persistent_workers=nw > 0)

    layers = []
    def set_scale(s):
        for m in layers:
            for ad in m.scaling:
                m.scaling[ad] = s * m.lora_alpha[ad] / m.r[ad]

    def compute_loss(self, batch, models):
        tr = models.models['transformer']
        if not layers:
            layers.extend(m for m in tr.modules() if isinstance(m, LoraLayer))
            print(f'[nft] {len(layers)} LoRA layers', flush=True)
        r = idx_label[int(batch['idx'][0])]
        self._ensure_reference_scale_factors(batch)
        self._apply_context_connectors(batch['conditions'], models)
        mi = self._prepare_training_inputs(batch)
        assert mi.audio_targets is None, 'NFT loss is written for video only (skip_audio)'
        set_scale(0.0)
        with torch.no_grad():
            v_old, _ = tr(video=mi.video, audio=mi.audio, perturbations=None)
        set_scale(1.0)
        v_th, _ = tr(video=mi.video, audio=mi.audio, perturbations=None)
        tgt = mi.video_targets
        p, m = masked(v_th, tgt, mi.video_loss_mask)
        o, _ = masked(v_old.detach(), tgt, mi.video_loss_mask)
        p, o, tgt_f = p.float(), o.float(), tgt.float()
        d = p - o
        v_plus, v_minus = o + b * d, o - b * d
        loss = r * mmean((v_plus - tgt_f).pow(2), m) + (1 - r) * mmean((v_minus - tgt_f).pow(2), m)   # [B,]
        with torch.no_grad():
            fm = mmean((p - tgt_f).pow(2), m).mean().item()
            fm_old = mmean((o - tgt_f).pow(2), m).mean().item()
            rel = (mmean(d.pow(2), m).sqrt() / mmean(o.pow(2), m).sqrt().clamp(min=1e-8)).mean().item()
            if check and 'check' not in state and state['step'] >= 49:   # step 50: the LoRA B is zero at init, so an earlier check is trivial
                off = compute_modality_loss(pred=v_th, targets=tgt, loss_mask=mi.video_loss_mask).float().mean().item()
                nft1 = mmean((o + d - tgt_f).pow(2), m).mean().item()
                set_scale(-1.0)
                v_neg, _ = tr(video=mi.video, audio=mi.audio, perturbations=None)
                set_scale(1.0)
                sl0 = compute_modality_loss(pred=v_neg, targets=tgt, loss_mask=mi.video_loss_mask).float().mean().item()
                nft0 = mmean((o - d - tgt_f).pow(2), m).mean().item()
                state['check'] = {'official_loss_scale+1': off, 'nft_r1_b1': nft1, 'abs_diff_r1': abs(off - nft1),
                                  'slider_loss_scale-1': sl0, 'nft_r0_b1': nft0, 'abs_diff_r0': abs(sl0 - nft0)}
                print('[nft] check', json.dumps(state['check']), flush=True)
                json.dump(state['check'], open(out / 'check.json', 'w'), indent=1)
        sigma = mi.video.sigma.detach()
        state['m'] = {'nft/r': r, 'nft/fm': fm, 'nft/fm_old': fm_old, 'nft/delta_rel': rel, 'nft/sigma': float(sigma.float().mean())}
        dl = loss.detach()
        metrics = {'train/loss': MetricValue(value=dl.mean().item(), weight=float(dl.numel()), reduction='mean')}
        return loss, metrics

    FlexibleStrategy.build_dataloader = build_dataloader
    FlexibleStrategy._compute_loss = compute_loss

    orig = _progress.TrainingProgress.update_training
    def update_training(self, *, metrics, step_time, advance=True):
        if advance: state['step'] += 1
        rec = {'step': state['step'], 't': round(time.time() - t0, 2), 'step_time': round(float(step_time), 4)}
        for k, v in metrics.items():
            try: rec[k] = float(getattr(v, 'value', v))
            except Exception: pass
        rec.update(state['m'])
        log.write(json.dumps(rec) + '\n')
        if state['step'] % 25 == 0 or state['step'] <= 3:
            print(f"[train] step {state['step']} " + ' '.join(f'{k}={v:.4g}' for k, v in rec.items() if k not in ('step', 't')) + f" t={rec['t']:.0f}s", flush=True)
        return orig(self, metrics=metrics, step_time=step_time, advance=advance)
    _progress.TrainingProgress.update_training = update_training

    run = {'config': str(cfg_path), 'labels': str(labels_path), 'b': b,
           'method': 'offline DiffusionNFT LoRA (Zheng et al. 2025, arXiv 2509.16117): L = r||v_old + b*Delta - v||^2 + (1-r)||v_old - b*Delta - v||^2, Delta = v_theta - v_old, soft r from real outcomes within brand',
           'host': os.uname().nodename, 'gpu': torch.cuda.get_device_name(0), 'started_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
    json.dump(run, open(out / 'run.json', 'w'), indent=1)
    trainer = LtxvTrainer(LtxTrainerConfig.from_dict(cfg))
    trainer.train(disable_progress_bars=True)
    run.update(finished_at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), wall_seconds=round(time.time() - t0, 1), steps=state['step'],
               clips=len(idx_label), check=state.get('check'))
    json.dump(run, open(out / 'run.json', 'w'), indent=1)
    print(f"[train] done {state['step']} steps in {time.time() - t0:.0f}s", flush=True)


if __name__ == '__main__':
    main()
