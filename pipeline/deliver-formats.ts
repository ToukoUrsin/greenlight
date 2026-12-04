#!/usr/bin/env bun
// Square and feed films for the buyer's pack, laid out in code for the shape (never a crop of the vertical film).
//   bun pipeline/deliver-formats.ts SLUG [--minutes 14] [--rounds 2] [--cores 8] [--no-critic] [--no-agent] [--scratch DIR] [--model M]
//   bun pipeline/deliver-formats.ts SLUG --fix      one more round on the formats that failed: the film agent gets the reasons (frames and critic), only those formats are rendered and checked again
//   --rounds N (default 2): after a round with a failed format the command runs itself again with --fix, at most N rounds in all.
// Reads RUNS/biz/SLUG (final.mp4, critique.json, the film's code in studio/film). Writes only RUNS/biz/SLUG/delivery/formats/ and a scratch copy.
//   1. copies the film's code (src, public, configs) to SCRATCH/SLUG/film; the original folder is never written
//   2. asks the film agent (same model, tools and Claude gateway as studio/cli.ts runAgent; a fresh session in the copy) for compositions
//      FilmSquare (1080x1080) and FilmFeed (1080x1350): same shots, words and frame numbers, a layout made for the shape
//   3. renders both on the box (at most --cores cores for all runs of this command together: flock slots in /tmp, 4 tabs each), lays the master's sound under them
//   4. checks each: size, frame rate, duration = master, sound stream identical to the master's (md5 of the packets),
//      a look at frame pairs master | format at the moments the master shows text (every word inside the frame, same words, no overlap, no stretched picture),
//      and the night line's critic (director/cli.ts critique, in a sandbox RUNS) not below the master's score minus 0.5
//   5. writes delivery/formats/{SLUG-1x1-1080x1080.mp4, SLUG-4x5-1080x1350.mp4, check-*.jpg, pairs-*/, src/ (the code with the new layouts), changes.diff, agent.jsonl, formats.json}
// formats.json holds pass/fail per format with reasons; pipeline/deliver.ts takes a format into the pack only when it passed and the master is the same file (sha256).
// Exit 0 when both formats passed, 1 otherwise. Sends nothing, publishes nothing.
// Processes: this command stops only what it started (its own process group, and processes that carry its GL_FORMATS_RUN marker in their environment).
// The agent's shell gets pkill, killall and pgrep replaced by a refusal (PATH shim): on 4 Dec a film agent stopped renders with "pkill -f PATH" and hit other films'.
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync, realpathSync, rmSync, cpSync, symlinkSync, chmodSync, appendFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REPO = resolve(import.meta.dir, '..');
const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
const argv = process.argv.slice(2); const pos: string[] = []; const opt: Record<string, string> = {};
for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--')) { const k = a.slice(2); if (['no-critic', 'no-agent', 'fix'].includes(k)) opt[k] = '1'; else opt[k] = argv[++i]; } else pos.push(a); }
const slug = pos[0];
if (!slug || !/^[a-z0-9][a-z0-9._-]*$/i.test(slug)) { console.error('usage: bun pipeline/deliver-formats.ts SLUG [--minutes 14] [--cores 8] [--no-critic] [--no-agent] [--scratch DIR]'); process.exit(2); }
const { ensurePool, ask, MODELS, costUsd } = await import('../director/llm.ts');
ensurePool();

const T0 = Date.now(); const iso = () => new Date().toISOString();
const say = (...a: unknown[]) => console.error('[formats ' + slug + ' ' + iso().slice(11, 19) + ']', ...a);
const J = (p: string) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
const BIZ = join(RUNS, 'biz', slug); const master = join(BIZ, 'final.mp4');
const FILM0 = (() => { try { return join(realpathSync(join(BIZ, 'studio')), 'film'); } catch { return ''; } })();
if (!existsSync(master) || !FILM0 || !existsSync(join(FILM0, 'src', 'Root.tsx'))) { console.error('deliver-formats: ' + slug + ' has no final.mp4 or no code in studio/film/src'); process.exit(2); }
const OUT = join(BIZ, 'delivery', 'formats'); mkdirSync(OUT, { recursive: true });
const SCR = join(resolve(opt.scratch || process.env.GL_FORMATS_SCRATCH || '/bulk2/runs/train-scratch/formats'), slug); const COPY = join(SCR, 'film');
const SCAFFOLD = join(REPO, 'studio/scaffold'); const CLI = join(SCAFFOLD, 'node_modules/@remotion/cli/remotion-cli.js');
const MINUTES = Number(opt.minutes || 14); const ROUNDS = Math.max(1, Number(opt.rounds || 2)); const CORES = Math.max(4, Number(opt.cores || 8));
const RUN_ID = slug + '.' + T0 + '.' + process.pid;
const FORMATS = [{ key: '1x1', comp: 'FilmSquare', w: 1080, h: 1080, use: 'feed, carousel, marketplace' }, { key: '4x5', comp: 'FilmFeed', w: 1080, h: 1350, use: 'Instagram and Facebook feed' }];
const mine = new Set<number>();   // pids this command started
async function sh(cmd: string[], o: { cwd?: string; env?: Record<string, string>; timeout?: number } = {}) {
  const p = Bun.spawn(cmd, { cwd: o.cwd || REPO, env: { ...process.env, GL_FORMATS_RUN: RUN_ID, ...(o.env || {}) } as any, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' }); mine.add(p.pid);
  const timer = o.timeout ? setTimeout(() => { try { p.kill('SIGTERM'); } catch {} }, o.timeout) : undefined;
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]); if (timer) clearTimeout(timer); mine.delete(p.pid);
  return { code, out, err };
}
const sha = async (f: string) => (await sh(['sha256sum', f])).out.split(' ')[0];
async function probe(f: string) { const r = await sh(['ffprobe', '-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,nb_frames', '-of', 'json', f]);
  try { const j = JSON.parse(r.out); const v = j.streams.find((s: any) => s.codec_type === 'video'); const a = j.streams.find((s: any) => s.codec_type === 'audio'); const [n, d] = String(v?.r_frame_rate || '0/1').split('/').map(Number);
    return { ok: true, w: v?.width as number, h: v?.height as number, fps: d ? +(n / d).toFixed(3) : 0, duration: +(+j.format.duration).toFixed(3), frames: +(v?.nb_frames || 0), audio: !!a }; } catch { return { ok: false, w: 0, h: 0, fps: 0, duration: 0, frames: 0, audio: false }; } }
