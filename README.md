# Tomorrows Studio

**Our agents find a small business, make its video ad before anyone asks, and sell it to the owner.** One price (EUR 99, EUR 79.20 within 48 hours), one CREEM checkout.

Built on 3 December 2026 at the Arctic Express hackathon (NS27 × Iterate × Aaltoes), main track Keenable × CREEM.

- Demo video (2 min): https://youtu.be/P3LC1HuPmq8
- Live site: https://greenlight-arctic.fly.dev
- The paper we wrote on what makes an ad sell: [paper/paper.pdf](paper/paper.pdf) (one page: [paper/ONE-PAGER.md](paper/ONE-PAGER.md))
- The 3-minute live demo, beat by beat: [DEMO.md](DEMO.md)

## What changed since the Ground Hack

Thursday 3.12. is what we submitted at the Ground Hack. This section is what happened between that submission and the train on Friday 4.12.2026. Everything below it is Thursday's text, kept as submitted (it still says "nothing was sent" and "test mode"; this section is the newer truth).

On Thursday the agents made 35 ads and wrote 37 messages, we sent none of them, and the checkout ran in CREEM test mode. Overnight the same pipeline ran by itself as a factory: it found online sellers, made their ads 180 at a time, put each passed ad on the owner's own page at tomorrowsstudio.com with a live EUR 99 checkout, and mailed the owner. By 18:27 EET three customers had paid through the live CREEM checkout.

Numbers read from our run data on 4.12.2026 at 10:07 EET (08:07 UTC), while the run was still going; the payments row was read again at 18:27 EET.

The page we pitch from on Friday night is in [demo/pitch-train](demo/pitch-train) (open `index.html`; the numbers on it are in `pitch.js`). Customers' faces and the screenshots of their messages are left out of this repo.

| | Thursday's submission | Friday 10:07 EET | Read from (in our run folder) |
|---|---|---|---|
| Businesses on our lists | 415 | 5,365 | `pipeline/night/state.json`, every business the night run took in |
| Ads that passed the critic | 35 | 1,185 | same file, state `passed`. 192 more were rejected on quality, 0 failed on infrastructure. Mean critic score of the passed: 7.78 |
| Ads on an owner's page with a buy button | 0 | 1,182 | same file, `publish.state` ok |
| Businesses we wrote to | 0 (37 messages written, none sent) | 909 handed to the mail queue | `outreach/sent-night.jsonl`. At 10:00 EET 657 mails had left for 648 businesses; the rest were cancelled before sending or still queued ([demo/NUMBERS-TRAIN.md](demo/NUMBERS-TRAIN.md)) |
| Owners who opened their page | 0 | 47 first opens on record | `outreach/opens.jsonl`, link previews left out. We count 29 of them as people: 18 came within a minute of the mail leaving, which is a mail scanner ([demo/train-learning.md](demo/train-learning.md)) |
| Payments | CREEM test mode only | CREEM live store: 3 payments, 3 customers, EUR 233.38 total revenue (read 18:27 EET; 0 at 10:08 EET) | `bun creem/cli.ts stats` |
| Ads in work at once | one at a time, started by hand | 180 | `pipeline/night/STATUS.md` |
| Passed ads per hour | not measured | 128.6 over the 9.2 hours of the run | same file |
| GPU cost per ad (the shots) | not measured per ad | USD 0.17 | same file |
| Real money spent | not measured | USD 21.58 of a USD 100 cap we set | `watch/real-money.jsonl` |

The full table with the source of every cell, and what the night taught us about who opens: [demo/NUMBERS-TRAIN.md](demo/NUMBERS-TRAIN.md), rebuilt by `bun demo/numbers-train.ts`.

### What is new in the code

