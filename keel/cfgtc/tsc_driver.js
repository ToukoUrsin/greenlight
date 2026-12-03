#!/usr/bin/env node
// cfgtc copy of warm/tsc_driver.js (per-config-hash driver). Changes vs warm: TSC_EXTRA_ARGS (JSON argv of extra tsc CLI flags,
// e.g. from a changed "test:typecheck" script) is applied on top of tsconfig.json like tsc does; /health reports cfg_errors.
// Warm incremental typecheck driver for keel/warm.
// Holds a TypeScript SemanticDiagnosticsBuilderProgram (what tsc --watch keeps) for the repo's tsconfig in memory.
// A call = write delta files to disk, rebuild the program reusing every unchanged SourceFile, re-check only the
// affected files, print diagnostics exactly like a cold "tsc" (non-pretty, piped stdout).
// Protocol: HTTP on 127.0.0.1:$PORT (default 7701)
//   POST /check {"delta":{"rel/path.ts":"<utf8 content>"|null}, "restore":true}
//     -> {"exit":n,"stdout":"…","stderr":"","ms":…, "detail":{"apply_ms","check_ms","rechecked_files","program_files"}}
//   GET /health -> {"ready":true,...}
const path = require('path'), fs = require('fs'), http = require('http');
const REPO = process.env.REPO || '/home/user/excalidraw';
const ts = require(path.join(REPO, 'node_modules/typescript'));
process.chdir(REPO);
const now = () => Number(process.hrtime.bigint()) / 1e6;

const cfgPath = path.join(REPO, 'tsconfig.json');
let parsed;
let EXTRA = {};
if (process.env.TSC_EXTRA_ARGS) {
  const cl = ts.parseCommandLine(JSON.parse(process.env.TSC_EXTRA_ARGS));
  if (cl.errors.length || cl.fileNames.length) { process.stderr.write('bad TSC_EXTRA_ARGS\n'); process.exit(3); }
  EXTRA = cl.options;
}
function parseConfig() {
  const host = { ...ts.sys, onUnRecoverableConfigFileDiagnostic: d => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n')); } };
  parsed = ts.getParsedCommandLineOfConfigFile(cfgPath, EXTRA, host);
}
parseConfig();
const options = parsed.options;
const host = ts.createIncrementalCompilerHost(options, ts.sys);
const sfCache = new Map();
const origGet = host.getSourceFile.bind(host);
host.getSourceFile = (fileName, lang, onError, shouldCreate) => {
  const k = path.resolve(REPO, fileName);
  if (!shouldCreate) { const c = sfCache.get(k); if (c) return c; }
  const sf = origGet(fileName, lang, onError, shouldCreate);
  if (sf) sfCache.set(k, sf);
  return sf;
};
// cache existence checks too, invalidated per delta path
const feCache = new Map();
const origFE = host.fileExists.bind(host);
host.fileExists = f => { const k = path.resolve(REPO, f); let v = feCache.get(k); if (v === undefined) { v = origFE(f); feCache.set(k, v); } return v; };

let builder;
let rechecked = 0;
function build() {
  builder = ts.createSemanticDiagnosticsBuilderProgram(parsed.fileNames, options, host, builder, ts.getConfigFileParsingDiagnostics(parsed), parsed.projectReferences);
  return builder;
}
// Same order/logic as TypeScript's emitFilesAndReportErrors (non-watch tsc, noEmit)
const phase = {};
function diagnose(program) {
  let t = now();
  const lap = k => { const n = now(); phase[k] = +(n - t).toFixed(1); t = n; };
  const all = program.getConfigFileParsingDiagnostics().slice();
  const n0 = all.length;
  all.push(...program.getSyntacticDiagnostics());
  lap('syntactic_ms');
  if (all.length === n0) {
    all.push(...program.getOptionsDiagnostics());
    all.push(...program.getGlobalDiagnostics());
    lap('global_ms');
    if (all.length === n0) {
      // drive affected-file iteration ourselves to count rechecked files
      rechecked = 0;
      for (;;) {
        const r = program.getSemanticDiagnosticsOfNextAffectedFile();
        if (!r) break;
        rechecked += r.affected && r.affected.kind === undefined ? 1e6 : 1; // Program object => whole program
      }
      lap('semantic_ms');
      all.push(...program.getSemanticDiagnostics());
      lap('semantic_all_ms');
    }
  }
  // tsc would call program.emit() here. With noEmit and no declaration emit it produces no diagnostics, but on a fresh
  // checker it forces a full re-check of every file (getEmitResolver), which costs ~7.5 s here and is pure waste.
  // Cold tsc 5.9 with noEmit exits 2 when diagnostics exist (emitSkipped=false); verify.sh checks this against cold runs.
  if (!options.noEmit || options.declaration) { const emit = program.emit(); all.push(...emit.diagnostics); lap('emit_ms'); }
  const emit = { emitSkipped: false };
  const diags = ts.sortAndDeduplicateDiagnostics(all);
  const fhost = { getCurrentDirectory: () => REPO, getNewLine: () => ts.sys.newLine, getCanonicalFileName: f => f };
  const out = diags.map(d => ts.formatDiagnostic(d, fhost)).join('');
  let exit = 0;
  if (diags.length > 0) exit = emit.emitSkipped ? 1 : 2;
  return { exit, stdout: out, ndiag: diags.length };
}

const baseContent = new Map(); // rel -> original content (null = did not exist)
function applyDelta(delta) {
  const changed = [];
  for (const [rel, content] of Object.entries(delta || {})) {
    const abs = path.resolve(REPO, rel);
    if (!baseContent.has(rel)) baseContent.set(rel, fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null);
    if (content === null) { try { fs.unlinkSync(abs); } catch {} }
    else { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, content); }
    sfCache.delete(abs); feCache.delete(abs);
    changed.push(rel);
  }
  // added / deleted files change the root set
  if (changed.some(r => (delta[r] === null) || baseContent.get(r) === null)) { feCache.clear(); parseConfig(); }
  return changed;
}
function restore() {
  const d = {};
  for (const [rel, c] of baseContent) d[rel] = c;
  baseContent.clear();
  for (const [rel, c] of Object.entries(d)) {
    const abs = path.resolve(REPO, rel);
    if (c === null) { try { fs.unlinkSync(abs); } catch {} } else fs.writeFileSync(abs, c);
    sfCache.delete(abs); feCache.delete(abs);
  }
  if (Object.values(d).some(c => c === null)) { feCache.clear(); parseConfig(); }
  return Object.keys(d).length;
}
function check(delta) {
  const t0 = now();
  applyDelta(delta);
  const t1 = now();
  const p = build();
  phase.build_ms = +(now() - t1).toFixed(1);
  const r = diagnose(p);
  const t2 = now();
  return { exit: r.exit, stdout: r.stdout, stderr: '', ms: Math.round(t2 - t0),
    detail: { apply_ms: +(t1 - t0).toFixed(1), check_ms: +(t2 - t1).toFixed(1), ...phase, rechecked_files: rechecked, program_files: p.getProgram().getSourceFiles().length, ndiag: r.ndiag } };
}

