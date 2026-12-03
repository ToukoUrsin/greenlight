#!/usr/bin/env node
// Mutant generator for the differential oracle.
// Usage: node mutate.mjs <repo-root> <out-dir> <count> [seed]
// Writes <out-dir>/<id>.json = {id, kind, files: {relPath: newContent | null}} (null = delete).
// The mistake kinds are chosen from the rules this repo's ESLint config enables (see RULES.md).
import fs from "node:fs";
import path from "node:path";

const [root, outDir, countS, seedS] = process.argv.slice(2);
const count = parseInt(countS || "500", 10);
let seed = parseInt(seedS || "1", 10) >>> 0;
const rnd = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

const SKIP = new Set(["node_modules", ".git", "dist", "build", "coverage", "dev-dist"]);
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|tsx|js)$/.test(e.name) && !e.name.endsWith(".d.ts")) files.push(path.relative(root, p));
  }
})(root);
files.sort();
const src = (f) => fs.readFileSync(path.join(root, f), "utf8");
const srcFiles = files.filter((f) => /^(packages|excalidraw-app)\//.test(f) && !/locales|\/fonts\//.test(f));
const tsxFiles = srcFiles.filter((f) => f.endsWith(".tsx"));

// relative import edges (textual) for cycle mutants
const edges = [];
for (const f of srcFiles) {
  const s = src(f);
  for (const m of s.matchAll(/^import (type )?[^;]*? from "(\.[^"]+)";/gms)) {
    const base = path.normalize(path.join(path.dirname(f), m[2]));
    for (const ext of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
      if (files.includes(base + ext)) { edges.push({ from: f, to: base + ext, type: !!m[1] }); break; }
    }
  }
}
const relSpec = (from, to) => { let r = path.relative(path.dirname(from), to).replace(/\.(tsx?|js)$/, ""); if (!r.startsWith(".")) r = "./" + r; return r; };
const lastImportEnd = (s) => { let idx = 0; for (const m of s.matchAll(/^import [^;]*?;\n/gms)) idx = m.index + m[0].length; return idx; };
const replaceNth = (s, re, to) => { const ms = [...s.matchAll(re)]; if (!ms.length) return null; const m = pick(ms); const rep = typeof to === "function" ? to(m) : to; if (rep == null) return null; return s.slice(0, m.index) + rep + s.slice(m.index + m[0].length); };