- **The night factory**: [pipeline/night.ts](pipeline/night.ts). One driver takes a list of businesses and runs each through research, storyboard, shots, edit, music and the critic. A film is offered only if the critic passes it with a score of 7 or more and every text on screen is backed by the business's own site; 5 to 7 gets one revise round. It sets its own concurrency from the GPU queue and the machine load, and writes its state and a status page as it goes.
- **Films made off the box**: [pipeline/night-remote.sh](pipeline/night-remote.sh), [pipeline/night-remote-worker.sh](pipeline/night-remote-worker.sh), [pipeline/remote/run-film.sh](pipeline/remote/run-film.sh). Remote workers are set up from nothing, pull a business, make the film and sync it back, so the run is not limited by one machine.
- **The hunter for online sellers**: [hunter/ecom-cli.ts](hunter/ecom-cli.ts), [hunter/ecom-crawl.mjs](hunter/ecom-crawl.mjs), [hunter/lib/ecom.ts](hunter/lib/ecom.ts), [hunter/lib/owner.ts](hunter/lib/owner.ts), [hunter/lib/lean.ts](hunter/lib/lean.ts). Thursday's hunt read 125 businesses deeply. This one finds small online shops in bulk, reads their own site and product pages, and builds a lean dossier that is enough for an ad.
- **Publishing**: [pipeline/night-publish.ts](pipeline/night-publish.ts). A passed film is cut for the web and put on the owner's page with no human step.
- **The owner's page**: [frontend/src/pages/Owner.tsx](frontend/src/pages/Owner.tsx). The link opens the film and one buy button. One price, EUR 99.
- **The sender and its holds**: [pipeline/night-sender.ts](pipeline/night-sender.ts). On Thursday nothing was sent. Now a mail goes out only if all of these hold: the text is the one the founder approved, we have never contacted the business before, the message carries no warning from its writer (shop closed or sold out, a claim we cannot back, a legal flag), the business is not on the hold list, and the sending mailbox is under its daily cap of 15. One file stops the sender. Every mail has an opt-out line. The film run checks before that whether the shop is open at all: [pipeline/lib/shopopen.ts](pipeline/lib/shopopen.ts).
- **Real payments**: [creem/switch-mode.sh](creem/switch-mode.sh) moves the site and the CLI between the CREEM sandbox and the live store in one step, with the same command as the way back.
- **Analytics**: [frontend/src/analytics.ts](frontend/src/analytics.ts), [web/public/ph.js](web/public/ph.js), [pipeline/ph-sync.ts](pipeline/ph-sync.ts). The owner pages report page views, plays and buy clicks to PostHog, and the sync brings them back next to each business.
- **The watch**: [watch/watch.py](watch/watch.py). A watchdog reads GPU credit, search credit, disk and the real-money ledger every three minutes and raises an alert before any of them runs out. It holds the USD 100 cap on real money.

### What is not in this repo, on purpose

The list of businesses we mailed, the messages, and every address and phone number. The run data stays private, as on Thursday. The code that looks up a named person at a business and the code that sends through personal social accounts are also left out.

### What is still not true

- The three payments (18:27 EET) came from people who asked for a film after our posts on WhatsApp and LinkedIn. No owner we cold-mailed has paid.
- An open is a page load, not a view of the film. Plays and buy clicks are measured only from Friday morning on, so the night's opens have no play data.
- The figures above are a morning reading of a run that was still going.

## What it does

1. **Find.** Keenable search finds small businesses that already run ads. Agents read each site and keep only the ones worth an ad.
2. **Research.** For each business: reviews, products, colours, their own ads, their competitors' ads and how long each ran, and the site through the years with Keenable's Time Machine. Every fact keeps its source.
3. **Make.** Agents plan the ad and write the film as code. Shots are blocked out in Blender, rendered with LTX-2.5 on Verda GPUs from the business's own photos, with voice, music and sound. Critic agents look at the frames and send the film back until it holds up. 16:9 and 9:16.
4. **Offer.** The agents find who decides and which channel reaches them, and write the message for that channel. Today every message is shown, never sent.
5. **Sell.** The owner gets a private page with the watermarked ad and one CREEM checkout. Paying removes the watermark and unlocks the files and the licence key.
6. **Revise and learn.** A film is code and prompts, so an owner's change is a re-run (1 min 51 s from note to verified film in our test). Data on how long real ads ran is used to choose which shot to generate.

## Two projects, one system

This repo holds two things we built today.

| | What | Where | Entered in |
|---|---|---|---|
| **Tomorrows Studio** | The product: agents that make and sell video ads | everything outside `keel/` | Main track (Keenable × CREEM), Verda challenge |
| **keel** | The compute layer under the agents: makes each tool call of a coding agent do a fraction of the work | [keel/](keel/) | Boat challenge |

Why both. Every Tomorrows Studio film is written as code by coding agents, and an ad costs us about USD 20 and 24 minutes of machine time. Coding agents spend most of their session waiting for tools: in the Claude Code sessions keel recorded, tool calls were 91% of session time, mostly tests, typecheck and lint. keel sits under unmodified agents on Boat sandboxes and answers each heavy call with less work: only the tests an edit can affect (33.85 s to 6.18 s median), a type checker that stays loaded (11.14 s to 195 ms), lint for what is proven unchanged (58.21 s to 100 ms). Anything it cannot prove equal to the real command runs the real command.

