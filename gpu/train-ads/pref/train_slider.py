#!/usr/bin/env python
"""Slider LoRA on real ad outcomes (Concept Sliders, Gandikota et al. 2023, image-pair variant moved to video):
one LoRA trained on performers and non-performers together; before each forward pass the LoRA scale is set by the sample's real
outcome label: +1 on a performer clip, -1 on a non-performer clip; the loss is the official trainer's flow-matching loss otherwise.
The adapter therefore holds the direction non-performer -> performer; the saved weights are the +1 direction.
Batches alternate performer / non-performer (each side reshuffled every pass). No language model decides anything.

Runs the official ltx-trainer untouched (patches FlexibleStrategy in this process only) and logs loss.jsonl like /workspace/gl/train_gl.py:
  cd /workspace/LTX-2/packages/ltx-trainer && uv run python train_slider.py CONFIG.yaml LABELS.json
  LABELS.json: {"<clip id = video file stem>": 1 | -1 | {"y": 1 | -1, "b": brand_id}}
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
from peft.tuners.lora import LoraLayer


class Alternate(Sampler):
    """Batches of one index, labels alternating +1, -1, +1, ... (50/50 performer / non-performer); both sides reshuffled each pass.
    Each performer step is followed by a non-performer of the same brand when the brand has one left in this pass (same product,
    budget and audience: the contrast is closer to the creative), else by a random non-performer."""
    def __init__(self, pos, neg, brand, seed=42):
        self.pos, self.neg, self.brand, self.rng = list(pos), list(neg), brand, random.Random(seed)
    def __len__(self):
        return 2 * min(len(self.pos), len(self.neg))
    def __iter__(self):
        p, n = self.pos[:], self.neg[:]; self.rng.shuffle(p); self.rng.shuffle(n)
        by = {}
        for j in n: by.setdefault(self.brand.get(j), []).append(j)
        left = set(n); self.paired = 0
        for a in p[:len(self)//2]:
            same = [j for j in by.get(self.brand.get(a), []) if j in left] if self.brand.get(a) is not None else []
            b = same[0] if same else next(j for j in n if j in left)
            self.paired += bool(same); left.discard(b)
            yield [a]; yield [b]


def main() -> None:
    cfg_path, labels_path = Path(sys.argv[1]), Path(sys.argv[2])
    labels = json.load(open(labels_path))
    cfg = yaml.safe_load(open(cfg_path))
    out = Path(cfg.get('output_dir', 'outputs')); out.mkdir(parents=True, exist_ok=True)
    log = open(out / 'loss.jsonl', 'a', buffering=1)
    t0 = time.time(); state = {'step': 0, 'sign': 0.0, 'counts': {1: 0, -1: 0}}
    idx_label = {}

    def build_dataloader(self, batch_size):
        assert batch_size == 1, 'slider training uses batch 1 (the sign is per sample)'
        ds = PrecomputedDataset(self.config.data.preprocessed_data_root, data_sources=self.config.get_data_sources())
        files = ds.sample_files[next(iter(ds.sample_files))]
        pos, neg, brand = [], [], {}
        for i, f in enumerate(files):
            lb = labels.get(Path(f).stem)
            if lb is None: continue
            if isinstance(lb, dict): brand[i] = lb.get('b'); lb = lb['y']
            idx_label[i] = lb; (pos if lb > 0 else neg).append(i)
        print(f'[slider] {len(pos)} performer, {len(neg)} non-performer clips, {len(files) - len(idx_label)} without label (unused)', flush=True)
        nw = self.config.data.num_dataloader_workers
        return DataLoader(ds, batch_sampler=Alternate(pos, neg, brand), num_workers=nw, pin_memory=nw > 0, persistent_workers=nw > 0)

    orig_loss = FlexibleStrategy._compute_loss
    layers = []
    def compute_loss(self, batch, models):
        if not layers:
            layers.extend(m for m in models.models['transformer'].modules() if isinstance(m, LoraLayer))
            print(f'[slider] {len(layers)} LoRA layers', flush=True)
        sign = float(idx_label[int(batch['idx'][0])])
        for m in layers:
            for ad in m.scaling:
                m.scaling[ad] = sign * m.lora_alpha[ad] / m.r[ad]
        state['sign'] = sign; state['counts'][int(sign)] += 1
        loss, metrics = orig_loss(self, batch, models)
        metrics['slider/sign'] = sign
        return loss, metrics

    FlexibleStrategy.build_dataloader = build_dataloader
    FlexibleStrategy._compute_loss = compute_loss

    orig = _progress.TrainingProgress.update_training
    def update_training(self, *, metrics, step_time, advance=True):
        if advance: state['step'] += 1
        rec = {'step': state['step'], 't': round(time.time() - t0, 2), 'step_time': round(float(step_time), 4), 'sign': state['sign']}
        for k, v in metrics.items():
            try: rec[k] = float(getattr(v, 'value', v))
            except Exception: pass
        log.write(json.dumps(rec) + '\n')
        if state['step'] % 25 == 0 or state['step'] <= 3:
            print(f"[train] step {state['step']} " + ' '.join(f'{k}={v:.4g}' for k, v in rec.items() if k not in ('step', 't')) + f" t={rec['t']:.0f}s", flush=True)
        return orig(self, metrics=metrics, step_time=step_time, advance=advance)
    _progress.TrainingProgress.update_training = update_training

    run = {'config': str(cfg_path), 'method': 'slider LoRA: scale +1 on performer clips, -1 on non-performer clips (Concept Sliders, image-pair variant on video, real outcomes)',
           'host': os.uname().nodename, 'gpu': torch.cuda.get_device_name(0), 'started_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
    json.dump(run, open(out / 'run.json', 'w'), indent=1)
    trainer = LtxvTrainer(LtxTrainerConfig.from_dict(cfg))
    trainer.train(disable_progress_bars=True)
    run.update(finished_at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), wall_seconds=round(time.time() - t0, 1), steps=state['step'],
               clips={'performer': sum(1 for v in idx_label.values() if v > 0), 'non_performer': sum(1 for v in idx_label.values() if v < 0)},
               samples_seen={'performer': state['counts'][1], 'non_performer': state['counts'][-1]})
    json.dump(run, open(out / 'run.json', 'w'), indent=1)
    print(f"[train] done {state['step']} steps in {time.time() - t0:.0f}s", flush=True)


if __name__ == '__main__':
    main()
