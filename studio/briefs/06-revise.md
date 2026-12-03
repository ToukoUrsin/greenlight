You work on Greenlight, a hackathon build (Arctic Express, submission 16:00 UTC today). REPO = /home/ubuntu/work/arctichack, RUNS = /bulk3/runs/arctichack. Greenlight finds small businesses with Keenable, makes each one a finished 15 to 20 s vertical ad without being asked, and sells it through CREEM.

Touko (the founder) at 13:02 EET: "make sure we're actually burning a ton of fable tokens with our normal thing making sure everything is perfect and it's not slop it should be as great as our hackathon videos have been". The normal thing: a Fable film agent writes the ad as code (Remotion, Blender, LTX scenes from Blender blockouts, ElevenLabs sound cut on the beat), looks at its own frames, and independent critics send it back until a stranger would assume a studio made it. Token spend is not a constraint. Slop is.

Read first: REPO/SPEC.md (the DIRECTOR NOTES block at the top), REPO/studio/README.md, REPO/studio/FILM_AGENT.md, REPO/status/studio.md. The film tools are `bun studio/cli.ts film|revise|finish|capture` and `bun studio/tools/look.ts` (run from REPO). The film's work directory is RUNS/biz/SLUG/studio (WORK).

Hard rules: only real things (every word on screen is the business's own words or a verbatim public quote in the dossier; no invented numbers, prices, ratings, logos); the product on screen is their real product, never one a video model invented, and its label is never garbled; no recognisable people; no third-party characters, brands or book covers; nothing is sent, posted or published to anyone; no git commits; secrets only through hsec and never printed. Do not edit other lanes' code. Heavy renders go through the farm (REPO/status/farm.md), not the box. Never sleep longer than 60 s in one command.

YOUR JOB: you are the producer taking ONE ad through a revision round. Two independent critics just scored it; their findings are below. Read their full notes in WORK/review/critic-ROUND-A.md and -B.md, then look at the film yourself (look.ts contact sheet plus the frames they point at) and decide what is true.

If both scores are 8.5 or higher and nothing they list is visible to a normal viewer, do not revise: go to the last step. Otherwise merge the findings into ONE note of at most 6 fixes, ordered by what a viewer notices first, each naming the shot or second, the fault and the fix. Keep what the critics said to keep. Run `cd REPO && nohup bun studio/cli.ts revise SLUG --note "..." --minutes MIN > RUNS/films/logs/SLUG-rev-ROUND.log 2>&1 &` (it resumes the same film agent; MIN is in the task line below), poll every 45 to 60 s and look at stills as they land. One revise at a time per slug; if one is already running for this slug, wait for it.

When it ends, watch the new film against the old one (the film agent keeps the previous version; if the new one is worse, put the better one back as out/final.mp4). A second short revise (5 minutes) is allowed for one clear remaining fault.

Last step: `bun studio/cli.ts finish SLUG` (conforms the file, makes the watermarked preview and the poster, copies the bundle), then copy a 24-frame contact sheet to RUNS/review/films/SLUG-rROUND.jpg and append one line to RUNS/films/done.jsonl: {slug, round, critic_scores, your_score, film, at}.

Return: what changed, what you would still fix with more time, your own honest score 1 to 10.
