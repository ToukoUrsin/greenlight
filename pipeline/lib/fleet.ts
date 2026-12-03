// Fleet: run a command with input files on a worker, get output files back.
// Backends: 'local' (N parallel processes on this box). A remote backend only has to implement Fleet.
// Commands reference files through placeholders: {in:NAME} and {out:NAME}; the backend maps them to its own
// paths (local: a work dir with symlinked inputs), runs, then delivers each output to its destination.
import { join, dirname, basename } from 'path';
import { symlinkSync, renameSync, copyFileSync, rmSync, existsSync } from 'fs';
import { RUNS, mkdirp } from './common.ts';
import { run, type ProcResult } from './proc.ts';

export interface FleetJob {
  id: string;                          // unique, used for the work dir and logs
  cmd: string[];                       // argv; may contain {in:NAME} {out:NAME} {work}
  inputs?: Record<string, string>;     // NAME -> absolute path on this box
  outputs?: Record<string, string>;    // NAME -> absolute destination path on this box
  env?: Record<string, string>;
  timeoutMs?: number;
  cwd?: 'repo' | 'work';               // run in the repo (default; lane CLIs) or in the job work dir
  log?: string;
}
export interface FleetResult extends ProcResult { id: string; worker: string; outputs: Record<string, string>; missing: string[]; queued_s: number }
export interface Fleet { name: string; slots: number; run(job: FleetJob): Promise<FleetResult>; stats(): { running: number; queued: number; done: number; failed: number } }

export class Semaphore {
  private q: (() => void)[] = []; active = 0;
  constructor(public n: number) {}
  async acquire() { if (this.active < this.n) { this.active++; return; } await new Promise<void>(r => this.q.push(r)); this.active++; }
  release() { this.active--; const next = this.q.shift(); if (next) next(); }
  get waiting() { return this.q.length; }
  async with<T>(fn: () => Promise<T>): Promise<T> { await this.acquire(); try { return await fn(); } finally { this.release(); } }
}
/** Box rule (DIRECTOR NOTES 12:42 EET): at most 2 CPU renders at a time per lane on the box. Every editor / studio / ffmpeg render the pipeline starts goes through this. */
export const boxRenders = new Semaphore(Number(process.env.GL_RENDER_SLOTS || 2));

export class LocalFleet implements Fleet {
  name = 'local'; private sem: Semaphore; private done = 0; private failed = 0;
  constructor(public slots = Number(process.env.GL_FLEET_SLOTS || 12), private nice = true) { this.sem = new Semaphore(slots); }
  stats() { return { running: this.sem.active, queued: this.sem.waiting, done: this.done, failed: this.failed }; }
  async run(job: FleetJob): Promise<FleetResult> {
    const tq = performance.now();
    await this.sem.acquire();
    const queued_s = (performance.now() - tq) / 1000;
    const work = mkdirp(join(RUNS, 'fleet', 'local', job.id.replace(/[^a-zA-Z0-9._-]/g, '_')));
    try {
      mkdirp(join(work, 'in')); mkdirp(join(work, 'out'));
      const inMap: Record<string, string> = {}, outMap: Record<string, string> = {};
      for (const [k, src] of Object.entries(job.inputs || {})) {
        const p = join(work, 'in', k + '__' + basename(src));
        try { rmSync(p, { force: true }); symlinkSync(src, p); } catch { copyFileSync(src, p); }
        inMap[k] = p;
      }
      for (const [k, dst] of Object.entries(job.outputs || {})) { outMap[k] = join(work, 'out', k + '__' + basename(dst)); rmSync(outMap[k], { force: true }); }
      const cmd = job.cmd.map(a => a.replace(/\{in:([\w-]+)\}/g, (_, k) => inMap[k] ?? '').replace(/\{out:([\w-]+)\}/g, (_, k) => outMap[k] ?? '').replace(/\{work\}/g, work));
      const r = await run(cmd, { cwd: job.cwd === 'work' ? work : undefined, timeoutMs: job.timeoutMs, log: job.log, env: job.env, nice: this.nice });
      const outputs: Record<string, string> = {}, missing: string[] = [];
      for (const [k, dst] of Object.entries(job.outputs || {})) {
        if (existsSync(outMap[k])) { mkdirp(dirname(dst)); try { renameSync(outMap[k], dst); } catch { copyFileSync(outMap[k], dst); } outputs[k] = dst; }
        else missing.push(k);
      }
      const ok = r.code === 0 && missing.length === 0;
      ok ? this.done++ : this.failed++;
      return { ...r, id: job.id, worker: 'local:' + process.pid, outputs, missing, queued_s };
    } finally { this.sem.release(); }
  }
}

let _fleet: Fleet | undefined;
export function getFleet(): Fleet {
  if (_fleet) return _fleet;
  const kind = process.env.GL_FLEET || 'local';
  if (kind !== 'local') throw new Error(`fleet backend '${kind}' not available (only 'local' today)`);
  return (_fleet = new LocalFleet());
}
export function setFleetSlots(n: number) { _fleet = new LocalFleet(n); }