keel is the part that makes a studio of agents cheap enough to run for every small business. It was measured on excalidraw, a public repo with a slow test suite, so that anyone can rerun every number; it is not wired under the film agents yet. Its own README says where it wins, where it loses, and how to rerun each claim: [keel/README.md](keel/README.md).

## How the sponsors are used

Numbers were measured on 3 Dec 2026 at 14:32 UTC; each has its source in [demo/numbers.json](demo/numbers.json).

- **Keenable** is how the agents see: search, fetch, the Time Machine and Monitors. 415 businesses found, 125 full dossiers (63 in New York and Boston), 743 reviews read, 2,692 Keenable calls in those dossiers. The fine-tune's data was also found with Keenable.
- **CREEM** is the sale: checkout, the 48-hour launch code, licence key, signed webhooks, refunds. The page unlocks 381 ms after the buyer comes back. Code: [creem/](creem/), [web/](web/).
- **Verda** is where the ads are shot and the model is trained: 1,366 GPU jobs and 23.9 GPU-hours on the serving machines, LTX-2.5, Wan 2.2, Blender Cycles, presenter ads, 4K finishing, and the fine-tune rounds on separate GPUs. The full write-up: [demo/VERDA.md](demo/VERDA.md).
- **Boat** is the compute of keel: the sandboxes, the microVM clones inside them and the 100-agent runs. See [keel/](keel/).

## What is real today, and what is not

- Real: the hunt, the research, 35 finished ads that passed their critics, 37 reach-out messages, the checkout and the unlock, all on real businesses, on 3 Dec 2026.
- Nothing was sent to any business. Every message is written and shown, not sent.
- Every payment was in CREEM test mode. No owner has bought an ad yet.
- The fine-tune did not beat the base model: 20 adapters from 7 methods, none passes our gate (best +0.003, se 0.002), so the base model is served. What worked was using the same outcome data to choose the shot before generating it (10 of 12 unseen products). The paper says both.
- One ad costs USD 19.61 on average and 24.2 minutes at the median (GPU, search and tokens at list price).

## What is where

| Folder | What |
|---|---|
| `hunter/`, `scout/` | finding businesses and building the dossier with Keenable |
| `brief/`, `contracts/`, `sheets/` | the brief per business, the typed sheet of everything an owner can change, the service that holds it |
| `director/`, `brain/`, `pipeline/`, `factory/` | planning the ad, the stages and their checks, the job farm |
| `studio/`, `editor/`, `blender/`, `audio/` | the film agents, the motion design, the blockouts, voice, music and sound |
| `gpu/` | serving and fine-tuning the video models on Verda |
| `learn/`, `paper/` | learning from real ad outcomes, and the paper |
| `creem/`, `web/`, `frontend/`, `recut/` | the checkout, the live site, the owner's pages, the fast re-cut |
| `world/` | the 3D pitch screen (the city of found businesses, the studio, Times Square) |
| `demo/` | the demo film, the measured numbers, the Verda write-up |
| `keel/` | keel, the Boat challenge project |