const audioMd5 = async (f: string) => (await sh(['ffmpeg', '-v', 'error', '-i', f, '-map', '0:a:0', '-c', 'copy', '-f', 'md5', '-'])).out.trim();

const M = await probe(master); const D = M.duration; const crit0 = J(join(BIZ, 'critique.json')) || {}; const masterSha = await sha(master);
// a verdict older than the film is of an earlier cut (seen on kaffaroastery): its list of words on screen is not used, and the report says the bar is stale
const critStale = (() => { try { return statSync(join(BIZ, 'critique.json')).mtimeMs < statSync(master).mtimeMs - 60000; } catch { return false; } })(); if (critStale) crit0.on_screen_text = [];
const prev: any = opt.fix ? J(join(OUT, 'formats.json')) : null;
if (opt.fix && (!prev || prev.master?.sha256 !== masterSha || !existsSync(join(COPY, 'src')))) { console.error('deliver-formats --fix: no earlier round for this master (formats.json or the scratch copy is missing)'); process.exit(2); }
const report: any = { slug, at: iso(), round: (prev?.round || 0) + 1, earlier_rounds: prev ? [...(prev.earlier_rounds || []), { round: prev.round || 1, minutes: prev.minutes, cost: prev.cost, formats: Object.fromEntries(Object.entries(prev.formats || {}).map(([k, f]: any) => [k, { pass: f.pass, why: f.why, critic: f.critic?.score ?? null }])) }] : [], master: { file: master, sha256: masterSha, w: M.w, h: M.h, fps: M.fps, duration_s: D, critic_score: crit0.score ?? null, critic_pass: crit0.pass ?? null, critic_verdict_older_than_film: critStale }, scratch: SCR, formats: {}, minutes: {}, cost: {} };
const finish = (code: number): never => { report.minutes.total = +((Date.now() - T0) / 60000).toFixed(1);
  report.cost.checks_list_price_usd = +costUsd().toFixed(3); report.cost.total_list_price_usd = +((report.cost.film_agent_list_price_usd || 0) + (report.cost.critic_list_price_usd || 0) + report.cost.checks_list_price_usd).toFixed(2); report.cost.billing = 'Claude gateway (flat rate): list prices for scale, nothing billed per token; no GPU';
  report.minutes.all_rounds = +(report.minutes.total + report.earlier_rounds.reduce((a: number, r: any) => a + (r.minutes?.total || 0), 0)).toFixed(1); report.cost.all_rounds_list_price_usd = +(report.cost.total_list_price_usd + report.earlier_rounds.reduce((a: number, r: any) => a + (r.cost?.total_list_price_usd || 0), 0)).toFixed(2);
  report.ok = FORMATS.every((f) => report.formats[f.key]?.pass === true); writeFileSync(join(OUT, 'formats.json'), JSON.stringify(report, null, 1));
  if (!report.ok && report.round < ROUNDS && !opt['no-agent'] && FORMATS.some((f) => report.formats[f.key]?.rendered || report.formats[f.key]?.comp)) { say('round ' + report.round + ' left a failed format: one more round on the reasons'); const r = Bun.spawnSync([process.execPath, import.meta.path, slug, '--fix', '--rounds', String(ROUNDS), '--minutes', String(Math.min(MINUTES, 8)), '--cores', String(CORES), ...(opt['no-critic'] ? ['--no-critic'] : []), ...(opt.scratch ? ['--scratch', opt.scratch] : []), ...(opt.model ? ['--model', opt.model] : [])], { stdio: ['ignore', 'inherit', 'inherit'] }); process.exit(r.exitCode ?? 1); }
  console.log(JSON.stringify({ slug, ok: report.ok, formats: Object.fromEntries(FORMATS.map((f) => [f.key, { pass: report.formats[f.key]?.pass ?? false, why: report.formats[f.key]?.why ?? [], file: report.formats[f.key]?.file }])), minutes: report.minutes, cost: report.cost, dir: OUT }, null, 1)); process.exit(code); };

