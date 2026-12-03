# ads-train: the fine-tune that learns from ads that performed against ads that did not

Touko, 3.12.2026: "take ads that perform and ones that don't", "use the Keenable to find good and bad ads", "start by finding stuff online, since we don't yet have data for our own ads", "have it really dig the internet for different brands and videos for them", "really make it ambitious".

One sentence: every round, the pipeline finds video ads of small businesses together with evidence of how each ad did, splits them into performers and non-performers, trains LoRAs on the two sides, ships the **difference**, and proves on held-out shots that the result is better and not garbled before any serving lane loads it. New evidence starts the next round by itself.

## State after rounds 1 and 2 (3.12.2026, 14:00 UTC): what the design became

Touko 14:03 EET: no language model decides what is good. From then on every label is a real outcome (Ad Library run time; TikTok views against the same account's median, found through Keenable) and the gate is a critic fitted on those outcomes (`critic2.py`, `gate.ts`), not learn/judge.ts. Claude vision only describes clips and never sees a label. Sections 1 to 3 below still describe the data path; sections 4 and 5 are the plan as first written and are kept for the record. What was actually run and found:

1. **Methods tried** (all on LTX-2.3 22B, rank 32, 500 to 600 steps): P, N, P - a x N at several scales, tagged C, random-label R, a wider P (round 1); a shared start S then P_s, N_s and two random halves, S + k(P_s - N_s) with its random control, a slider LoRA (`pref/train_slider.py`), offline DiffusionNFT with soft within-brand labels and a shuffled control (`nft/`), Flow-DPO on same-brand pairs and KTO (`dpo/`), Wan 2.2 LoRAs (`wan/`). Reading behind the choices: `RESEARCH.md`.
2. **Three tests, none uses a language model**: (a) the gate: same held-out product photo, prompt and seed through the base and every candidate; critic P(performer), CLIP fidelity to the photo, motion; pass = gain over 2 se, above the best control, fidelity and motion kept, and reported again after correction for the number of candidates; (b) the same without a photo (text only, 32 held-out descriptions); (c) the held-out preference test (`pref/eval_pref.py`): does a LoRA lower the training loss more on unseen performers than on unseen non-performers?
3. **Result: null.** 20 candidates, none passes (a), (b) or (c). Best change +0.003 (se 0.002) against controls at -0.001 to +0.002. Nothing is published; the serving lanes keep the base.
4. **Why**: on 1,146 real clips of 328 brands, what a shot shows predicts the outcome a little (AUC 0.61 on unseen brands), how it moves does not (0.50). A photo-to-video LoRA can only change motion. P and N LoRAs change the model in the same way (output-space cosine 0.55; from a shared start their weight difference is no larger than random against random).
5. **Where the signal can be used instead**: before generation. `critic_text.py` scores a shot description (AUC 0.63 on unseen brands, 0.60 on the 40 brands held out of everything). In the policy test (RUNS/learn/ads-round2-policy/, prediction written before generation) the moves it ranks highest beat the one it ranks lowest by +0.011 (se 0.004) on the frame critic after generation, 10 of 12 photos, fidelity unchanged. This is the piece for the director and the bandit of learn/.
6. **Next round, if there is one**: more clips first (round-3 Keenable hunt: RUNS/learn/ads-round3/), labels within the same brand, and training on the text-to-video or first-frame stage where the content is not fixed by the photo. Our own sold / unsold events still join signal.jsonl as source "greenlight-events" and outrank everything else.

Numbers with tables: RUNS/learn/ads-round1/README.md, ads-round2/README.md, ads-round2-policy/README.md (`report.ts` writes the first two from the round's files).

## 1. Where the ads and their performance come from

| source | what it gives | how | status |
|---|---|---|---|
| **Keenable** (search, fetch + schema, point-in-time search, Monitors) | brands in our niche, the ads they ran, published evidence of how an ad did (case studies with numbers, flops and post-mortems), what was known at launch against what was known later, and new evidence as it appears | `gpu/train-ads/keenable/` (find.ts, timemachine.ts, monitors.ts) -> `RUNS/learn/<round>/keenable/{advertisers,evidence,incoming}.jsonl` | running in round 1 |
| **Meta Ad Library** (public, no login) | for every brand: every video ad, when it started, when it stopped, whether it still runs, how many ads reuse the creative, the video file | `adlib_scrape.py` (keyword stage finds brands, brand stage reads every video ad of each brand, running and stopped) | round 1: 1,808 ads of 958 brands from the keyword stage, brand stage running |
| **Our own ads** (GLEvents from the web app: sent, opened, watched through, paid) | the real thing: sold against unsold | rows with `source: "greenlight-events"` in the same `signal.jsonl` (paid or watched through = performer, opened and neither = non-performer); the clips are the shots in RUNS/biz | joins the moment events exist; none yet |

Keenable is the finder: it decides which brands are read and it carries the evidence. The Ad Library gives the one number that exists for every ad of every brand: how long the advertiser kept paying for it.

## 2. Performer or non-performer (rule fixed before any ad was looked at: `label.py`)

- **performer**: shown 30 days or more. Tier A: 60+ days, or the same creative reused in 3+ ads.
- **non-performer**: stopped after 7 days or less.
- in between, or too new to tell: not used.
- never a non-performer: an ad about a dated event or offer (stopped by design; the caption step flags it).
- dropped: pages over 1,000,000 likes, anything that is not a small business making or serving its own thing.
- **paired brands** (one brand with both labels) are the cleanest evidence: same product, same budget, same audience, different creative.

What the signal is, honestly: the advertiser's own money. A small business stops an ad that does not pay back and leaves a working one on. It is not a sales figure, and a short run can have other reasons. Keenable evidence rows (numbers a business published about a named ad) override it where they exist.

## 3. From ads to training clips (`cut.py`, `caption.ts`, `dataset.ts`)

Vertical ads only. Scene detection, then single shots with no cut inside: the opening shot first (the hook decides whether anyone watches), then the longest others. 704x1280, 24 fps, 73 or 49 frames. Claude vision captions every clip in the prompt shape the serving lanes use and screens it without seeing the label: heavy burned-in text is dropped (it is what makes a video model garble letters), face-led shots are dropped, hook type and segment are recorded. 10% of brands are held out of every training set.

## 4. How the contrast enters the training

The serving pipeline is distilled and runs without classifier-free guidance, so a negative prompt does nothing there. The non-performers therefore have to be used at training time. One round trains four LoRAs in parallel on separate GPUs, same recipe (rank 32, video attention only, the same file format as gl-ltx-v1):

| run | data | why |
|---|---|---|
| **P** | performers | what working ads look and move like |
| **N** | non-performers | what stopped ads look and move like; never shipped by itself |
| **D = P - a x N** | built from P and N by `merge_diff.py` (ranks concatenated, one file) | **the difference**: what both sides share (it is a phone-shot social ad) cancels, what only performers have stays. This is the model we mean to ship. |
| **C** | both, each caption opening with its outcome ("High-performing ad shot." / "Low-performing ad shot.") | the contrast as a word the prompt can ask for |
| **R** | as many clips as P, labels ignored | the control: does the label carry anything beyond "trained on real ads"? |

The same dataset also trains a second model family, Wan 2.2 I2V (`gpu/train-ads/wan/`), so the b-roll route gets it too.

## 5. The gate before anything serves (`eval.ts`, `report.ts`)

Held-out product photos the training never saw, fixed seeds, base model and every candidate on the same machine. Three checks:
1. **Not garbled** (changed 14:03 EET: no language model): CLIP fidelity of the generated frames to the input photo and frame-to-frame motion (`critic2.py`). A candidate that loses more than 0.02 fidelity or 30% of the base's motion is rejected, whatever else it gains.
2. **Moves toward performers**: a critic trained on the real ads themselves (frame embeddings of performers against non-performers, tested on held-out brands, AUC reported) scores every generated clip: does the output look more like ads that ran long?
3. **Eyes**: one side-by-side video, same shot, base left, ours right.
The gate picks the candidate and the LoRA strength; if nothing passes, nothing is published and the status file says so.

## 6. Publish

The chosen file goes to `RUNS/learn/<round>/publish/gl-ads-v<n>.safetensors` with load instructions in status/ads-train.md. Serving is the serving lanes' decision.

## 7. The next round starts by itself (`loop.ts`)

A small loop on the fine-tune machine: Keenable monitor results and re-reads of the Ad Library bring new ads and move old ones between labels (an ad that was too new last week is a performer or a non-performer now); our own events arrive from the web app. When enough new labelled clips exist, the loop builds the dataset, trains, runs the gate and publishes, on its own GPUs, while generation keeps running on the others.

## 8. Where this meets the rest of the system that learns (learn/, the main build thread)

- One signal file for everything: `RUNS/learn/<round>/signal.jsonl` (clip, source, brand, segment, hook_type, label, why, evidence). The LoRA trains on it; the bandit in learn/ can read performer and non-performer counts per segment and hook type from the same rows as priors for its arms (`priors.json`, same shape as arms.json).
- Our own ads enter as rows in the same file, so one flag does not have to switch between two worlds: real outside ads and our own sold and unsold ads train together, ours weighted up as they grow.
- The brand list (`brands.json`) is also a lead list: businesses that already pay for video ads, with what ran long and what they stopped.
- The critic scores any clip (`critic.py --score clip.mp4`): the director or the pipeline can ask it before an ad goes out.

## 9. Machines (Verda, own machines, not shared with any lane)

arctic-ads (B200 180 GB): run P, evaluation. arctic-ads4 (4x RTX PRO 6000 96 GB, 120 cores): the Ad Library reader, download and cutting on the CPUs, runs N, C, R, and Wan on the fourth GPU.
