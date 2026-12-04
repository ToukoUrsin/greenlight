#!/usr/bin/env bun
// Greenlight studio mode: one headless Fable 5.2 film agent writes one ad as code.
//   bun studio/cli.ts film SLUG [--url URL] [--minutes 70] [--note "direction"] [--kind tech|smb] [--fresh] [--no-bundle]
//       --no-bundle: leave the film in studio/out and RUNS/review/studio/SLUG (do not replace the bundle's final.mp4); promote later with finish
//   bun studio/cli.ts revise SLUG --note "what to fix" [--minutes 25] [--swarm]   resume the same agent session with director's notes (--swarm: send the swarm to a film a lone agent made)
//   bun studio/cli.ts capture SLUG --url URL                              site capture only (1440 wide + phone), stand-in dossier
//   bun studio/cli.ts prompt SLUG [--url URL]                             print the assembled prompt
//   bun studio/cli.ts finish SLUG                                         verify out/final.mp4, make preview + poster, copy the bundle
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, cpSync, symlinkSync, statSync, readdirSync, readlinkSync, renameSync, copyFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';

const STUDIO = dirname(resolve(import.meta.path));
const REPO = dirname(STUDIO);
const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
const MODEL_DEFAULT = process.env.GL_STUDIO_MODEL || 'claude-opus-5-5';   // 4 Dec 00:40 UTC: the film agent on Opus 5.5 (Fable seats ran out); storyboard and critique stay on Fable
// Swarm (Touko 4 Dec 15:17 EET: "every video should be worked on by a massive swarm"): the film agent is the director and has the Agent tool; one agent per shot,
// a kit, a world and a sound agent and critics work at once (studio/SWARM.md, agent briefs in studio/swarm/). --solo or GL_STUDIO_SWARM=0 gives the old lone agent.
// Which films (Touko 4 Dec, asked which films get the best-film treatment: "only to the ones that haven't been started like properly"): a new film is made by the swarm
// and is marked WORK/swarm-born.json. A revise round of a film that a lone agent made stays with a lone agent, so a finished film is not rebuilt scene by scene; a film
// the swarm made is revised by the swarm. --swarm or GL_STUDIO_SWARM=1 sends the swarm to any film.
const BORN = join(RUNS, 'biz', process.argv[3] || '_', 'studio', 'swarm-born.json');
const SOLO = process.argv.includes('--solo') || process.env.GL_STUDIO_SWARM === '0' || (process.argv[2] === 'revise' && !process.argv.includes('--swarm') && process.env.GL_STUDIO_SWARM !== '1' && !existsSync(BORN));
const TOOLS = 'Bash,Read,Write,Edit,Glob,Grep,Skill,WebFetch,WebSearch' + (SOLO ? '' : ',Agent');
const FENCE = '~~~';

const argv = process.argv.slice(2);
const cmd = argv[0]; const slug = argv[1];
const flag = (n: string, d?: string) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const has = (n: string) => argv.includes('--' + n);
if (!cmd || !slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) { console.error('usage: bun studio/cli.ts film|revise|capture|prompt|finish SLUG [--url URL] [--minutes 70] [--note TEXT] [--kind tech|smb] [--fresh] [--solo]'); process.exit(2); }