// ---------- 1. the copy ----------
if (!opt.fix && (!opt['no-agent'] || !existsSync(join(COPY, 'src')))) { rmSync(COPY, { recursive: true, force: true }); mkdirSync(COPY, { recursive: true });
  for (const f of ['src', 'public', 'package.json', 'remotion.config.ts', 'tsconfig.json']) if (existsSync(join(FILM0, f))) cpSync(join(FILM0, f), join(COPY, f), { recursive: true, dereference: true });
  for (const f of readdirSync(join(COPY, 'src'))) if (/\.bak$/.test(f)) rmSync(join(COPY, 'src', f));
  symlinkSync(join(SCAFFOLD, 'node_modules'), join(COPY, 'node_modules')); }
// the agent's way to look at frames: one bundle, then stills from it, three at a time, on the box at nice 10 (not through the farm gate)
writeFileSync(join(COPY, 'still.sh'), '#!/bin/bash\n# ./still.sh COMP FRAME [FRAME...]  ->  stills/COMP-FFFF.jpg (half size). Prints compile errors.\ncd "$(dirname "$(readlink -f "$0")")" || exit 1\nCOMP="$1"; shift; [ -n "$COMP" ] && [ $# -gt 0 ] || { echo "usage: ./still.sh COMP FRAME [FRAME...]"; exit 2; }\nB="$PWD/.bundle-still"; rm -rf "$B"; mkdir -p stills\nnice -n 10 node ' + CLI + ' bundle src/index.ts --out-dir="$B" --log=error || { echo "BUNDLE FAILED"; exit 1; }\nprintf "%s\\n" "$@" | xargs -P 3 -I{} sh -c \'nice -n 10 node ' + CLI + ' still "$0" "$1" "stills/$1-$(printf %04d {}).jpg" --frame={} --scale=0.5 --log=error --overwrite >/dev/null && echo "stills/$1-$(printf %04d {}).jpg" || echo "FAILED frame {}"\' "$B" "$COMP"\n'); chmodSync(join(COPY, 'still.sh'), 0o755);
const SHIM = join(SCR, 'shim'); mkdirSync(SHIM, { recursive: true });
for (const n of ['pkill', 'killall', 'pgrep']) { writeFileSync(join(SHIM, n), '#!/bin/sh\necho "' + n + ' is not allowed here: other films render on this machine. Stop only a process you started, by its pid (kill PID)." >&2\nexit 1\n'); chmodSync(join(SHIM, n), 0o755); }