const K = {
  // @typescript-eslint/no-unused-vars
  unusedVar: (f, s) => { const i = lastImportEnd(s); return s.slice(0, i) + "\nconst unusedThing = 42;\n" + s.slice(i); },
  unusedLocal: (f, s) => replaceNth(s, /^(\s+)(const|let) (\w+) = /gm, (m) => m[1] + "const tmpValue = 1;\n" + m[0]),
  // unused import (+ import/order, consistent-type-imports)
  unusedImport: (f, s) => { const e = pick(edges.filter((e) => e.from !== f)); if (!e) return null; const i = lastImportEnd(s); return s.slice(0, i) + 'import { nothingHere } from "' + relSpec(f, e.to) + '";\n' + s.slice(i); },
  // eqeqeq
  looseEq: (f, s) => replaceNth(s, / (===|!==) /g, (m) => (m[1] === "===" ? " == " : " != ")),
  // react-hooks/exhaustive-deps
  hookDeps: (f, s) => replaceNth(s, /\}, \[([\w.]+(?:, [\w.]+)*)\]\)/g, (m) => { const d = m[1].split(", "); d.splice(Math.floor(rnd() * d.length), 1); return "}, [" + d.join(", ") + "])"; }),
  hookDepsExtra: (f, s) => replaceNth(s, /\}, \[([\w.]*)\]\)/g, (m) => "}, [" + (m[1] ? m[1] + ", " : "") + "window.innerWidth])"),
  // react-hooks/rules-of-hooks
  hookInCondition: (f, s) => replaceNth(s, /^(\s+)(const \[\w+, \w+\] = useState[^;]*;)$/gm, (m) => m[1] + "if (Math.random() > 2) {\n" + m[1] + "  useState(0);\n" + m[1] + "}\n" + m[0]),
  // import/order, import/first
  importSwap: (f, s) => { const ms = [...s.matchAll(/^import [^;\n]*;\n(?=import [^;\n]*;\n)/gm)]; if (!ms.length) return null; const m = pick(ms); const rest = s.slice(m.index + m[0].length); const nl = rest.indexOf("\n") + 1; return s.slice(0, m.index) + rest.slice(0, nl) + m[0] + rest.slice(nl); },
  importBlankLines: (f, s) => replaceNth(s, /^import [^;\n]*;\n\n(?=import )/gm, (m) => m[0].slice(0, -1)),
  importLate: (f, s) => s + '\nimport React from "react";\n',
  // no-unreachable (+ no-console)
  unreachable: (f, s) => replaceNth(s, /^(\s+)return [^;\n]*;\n/gm, (m) => m[0] + m[1] + 'console.log("after return");\n'),
  // no-console
  consoleLog: (f, s) => replaceNth(s, /^(\s+)(const|let) /gm, (m) => m[1] + 'console.log("debug");\n' + m[0]),
  // prettier/prettier
  fmtSpaces: (f, s) => replaceNth(s, / = /g, "  =  "),
  fmtSemicolon: (f, s) => replaceNth(s, /;\n/g, "\n"),
  fmtQuotes: (f, s) => replaceNth(s, /"([\w./@-]+)"/g, (m) => "'" + m[1] + "'"),
  fmtIndent: (f, s) => replaceNth(s, /^  (\S)/gm, (m) => "     " + m[1]),
  fmtLongLine: (f, s) => replaceNth(s, /^(\s+)return (\w+);$/gm, (m) => m[1] + "return " + m[2] + " /* " + "x".repeat(90) + " */;"),
  // @typescript-eslint/consistent-type-imports (and turns a type-only edge into a value edge)
  typeImportToValue: (f, s) => replaceNth(s, /^import type \{/gm, "import {"),
  valueImportToType: (f, s) => replaceNth(s, /^import \{/gm, "import type {"),
  // import/no-cycle: value import of a module that imports us (the importer is NOT edited but must now report)
  cycleSideEffect: (f, s) => { const es = edges.filter((e) => e.to === f && !e.type); if (!es.length) return null; const e = pick(es); return 'import "' + relSpec(f, e.from) + '";\n' + s; },
  cycleNamed: (f, s) => { const es = edges.filter((e) => e.to === f); if (!es.length) return null; const e = pick(es); const i = lastImportEnd(s); return s.slice(0, i) + 'import * as cyc from "' + relSpec(f, e.from) + '";\nexport const cycRef = cyc;\n' + s.slice(i); },
  cycleTypeOnly: (f, s) => { const es = edges.filter((e) => e.to === f); if (!es.length) return null; const e = pick(es); const i = lastImportEnd(s); return s.slice(0, i) + 'import type * as CycT from "' + relSpec(f, e.from) + '";\nexport type CycRef = typeof CycT;\n' + s.slice(i); },
  cycleReexport: (f, s) => { const es = edges.filter((e) => e.to === f); if (!es.length) return null; const e = pick(es); return s + '\nexport * from "' + relSpec(f, e.from) + '";\n'; },
  cycleDynamic: (f, s) => { const es = edges.filter((e) => e.to === f); if (!es.length) return null; const e = pick(es); return s + '\nexport const lazyCyc = () => import("' + relSpec(f, e.from) + '");\n'; },
  cycleFar: (f, s) => { const g = pick(srcFiles.filter((x) => x !== f)); return 'import "' + relSpec(f, g) + '";\n' + s; },
  // no-restricted-imports / @typescript-eslint/no-restricted-imports
  jotai: (f, s) => { const i = lastImportEnd(s); return s.slice(0, i) + 'import { atom } from "jotai";\nexport const leakedAtom = atom(0);\n' + s.slice(i); },
  barrel: (f, s) => { const i = lastImportEnd(s); return s.slice(0, i) + 'import { exportToBlob } from "@excalidraw/excalidraw";\nexport const leaked = exportToBlob;\n' + s.slice(i); },
  // prefer-const / no-var
  letForConst: (f, s) => replaceNth(s, /^(\s+)const (\w+) = /gm, (m) => m[1] + "let " + m[2] + " = "),
  varDecl: (f, s) => replaceNth(s, /^(\s+)const (\w+) = /gm, (m) => m[1] + "var " + m[2] + " = "),
  // curly, no-else-return, no-lonely-if, no-unneeded-ternary, no-useless-return, object-shorthand, prefer-template, dot-notation
  noCurly: (f, s) => replaceNth(s, /^(\s+)if \(([^()\n]+)\) \{\n\s+(return[^;\n]*;)\n\s+\}\n/gm, (m) => m[1] + "if (" + m[2] + ") " + m[3] + "\n"),
  elseReturn: (f, s) => replaceNth(s, /^(\s+)if \(([^()\n]+)\) \{\n(\s+return[^;\n]*;\n)\s+\}\n/gm, (m) => m[0].replace(/\}\n$/, "} else {\n" + m[1] + "  return undefined;\n" + m[1] + "}\n")),
  ternary: (f, s) => replaceNth(s, /^(\s+)(const \w+ = )(\w+ === \w+);$/gm, (m) => m[1] + m[2] + m[3] + " ? true : false;"),
  uselessReturn: (f, s) => replaceNth(s, /^(\s+)(\w+\([^()\n]*\);)\n(\s+)\};\n/gm, (m) => m[1] + m[2] + "\n" + m[1] + "return;\n" + m[3] + "};\n"),
  shorthand: (f, s) => replaceNth(s, /^(\s+)(\w+),\n/gm, (m) => m[1] + m[2] + ": " + m[2] + ",\n"),
  concat: (f, s) => replaceNth(s, /^(\s+)(const \w+ = )(\w+);$/gm, (m) => m[1] + m[2] + '"prefix-" + ' + m[3] + ";"),
  bracketProp: (f, s) => replaceNth(s, /(\w+)\.(length|type|id)\b/g, (m) => m[1] + '["' + m[2] + '"]'),
  // no-unused-expressions, no-self-compare, no-self-assign, no-dupe-keys, no-fallthrough, no-throw-literal, use-isnan, valid-typeof
  unusedExpr: (f, s) => replaceNth(s, /^(\s+)return /gm, (m) => m[1] + "1 + 1;\n" + m[0]),
  selfCompare: (f, s) => replaceNth(s, /if \((\w+) === (\w+)\)/g, (m) => "if (" + m[1] + " === " + m[1] + ")"),
  selfAssign: (f, s) => replaceNth(s, /^(\s+)(let) (\w+) = ([^;\n]+);$/gm, (m) => m[0] + "\n" + m[1] + m[3] + " = " + m[3] + ";"),
  throwLiteral: (f, s) => replaceNth(s, /throw new Error\(([^()\n]*)\);/g, (m) => "throw " + (m[1] || '"err"') + ";"),
  useIsNaN: (f, s) => replaceNth(s, /if \((\w+) === (\w+)\)/g, (m) => "if (" + m[1] + " === NaN)"),
  typeofTypo: (f, s) => replaceNth(s, /typeof (\w+) === "(\w+)"/g, (m) => "typeof " + m[1] + ' === "strnig"'),
  fallthrough: (f, s) => replaceNth(s, /^\s+break;\n(?=\s+case )/gm, ""),
  condAssign: (f, s) => replaceNth(s, /if \((\w+) === (\w+)\)/g, (m) => "if (" + m[1] + " = " + m[2] + ")"),
  mixedOps: (f, s) => replaceNth(s, /if \((\w+) && (\w+)\)/g, (m) => "if (" + m[1] + " && " + m[2] + " || " + m[1] + ")"),
  redeclare: (f, s) => replaceNth(s, /^(\s+)(const) (\w+) = ([^;\n]+);$/gm, (m) => m[0] + "\n" + m[1] + "const " + m[3] + " = 0;"),
  useBeforeDefine: (f, s) => replaceNth(s, /^(\s+)const (\w+) = ([^;\n]+);$/gm, (m) => m[1] + "console.info(" + m[2] + ");\n" + m[0]),
  // jsx-a11y / react rules
  targetBlank: (f, s) => replaceNth(s, /<a /g, '<a target="_blank" '),
  imgNoAlt: (f, s) => replaceNth(s, /^(\s+)<div/gm, (m) => m[1] + '<img src="x.png" />\n' + m[0]),
  dupProp: (f, s) => replaceNth(s, /<(\w+) className=/g, (m) => "<" + m[1] + ' className="dup" className='),
  // semantic slips that usually stay lint-clean (what bug mutants and agent fixes look like)
  opFlip: (f, s) => replaceNth(s, / (<|>|<=|>=) /g, (m) => " " + { "<": "<=", ">": ">=", "<=": "<", ">=": ">" }[m[1]] + " "),
  boolFlip: (f, s) => replaceNth(s, /\b(true|false)\b/g, (m) => (m[1] === "true" ? "false" : "true")),
  numTweak: (f, s) => replaceNth(s, /\b(\d+)\b/g, (m) => String(parseInt(m[1], 10) + 1)),
  andOr: (f, s) => replaceNth(s, / (&&|\|\|) /g, (m) => (m[1] === "&&" ? " || " : " && ")),
  plusMinus: (f, s) => replaceNth(s, / (\+|-) /g, (m) => (m[1] === "+" ? " - " : " + ")),
  commentOnly: (f, s) => replaceNth(s, /^(\s+)(const|let|return) /gm, (m) => m[1] + "// TODO: revisit this\n" + m[0]),
  renameLocal: (f, s) => replaceNth(s, /^(\s+)const (\w{4,}) = /gm, (m) => m[1] + "const " + m[2] + "Renamed = "),
  // syntax errors (ESLint reports a fatal "Parsing error")
  dropBrace: (f, s) => replaceNth(s, /^\};?\n/gm, ""),
  strayToken: (f, s) => replaceNth(s, /^(\s+)(const|let) /gm, (m) => m[1] + "const = ;\n" + m[0]),
  // directive comments
  disableLine: (f, s) => replaceNth(s, /^(\s+)(const|let) /gm, (m) => m[1] + "// eslint-disable-next-line no-console\n" + m[0]),
  dropDisable: (f, s) => replaceNth(s, /^\s*\/\/ eslint-disable[^\n]*\n/gm, ""),
};
// kinds that change the file set or config: the native path must detect them and use the full real command
const TREE = {
  addFile: () => ({ ["packages/common/src/extraAdded" + Math.floor(rnd() * 1000) + ".ts"]: "export const extra = 1;\nvar bad = extra == 2\n" }),
  deleteFile: () => ({ [pick(srcFiles.filter((f) => /\.test\.tsx?$/.test(f)))]: null }),
  eslintignore: () => ({ ".eslintignore": fs.readFileSync(path.join(root, ".eslintignore"), "utf8") + "packages/math\n" }),
  eslintrc: () => { const c = JSON.parse(fs.readFileSync(path.join(root, ".eslintrc.json"), "utf8")); c.rules["no-warning-comments"] = ["warn", { terms: ["todo"] }]; return { ".eslintrc.json": JSON.stringify(c, null, 2) + "\n" }; },
  addIndexShadow: () => ({ "packages/common/src/utils/index.ts": "export const shadow = 1;\n" }),
};