const BIZ = join(RUNS, 'biz', slug); const WORK = join(BIZ, 'studio'); const OUT = join(WORK, 'out'); const REVIEW = join(RUNS, 'review', 'studio', slug);
for (const d of [WORK, OUT, join(WORK, 'audio'), join(WORK, 'blender'), join(WORK, 'review'), REVIEW, ...(SOLO ? [] : [join(WORK, 'shots'), join(WORK, 'kit'), join(WORK, 'world')])]) mkdirSync(d, { recursive: true });
const readJson = (p: string) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return undefined; } };
const readText = (p: string, max = 1e9) => { try { const t = readFileSync(p, 'utf8'); return t.length > max ? t.slice(0, max) + '\n[... cut at ' + max + ' chars; full file: ' + p + ']' : t; } catch { return ''; } };
const iso = () => new Date().toISOString();
const hhmmss = (d: Date) => d.toISOString().slice(11, 19) + ' UTC';
const log = (...a: unknown[]) => console.log('[studio ' + slug + ' ' + new Date().toISOString().slice(11, 19) + ']', ...a);
async function sh(args: string[], opts: { cwd?: string; timeout?: number } = {}) {
  const p = Bun.spawn(args, { cwd: opts.cwd, stdout: 'pipe', stderr: 'pipe' });
  const timer = opts.timeout ? setTimeout(() => p.kill(), opts.timeout) : undefined;
  const [o, e, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (timer) clearTimeout(timer);
  return { ok: code === 0, out: o, err: e, code };
}

// ---------- inputs: dossier (hunter's or a stand-in from our own capture), capture, scaffold ----------
async function ensureCapture(url: string) {
  const cap = join(WORK, 'capture');
  if (existsSync(join(cap, 'site.json')) && !has('fresh') && !has('recapture')) return cap;
  log('capturing', url, '(1440 wide and phone)');
  const r = await sh(['bun', join(STUDIO, 'capture.ts'), url, cap], { timeout: 300000 });
  if (!r.ok) log('capture failed:', (r.err || r.out).slice(-400));
  else log('capture:', r.out.trim().slice(-300));
  return cap;
}
function standInDossier(url: string, kind: string) {
  const s = readJson(join(WORK, 'capture', 'site.json')) || {};
  const name = String((s.logo || []).find((l: any) => l.alt)?.alt || new URL(url).hostname.replace(/^www\./, '').split('.')[0]).trim();
  const hex = (s.colors || []).map((c: any) => c.hex).filter((h: any) => h && !h.includes('@'));
  const d = {
    stand_in: true, stand_in_note: 'Built by studio/cli.ts from its own site capture because the hunter lane had no dossier for this slug yet. No reviews, ads or history: the film agent must find and verify any public quote itself.',
    slug, name: name.charAt(0).toUpperCase() + name.slice(1), url, kind, segment: kind === 'tech' ? 'tech-launch' : 'unknown', language: s.lang || 'en',
    one_liner: s.description || s.og_description || s.title || '',
    brand: { colors: [...new Set(hex)].slice(0, 6), logo: (s.logo || [])[0] ? 'studio/capture/' + s.logo[0].file : undefined, font_hint: (s.fonts || []).map((f: any) => f.k).join(', ') },
    products: [], images: (s.screenshots || []).map((x: any) => ({ file: 'studio/capture/' + x.file, source_url: s.final_url || url, kind: 'screenshot', w: (x.w || 0) * (x.scale || 1), h: (x.h || 0) * (x.scale || 1) })),
    reviews: [], competitor_ads: [], own_ads: { running: 0, has_video_ads: false }, history: [], signals: { score: 0, why: ['stand-in'] },
    evidence: [{ id: 'site', claim: 'The site\'s own copy, colours, fonts and logo', source_url: s.final_url || url, source: 'own capture (Playwright)', fetched_at: s.captured_at || iso(), via: 'keenable-fetch' }],
    keenable: { calls: 0, features: [], seconds: 0 }, created_at: iso(),
  };
  writeFileSync(join(WORK, 'dossier.standin.json'), JSON.stringify(d, null, 2));
  return d;
}
async function inputs() {
  let dossier = readJson(join(BIZ, 'dossier.json')); let dossierPath = join(BIZ, 'dossier.json'); let standin = false;
  const url = flag('url') || dossier?.url || readJson(join(WORK, 'dossier.standin.json'))?.url;
  if (!url) { console.error('no dossier at ' + dossierPath + ': pass --url'); process.exit(2); }
  await ensureCapture(url);
  if (!dossier) { dossier = standInDossier(url, flag('kind', 'tech')!); dossierPath = join(WORK, 'dossier.standin.json'); standin = true; }
  const storyboard = readJson(join(BIZ, 'storyboard.json'));
  // Remotion project: our scaffold, node_modules shared by symlink
  const film = join(WORK, 'film');
  if (!existsSync(join(film, 'src')) || has('fresh')) {
    if (existsSync(join(film, 'src'))) renameSync(join(film, 'src'), join(film, 'src.prev-' + Date.now()));
    mkdirSync(join(film, 'public'), { recursive: true });
    for (const f of ['src', 'remotion.config.ts', 'tsconfig.json', 'package.json']) cpSync(join(STUDIO, 'scaffold', f), join(film, f), { recursive: true });
    if (!existsSync(join(film, 'node_modules'))) symlinkSync(join(STUDIO, 'scaffold', 'node_modules'), join(film, 'node_modules'));
  }
  return { dossier, dossierPath, standin, storyboard, url };
}

const graceMs = (minutes: number) => Math.max(4, minutes * 0.15) * 60000;
// the film's language is the language the business uses with its own customers: dossier.language (coordinator 4 Dec 00:56 UTC; as director/lib.ts filmLang)
const LANG_NAMES: Record<string, string> = { en: 'English', fi: 'Finnish', sv: 'Swedish', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', nl: 'Dutch', da: 'Danish', no: 'Norwegian', nb: 'Norwegian', et: 'Estonian', pt: 'Portuguese', pl: 'Polish' };
function langRule(dossier: any): string {
  const code = String(process.env.GL_FILM_LANG || dossier?.language || 'en').trim().toLowerCase().slice(0, 2) || 'en'; const name = LANG_NAMES[code] || code;
  return '**Language of this film: ' + name + '** (dossier.language: the language this business uses with its own customers). Every word on screen and every spoken word is ' + name + ': the hook, each line, the words around a price, the call to action, the end card, the voice-over. Use their own lines from the site verbatim where they exist (THE SITE\'S OWN WORDS, WORK/capture/copy.md) and never translate their lines into another language; a new line is written in plain, natural ' + name + '. The business name, product, dish and street names and URLs stay as written. ' + (code === 'en' ? '' : 'If the storyboard carries English lines for this film, they are a fault of the storyboard: set them in ' + name + ' from the site\'s own words. overlay.translation in the storyboard is an English gloss for our reviewers and never goes on screen. ') + 'A film whose copy is in another language is rejected at any score.';
}
// ---------- the swarm: reference sheets, round times, agent kinds ----------
const REFS = ['bonkers36.jpg', 'candy16.jpg', 'viran60.jpg'].map((f) => join(RUNS, 'review', 'what-worked', f)).filter((f) => existsSync(f));
const refsLine = () => (REFS.length ? REFS.join(', ') + ' (contact sheets of the two best films)' : '(no sheets on this machine)') + '; one frame of that class: ' + join(STUDIO, 'epic-reference.jpg') + (existsSync(join(RUNS, 'review', 'what-worked', 'night_keiki.jpg')) ? '; what a slide deck looks like, the film yours must not be: ' + join(RUNS, 'review', 'what-worked', 'night_keiki.jpg') : '');
function swarmClock(start: Date, minutes: number, revise: boolean) {
  const at = (f: number) => hhmmss(new Date(start.getTime() + minutes * 60000 * f));
  if (minutes < 20) return '- **Swarm, a short run** (cap under 20 minutes, SWARM.md section 3): make the change yourself, then two critic agents and one truth agent on the result by ' + at(0.7) + ', their stops fixed by ' + at(0.92) + '.';
  if (revise) return '- **Swarm clock for this round.** Orders on WORK/BOARD.md and the agents sent by ' + hhmmss(new Date(start.getTime() + Math.min(minutes * 0.1, 6) * 60000)) + '. R1 (the notes worked, every agent back) ' + at(0.55) + '. New cut of both formats in out/next*.mp4 by ' + at(0.62) + '. R2 (critics\' and truth\'s fixes worked) ' + at(0.86) + '. Last cut, mix check, poster and MAKING.md from ' + at(0.9) + '.';
  const more = minutes >= 80 ? ' R3 ' + at(0.8) + ', R4 ' + at(0.9) + '.' : ' R3 ' + at(0.89) + '.';
  return '- **Swarm clock (SWARM.md section 3).** BRIEF.md and BOARD.md written and round 1 sent by ' + hhmmss(new Date(start.getTime() + Math.min(minutes * 0.08, 8) * 60000)) + (minutes >= 45 ? ' (idea agents first when there is no plan/PLAN.md: 4 minutes)' : '') + '. R1 (every draft back) **' + at(0.4) + '**. DRAFT cut with sound in out/final.mp4 by **' + at(0.5) + '**. R2 (finals, mix, three critics) ' + at(0.72) + '.' + more + ' Last cut of both formats, mix check, poster and MAKING.md from ' + at(0.92) + '. Give every agent the clock time it returns by.';
}
function writeAgents(): string {
  const about: Record<string, string> = {
    shot: 'Makes ONE shot of the film in its own folder WORK/shots/ID (real 3D in Blender or three.js, a full LTX-2.5 shot, or their real footage), draft then finals in both formats, with events.json for the sound. Give it: its id, its row of the shot table, its hand-overs, the round (draft or finals), its orders from the board, the clock time it returns by.',
    kit: 'Rebuilds the business\'s own product, mark and type in 3D once (WORK/kit) so every shot imports the same thing. Give it: which parts the shots need and the time it returns by.',
    world: 'Brings the real things of the business into the film as geometry, footage and textures (WORK/world): the real place at its coordinates, their footage and photos, their documents and data. Give it: what the idea needs and the time it returns by.',
    sound: 'Makes the music to the brief\'s grid (round 1), then the effects from every shot\'s events.json, the mix and its proof (later rounds). Give it: the round and the time it returns by.',
    critic: 'Judges a cut it did not make, beside the reference sheets, and names the weakest second of each shot. Give it: the file to judge and its eye (studio, viewer or truth). Send three at once, one per eye.',
    truth: 'Checks every word, number, price, name and logo on the finished frames against the dossier and their live page. Give it: the files of both formats.',
    idea: 'Finds the one idea of the film in four minutes from one angle. Give it: its angle (the place, the product, or the thing they are proud of). Send three at once.',
  };
  const fill = (t: string) => t.replaceAll('{WORK}', WORK).replaceAll('{REPO}', REPO).replaceAll('{RUNS}', RUNS).replaceAll('{BIZ}', BIZ).replaceAll('{SLUG}', slug).replaceAll('{REFS}', refsLine());
  const agents: Record<string, any> = {};
  for (const k of Object.keys(about)) { const t = readText(join(STUDIO, 'swarm', k + '.md')); if (t) agents[k] = { description: about[k], prompt: fill(t) }; }
  const f = join(WORK, 'agents.json'); writeFileSync(f, JSON.stringify(agents, null, 1)); return f;
}
function assemblePrompt(x: Awaited<ReturnType<typeof inputs>>, minutes: number, start: Date) {
  const deadline = new Date(start.getTime() + minutes * 60000); const half = new Date(start.getTime() + minutes * 30000); const kill = new Date(deadline.getTime() + graceMs(minutes));
  const kind = x.dossier.kind || flag('kind', 'tech'); const template = x.storyboard?.template || (kind === 'tech' ? 'tech-launch' : 'smb-product');
  const st = (f: string) => { const t = readText(join(REPO, 'status', f), 3500).trim(); return '### status/' + f + '\n' + (t || '(no such file yet: this lane has nothing you can call)'); };
  const site = readJson(join(WORK, 'capture', 'site.json')) || {};
  const siteSlim = { ...site, paragraphs: undefined, links: undefined, ctas: undefined, h1: undefined, h2: undefined, h3: undefined, imgs: undefined };
  const assets = existsSync(join(BIZ, 'assets')) ? readdirSync(join(BIZ, 'assets')).slice(0, 80) : [];
  const dj = JSON.stringify(x.dossier, null, 1); const sj = x.storyboard ? JSON.stringify(x.storyboard, null, 1) : '';
  return [
    '# RUN SHEET',
    '- Film for: **' + x.dossier.name + '** (' + x.url + '), slug ' + JSON.stringify(slug) + ', kind ' + kind + ', template **' + template + '**.',
    '- WORK = ' + WORK + ' (your working directory). Remotion project: WORK/film (scaffold with node_modules, 1080x1920 at 30 fps, composition id Film; put assets in WORK/film/public). Site capture: WORK/capture (site.json, copy.md, desktop-*.png, phone-*.png, pages/, logo/, fonts/, images/). Blender scripts: WORK/blender. Sound: WORK/audio. Your stills: WORK/review. Deliverables: WORK/out/final.mp4, WORK/out/poster.jpg, WORK/MAKING.md. Progress: WORK/progress.json.',
    '- REPO = ' + REPO + ' (read-only for you). RUNS = ' + RUNS + '. Director-visible review stills: ' + REVIEW + '.',
    '- Business bundle: ' + BIZ + (assets.length ? ' with assets/ (' + assets.join(', ') + ')' : ' (no assets/ from the hunter lane yet)') + '.',
    '- Dossier: ' + x.dossierPath + (x.standin ? ' (STAND-IN built from our own capture; it has no reviews. For "what users say publicly", use only quotes you can see in the site capture / copy.md or on a public page you fetch yourself, and record the URL.)' : ' (hunter lane; every evidence id has a source URL)') + '.',
    existsSync(join(BIZ, 'DEEP.md')) ? '- **Deep research brief: ' + join(BIZ, 'DEEP.md') + '** (printed below; evidence ids dN in ' + join(BIZ, 'deep', 'evidence.json') + ', new photos in ' + join(BIZ, 'deep', 'assets') + '). Where it and the storyboard disagree on a fact, DEEP.md wins; its traps never reach the screen.' : '',
    '- Storyboard: ' + (x.storyboard ? join(BIZ, 'storyboard.json') + ' (director lane; keep its concept, hook, look and evidence)' : 'none yet: you are also the director. Decide the idea from the evidence.'),
    '- **Clock.** Started ' + hhmmss(start) + '. Cap ' + minutes + ' minutes. Complete draft film in out/final.mp4 by **' + hhmmss(half) + '**. Deadline **' + hhmmss(deadline) + '**. The process is killed at ' + hhmmss(kill) + '. Check the clock with date -u.',
    SOLO ? '' : swarmClock(start, minutes, false),
    SOLO ? '' : '- **Swarm folders.** WORK/BRIEF.md (your brief to every agent), WORK/BOARD.md (your orders), WORK/shots/ID/ (one per shot agent), WORK/kit, WORK/world, WORK/audio. Agent kinds you can send: shot, kit, world, sound, critic, truth, idea. Reference sheets: ' + refsLine() + '.',
    '- Model routes available right now are in the status files below; re-read them from REPO/status/ if you reach a shot that needs them later.',
    '- ' + langRule(x.dossier),
    flag('note') ? '- **Director\'s note for this run:** ' + flag('note') : '',
    SOLO ? '' : '\n' + readText(join(STUDIO, 'SWARM.md')),
    '', readText(join(STUDIO, 'FILM_AGENT.md')),
    '', '# LANES RIGHT NOW (snapshots taken ' + hhmmss(start) + ')', st('audio.md'), st('blender.md'), st('ltx-serve.md'), st('wan-serve.md'), st('editor.md'),
    '', '# DOSSIER (' + x.dossierPath + ')', FENCE + 'json', dj.length > 60000 ? dj.slice(0, 60000) + '\n[cut: read the file for the rest]' : dj, FENCE,
    existsSync(join(BIZ, 'DEEP.md')) ? '\n# DEEP RESEARCH BRIEF (' + join(BIZ, 'DEEP.md') + ')\n' + readText(join(BIZ, 'DEEP.md'), 16000) : '',
    x.storyboard ? '\n# STORYBOARD\n' + FENCE + 'json\n' + (sj.length > 30000 ? sj.slice(0, 30000) + '\n[cut]' : sj) + '\n' + FENCE : '',
    '', '# SITE CAPTURE SUMMARY (WORK/capture/site.json, long lists removed)', FENCE + 'json', JSON.stringify(siteSlim, null, 1).slice(0, 14000), FENCE,
    '', '# THE SITE\'S OWN WORDS (WORK/capture/copy.md)', readText(join(WORK, 'capture', 'copy.md'), 14000),
    '', SOLO ? 'Begin now: write progress.json, look at the captures, decide, and make the film. Your final message is three lines: what the film is, what is weak, minutes used.'
      : 'Begin now: write progress.json, look at the captures and the reference sheets, write WORK/BRIEF.md and WORK/BOARD.md, and send round 1 (every Agent call with run_in_background false, all of a round in one message). Never end your turn while an agent runs or while time for another round is left. Your final message is four lines: what the film is, how many agents and rounds made it, what is weak, minutes used.',
  ].filter((l) => l !== '').join('\n');
}

// ---------- Status events (Factory view) ----------
let webUrl: string | undefined; let webKey: string | undefined;
function loadWeb() { try { webUrl = readFileSync(join(RUNS, 'env', 'web_url'), 'utf8').trim().replace(/\/$/, ''); } catch {} try { webKey = readFileSync(join(RUNS, 'env', 'web_key'), 'utf8').trim(); } catch {} }
const state = { started_at: iso(), phase: 'plan', note: 'starting the film agent', shots: [] as any[], tokens_in: 0, tokens_out: 0, cache_read: 0, cache_write: 0, turns: 0, tools: 0, agents: 0, last: '', round: 0, error: undefined as string | undefined, session: undefined as string | undefined };
let lastPosted = '';
async function emit(stage?: string) {
  const map: Record<string, string> = { plan: 'storyboard', sound: 'storyboard', shots: 'shots', edit: 'edit', review: 'edit', done: 'edit', failed: 'failed' };
  const done = state.shots.filter((s) => s.state === 'done').length;
  const status = {
    slug, stage: stage || map[state.phase] || 'shots', started_at: state.started_at, updated_at: iso(), error: state.error,
    timings_s: { studio: Math.round((Date.now() - Date.parse(state.started_at)) / 1000) }, costs_usd: {},
    shots_done: done, shots_total: state.shots.length || undefined,
    // additive fields (status/CONTRACT-CHANGES.md): studio mode detail for the Factory view
    mode: 'studio', substage: state.phase, note: state.note, shots: state.shots.slice(0, 16), round: state.round, swarm: !SOLO, agents: state.agents, tokens: { in: state.tokens_in, out: state.tokens_out, cache_read: state.cache_read }, turns: state.turns,
  };
  const body = JSON.stringify(status); const sig = JSON.stringify({ ...status, updated_at: 0, timings_s: 0, tokens: 0, turns: 0 });
  writeFileSync(join(WORK, 'status.json'), JSON.stringify(status, null, 1));
  // RUNS/biz/<slug>/status.json belongs to the pipeline lane; we only write it when there is none or the last writer was studio mode
  const bs = readJson(join(BIZ, 'status.json')); if (!bs || bs.mode === 'studio') writeFileSync(join(BIZ, 'status.json'), JSON.stringify(status, null, 1));
  if (sig === lastPosted && !stage) return; lastPosted = sig;
  loadWeb(); if (!webUrl) return;
  try { await fetch(webUrl + '/api/status', { method: 'POST', headers: { 'content-type': 'application/json', ...(webKey ? { 'x-gl-key': webKey } : {}) }, body, signal: AbortSignal.timeout(4000) }); } catch {}
}
function readProgress() {
  const p = readJson(join(WORK, 'progress.json')); if (!p) return;
  if (p.phase) state.phase = p.phase; if (p.note) state.note = String(p.note).slice(0, 200); if (Array.isArray(p.shots)) state.shots = p.shots; if (p.round) state.round = p.round;
}

// ---------- run the agent ----------
function leftovers(runId: string): number[] {
  const out: number[] = []; const needle = 'GL_STUDIO_RUN=' + runId;
  try { for (const d of readdirSync('/proc')) { if (!/^\d+$/.test(d) || Number(d) === process.pid) continue; let e = ''; try { e = readFileSync('/proc/' + d + '/environ', 'utf8'); } catch { continue; } if (e.split('\0').includes(needle)) out.push(Number(d)); } } catch {}
  return out;
}
// one studio run per slug at a time: a second film/revise on the same work directory would fight over out/ and the session
function takeLock() {
  const f = join(WORK, '.studio.lock'); const cur = readJson(f);
  if (cur?.pid && cur.pid !== process.pid) { let alive = false; try { process.kill(cur.pid, 0); alive = /studio\/cli\.ts/.test(readFileSync('/proc/' + cur.pid + '/cmdline', 'utf8').replaceAll('\0', ' ')); } catch {} if (alive && !has('force')) { console.error('studio run already going for ' + slug + ' (pid ' + cur.pid + ', ' + cur.cmd + ' since ' + cur.at + '). Wait for it, or pass --force.'); process.exit(3); } }
  writeFileSync(f, JSON.stringify({ pid: process.pid, cmd, at: iso() }));
  process.on('exit', () => { try { if (readJson(f)?.pid === process.pid) writeFileSync(f, JSON.stringify({ pid: 0, ended: iso() })); } catch {} });
}
async function runAgent(prompt: string, minutes: number, start: Date, resume?: string) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) { if (v === undefined) continue; if (/^(CLAUDE_CODE_|CLAUDECODE$|CLAUDE_PID$|CLAUDE_EFFORT$|CLAUDE_AGENT_SDK|CLAUDE_AUTOCOMPACT|ANTHROPIC_)/.test(k)) continue; env[k] = v; }
  const model = flag('model', MODEL_DEFAULT)!;
  // every process the agent starts inherits this marker: the cleanup after the run stops exactly those and nothing else
  const runId = slug + '.' + start.getTime() + '.' + process.pid; env.GL_STUDIO_RUN = runId;
  const args = ['setsid', '-w', 'hsec', 'exec', '--only', 'CLAUDE_GATEWAY_KEY', '--', 'claude-gateway', 'claude', '-p', '--model', model, '--effort', flag('effort', 'high')!,
    '--output-format', 'stream-json', '--verbose', '--permission-mode', 'dontAsk', '--tools', TOOLS, '--allowed-tools', TOOLS.replaceAll(',', ' '), '--strict-mcp-config',
    ...(SOLO ? [] : ['--agents', writeAgents()]), ...(resume ? ['--resume', resume] : []), '--add-dir', REPO, RUNS];
  const logFile = join(WORK, 'agent.' + start.toISOString().replace(/[:.]/g, '-') + '.jsonl');
  writeFileSync(join(WORK, 'prompt.md'), prompt);
  log(SOLO ? 'agent start (solo): model' : 'director start (swarm; shot, kit, world, sound, critic, truth and idea agents on the pool\'s subagent model): model', model, 'cap', minutes, 'min, deadline', hhmmss(new Date(start.getTime() + minutes * 60000)), '\n  log', logFile);
  const p = Bun.spawn(args, { cwd: WORK, env, stdin: new Blob([prompt]), stdout: 'pipe', stderr: 'pipe' });
  const killAt = start.getTime() + minutes * 60000 + graceMs(minutes); let killed = false; let exited = false; p.exited.then(() => { exited = true; });
  const tick = setInterval(async () => {
    readProgress(); await emit();
    if (Date.now() > killAt && !killed) { killed = true; log('time cap + grace reached: stopping the agent'); try { process.kill(-p.pid, 'SIGTERM'); } catch { p.kill(); } setTimeout(() => { try { process.kill(-p.pid, 'SIGKILL'); } catch {} }, 8000); }
  }, 3000);
  const seen = new Map<string, any>(); let result: any; let buf = ''; const agentOf = new Map<string, string>();
  // a run can give more than one result (the agent wakes again when a background command of its own ends): each result's usage covers only its own turns, so add them up
  const sumU = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, turns: 0 };
  const short = (s: unknown, n = 150) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);
  const handle = (line: string) => {
    if (!line.trim()) return; appendFileSync(logFile, line + '\n');
    let ev: any; try { ev = JSON.parse(line); } catch { return; }
    if (ev.type === 'system' && ev.subtype === 'init') { state.session = ev.session_id; writeFileSync(join(WORK, 'run.json'), JSON.stringify({ session_id: ev.session_id, started_at: start.toISOString(), minutes, model, log: logFile }, null, 1)); }
    if (ev.type === 'assistant' && ev.message) {
      const m = ev.message; if (m.usage && m.id) seen.set(m.id, m.usage);
      // a swarm agent's lines carry the Agent call they belong to: show which agent speaks
      const who = ev.parent_tool_use_id ? '[' + (agentOf.get(ev.parent_tool_use_id) || 'agent') + '] ' : '';
      for (const b of m.content || []) {
        if (b.type === 'text' && b.text?.trim()) { log(who + 'says:', short(b.text, 260)); if (!who && !existsSync(join(WORK, 'progress.json'))) state.note = short(b.text, 160); }
        if (b.type === 'tool_use') { state.tools++; const i = b.input || {}; const what = i.description || i.command || i.file_path || i.pattern || i.skill || i.url || '';
          if (b.name === 'Agent' || b.name === 'Task') { state.agents++; agentOf.set(b.id, String(i.subagent_type || 'agent') + ' ' + short(i.description, 28)); log('  AGENT ' + state.agents + ' (' + (i.subagent_type || 'agent') + ')', short(i.description, 120)); }
          else { if (!who) state.last = b.name + ': ' + short(what, 120); log('  ' + who + String(b.name).padEnd(5), short(what, 170)); }
          if (!who && !existsSync(join(WORK, 'progress.json'))) state.note = short(i.description || b.name, 160); }
      }
      let ti = 0, to = 0, cr = 0, cw = 0; for (const u of seen.values()) { ti += u.input_tokens || 0; to += u.output_tokens || 0; cr += u.cache_read_input_tokens || 0; cw += u.cache_creation_input_tokens || 0; }
      Object.assign(state, { tokens_in: ti, tokens_out: to, cache_read: cr, cache_write: cw, turns: seen.size });
    }
    if (ev.type === 'result' && !(ev.num_turns > 0) && !String(ev.result ?? '').trim()) { log('ignored an empty result event (a stale background notification on resume)'); return; }
    if (ev.type === 'result') { result = ev; const ru = ev.usage || {}; sumU.input_tokens += ru.input_tokens || 0; sumU.output_tokens += ru.output_tokens || 0; sumU.cache_read_input_tokens += ru.cache_read_input_tokens || 0; sumU.cache_creation_input_tokens += ru.cache_creation_input_tokens || 0; sumU.turns += ev.num_turns || 0; setTimeout(() => { if (exited) return; log('agent gave its result but a background command of its own keeps it alive: stopping the process group'); try { process.kill(-p.pid, 'SIGTERM'); } catch { p.kill(); } setTimeout(() => { try { process.kill(-p.pid, 'SIGKILL'); } catch {} }, 8000); }, 20000); }
  };
  const reader = (async () => { const dec = new TextDecoder(); for await (const chunk of p.stdout as any) { buf += dec.decode(chunk, { stream: true }); let i; while ((i = buf.indexOf('\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 1); } } handle(buf); })();
  const errText = new Response(p.stderr).text();
  const code = await p.exited; await reader; clearInterval(tick); readProgress();
  // the agent's own leftovers (a hung remotion still, a wait loop) can outlive it in another process group: stop the processes that carry this run's marker in their environment
  // (descendants of this agent only; a reviewer's shell or another run in the same directory is never touched)
  const left = leftovers(runId); for (const pid of left) { try { process.kill(pid, 'SIGTERM'); } catch {} } if (left.length) log('stopped ' + left.length + ' leftover process(es) of the agent: ' + left.join(' '));
  const e = (await errText).trim(); if (e) appendFileSync(logFile, JSON.stringify({ type: 'stderr', text: e.slice(-4000) }) + '\n');
  if (result?.usage) { const u: any = { ...sumU }; result.num_turns = sumU.turns || result.num_turns; const mx = (a: any, b: any) => Math.max(Number(a) || 0, Number(b) || 0); /* a second result (the agent woke for a background task) only covers its own turns: never let it shrink the totals */ Object.assign(state, { tokens_in: mx(u.input_tokens, state.tokens_in), tokens_out: mx(u.output_tokens, state.tokens_out), cache_read: mx(u.cache_read_input_tokens, state.cache_read), cache_write: mx(u.cache_creation_input_tokens, state.cache_write), turns: mx(result.num_turns, state.turns) }); }
  return { code, killed, result, model, logFile, stderr: e };
}

// ---------- finish: verify, preview, poster, bundle, ledger ----------
async function probe(f: string) {
  const r = await sh(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', f]); if (!r.ok) return undefined;
  const j = JSON.parse(r.out); const v = j.streams.find((s: any) => s.codec_type === 'video'); const a = j.streams.find((s: any) => s.codec_type === 'audio');
  const [n, d] = String(v?.r_frame_rate || '0/1').split('/').map(Number);
  return { w: v?.width, h: v?.height, fps: d ? n / d : 0, duration_s: Number(j.format.duration), audio: !!a, vcodec: v?.codec_name, pix: v?.pix_fmt, acodec: a?.codec_name };
}
async function watermark(src: string, dst: string): Promise<string> {
  // The editor lane owns the preview watermark; use its command when it exists so previews look the same in both modes.
  if (existsSync(join(REPO, 'editor', 'cli.ts'))) {
    const r = await sh(['bun', join(REPO, 'editor', 'cli.ts'), 'watermark', src, dst], { cwd: REPO, timeout: 240000 });
    if (r.ok && existsSync(dst) && statSync(dst).size > 10000) return 'editor/cli.ts watermark';
  }
  const fc = await sh(['fc-match', '-f', '%{file}', 'Inter:bold']); const font = fc.out.trim() || '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const dt = (text: string, size: number, y: string, alpha: number) => "drawtext=fontfile='" + font + "':text='" + text + "':fontsize=" + size + ':fontcolor=white@' + alpha + ':bordercolor=black@' + (alpha * 0.45).toFixed(2) + ':borderw=2:x=(w-text_w)/2:y=' + y;
  const vf = [dt('PREVIEW', 150, 'h*0.30', 0.30), dt('PREVIEW', 150, 'h*0.62', 0.30), dt('GREENLIGHT PREVIEW', 34, 'h-110', 0.75)].join(',');
  const r = await sh(['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-y', '-i', src, '-vf', vf, '-c:v', 'libx264', '-crf', '22', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', dst], { timeout: 240000 });
  if (!r.ok) throw new Error('watermark failed: ' + r.err.slice(-300));
  return 'studio stand-in (ffmpeg drawtext)';
}
async function finish(run?: Awaited<ReturnType<typeof runAgent>>, start?: Date, minutes?: number) {
  const problems: string[] = [];
  const final = join(OUT, 'final.mp4'); if (!existsSync(final) && existsSync(join(OUT, 'next.mp4'))) { copyFileSync(join(OUT, 'next.mp4'), final); problems.push('final.mp4 missing, used next.mp4'); }
  // a swarm run that was stopped before its director cut anything: the shots that exist, in order, with the mix or the music, so a film exists
  if (!existsSync(final) && !SOLO && existsSync(join(WORK, 'shots'))) {
    const dir = join(WORK, 'shots'); const pick = (id: string) => ['shot.mp4', 'draft.mp4'].map((f) => join(dir, id, f)).find((f) => existsSync(f) && statSync(f).size > 20000);
    const order: string[] = (readJson(join(WORK, 'audio', 'cuts.json'))?.scenes || []).map((s: any) => String(s.id)).filter((id: string) => pick(id));
    const ids = order.length >= 2 ? order : readdirSync(dir).filter((id) => pick(id)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const snd = [join(WORK, 'film', 'public', 'mix.wav'), join(WORK, 'audio', 'mix.wav'), join(WORK, 'audio', 'music.wav'), join(WORK, 'audio', 'music.mp3')].find((f) => existsSync(f));
    if (ids.length >= 2 && ids.length <= 12) {
      const ins = ids.flatMap((id) => ['-i', pick(id)!]); const n = ids.length;
      const fc = ids.map((_, i) => '[' + i + ':v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1[v' + i + ']').join(';') + ';' + ids.map((_, i) => '[v' + i + ']').join('') + 'concat=n=' + n + ':v=1:a=0[v]';
      const r = await sh(['nice', '-n', '10', '/usr/bin/ffmpeg', '-v', 'error', '-y', ...ins, ...(snd ? ['-i', snd] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']), '-filter_complex', fc, '-map', '[v]', '-map', n + ':a', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '48000', '-b:a', '192k', '-shortest', '-movflags', '+faststart', final], { timeout: 300000 });
      problems.push(r.ok ? 'the director cut no film: joined the shots that exist (' + ids.join(', ') + ')' + (snd ? '' : ' WITHOUT SOUND') : 'the director cut no film and joining the shots failed: ' + r.err.slice(-200));
    }
  }
  let info = existsSync(final) ? await probe(final) : undefined;
  if (!info) problems.push('no out/final.mp4');
  else {
    if (info.w !== 1080 || info.h !== 1920 || Math.abs(info.fps - 30) > 0.01 || info.pix !== 'yuv420p' || !info.audio) {
      problems.push('conformed: was ' + info.w + 'x' + info.h + ' ' + info.fps + ' fps ' + info.pix + (info.audio ? '' : ' NO AUDIO (silence added; the film needs sound)'));
      const tmp = join(OUT, 'final.conformed.mp4');
      const r = await sh(['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-y', '-i', final, ...(info.audio ? [] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']), '-vf', 'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,fps=30', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '48000', '-b:a', '192k', '-shortest', '-movflags', '+faststart', tmp], { timeout: 300000 });
      if (r.ok) { renameSync(final, join(OUT, 'final.as-rendered.mp4')); renameSync(tmp, final); info = await probe(final); } else problems.push('conform failed: ' + r.err.slice(-200));
    }
    if (info && (info.duration_s < 12 || info.duration_s > 21)) problems.push('duration ' + info.duration_s.toFixed(2) + ' s is outside 12..21');
  }
  let wm = ''; const ok = !!info;
  if (info) {
    const poster = join(OUT, 'poster.jpg');
    if (!existsSync(poster)) { await sh(['ffmpeg', '-v', 'error', '-y', '-ss', String(info.duration_s * 0.42), '-i', final, '-frames:v', '1', '-q:v', '2', poster]); problems.push('poster.jpg was missing: took the frame at 42 %'); }
    try { wm = await watermark(final, join(OUT, 'preview.mp4')); } catch (e: any) { problems.push(e.message); }
    // bundle: studio mode is the top tier; keep a fast-mode final if the editor lane already put one there
    if (!has('no-bundle')) {
    const prev = readJson(join(BIZ, 'studio.bundle.json'));
    if (existsSync(join(BIZ, 'final.mp4')) && !prev) for (const f of ['final.mp4', 'preview.mp4', 'poster.jpg']) if (existsSync(join(BIZ, f))) copyFileSync(join(BIZ, f), join(BIZ, f.replace('.', '.fast.')));
    for (const f of ['final.mp4', 'preview.mp4', 'poster.jpg']) if (existsSync(join(OUT, f))) copyFileSync(join(OUT, f), join(BIZ, f));
    if (existsSync(join(WORK, 'MAKING.md'))) copyFileSync(join(WORK, 'MAKING.md'), join(BIZ, 'MAKING.md')); else problems.push('MAKING.md missing');
    writeFileSync(join(BIZ, 'studio.bundle.json'), JSON.stringify({ at: iso(), mode: 'studio', final: info, watermark: wm, problems }, null, 1));
    } else problems.push('not copied into the bundle (--no-bundle): promote with: bun studio/cli.ts finish ' + slug);
    // review copies for the director
    const tag = (start || new Date()).toISOString().slice(11, 16).replace(':', '');
    copyFileSync(final, join(REVIEW, 'final-' + tag + '.mp4'));
    await sh(['bun', join(STUDIO, 'tools', 'look.ts'), final, join(REVIEW, 'final-' + tag), '--n', '16'], { timeout: 120000 });
  }
  const wall = start ? (Date.now() - start.getTime()) / 1000 : 0;
  // total_cost_usd of a resumed session is the session's running total: a revise run reports only what it added
  let runUsd: number | undefined = run?.result?.total_cost_usd; const sessionUsd = runUsd;
  try { if (runUsd != null && state.session) { const prev = readFileSync(join(RUNS, 'ledger.jsonl'), 'utf8').split('\n').filter(l => l.includes(state.session)).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(x => x && x.session_id === state.session).pop(); const before = prev ? (prev.session_list_price_usd ?? prev.list_price_usd) : undefined; if (typeof before === 'number' && runUsd >= before) runUsd = +(runUsd - before).toFixed(4); } } catch {}
  const led = { at: iso(), lane: 'studio', stage: 'film', mode: 'studio', slug, ok, minutes: +(wall / 60).toFixed(2), cap_minutes: minutes, killed_at_cap: run?.killed || false, model: run?.model,
    tokens_in: state.tokens_in, tokens_in_total: state.tokens_in + state.cache_read + state.cache_write, tokens_out: state.tokens_out, cache_read_tokens: state.cache_read, cache_write_tokens: state.cache_write, turns: state.turns, tool_calls: state.tools, swarm: !SOLO, agents: state.agents, model_usage: run?.result?.modelUsage ? Object.fromEntries(Object.entries(run.result.modelUsage).map(([k, v]: any) => [k, { out: v.outputTokens, in: (v.inputTokens || 0) + (v.cacheReadInputTokens || 0) + (v.cacheCreationInputTokens || 0), usd_list: v.costUSD }])) : undefined,
    list_price_usd: runUsd, session_list_price_usd: sessionUsd, billing: 'Claude gateway (list price shown for scale, not billed per token)', film_s: info?.duration_s, watermark: wm, problems, session_id: state.session };
  if (run) appendFileSync(join(RUNS, 'ledger.jsonl'), JSON.stringify(led) + '\n');
  writeFileSync(join(WORK, 'result.json'), JSON.stringify(led, null, 1));
  state.phase = ok ? 'done' : 'failed'; state.error = ok ? undefined : problems.join('; '); state.note = ok ? 'film finished: ' + info!.duration_s.toFixed(1) + ' s' : 'no film'; await emit(ok ? 'edit' : 'failed');
  log(ok ? 'FILM OK' : 'FILM FAILED', JSON.stringify({ final: ok ? join(BIZ, 'final.mp4') : null, info, minutes: led.minutes, tokens_out: led.tokens_out, problems }));
  if (run) console.log('GL_USAGE ' + JSON.stringify({ tokens_in: state.tokens_in + state.cache_read + state.cache_write, tokens_out: state.tokens_out, model: run.model, minutes: led.minutes }));
  return ok;
}

// ---------- commands ----------
if (cmd === 'capture') { const url = flag('url'); if (!url) { console.error('--url needed'); process.exit(2); } argv.push('--recapture'); await ensureCapture(url); if (!existsSync(join(BIZ, 'dossier.json'))) standInDossier(url, flag('kind', 'tech')!); console.log(join(WORK, 'capture')); }
else if (cmd === 'prompt') { const x = await inputs(); console.log(assemblePrompt(x, Number(flag('minutes', '70')), new Date())); }
else if (cmd === 'finish') { process.exit((await finish()) ? 0 : 1); }
else if (cmd === 'film' || cmd === 'revise') {
  const minutes = Number(flag('minutes', cmd === 'revise' ? '25' : '70'));   // SPEC 14:16 EET: 70-minute film pass, 25-minute revisions
  takeLock();
  const x = await inputs(); const start = new Date(); state.started_at = start.toISOString();
  let prompt: string; let resume: string | undefined;
  if (cmd === 'revise') {
    resume = readJson(join(WORK, 'run.json'))?.session_id;
    // the earlier session lives on the machine that made the film (~/.claude/projects). A revise round that lands on another machine (night line, off-box
    // workers) cannot resume it: then a new session gets the whole brief, told that the film exists and only the notes are to be worked.
    const sessionHere = (id: string) => { try { const base = join(process.env.CLAUDE_CONFIG_DIR || join(process.env.HOME || '', '.claude'), 'projects'); return readdirSync(base).some(d => existsSync(join(base, d, id + '.jsonl'))); } catch { return false; } };
    const lost = !resume || !sessionHere(resume);
    if (lost && !existsSync(join(OUT, 'final.mp4'))) { console.error('no earlier session and no film in ' + OUT); process.exit(2); }
    const deadline = new Date(start.getTime() + minutes * 60000);
    prompt = '# REVISION ROUND (director\'s notes)\nThe director watched out/final.mp4. Notes, in order of importance:\n' + (flag('note') || 'Look at the film again with fresh eyes and fix the three weakest things.')
      + (SOLO ? '' : '\n\n**This round is worked by a swarm, and you direct it** (Touko, 4 Dec 15:17 EET: "every video should be worked on by a massive swarm"). You have the Agent tool now, with these agent kinds: shot, kit, world, sound, critic, truth, idea. First read ' + join(STUDIO, 'SWARM.md') + ' whole: section 1 is what the two best films had and is the bar for this round, section 3 says how a revision round and a short run are worked, section 4 how you measure a cut. Then put the notes on WORK/BOARD.md as orders per shot and send the agents: every Agent call with run_in_background false, all agents of a round in one message, never end your turn while one runs. You do not rebuild shots yourself. Reference sheets: ' + refsLine() + '.\n' + swarmClock(start, minutes, true))
      + '\n\nIt is ' + hhmmss(start) + '. You have ' + minutes + ' minutes: deadline **' + hhmmss(deadline) + '**, killed at ' + hhmmss(new Date(deadline.getTime() + graceMs(minutes))) + '. The brief may have changed since your run (rendering is on the farm and the GPU, the mix is the audio lane\'s, blockout to LTX control has exact commands, the motion check is a tool): re-read sections 2b, 3, 5, 7 and 11 of ' + join(STUDIO, 'FILM_AGENT.md') + ' before you use them, and the status files in ' + join(REPO, 'status') + ' for any route you call.' + (existsSync(join(BIZ, 'DEEP.md')) ? ' Read ' + join(BIZ, 'DEEP.md') + ' again: the deep researcher may have added evidence since your run.' : '') + ' ' + langRule(x.dossier) + ' Keep every shot the notes do not name. Render to out/next.mp4 (bun ' + join(STUDIO, 'tools', 'render.ts') + ' WORK/film WORK/out/next.mp4), run the motion check (look.ts --motion audio/cuts.json) and open its strips, replace out/final.mp4 only when better, update poster.jpg, MAKING.md and progress.json. Stop every background command before your final message.';
    if (lost) { log('revise: session', resume || '(none)', 'is not on this machine: a new session with the whole brief'); resume = undefined;
      prompt = assemblePrompt(x, minutes, start) + '\n\n# THIS RUN IS A REVISION ROUND, NOT A NEW FILM (this overrides "Begin now" above)\nThe film was made in an earlier session whose conversation is not available here. What it left is all in WORK: film/ (the Remotion project), out/final.mp4 (the cut the director watched), MAKING.md and progress.json (what was done and why), audio/ and the shots. Do not start a new film and do not change the concept. First read MAKING.md and progress.json, look at frames of out/final.mp4 and at the project in film/, then make exactly the changes the notes below ask for.' + (SOLO ? ' You work this round alone: you have no Agent tool and send no agents. Where the brief gives a job to the swarm, you do it yourself, and only for what the notes name.' : '') + '\n\n' + prompt; }
  } else {
    if (has('fresh')) { for (const f of ['progress.json', 'MAKING.md']) { try { renameSync(join(WORK, f), join(WORK, f + '.prev')); } catch {} } for (const f of ['final.mp4', 'next.mp4', 'poster.jpg', 'preview.mp4']) { try { renameSync(join(OUT, f), join(OUT, 'prev-' + f)); } catch {} } }
    if (!SOLO && !existsSync(BORN)) writeFileSync(BORN, JSON.stringify({ at: iso(), minutes }) + '\n');
    prompt = assemblePrompt(x, minutes, start);
  }
  await emit('storyboard');
  const run = await runAgent(prompt, minutes, start, resume);
  log('agent exit', run.code, run.killed ? '(killed at cap)' : '', 'turns', state.turns, 'tokens out', state.tokens_out, run.stderr ? 'stderr: ' + run.stderr.slice(-300) : '');
  const ok = await finish(run, start, minutes);
  process.exit(ok ? 0 : 1);
} else { console.error('unknown command ' + cmd); process.exit(2); }