// ---------- 2. the film agent ----------
const rootOf = () => { try { return readFileSync(join(COPY, 'src', 'Root.tsx'), 'utf8'); } catch { return ''; } };
const hasComp = (c: string) => new RegExp('<Composition[^>]*\\bid=["\']' + c + '["\']').test(rootOf());
if (!opt['no-agent']) {
  const start = new Date(); const deadline = new Date(start.getTime() + MINUTES * 60000);
  const onScreen = (Array.isArray(crit0.on_screen_text) ? crit0.on_screen_text : []).map((x: any) => '- ' + (x.t ?? '?') + ' s: "' + String(x.text || '').slice(0, 140) + '"').join('\n');
  const prompt = [
    'You are the film agent of Tomorrows Studio. This folder is a Remotion project: a finished, approved vertical ad (composition "Film", 1080x1920) and its wide cut ("FilmWide", 1920x1080). It is a COPY made for you; work only inside this folder (' + COPY + ').',
    'TASK: add two compositions to src/Root.tsx: "FilmSquare" (1080x1080) and "FilmFeed" (1080x1350), same fps and durationInFrames as Film. A buyer posts them in the Instagram and Facebook feed.',
    'They are the SAME film: the same shots in the same order, the same words on screen letter for letter, the same frame numbers for every cut and every entrance and exit of type, the same motion. No sound work: the caller lays the master\'s sound under your picture.',
    'Each is LAID OUT for its shape, the way FilmWide was laid out for 16:9. Read how Film and FilmWide differ and add the two new layouts by the same mechanism (a layout prop or variant). Never a crop of the vertical frame, never the vertical frame scaled down inside the new one, no bars, no blurred or mirrored fill.',
    'Rules:\n1. Every word, price, sticker and logo is fully inside the frame with a margin: FilmSquare safe area x 56 to 1024, y 56 to 1024; FilmFeed x 56 to 1024, y 70 to 1280. Type does not overlap other type, and does not cover the product\'s face or label more than in Film. Make type smaller where the shape needs it (headline at least 84 px, nothing under 28 px) and re-break lines when needed, but keep every word.\n2. Photos and video keep their proportions: cover or contain fits and uniform scale only. Reframe with position and uniform scale so the product is whole, or cropped the way Film crops it. Never set a width and height that squash or stretch a picture.\n3. Film and FilmWide must render exactly as before: new values sit behind the new prop, defaults unchanged.\n4. Anything that assumes a 1080x1920 frame (full-frame containers, masks, feathering, gradients, positions counted from the bottom) is adapted for the new heights.',
    'How to look: ./still.sh FilmSquare 30 90 150 (any frame numbers) renders half-size frames to stills/FilmSquare-0030.jpg and prints compile errors; open them with Read. Look at one frame or more in EVERY beat at the moment its type is fully on, in both compositions, plus the end card, and fix what you see. Do not render the whole film: the caller renders both and checks them against the vertical master. Ask for many frames in one still.sh call (it bundles once per call).',
    'Words the vertical film shows (from the critic), all of which must be in both new films:\n' + (onScreen || '(not listed: read them from the code)'),
    'Time: your cap is ' + MINUTES + ' minutes; the deadline is ' + deadline.toISOString().slice(11, 19) + ' UTC (check date -u). At the deadline the process is stopped, so keep the code compiling at all times and finish the square first, then the feed. When short of time, a plain correct layout (type block above or below, picture cover-fitted in the rest) beats an unfinished clever one.',
    'Other films are being rendered on this machine. Never pkill, killall or pgrep-and-kill by a name or a path pattern; stop only a process you started yourself, by the pid you noted. Start no preview server and no studio. Write nothing outside this folder.',
    'Your final message: line 1 is DONE or PARTIAL: why. Then one line per beat: frames, the words on screen, and how the square and the feed layout differ from the vertical one.',
  ].join('\n\n');
  const failed = prev ? FORMATS.filter((f) => prev.formats?.[f.key]?.pass !== true) : [];
  const fixPrompt = !prev ? '' : [
    'You are the film agent of Tomorrows Studio. This folder (' + COPY + ') is a COPY of a finished Remotion ad: "Film" (1080x1920, the approved master), "FilmWide", and two layouts added in an earlier round: "FilmSquare" (1080x1080) and "FilmFeed" (1080x1350). Work only inside this folder.',
    'ROUND ' + report.round + ': the caller rendered the new layouts and checked them against the master, frame by frame and with the studio\'s critic. These did not pass:\n' + failed.map((f) => { const p = prev.formats[f.key] || {}; const notes = (p.critic?.fixes || []); return '### ' + f.comp + ' (' + f.w + 'x' + f.h + ')\n' + (p.why || []).map((w: string) => '- ' + w).join('\n') + (p.look?.moments ? '\nWhat the frame check saw (seconds: note):\n' + p.look.moments.filter((m: any) => !m.same_words || m.cut_by_edge || m.overlap || m.stretched || m.letterboxed).map((m: any) => '- ' + (prev.times?.[m.i] ?? m.i) + ': ' + m.note).join('\n') : '') + (p.critic?.notes?.length ? '\nThe critic\'s notes on this version (score ' + p.critic.score + ', the master has ' + prev.master.critic_score + '):\n' + p.critic.notes.map((n: any) => '- ' + n.t + ' s (' + n.severity + '): ' + n.issue + ' FIX: ' + n.fix).join('\n') : ''); }).join('\n\n'),
    'Frame pairs of that check (left: the master video, right: your version, named by moment and second) are in ' + failed.map((f) => join(OUT, 'pairs-' + f.key)).join(' and ') + ': open the ones for the moments named. Where the master video and composition Film differ, the master video is right.',
    'Fix exactly these, in the failing composition(s) only' + (failed.length < FORMATS.length ? ' (' + FORMATS.filter((f) => !failed.includes(f)).map((f) => f.comp).join(', ') + ' passed: its frames must not change)' : '') + '. The master is the reference: the same words, buttons and logos at the same frame numbers as Film (a word or button that Film shows at a frame must be on screen at that frame), every picture and video in its own proportions (cover or contain, uniform scale; a video in a box of another shape gets objectFit cover, never a stretched width and height), every word inside the safe area (FilmSquare x 56 to 1024, y 56 to 1024; FilmFeed x 56 to 1024, y 70 to 1280), type not over the product\'s label.',
    'Critic notes about the film\'s content, look, colours, claims or shot choice apply to the master too and are NOT yours to change. Take from them only what is about this shape\'s layout: type too close to an edge, type over the product, a cramped or empty area, something small or cut.',
    'Film and FilmWide must render exactly as before. How to look: ./still.sh FilmSquare 30 90 150 (frame numbers) writes stills/FilmSquare-0030.jpg at half size and prints compile errors; ./still.sh Film 30 gives the master\'s frame to compare. Look at every moment named above after your fix. Do not render the whole film.',
    'Time: your cap is ' + MINUTES + ' minutes; the deadline is ' + deadline.toISOString().slice(11, 19) + ' UTC. Keep the code compiling at all times.',
    'Other films are being rendered on this machine. Never pkill, killall or pgrep-and-kill by a name or a path pattern; stop only a process you started yourself, by its pid. Start no preview server. Write nothing outside this folder.',
    'Your final message: line 1 is DONE or PARTIAL: why. Then one line per fix: the reason, the file and what you changed, the frame you looked at.',
  ].join('\n\n');
  const promptUsed = fixPrompt || prompt; writeFileSync(join(SCR, 'prompt.round' + report.round + '.md'), promptUsed);
  const env: Record<string, string> = {}; for (const [k, v] of Object.entries(process.env)) { if (v === undefined) continue; if (/^(CLAUDE_CODE_|CLAUDECODE$|CLAUDE_PID$|CLAUDE_EFFORT$|CLAUDE_AGENT_SDK|CLAUDE_AUTOCOMPACT|ANTHROPIC_|GL_POOL_WRAPPED$)/.test(k)) continue; env[k] = v; }
  env.GL_FORMATS_RUN = RUN_ID; env.PATH = SHIM + ':' + (env.PATH || ''); env.GL_OFFBOX = '0';
  const model = opt.model || process.env.GL_STUDIO_MODEL || 'claude-opus-5-5'; const TOOLS = 'Bash,Read,Write,Edit,Glob,Grep';
  const args = ['setsid', '-w', 'hsec', 'exec', '--only', 'CLAUDE_GATEWAY_KEY', '--', 'claude-gateway', 'claude', '-p', '--model', model, '--effort', opt.effort || 'high', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'dontAsk', '--tools', TOOLS, '--allowed-tools', TOOLS.replaceAll(',', ' '), '--strict-mcp-config', '--add-dir', join(REPO, 'studio')];
  const logFile = join(OUT, report.round > 1 ? 'agent.round' + report.round + '.jsonl' : 'agent.jsonl'); writeFileSync(logFile, '');
  say('film agent: model ' + model + ', cap ' + MINUTES + ' min, copy ' + COPY);
  const p = Bun.spawn(args, { cwd: COPY, env, stdin: new Blob([promptUsed]), stdout: 'pipe', stderr: 'pipe' });
  let exited = false; p.exited.then(() => { exited = true; }); let killed = false;
  const stopOwn = () => { try { process.kill(-p.pid, 'SIGTERM'); } catch { try { p.kill(); } catch {} } setTimeout(() => { if (!exited) { try { process.kill(-p.pid, 'SIGKILL'); } catch {} } }, 8000); };   // p is the leader of its own session (setsid): only the agent's group
  const timer = setTimeout(() => { killed = true; say('time cap reached: stopping the agent (its own process group only)'); stopOwn(); }, (MINUTES + 1) * 60000);
  let result: any = null; let buf = ''; let tools = 0;
  const handle = (line: string) => { if (!line.trim()) return; appendFileSync(logFile, line + '\n'); let ev: any; try { ev = JSON.parse(line); } catch { return; }
    if (ev.type === 'assistant') for (const b of ev.message?.content || []) { if (b.type === 'tool_use') tools++; if (b.type === 'text' && b.text?.trim()) say('agent: ' + b.text.replace(/\s+/g, ' ').slice(0, 200)); }
    if (ev.type === 'result' && (ev.num_turns > 0 || String(ev.result ?? '').trim())) { result = ev; setTimeout(() => { if (!exited) stopOwn(); }, 15000); } };
  const dec = new TextDecoder(); for await (const chunk of p.stdout as any) { buf += dec.decode(chunk, { stream: true }); let i; while ((i = buf.indexOf('\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 1); } } handle(buf);
  const code = await p.exited; clearTimeout(timer);
  // leftovers of this agent only: processes that carry this run's marker in their environment
  try { for (const d of readdirSync('/proc')) { if (!/^\d+$/.test(d) || +d === process.pid || mine.has(+d)) continue; let e = ''; try { e = readFileSync('/proc/' + d + '/environ', 'utf8'); } catch { continue; } if (e.split('\0').includes('GL_FORMATS_RUN=' + RUN_ID)) { try { process.kill(+d, 'SIGTERM'); } catch {} } } } catch {}
  report.agent = { model, exit: code, stopped_at_cap: killed, tool_calls: tools, turns: result?.num_turns ?? null, said: String(result?.result || '').slice(0, 3000), log: logFile };
  report.minutes.film_agent = +((Date.now() - start.getTime()) / 60000).toFixed(1); report.cost.film_agent_list_price_usd = +Number(result?.total_cost_usd || 0).toFixed(2);
  say('film agent ended (exit ' + code + (killed ? ', stopped at the cap' : '') + '), ' + report.minutes.film_agent + ' min, list price $' + report.cost.film_agent_list_price_usd);
  const d = await sh(['diff', '-ruN', '-x', '*.bak', join(FILM0, 'src'), join(COPY, 'src')]); writeFileSync(join(OUT, 'changes.diff'), d.out.split(join(FILM0, 'src')).join('a/src').split(join(COPY, 'src')).join('b/src'));
}
rmSync(join(OUT, 'src'), { recursive: true, force: true }); cpSync(join(COPY, 'src'), join(OUT, 'src'), { recursive: true });
const o0 = await sha(master); if (o0 !== masterSha) say('!!! the master changed during the run');

// ---------- 3. render (box, slots shared by every run of this command) ----------
const tr = Date.now(); const BUNDLE = join(SCR, 'bundle'); rmSync(BUNDLE, { recursive: true, force: true });
const todo = FORMATS.filter((f) => { if (prev?.formats?.[f.key]?.pass === true) { report.formats[f.key] = prev.formats[f.key]; return false; } if (hasComp(f.comp)) return true; report.formats[f.key] = { pass: false, why: ['the film agent did not add composition ' + f.comp] }; return false; });
if (!todo.length) finish(report.formats && FORMATS.every((f) => report.formats[f.key]?.pass === true) ? 0 : 1);
const b = await sh(['nice', '-n', '10', 'node', CLI, 'bundle', 'src/index.ts', '--out-dir=' + BUNDLE, '--log=error'], { cwd: COPY, timeout: 5 * 60000 });
if (b.code !== 0 || !existsSync(join(BUNDLE, 'index.html'))) { for (const f of todo) report.formats[f.key] = { pass: false, why: ['the code does not bundle: ' + (b.out + b.err).slice(-400)] }; finish(1); }
const texts: { t: number; text: string }[] = (Array.isArray(crit0.on_screen_text) ? crit0.on_screen_text : []).map((x: any) => ({ t: Number(x.t), text: String(x.text || '') })).filter((x: any) => isFinite(x.t) && x.t >= 0 && x.t < D);
const times = [...new Set(texts.map((x) => +Math.min(D - 0.1, x.t + 0.15).toFixed(2)))]; for (let i = 0; times.length < 10 && i < 10; i++) { const t = +(D * (i + 0.5) / 10).toFixed(2); if (!times.some((x) => Math.abs(x - t) < 0.5)) times.push(t); } times.sort((a, b) => a - b); const T = times.slice(0, 14); report.times = T;
// does the code still render the master? Composition Film from the copy against final.mp4 at the same moments (SSIM at quarter size). A film whose final.mp4 came from another state of
// its code (seen 4 Dec on holdfastcoffeeco: end card button and tagline in another order) cannot get formats that match the master everywhere; the report names the moments.
{ const MD = join(SCR, 'mastercheck'); rmSync(MD, { recursive: true, force: true }); mkdirSync(MD, { recursive: true }); const fpsM = M.fps || 30; const rows: { t: number; ssim: number | null }[] = [];
  const one = async (t: number) => { const fr = Math.min(Math.max(0, Math.round(t * fpsM)), Math.max(0, Math.round(D * fpsM) - 1)); const a = join(MD, 'code-' + fr + '.jpg'), m = join(MD, 'master-' + fr + '.jpg');
    await sh(['nice', '-n', '10', 'node', CLI, 'still', BUNDLE, 'Film', a, '--frame=' + fr, '--scale=0.25', '--log=error', '--overwrite'], { cwd: SCAFFOLD, timeout: 3 * 60000 });
    await sh(['ffmpeg', '-v', 'error', '-y', '-ss', (fr / fpsM).toFixed(4), '-i', master, '-frames:v', '1', '-vf', 'scale=270:480', m]);
    const r = await sh(['ffmpeg', '-v', 'info', '-i', a, '-i', m, '-lavfi', '[0:v]scale=270:480[a];[a][1:v]ssim', '-f', 'null', '-']); const s = Number((r.err.match(/All:([\d.]+)/) || [])[1]); rows.push({ t, ssim: isFinite(s) ? +s.toFixed(3) : null }); };
  const q = [...T]; await Promise.all([0, 1, 2].map(async () => { while (q.length) await one(q.shift()!); })); rows.sort((x, y) => x.t - y.t);
  const off = rows.filter((r) => r.ssim !== null && r.ssim < 0.8); report.master_vs_code = { ok: off.length === 0 && rows.some((r) => r.ssim !== null), frames: rows, differs_at_s: off.map((r) => r.t), note: off.length ? 'final.mp4 was not rendered from this state of the code at these moments; a format made from the code cannot match the master there' : '' };
  if (off.length) say('! the code does not reproduce the master at ' + off.map((r) => r.t).join(', ') + ' s'); rmSync(MD, { recursive: true, force: true }); }
const SLOTS = Math.max(1, Math.floor(CORES / 4));
async function inSlot(cmd: string[], cwd: string) { for (;;) { for (let i = 0; i < SLOTS; i++) { const r = await sh(['flock', '-n', '-E', '99', '/tmp/gl-formats-render-' + i + '.lock', ...cmd], { cwd, timeout: 25 * 60000 }); if (r.code !== 99) return r; } await Bun.sleep(3000 + Math.random() * 2000); } }
await Promise.all(todo.map(async (f) => { const silent = join(SCR, f.key + '.silent.mp4'); const out = join(OUT, slug + '-' + f.key + '-' + f.w + 'x' + f.h + '.mp4'); const R: any = report.formats[f.key] = { comp: f.comp, file: out, pass: false, why: [] as string[], checks: {} as Record<string, unknown> };
  const t = Date.now(); const r = await inSlot(['nice', '-n', '10', 'node', CLI, 'render', BUNDLE, f.comp, silent, '--concurrency=4', '--muted', '--codec=h264', '--pixel-format=yuv420p', '--image-format=jpeg', '--crf=15', '--jpeg-quality=96', '--x264-preset=medium', '--log=error', '--overwrite'], SCAFFOLD);
  R.render_seconds = +((Date.now() - t) / 1000).toFixed(0);
  if (r.code !== 0 || !existsSync(silent)) { R.why.push('render failed: ' + (r.out + r.err).slice(-400)); return; }
  const m = await sh(['ffmpeg', '-v', 'error', '-y', '-i', silent, '-i', master, '-map', '0:v', '-map', '1:a', '-c', 'copy', '-t', D.toFixed(4), '-movflags', '+faststart', out]);
  if (m.code !== 0) { R.why.push('mux failed: ' + m.err.slice(-300)); return; } R.rendered = true; say(f.key + ' rendered in ' + R.render_seconds + ' s'); }));
report.minutes.render = +((Date.now() - tr) / 60000).toFixed(1);

// ---------- 4. checks ----------
const tc = Date.now(); const masterMd5 = await audioMd5(master);
async function critic(f: typeof FORMATS[0], file: string) {   // the night line's critic in a RUNS of its own: the film's folder is linked read-only, final.mp4 is this format, the verdict lands in the sandbox
  const SB = join(SCR, 'critic-' + f.key); rmSync(SB, { recursive: true, force: true }); const SBIZ = join(SB, 'biz', slug); mkdirSync(join(SBIZ, 'director'), { recursive: true }); mkdirSync(join(SB, 'env'), { recursive: true }); mkdirSync(join(SB, 'review'), { recursive: true }); mkdirSync(join(SB, 'tmp'), { recursive: true });
  for (const e of readdirSync(RUNS)) { if (['biz', 'env', 'review', 'tmp', 'outreach', 'pipeline', 'ledger.jsonl', 'creem', 'prod', 'public-export', 'web'].includes(e)) continue; try { symlinkSync(join(RUNS, e), join(SB, e)); } catch {} }
  try { for (const e of readdirSync(join(RUNS, 'env'))) { if (/^(web_|creem|world_)/.test(e)) continue; try { symlinkSync(join(RUNS, 'env', e), join(SB, 'env', e)); } catch {} } } catch {}
  for (const e of readdirSync(BIZ)) { if (['final.mp4', 'critique.json', 'director', 'delivery', 'takes', 'status.json', 'logs'].includes(e) || /^night-revise-note/.test(e)) continue; try { symlinkSync(join(BIZ, e), join(SBIZ, e)); } catch {} }
  symlinkSync(file, join(SBIZ, 'final.mp4'));
  const env: Record<string, string> = { GL_RUNS: SB }; let r = await sh(['bun', 'director/cli.ts', 'critique', slug], { env, timeout: 12 * 60000 }); const c = J(join(SBIZ, 'critique.json'));
  return { c, code: r.code, tail: (r.out + r.err).slice(-300) };
}
await Promise.all(todo.map(async (f) => { const R = report.formats[f.key]; if (!R.rendered) return; const out = R.file as string; const P = await probe(out); const frame = 1 / (M.fps || 30);
  R.checks.size = P.w === f.w && P.h === f.h; if (!R.checks.size) R.why.push('size is ' + P.w + 'x' + P.h);
  R.checks.fps = P.fps === M.fps; if (!R.checks.fps) R.why.push('frame rate ' + P.fps + ' against ' + M.fps);
  R.checks.duration = Math.abs(P.duration - D) <= frame + 0.005; R.duration_s = P.duration; if (!R.checks.duration) R.why.push('duration ' + P.duration + ' s against the master ' + D + ' s');
  R.checks.same_sound = !!masterMd5 && (await audioMd5(out)) === masterMd5; if (!R.checks.same_sound) R.why.push('the sound stream differs from the master');
  // frame pairs: master left, this format right, same moment
  const PD = join(OUT, 'pairs-' + f.key); rmSync(PD, { recursive: true, force: true }); mkdirSync(PD, { recursive: true }); const pairs: string[] = [];
  for (let i = 0; i < T.length; i++) { const o = join(PD, String(i).padStart(2, '0') + '-' + T[i].toFixed(2) + 's.jpg'); const r = await sh(['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-y', '-ss', T[i].toFixed(3), '-i', master, '-ss', T[i].toFixed(3), '-i', out, '-filter_complex', '[0:v]scale=-2:720[a];[1:v]scale=-2:720[b];[a][b]hstack=inputs=2', '-frames:v', '1', '-q:v', '3', o]); if (r.code === 0 && existsSync(o)) pairs.push(o); }
  await sh(['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-y', '-i', out, '-vf', 'fps=12/' + D.toFixed(3) + ',scale=420:-2,tile=4x3', '-frames:v', '1', '-q:v', '3', join(OUT, 'check-' + f.key + '.jpg')]);
  try { const parts: any[] = ['Each image is one moment of a short video ad. LEFT: the vertical master (1080x1920, approved). RIGHT: the same moment of the ' + f.w + 'x' + f.h + ' version, which must be the same film laid out for that shape. Moments, in order (seconds): ' + T.map((t, i) => i + ': ' + t.toFixed(2)).join(', ') + '.\nWords the master shows, with their times (from an earlier reading):\n' + (texts.map((x) => x.t + ' s: "' + x.text.slice(0, 120) + '"').join('\n') || '(none listed)')];
    pairs.forEach((p, i) => { parts.push('Moment ' + i + ':', { image: p }); });
    const S = { type: 'string' }, B = { type: 'boolean' }; const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
    const v: any = await ask({ label: 'formats-look', model: process.env.GL_DELIVER_LOOK_MODEL || MODELS.check, effort: 'medium', max_tokens: 14000, system: 'You check a reformatted video ad against its master, frame by frame. Report only what the frames show. Keep it short: left_words and right_words list the advertiser\'s on-screen type only (not the small print on the product\'s own label), at most 25 words each; note is at most 40 words and empty when nothing is wrong. The product may be framed larger or cropped differently in the new shape: that alone is not a fault; a fault is type cut or covered, a word of the ad missing, type laid over the product\'s name where the master keeps it clear, or a distorted picture. For every moment read the words in the LEFT frame and in the RIGHT frame. same_words is false when a word, price or logo of the left frame is missing or different in the right frame (line breaks and size may differ; a word mid-animation in both counts as the same). cut_by_edge is true when any letter, logo, sticker or price in the RIGHT frame is cut by the frame edge or touches it (closer than about 2 % of the width), unless the same element is cut the same way in the left frame by design or is mid-flight in an entrance or exit. overlap is true when type in the RIGHT frame overlaps other type, or covers the product in a way the left frame does not. stretched is true when a photo, video or logo in the RIGHT frame looks squashed or stretched compared with the left (different proportions of the same object). letterboxed is true when the RIGHT frame shows bars, a blurred or mirrored fill, or the whole vertical frame shrunk inside it. Be strict and specific in note (what, where).',
      parts, schema: obj({ moments: { type: 'array', items: obj({ i: { type: 'integer' }, left_words: S, right_words: S, same_words: B, cut_by_edge: B, overlap: B, stretched: B, letterboxed: B, note: S }) }, summary: S }) });
    const bad = (v.moments || []).filter((m: any) => !m.same_words || m.cut_by_edge || m.overlap || m.stretched || m.letterboxed);
    R.look = { moments: v.moments, summary: v.summary, pairs: PD }; R.checks.words_inside_frame = !(v.moments || []).some((m: any) => m.cut_by_edge); R.checks.same_words = !(v.moments || []).some((m: any) => !m.same_words); R.checks.no_overlap = !(v.moments || []).some((m: any) => m.overlap); R.checks.not_stretched = !(v.moments || []).some((m: any) => m.stretched || m.letterboxed);
    for (const m of bad) R.why.push('at ' + (T[m.i] ?? '?') + ' s' + ((report.master_vs_code?.differs_at_s || []).includes(T[m.i]) ? ' (the master differs from its own code here)' : '') + ': ' + [!m.same_words && 'words differ', m.cut_by_edge && 'type cut by the edge', m.overlap && 'overlap', m.stretched && 'stretched', m.letterboxed && 'bars or shrunk frame'].filter(Boolean).join(', ') + ' (' + String(m.note).slice(0, 160) + ')');
  } catch (e: any) { R.checks.look = 'not done: ' + String(e?.message || e).slice(0, 160); R.why.push('the frames were not looked at'); }
  if (!opt['no-critic']) { const t = Date.now(); const k = await critic(f, out); const sc = Number(k.c?.score); const bar = Number(crit0.score) - 0.5;
    R.critic = { score: isFinite(sc) ? sc : null, pass: k.c?.pass ?? null, master_score: crit0.score ?? null, bar: isFinite(bar) ? +bar.toFixed(2) : null, blockers: k.c?.blockers, majors: k.c?.majors, tech_issues: k.c?.tech_issues, scores: k.c?.scores, notes: (k.c?.fixes || []).slice(0, 8).map((x: any) => ({ t: x.t, severity: x.severity, issue: x.issue, fix: x.fix })), minutes: +((Date.now() - t) / 60000).toFixed(1), note: 'the critic\'s size rule knows only 1080x1920 and 1920x1080, so its tech list names this size; only the score is used here' };
    report.cost.critic_list_price_usd = +((report.cost.critic_list_price_usd || 0) + Number(k.c?.list_price_usd || 0)).toFixed(2);
    R.checks.critic = isFinite(sc) && isFinite(bar) ? sc >= bar : 'not done'; if (R.checks.critic === false) R.why.push('critic ' + sc + ' is below the master ' + crit0.score + ' minus 0.5'); if (R.checks.critic === 'not done') R.why.push('the critic gave no score (' + k.tail.replace(/\s+/g, ' ').slice(-160) + ')'); }
  else { R.checks.critic = 'skipped (--no-critic)'; R.why.push('the critic was not run (--no-critic): not taken into a pack until it is'); }
  R.pass = R.why.length === 0; R.use_for = f.use; R.master_sha256 = masterSha; say(f.key + ': ' + (R.pass ? 'PASS' : 'FAIL: ' + R.why.join('; ').slice(0, 400))); }));
report.minutes.checks = +((Date.now() - tc) / 60000).toFixed(1);
report.original_untouched = (await sha(master)) === masterSha;
for (const d of ['bundle']) rmSync(join(SCR, d), { recursive: true, force: true }); for (const f of FORMATS) rmSync(join(SCR, f.key + '.silent.mp4'), { force: true });
finish(FORMATS.every((f) => report.formats[f.key]?.pass === true) ? 0 : 1);
