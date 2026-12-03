#!/usr/bin/env node
// Checks that keel-lint's import graph is a superset of what eslint-plugin-import's own resolver sees:
// for every module in the manifest and every import source in it, the plugin's resolution (if it lands
// inside the repo, outside node_modules) must be one of keel-lint's certified edges for that file.
// Usage: node resolver_parity.cjs <repo-root> <manifest.json>
const fs = require("fs"), path = require("path");
const [root, manifestPath] = process.argv.slice(2);
const store = path.join(root, "node_modules/.pnpm");
const dir = fs.readdirSync(store).find((d) => d.startsWith("eslint-module-utils@"));
const resolve = require(path.join(store, dir, "node_modules/eslint-module-utils/resolve.js"));
const settings = JSON.parse(fs.readFileSync(path.join(root, ".eslintrc.json"), "utf8")).settings;
const man = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
let checked = 0, inRepo = 0, missing = [], unresolved = 0, external = 0;
const real = fs.realpathSync(root);
for (const m of man.modules) {
  const src = fs.readFileSync(path.join(root, m.path), "utf8");
  const specs = new Set();
  for (const re of [/\bfrom\s*["'`]([^"'`\n]+)["'`]/g, /\bimport\s*["'`]([^"'`\n]+)["'`]/g, /\bimport\s*\(\s*(?:\/\*[^*]*\*\/\s*)*["'`]([^"'`\n]+)["'`]/g, /\brequire\s*\(\s*["'`]([^"'`\n]+)["'`]/g])
    for (const mm of src.matchAll(re)) specs.add(mm[1]);
  const edges = new Set(m.edges.map((e) => e[0]));
  for (const s of specs) {
    checked++;
    let r;
    try { r = resolve.relative(s, path.join(real, m.path), settings); } catch (e) { r = undefined; }
    if (!r) { unresolved++; continue; }
    let rp; try { rp = fs.realpathSync(r); } catch (e) { rp = r; }
    const rel = path.relative(real, rp);
    if (rel.startsWith("..") || rel.split(path.sep).includes("node_modules")) { external++; continue; }
    inRepo++;
    if (!edges.has(rel)) missing.push([m.path, s, rel]);
  }
}
console.log(JSON.stringify({ specifiers_checked: checked, plugin_resolves_in_repo: inRepo, external_or_node_modules: external, plugin_unresolved: unresolved, edges_missing_in_keel: missing.length, missing: missing.slice(0, 20) }, null, 1));
process.exit(missing.length ? 1 : 0);
