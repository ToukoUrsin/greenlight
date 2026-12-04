# studio: studio mode (a director and a swarm of agents write one ad as code)

**Since 4.12.2026 15:30 EET every new film is made by a swarm, and so is every revision round of a film the swarm made** (a film a lone agent made is revised by a lone agent unless the round is run with `--swarm`; Touko 4.12.: "only to the ones that haven't been started like properly"; the mark is WORK/swarm-born.json) (Touko: "every video should be worked on by a massive swarm"). The film agent is the director: it has the Agent tool, writes WORK/BRIEF.md (one idea, one world, the bar grid, the shot table with hand-overs) and sends, all at once, one `shot` agent per shot (two for the opening shot), a `kit` agent (their product, mark and type in 3D), a `world` agent (their real place, footage and data), a `sound` agent, and in later rounds three `critic` agents and a `truth` agent; before that three `idea` agents when there is no plan. Rounds: draft of every shot by 40 % of the cap, a complete cut with sound by 50 %, finals, then the weakest second of each shot until the last 8 %. How and why: `SWARM.md` (it carries the best parts of `WHAT_WORKED.md`); the agents' own briefs: `swarm/*.md`; the numbers of a cut: `tools/measure.py`. The agents run inside the director's Claude Code process on the pool's subagent model (Opus 5.5 high, ~/.claude/settings.json), cost the box almost nothing, and send everything they render to the farm. `--solo` or `GL_STUDIO_SWARM=0` gives the old lone agent. status.json and the ledger line carry `swarm` and `agents`; the log names the agent in front of each of its lines. A run stopped before the director cut anything is joined from the shots that exist.

Fast mode (editor lane) fills a template in about a minute. Studio mode is the same bundle made by a headless Fable 5.2 agent that writes the film: it decides one look from the business's own site, gets the music first and cuts on its beat grid, writes Blender scenes and a Remotion project, renders, looks at its own frames and fixes what it sees, inside a time cap. It made the sponsor films and the cold open.

