#!/usr/bin/env python
"""Run the official LTX trainer (packages/ltx-trainer) on a config and keep a loss log.

The trainer only reports step metrics to its progress bar and to W&B. This wrapper leaves the trainer untouched
and hooks TrainingProgress.update_training so every step is appended to <output_dir>/loss.jsonl
({step, t, step_time, train/loss, lr...}). It also writes <output_dir>/run.json with wall time.

  cd /workspace/LTX-2/packages/ltx-trainer && uv run python /workspace/gl/train_gl.py /workspace/runs/<run>/config.yaml
"""
import json, os, sys, time
from pathlib import Path

import yaml

from ltx_trainer import progress as _progress
from ltx_trainer.config import LtxTrainerConfig
from ltx_trainer.trainer import LtxvTrainer


def main() -> None:
    cfg_path = Path(sys.argv[1])
    cfg = yaml.safe_load(open(cfg_path))
    out = Path(cfg.get("output_dir", "outputs"))
    out.mkdir(parents=True, exist_ok=True)
    log = open(out / "loss.jsonl", "a", buffering=1)
    t0 = time.time()
    state = {"step": 0}
    orig = _progress.TrainingProgress.update_training

    def update_training(self, *, metrics, step_time, advance=True):
        if advance:
            state["step"] += 1
        rec = {"step": state["step"], "t": round(time.time() - t0, 2), "step_time": round(float(step_time), 4)}
        for k, v in metrics.items():
            try:
                rec[k] = float(v)
            except Exception:
                pass
        log.write(json.dumps(rec) + "\n")
        if state["step"] % 25 == 0 or state["step"] <= 3:
            print(f"[train] step {state['step']} " + " ".join(f"{k}={v:.4g}" for k, v in rec.items() if k not in ('step', 't')) + f" t={rec['t']:.0f}s", flush=True)
        return orig(self, metrics=metrics, step_time=step_time, advance=advance)

    _progress.TrainingProgress.update_training = update_training
    run = {"config": str(cfg_path), "host": os.uname().nodename, "started_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    json.dump(run, open(out / "run.json", "w"))
    trainer = LtxvTrainer(LtxTrainerConfig.from_dict(cfg))
    trainer.train(disable_progress_bars=True)
    run.update(finished_at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), wall_seconds=round(time.time() - t0, 1), steps=state["step"])
    json.dump(run, open(out / "run.json", "w"))
    print(f"[train] done {state['step']} steps in {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