// The first builder state uses each file's *version* as its "shape signature". The first edit of any file then looks
// like an API change and invalidates every importer (for a central file: ~all of App.tsx's graph, ~7.5 s on a fresh
// checker). tsc --watch has the same first-edit cliff. We pay it once at warmup instead: compute the real .d.ts
// signature of every file now, so a body-only edit re-checks just that file and an API edit re-checks its importers.
// d.ts text (hence the signature) depends on what the checker has already resolved, and a call computes the edited
// file's signature on a brand-new checker. So seed each file's signature on a fresh checker too (a new Program
// reusing every SourceFile is ~ms); otherwise a body-only edit can look like an API change.
function seedSignaturesFresh() {
  const st = builder.state, prog = builder.getProgram();
  let n = 0, changedVsShared = 0;
  for (const sf of prog.getSourceFiles()) {
    const info = st.fileInfos.get(sf.resolvedPath);
    if (sf.isDeclarationFile || !info) continue;
    const p2 = ts.createProgram({ rootNames: parsed.fileNames, options, host, oldProgram: prog, configFileParsingDiagnostics: ts.getConfigFileParsingDiagnostics(parsed) });
    const sf2 = p2.getSourceFileByPath(sf.resolvedPath);
    let sig;
    ts.BuilderState.computeDtsSignature(p2, sf2, undefined, host, s => { sig = s; });
    if (sig !== undefined) { if (info.signature !== sig) changedVsShared++; info.signature = sig; n++; }
  }
  st.oldSignatures && st.oldSignatures.clear();
  st.hasCalledUpdateShapeSignature && st.hasCalledUpdateShapeSignature.clear();
  st.useFileVersionAsSignature = false;
  return { n, changedVsShared };
}
function seedSignatures(onlyVersionSigs) {
  const st = builder.state, prog = builder.getProgram();
  let n = 0;
  if (onlyVersionSigs) { // after a call: files whose importee changed API got version-as-signature; recompute those
    st.hasCalledUpdateShapeSignature && st.hasCalledUpdateShapeSignature.clear();
    for (const sf of prog.getSourceFiles()) {
      const info = st.fileInfos.get(sf.resolvedPath);
      if (sf.isDeclarationFile || !info || info.signature !== sf.version) continue;
      ts.BuilderState.updateShapeSignature(st, prog, sf, undefined, host, false); n++;
    }
    st.oldSignatures && st.oldSignatures.clear();
    st.hasCalledUpdateShapeSignature && st.hasCalledUpdateShapeSignature.clear();
    return n;
  }
  process.stderr.write('seed: hasCalled=' + (st.hasCalledUpdateShapeSignature ? st.hasCalledUpdateShapeSignature.size : 'none') + '\n');
  st.hasCalledUpdateShapeSignature && st.hasCalledUpdateShapeSignature.clear();
  for (const sf of prog.getSourceFiles()) {
    if (sf.isDeclarationFile || !st.fileInfos.has(sf.resolvedPath)) continue;
    ts.BuilderState.updateShapeSignature(st, prog, sf, undefined, host, false); n++;
  }
  st.oldSignatures && st.oldSignatures.clear();
  st.hasCalledUpdateShapeSignature && st.hasCalledUpdateShapeSignature.clear();
  st.useFileVersionAsSignature = false;
  return n;
}
const t0 = now();
const base = check({});
const tSeed = now();
const seeded = process.env.WARM_DTS_SIGS === '0' ? 0 : seedSignatures();
process.stderr.write('seeded ' + seeded + ' signatures in ' + Math.round(now() - tSeed) + ' ms\n');
if (process.env.WARM_SEED_FRESH !== '0') {
  const tf = now(); const r = seedSignaturesFresh();
  process.stderr.write('fresh-checker seed: ' + JSON.stringify(r) + ' in ' + Math.round(now() - tf) + ' ms\n');
}
const startup = { warmup_ms: Math.round(now() - t0), exit: base.exit, ndiag: base.detail.ndiag, files: base.detail.program_files, cfg_errors: (parsed.errors || []).length, id: process.env.CFGTC_ID || null };
process.stderr.write('tsc_driver ready ' + JSON.stringify(startup) + '\n');

