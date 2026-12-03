#!/usr/bin/env python
"""loss.jsonl -> loss.json (raw + smoothed) and loss.png.   uv run --with matplotlib python plot_loss.py RUN_DIR [TITLE]"""
import json, sys
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

run = Path(sys.argv[1])
title = sys.argv[2] if len(sys.argv) > 2 else run.name
rows = [json.loads(l) for l in open(run / "loss.jsonl") if l.strip()]
key = next((k for k in ("train/loss", "loss") if rows and k in rows[0]), None) or next(k for k in rows[0] if "loss" in k)
steps = [r["step"] for r in rows]
loss = [r[key] for r in rows]
# The per-step flow-matching loss depends heavily on the sampled noise level, so the raw curve is noisy by nature.
# The smoothed line is an exponential moving average (alpha 0.04), bias-corrected.
ema, out, a = 0.0, [], 0.04
for i, v in enumerate(loss):
    ema = a * v + (1 - a) * ema
    out.append(ema / (1 - (1 - a) ** (i + 1)))
n = max(1, len(loss) // 10)
summary = dict(key=key, steps=len(loss), first_10pct_mean=sum(loss[:n]) / n, last_10pct_mean=sum(loss[-n:]) / n,
               seconds=rows[-1]["t"] if rows else 0, median_step_time=sorted(r["step_time"] for r in rows)[len(rows) // 2] if rows else 0)
# Fair comparison inside one noise-level bucket (the trainer logs which bucket each step sampled): first third vs last third.
buckets = sorted({k for r in rows for k in r if k.startswith("train/loss_sigma_")})
third = max(1, len(rows) // 3)
by_sigma = {}
for b in buckets:
    first = [r[b] for r in rows[:third] if b in r]; last = [r[b] for r in rows[-third:] if b in r]
    if first and last:
        by_sigma[b.replace("train/loss_sigma_", "")] = dict(first_third=round(sum(first) / len(first), 4), last_third=round(sum(last) / len(last), 4), n=[len(first), len(last)])
summary["by_sigma"] = by_sigma
json.dump(dict(summary=summary, step=steps, loss=loss, ema=out, lr=[r.get("train/learning_rate/main", r.get("lr")) for r in rows]), open(run / "loss.json", "w"))
fig, ax = plt.subplots(figsize=(9, 4.2), dpi=160)
ax.plot(steps, loss, color="#b9c0c8", lw=0.7, label="per step")
ax.plot(steps, out, color="#0b6e4f", lw=2.0, label="moving average")
ax.set_xlabel("training step"); ax.set_ylabel("flow-matching loss"); ax.set_title(title, loc="left", fontsize=11)
ax.spines[["top", "right"]].set_visible(False); ax.grid(axis="y", color="#e6e8eb", lw=0.6); ax.legend(frameon=False)
fig.tight_layout(); fig.savefig(run / "loss.png")
print(json.dumps(summary))
