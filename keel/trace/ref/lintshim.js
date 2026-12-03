// memo/lintshim.js: drop-in for node_modules/.bin/eslint (ESLint 7) that serves per-file lint units.
// The real ESLint CLI (lib/cli.js) runs unchanged; only ESLint.prototype.lintFiles is wrapped:
//  KEEL_LINT_MODE=build  : lint normally, also dump per-file results + per-file console side output to KEEL_LINT_OUT
//  KEEL_LINT_PLAN=<json> : {"base": path, "relint": [abs paths]} -> lint only relint files, take the rest from base,
//                          re-emit every file's side output in base order. Same formatter, same exit logic as real eslint.
const fs = require('fs'), path = require('path');
const ws = process.cwd();
const eslintDir = path.dirname(require.resolve('eslint/package.json', { paths: [ws] }));
const { ESLint } = require(path.join(eslintDir, 'lib/api.js'));
const { Linter } = require(path.join(eslintDir, 'lib/linter/linter.js'));
const mode = process.env.KEEL_LINT_MODE, planFile = process.env.KEEL_LINT_PLAN;
let cur = null, side = {}, live = true;
const ow = { out: process.stdout.write.bind(process.stdout), err: process.stderr.write.bind(process.stderr) };
for (const [k, s] of [['out', process.stdout], ['err', process.stderr]]) {
  s.write = function (chunk, ...rest) {
    if (cur) (side[cur] = side[cur] || []).push([k, String(chunk)]);
    if (live || !cur) return ow[k](chunk, ...rest);
    return true;
  };
}
const ovf = Linter.prototype.verifyAndFix;
Linter.prototype.verifyAndFix = function (text, config, options) {
  const prev = cur; cur = (options && options.filename) || (typeof options === 'string' ? options : null);
  try { return ovf.call(this, text, config, options); } finally { cur = prev; }
};
const olf = ESLint.prototype.lintFiles;
ESLint.prototype.lintFiles = async function (patterns) {
  if (mode === 'build') {
    const results = await olf.call(this, patterns);
    const out = { order: results.map(r => r.filePath), results: {}, side };
    for (const r of results) out.results[r.filePath] = r;
    fs.writeFileSync(process.env.KEEL_LINT_OUT, JSON.stringify(out));
    return results;
  }
  if (!planFile) return olf.call(this, patterns);
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  const base = JSON.parse(fs.readFileSync(plan.base, 'utf8'));
  const fresh = {};
  if (plan.relint.length) {
    live = false;
    const rs = await olf.call(this, plan.relint);
    live = true;
    for (const r of rs) fresh[r.filePath] = r;
  }
  const results = [];
  for (const f of base.order) {
    const r = fresh[f] || base.results[f];
    const sd = fresh[f] ? side[f] : base.side[f];
    if (sd) for (const [k, t] of sd) ow[k](t);
    results.push(r);
  }
  if (process.env.KEEL_LINT_STATS) fs.writeFileSync(process.env.KEEL_LINT_STATS, JSON.stringify({ relinted: Object.keys(fresh).length, total: results.length }));
  return results;
};
(async () => {
  const cli = require(path.join(eslintDir, 'lib/cli.js'));
  process.exitCode = await cli.execute(process.argv, null);
})().catch(e => { ow.err('\nOops! Something went wrong! :(\n\n' + (e && e.stack) + '\n'); process.exitCode = 2; });
