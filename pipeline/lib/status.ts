// Status tracker: RUNS/biz/<slug>/status.json + POST web /api/status on every change (never throws).
import { join } from 'path';
import { RUNS, bizDir, nowIso, readJSON, writeJSON, readText, round } from './common.ts';

export type Stage = 'queued' | 'dossier' | 'storyboard' | 'shots' | 'edit' | 'published' | 'failed';
export type StepState = 'pending' | 'running' | 'done' | 'skipped' | 'standin' | 'failed';
export const STEPS = ['dossier', 'storyboard', 'music', 'shots', 'pick', 'edit', 'critique', 'publish'] as const;
export type Step = typeof STEPS[number];
/** coarse Status.stage (contract union) for each fine step */
export const STAGE_OF: Record<Step, Stage> = { dossier: 'dossier', storyboard: 'storyboard', music: 'storyboard', shots: 'shots', pick: 'shots', edit: 'edit', critique: 'edit', publish: 'edit' };

export interface StatusJson {
  slug: string; stage: Stage; started_at: string; updated_at: string; error?: string;
  timings_s: Record<string, number>; costs_usd: Record<string, number>;
  shots_done?: number; shots_total?: number; preview_url?: string;
  substage?: string; stages?: Record<string, { state: StepState; seconds?: number; cost_usd?: number; note?: string }>;
  standins?: string[]; mode?: string; minutes?: number; cost_total_usd?: number; url?: string; run_id?: string;
}

const web = () => {
  const url = (process.env.GL_WEB_URL || readText(join(RUNS, 'env', 'web_url'))).trim().replace(/\/$/, '');
  const key = (process.env.GL_WEB_KEY || readText(join(RUNS, 'env', 'web_key'))).trim();
  return { url, key };
};
export const webInfo = web;

let postFails = 0;
export async function postStatus(s: StatusJson) {
  const { url, key } = web();
  if (!url || process.env.GL_NO_POST) return false;
  try {
    const r = await fetch(url + '/api/status', { method: 'POST', headers: { 'content-type': 'application/json', 'x-gl-key': key }, body: JSON.stringify(s), signal: AbortSignal.timeout(4000) });
    if (!r.ok) postFails++;
    return r.ok;
  } catch { postFails++; return false; }
}
export const statusPostFailures = () => postFails;

export class Tracker {
  s: StatusJson; path: string; t0: number; listeners: ((s: StatusJson) => void)[] = [];
  constructor(public slug: string, opts: { mode: string; url?: string; run_id: string }) {
    this.path = join(bizDir(slug), 'status.json');
    const prev = readJSON<StatusJson | null>(this.path, null as any);
    this.t0 = Date.now();
    this.s = {
      slug, stage: 'queued', started_at: nowIso(), updated_at: nowIso(),
      timings_s: prev?.timings_s || {}, costs_usd: prev?.costs_usd || {}, stages: prev?.stages || {}, standins: [],
      mode: opts.mode, url: opts.url || prev?.url, run_id: opts.run_id, preview_url: prev?.preview_url,
    };
    for (const st of STEPS) if (!this.s.stages![st]) this.s.stages![st] = { state: 'pending' };
  }
  rename(slug: string) { this.slug = slug; this.s.slug = slug; this.path = join(bizDir(slug), 'status.json'); }
  flush() {
    this.s.updated_at = nowIso();
    this.s.minutes = round((Date.now() - this.t0) / 60000, 2);
    this.s.cost_total_usd = round(Object.values(this.s.costs_usd).reduce((a, b) => a + b, 0));
    try { writeJSON(this.path, this.s); } catch {}
    postStatus({ ...this.s });
    for (const l of this.listeners) l(this.s);
  }
  step(step: Step, state: StepState, extra: { seconds?: number; cost_usd?: number; note?: string } = {}) {
    // an artifact kept from an earlier run that was a stand-in stays marked as one
    if (state === 'skipped' && this.s.stages![step]?.state === 'standin') { state = 'standin'; extra = { note: 'kept from earlier run (stand-in)' }; }
    if (state === 'running') extra = { ...extra, note: undefined };
    this.s.stages![step] = { ...this.s.stages![step], state, ...extra };
    if (state === 'running') { this.s.stage = STAGE_OF[step]; this.s.substage = step; }
    if (extra.seconds !== undefined) this.s.timings_s[step] = round(extra.seconds, 1);
    if (extra.cost_usd !== undefined) this.s.costs_usd[step] = round(extra.cost_usd);
    if (state === 'standin' && !this.s.standins!.includes(step)) this.s.standins!.push(step);
    this.flush();
  }
  set(patch: Partial<StatusJson>) { Object.assign(this.s, patch); this.flush(); }
}