## Run
```
bun studio/cli.ts film SLUG [--url URL] [--minutes 30] [--note "direction"] [--kind tech|smb] [--fresh] [--no-bundle]
bun studio/cli.ts revise SLUG --note "what to fix" [--minutes 12] [--force]
bun studio/cli.ts capture SLUG --url URL
bun studio/cli.ts prompt SLUG
bun studio/cli.ts finish SLUG
```
- `film`: reads `RUNS/biz/SLUG/dossier.json` and `storyboard.json` when they exist (without a dossier pass `--url`: a stand-in dossier is built from the capture and marked `stand_in`). Captures the site, copies `studio/scaffold` to `RUNS/biz/SLUG/studio/film`, assembles the prompt (run sheet with the clock, `FILM_AGENT.md`, snapshots of the audio, blender, ltx-serve, wan-serve and editor status files, the dossier, the storyboard, the site's own words) and starts the agent (the prompt also carries `RUNS/biz/SLUG/DEEP.md`, the deep-research brief, when the director lane has written one):
  `hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway claude -p --model claude-fable-5-2 --effort high --output-format stream-json --verbose --permission-mode dontAsk --tools Bash,Read,Write,Edit,Glob,Grep,Skill,WebFetch,WebSearch --allowed-tools ... --strict-mcp-config --add-dir REPO RUNS` (cwd = the film's work directory, prompt on stdin). No Agent tool, so no subagents; no MCP servers. The process group is stopped at cap + max(4 min, 15 %).
- While it runs the CLI prints one line per agent action, keeps `studio/status.json` current from the agent's `progress.json` and POSTs Status to the web `/api/status` when `RUNS/env/web_url` exists.
- Afterwards: checks `out/final.mp4` (1080x1920, 30 fps, yuv420p, audio; conforms it if not and says so), makes `preview.mp4` with the editor lane's `watermark` command, `poster.jpg`, copies final/preview/poster/MAKING.md into `RUNS/biz/SLUG/`, review copies and a contact sheet into `RUNS/review/studio/SLUG/`, appends the run to `RUNS/ledger.jsonl` (minutes, tokens, turns) and prints `GL_USAGE {...}`.
- `--fresh` starts over (keeps the previous src and outputs under prev names). `--no-bundle` leaves the film in `studio/out` and `RUNS/review/studio/SLUG` and does not touch the bundle's final.mp4; `finish SLUG` promotes it later (a fast-mode film already there is kept as final.fast.mp4). `revise` resumes the same Claude Code session with notes (tested on Verda).
- 20 s after the agent gives its result the process group is stopped, so a background wait loop of the agent cannot hold the run open; token totals add up over all result events of a run. After the agent exits, only the processes that carry this run's marker are stopped: the agent is started with `GL_STUDIO_RUN=SLUG.START.PID` in its environment, everything it starts inherits it, and the cleanup reads `/proc/*/environ` for that exact value (never by working directory, so a second run or anyone's shell in the same directory is safe).
- One run per slug at a time: `film` and `revise` take `RUNS/biz/SLUG/studio/.studio.lock`; a second one exits 3 and names the live pid. `--force` overrides.
- The director's periodic `git pull --rebase --autostash` puts uncommitted files back to HEAD for a minute or two: a CLI started in that window runs the old code.

## Measured (3.12.2026, six runs, Claude gateway)
| film | minutes (cap) | tokens out | cache read | turns | length |
|---|---|---|---|---|---|
| creem run 1 | 18.3 (25) | 45,759 | 2.75 M | 57 | 16.0 s |
| creem run 2 | 18.6 (24) | 49,067 | 5.64 M | 69 | 16.0 s |
| keenable | 18.9 (25) | 58,629 | 4.33 M | 79 | 18.5 s |
| boat | 21.0 (25) | 55,129 | 4.71 M | 59 | 16.7 s |
| verda | 24.2 (25) | 60,704 | 4.00 M | 62 | 17.2 s |
| kaffaroastery (cold open) | 28.6 (32) | 60,219 | 5.73 M | 69 | 16.5 s |
`revise` passes with director notes: verda 2.7 min / 10,512 tokens out, boat 2.4 min / 7,676, kaffaroastery 7.7 min / 11,834.
Stage 2 (11:33 to 12:14 UTC): 15 `revise` runs on the five films, 2.88 to 10.04 min each (caps 7 to 15), 7,467 to 32,062 tokens out, 78.4 agent minutes in total; none hit its cap.
First complete draft with sound: 7.6 minutes into creem run 1. List price would be USD 4.7 to 6.8 a film; the Claude gateway is not billed per token. Every run is a line in RUNS/ledger.jsonl.

## Load on the box
Five films at once with Cycles on the CPU took the box to load 400. No Blender on the box now: every Blender render goes to the GPU farm with `bun factory/farm.ts blender --gpu` (FILM_AGENT.md 2b; arctic-cycles, 3.9 s a frame against 56 s on the CPU farm), and Remotion renders go to the farm with `studio/tools/render.ts`.

## Files
| file | what |
|---|---|
| `cli.ts` | the commands above |
| `FILM_AGENT.md` | the craft brief: done-means, the clock, real-only, one look, sound first, the structure of a 15 to 20 s vertical ad, routes per shot (Remotion, finished Blender, blockout to LTX, image to video, moving still), captures, type, motion, the look-at-your-frames loop, MAKING.md |
| `capture.ts` | Playwright capture: `bun studio/capture.ts URL OUTDIR [--pages N] [--no-phone]` |
| `scaffold/` | Remotion 4 project each film starts from (`src/plan.ts` cut plan and look, `src/lib/` MaskWords, Screen, easing) |
| `tools/look.ts` | frames and contact sheets from any video; `--motion cuts.json` writes `cuts.jpg` (6 consecutive frames either side of every cut) and `holds.jpg` (6 frames across every scene) so jerky moves, unfinished moves and frozen holds can be seen |
| `tools/audio.ts` | ElevenLabs music and effects, beat grid by signal analysis, transient peak, loudness (stand-in for the audio lane) |

## What a film leaves behind (RUNS/biz/SLUG/studio/)
`capture/` (site.json, copy.md, screenshots, logo, fonts), `film/` (the Remotion source of this ad), `blender/` (scene scripts), `audio/` (music, beats, cuts.json, effects, mix), `review/` (the agent's own stills), `out/` (final, preview, poster), `MAKING.md` (decisions and the evidence for each), `progress.json`, `status.json`, `prompt.md`, `agent.*.jsonl` (full transcript), `result.json` (the ledger line).

## Credits
Remotion (remotion.dev), Playwright, Blender, ffmpeg, ElevenLabs Music and Sound Effects.
