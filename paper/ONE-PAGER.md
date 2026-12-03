# Learning what sells: one page

## Three sentences to say
1. We labelled 10,828 real video ads from 958 small food and drink brands by whether the advertiser kept paying for them for 30 days or stopped within a week, and compared each brand's ads only with its own.
2. Within a brand, what predicts a long run is format and offer, not the picture: the look of a single shot ranks a brand's performer above its non-performer 53% of the time, barely better than a coin flip.
3. So fine-tuning the video model on outcomes did not work (20 adapters, 7 methods, none passes, best +0.003), but using the same outcomes to choose the shot before generating did: the move the outcome critic picked scored higher on 10 of 12 unseen products.

## The one figure
paper/figs/forest_within.pdf (Section 4, "Within-brand change in P(performer)"): each feature's within-brand effect with its 95% interval; the blue lines are format and price, every visual hook feature is grey.

## The one number that is true
53% [50, 57]: how often the content of a single shot ranks a brand's performer above its own non-performer, on brands the model never saw (173 brands, brand-bootstrap interval). Pooled across brands the same data look like AUC 0.75, and that is mostly the brand.

Backup numbers if asked: best fine-tune +0.003 (se 0.002) on the outcome critic; shot choice by the text critic +0.011 (se 0.004), 10 of 12 photos (both critics fitted on the same outcomes, so this is not sales).

## Where
PDF: paper/paper.pdf. Numbers: paper/analysis/results.json, RUNS/learn/ads-round2/gate.json, ads-round2/pref/README.md, ads-round2-policy/README.md. Sources (each fetched 3 Dec 2026): paper/sources.jsonl.
- Compute: the outcome fine-tunes ran on Verda GPUs, five machines (4 x B200 180GB, 4 x RTX PRO 6000 96GB), 20.6 GPU-hours, USD 123.4 (ads-round1/machines.json). No H100 was used. Fine-tuned, yes; better, no: no adapter passed its gate.
- Later result: caption words and length on 92,855 labelled organic videos rank an unseen account's hit above its miss with AUC 0.644 [0.638, 0.652].