// celld mode: warm, print KEEL_READY (celld snapshots the VM here), then per clone one stdin line:
//   {"paths":["rel",...]}  files already written into the clone by celld  |  {"delta":{rel:content|null}}
// -> one JSON result line, then "KEEL_DONE <exit>". The clone is thrown away afterwards, so no restore.
if (process.argv[2] === '--stdio') {
  process.stdout.write('KEEL_READY\n');
  let buf = '';
  process.stdin.on('data', c => {
    buf += c; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let r;
      try {
        const q = JSON.parse(line);
        const t0 = now();
        let delta = q.delta || {};
        if (q.paths) { // already on disk: invalidate caches; reparse config when the root set may change
          delta = {};
          let rootChange = false;
          for (const rel of q.paths) {
            const abs = path.resolve(REPO, rel);
            sfCache.delete(abs); feCache.delete(abs);
            if (!fs.existsSync(abs) || !parsed.fileNames.includes(abs)) rootChange = true;
          }
          if (rootChange) { feCache.clear(); parseConfig(); }
        }
        r = check(delta);
        r.detail.inguest_ms = Math.round(now() - t0);
      } catch (e) { r = { exit: 3, stdout: '', stderr: String(e && e.stack || e), ms: 0, detail: {} }; }
      process.stdout.write(JSON.stringify(r) + '\nKEEL_DONE ' + r.exit + '\n');
    }
  });
  return;
}
if (process.argv[2] === '--oneshot') { // node tsc_driver.js --oneshot delta.json : print result json
  const delta = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  const r = check(delta); restore(); process.stdout.write(JSON.stringify(r) + '\n'); process.exit(0);
}
const PORT = +(process.env.PORT || 7701);
let busy = Promise.resolve();
http.createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    busy = busy.then(() => {
      try {
        if (req.method === 'GET') { res.end(JSON.stringify({ ready: true, ...startup, rss_mb: Math.round(process.memoryUsage().rss / 1048576) })); return; }
        const q = body ? JSON.parse(body) : {};
        if (req.url === '/restore') { const t = now(); const n = restore(); const r = check({}); const rs = seedSignatures(true); res.end(JSON.stringify({ restored: n, reseeded: rs, ms: Math.round(now() - t), exit: r.exit })); return; }
        const r = check(q.delta || {});
        r.detail.rss_mb = Math.round(process.memoryUsage().rss / 1048576);
        // cfgtc: reply first, then restore (the busy chain keeps the next call waiting until the restore is done)
        res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(r));
        if (q.restore) { restore(); check({}); seedSignatures(true); }
      } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: String(e && e.stack || e) })); }
    });
  });
}).listen(PORT, '127.0.0.1', () => process.stderr.write('tsc_driver listening ' + PORT + '\n'));
