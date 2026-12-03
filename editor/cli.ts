#!/usr/bin/env bun
// Greenlight editor lane. Usage: bun editor/cli.ts <render|plan|prepare|chunk|join|frames|watermark|bundle|music> ...
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { prepare, makePlan, render, renderChunk, joinParts, watermark, ensureBundle, stills, loudness, checkFilm, bizDir, PROD, RUNS } from './lib/core.ts';
import { ensureMusicCache } from './lib/synth.ts';

const [cmd, ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter((a) => a.startsWith('--') && !a.includes('=')));
const kv = Object.fromEntries(rest.filter((a) => a.startsWith('--') && a.includes('=')).map((a) => a.slice(2).split('=')));
const args = rest.filter((a) => !a.startsWith('--'));
const draft = flags.has('--draft');
const num = (k: string) => (kv[k] ? +kv[k] : undefined);
const out = (o: unknown) => console.log(JSON.stringify(o, null, 2));

try {
  if (cmd === 'render') { if (!args[0]) throw new Error('usage: render SLUG [--draft] [--score] [--chunks=N] [--concurrency=N]'); const r = await render(args[0], { draft, chunks: num('chunks'), concurrency: num('concurrency'), score: flags.has('--score') }); out(r); if (!r.ok) process.exit(3); }   // exit 3: rendered, but near-black or empty frames (render.json check)
  else if (cmd === 'plan' || cmd === 'prepare') {
    // plan: props.json, cuts.json and plan.json are written; stdout is the plan (independent chunk commands + the join command)
    const p = await prepare(args[0]); const plan = makePlan(args[0], p.props, { draft, chunks: num('chunks') });
    writeFileSync(join(p.film, 'plan.json'), JSON.stringify(plan, null, 1)); mkdirSync(join(p.film, 'parts'), { recursive: true });
    if (cmd === 'plan') await ensureBundle();
    out(cmd === 'plan' ? plan : { film: p.film, frames: p.props.durationInFrames, cuts: join(p.film, 'cuts.json'), grid: p.grid.source, notes: p.notes });
  }
  else if (cmd === 'chunk') { if (!existsSync(join(bizDir(args[0]), 'film/plan.json'))) throw new Error('run plan first'); out(await renderChunk(args[0], +args[1], { draft, concurrency: num('concurrency') })); }
  else if (cmd === 'join') { const p = await prepare(args[0], { write: false }); const j = await joinParts(args[0], p, { draft }); out({ ok: j.check.ok, ...j }); if (!j.check.ok) process.exit(3); }
  else if (cmd === 'check') { if (!args[0]) throw new Error('usage: check SLUG|FILE'); const f = existsSync(args[0]) ? args[0] : join(bizDir(args[0]), 'final.mp4'); const c = await checkFilm(f); out({ file: f, ...c }); if (!c.ok) process.exit(3); }
  else if (cmd === 'watermark') { if (args.length < 2) throw new Error('usage: watermark IN OUT'); out({ out: args[1], ...(await watermark(args[0], args[1])) }); }
  else if (cmd === 'frames') { if (!args[0]) throw new Error('usage: frames SLUG [f1,f2,...] [--out=FILE] [--scale=0.4]'); out(await stills(args[0], (args[1] ?? '').split(',').filter(Boolean).map(Number), kv.out ?? join(RUNS, 'review/editor', args[0] + '-frames.jpg'), num('scale') ?? 0.4)); }
  else if (cmd === 'loudness') out({ file: args[0], ...(await loudness(args[0])) })
  else if (cmd === 'bundle') out({ bundle: await ensureBundle() })
  else if (cmd === 'music') out(ensureMusicCache(join(PROD, 'music')).map((m: any) => ({ mood: m.mood, bpm: m.bpm, file: m.file, drop_s: m.drop_s })))
  else { console.error('usage: bun editor/cli.ts render SLUG [--draft] | plan SLUG | chunk SLUG I | join SLUG | check SLUG|FILE | frames SLUG [f1,f2] | watermark IN OUT | bundle | music'); process.exit(2); }
} catch (e: any) { console.error('editor: ' + (e?.message ?? e)); process.exit(1); }