Most tools run with [Bun](https://bun.sh): for example `bun test contracts/sheet.test.ts`, `bun demo/numbers.ts`, `frontend/tools/show.sh`. The run data they read (dossiers, films, ledgers) is not in this repo: it is several gigabytes and holds the businesses' own material.

## About this copy

Everything here was written during the hackathon. This is a clean copy of our two working repos, made for the submission: the working history holds raw run data and voice notes, so it stays private. In the data that is included, people's names are cut to initials and e-mail addresses, phone numbers and personal profile links are removed.

## Credits

Tomorrows Studio is built on open-source code and pre-trained models. Licences were checked on 3 Dec 2026 around 13:00 UTC on each model's Hugging Face page (API field `license`) or the project's GitHub licence, unless the line says "not checked". 

### Models
| Model | By | Used for | Licence |
|---|---|---|---|
| LTX-2.5 22B dev, its distilled LoRA (stage-2 refine), x2 latent upscaler, video and audio VAE | Lightricks | every generated shot of the films | LTX-2.x Community License Agreement (huggingface.co/Lightricks/LTX-2.5; free under USD 10M annual revenue) |
| LTX-2.3 22B distilled, IC-LoRA Union-Control | Lightricks | blockout-to-real shots; base of the LoRA rounds | LTX-2 Community License Agreement (huggingface.co/Lightricks/LTX-2.3) |
| Gemma 4 12B text encoder (as shipped in the LTX-2.5 repo) | Google | LTX-2.5 prompt encoder | not checked (Gemma terms expected; the model page did not answer) |
| Wan 2.2 I2V A14B | Wan-AI (Alibaba) | photo-led shots; Wan LoRA round 1 | Apache-2.0 |
| Wan 2.1 I2V-14B-480P | Wan-AI (Alibaba) | base of the presenter model | Apache-2.0 |
| InfiniteTalk | MeiGen-AI | presenter ads (speech to video) | Apache-2.0 |
| lightx2v step-distill LoRA | ModelTC / lightx2v | 4-step presenter sampling | Apache-2.0 (LightX2V code on GitHub; the weights page needs a login: not checked there) |
| chinese-wav2vec2-base | TencentGameMate | presenter audio features | MIT |
| CLIP ViT-H (clip_vision_h) | LAION / OpenCLIP | presenter image features | MIT, not checked |
| umT5-XXL | Google | Wan text encoder | Apache-2.0 |
| Z-Image-Turbo (with Qwen3-4B text encoder, FLUX.1-schnell VAE) | Tongyi-MAI; Qwen; Black Forest Labs | presenter stills (synthetic people) | Apache-2.0 (all three) |
| RIFE 4.26 | hzwer | frame interpolation for presenter clips | MIT |
| Real-ESRGAN (x2plus, realesr-general-x4v3) | Xintao Wang et al. | 4K finishing, 1080p upscale tests | BSD-3-Clause |
| SeedVR2 3B | ByteDance-Seed | upscale test, not shipped | Apache-2.0 |
| CLIP ViT-L/14 | OpenAI | the critic of the ads fine-tune | MIT (github.com/openai/CLIP; the Hugging Face card states none) |
| All-In-One music structure model | mir-aidj | beats and drops for cuts | MIT |
| Demucs | Meta | stem separation inside All-In-One | MIT |
| Claude Fable 5.2, Claude Opus 5.5 | Anthropic | every agent: hunt, research, plan, film as code, critics, reach-out drafts | commercial API (not open-source) |
| ElevenLabs voices, music and sound effects (premade stock voices only) | ElevenLabs | voice-over, music, sound | commercial API (not open-source) |

### Libraries and tools
| Project | Used for | Licence |
|---|---|---|
| LTX-2 code (ltx_pipelines, ltx-trainer) | serving and LoRA training of LTX | Apache-2.0 |
| musubi-tuner (kohya-ss) | Wan LoRA training | not checked (the GitHub repo did not answer) |
| ComfyUI | presenter and Wan serving runtime (used as a tool, not shipped) | GPL-3.0 |
| spandrel | loading the upscaler weights | MIT |
| Blender (Cycles) | blockouts, label-true composites, product hero shots | GPL-2.0-or-later per blender.org; not checked (GitHub states no SPDX id) |
| FFmpeg | encoding, cuts, checks | LGPL-2.1 / GPL depending on build; not checked |
| Remotion and @remotion/* | the film agents' motion design | Remotion License: free for individuals and companies of up to 3 people, company licence above that |
| HyperFrames | the demo film | Apache-2.0 |
| React, Vite, Tailwind CSS, Hono, Bun | front page, buyer page, servers | MIT |
| MapLibre GL JS | the map of searched businesses | BSD-3-Clause |
| Playwright | site captures, sale tests | Apache-2.0 |
| lucide-react | icons | ISC |
| TypeScript, @anthropic-ai/sdk | code, model calls | Apache-2.0 |
| Fontsource font packages (editor/package.json) | brand type in the films | SIL OFL 1.1 for the families checked (Inter); the others not checked one by one |

### keel and the pitch screen
| Project | Used for | Licence |
|---|---|---|
| excalidraw | the repo keel is measured on; keel's mutants and recorded outputs contain excalidraw source | MIT (Copyright (c) 2020 Excalidraw) |
| Firecracker | microVMs inside a Boat sandbox | Apache-2.0 |
| ESLint 7, typescript-eslint, eslint-plugin-import, eslint-plugin-react-hooks, Prettier | keel-lint reproduces their results and is checked against them | MIT / BSD-2-Clause |
| oxc, serde, rayon, tokio, hyper | keel-lint and keel-front (Rust) | MIT or Apache-2.0 |
| TypeScript, tsgo (TypeScript 7 preview), Vitest | the checks keel keeps warm | Apache-2.0 / MIT |
| Kenney Car Kit, Microsoft Rocketbox avatars | cars and people in the Times Square scene | see the licence files in `world/public/ts/` |

### Sponsors' services
Keenable (search, fetch, Time Machine, Monitors), CREEM (checkout, licence keys, webhooks; test mode today), Verda (all GPU machines), Boat (sandboxes for keel).
