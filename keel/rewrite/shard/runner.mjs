// rewrite/shard/runner.mjs: Vitest test runner (config "runner") that runs ONE SHARD of a test file.
// Shard spec {i, k, weights?} comes from vitest.provide('keelShard', spec) (warm workers: set it before each rerun) or from
// env KEEL_SHARD (one-shot processes). No spec -> exactly the stock runner. After collection (the main process already has
// the full task tree) every runnable test not owned by shard i is marked skip, suites left without runnable tests are
// skipped too (their beforeAll/afterAll do not run), and the owned test ids are recorded in file.meta.keelShard so the
// merger (shard.mjs merge) knows which shard's result is the real one. Assignment depends only on the collected test
// names (+ weights), so every shard of the same file content computes the same partition without talking to the others.
const { VitestTestRunner } = await import(/* @vite-ignore */ process.env.KEEL_VITEST_RUNNERS || (process.cwd() + '/node_modules/vitest/dist/runners.js'));
function assign(names, k, weights) {
  const n = names.length, out = new Array(n);
  if (!weights) { for (let j = 0; j < n; j++) out[j] = j % k; return out; }
  const known = names.map((x) => weights[x]).filter((x) => typeof x === 'number').sort((a, b) => a - b);
  const dflt = known.length ? known[known.length >> 1] : 1;
  const idx = names.map((x, j) => [typeof weights[x] === 'number' ? weights[x] : dflt, j]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const load = new Array(k).fill(0);
  for (const [w, j] of idx) { let m = 0; for (let s = 1; s < k; s++) if (load[s] < load[m]) m = s; out[j] = m; load[m] += Math.max(w, 0.01); }
  return out;
}
function applyShard(file, spec) {
  const tests = [];
  const walk = (s, names) => { for (const t of s.tasks || []) { const n = [...names, t.name]; if (t.type === 'suite') walk(t, n); else tests.push([t, n.join(' > ')]); } };
  walk(file, []);
  const run = tests.filter(([t]) => t.mode === 'run');
  const owner = assign(run.map(([, n]) => n), spec.k, spec.weights);
  const owned = [];
  run.forEach(([t], j) => { if (owner[j] === spec.i) owned.push(t.id); else { t.mode = 'skip'; (t.meta ||= {}).keelSkip = 1; } });
  const fix = (s) => {
    let any = false;
    for (const t of s.tasks || []) { if (t.type === 'suite') { if (fix(t)) any = true; } else if (t.mode === 'run') any = true; }
    if (!any && s.mode === 'run' && s !== file) { s.mode = 'skip'; (s.meta ||= {}).keelSkip = 1; }
    return any;
  };
  fix(file);
  (file.meta ||= {}).keelShard = { i: spec.i, k: spec.k, owned, runnable: run.length };
}
export default class KeelShardRunner extends VitestTestRunner {
  async onCollected(files) {
    let spec = null;
    try { spec = this.workerState?.providedContext?.keelShard || (process.env.KEEL_SHARD ? JSON.parse(process.env.KEEL_SHARD) : null); } catch {}
    if (spec && spec.k > 1) for (const f of files) applyShard(f, spec);
    return super.onCollected?.(files);
  }
}