fs.mkdirSync(outDir, { recursive: true });
const kinds = Object.keys(K);
let made = 0, attempts = 0;
const summary = {};
while (made < count && attempts < count * 40) {
  attempts++;
  const id = "o" + String(made).padStart(4, "0");
  let kind, out = {};
  const r = rnd();
  if (r < 0.03) { kind = pick(Object.keys(TREE)); out = TREE[kind](); kind = "tree:" + kind; }
  else {
    const nfiles = r < 0.15 ? 2 + Math.floor(rnd() * 2) : 1; // 12% multi-file mutants
    const ks = [];
    for (let i = 0; i < nfiles; i++) {
      const k = kinds[(made + i * 7 + Math.floor(rnd() * 3)) % kinds.length];
      const pool = /hook|targetBlank|imgNoAlt|dupProp/.test(k) ? tsxFiles : srcFiles;
      let done = false;
      for (let t = 0; t < 30 && !done; t++) {
        const f = pick(pool);
        if (out[f] !== undefined) continue;
        const s = src(f);
        const n = K[k](f, s);
        if (n != null && n !== s) { out[f] = n; ks.push(k); done = true; }
      }
    }
    if (!ks.length) continue;
    kind = ks.join("+");
  }
  fs.writeFileSync(path.join(outDir, id + ".json"), JSON.stringify({ id, kind, files: out }));
  for (const k of kind.split("+")) summary[k] = (summary[k] || 0) + 1;
  made++;
}
fs.writeFileSync(path.join(outDir, "_summary.json"), JSON.stringify({ count: made, kinds: summary }, null, 1));
console.log("generated", made, "mutants,", Object.keys(summary).length, "kinds");
