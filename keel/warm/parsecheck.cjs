// node parsecheck.cjs <esbuild dir> < {rel: text} -> JSON list of rels esbuild cannot parse (syntax only, like Vite's transform)
const esbuild = require(process.argv[2]);
let buf = ''; process.stdin.on('data', c => buf += c); process.stdin.on('end', () => {
  const files = JSON.parse(buf); const bad = [];
  for (const [rel, text] of Object.entries(files)) {
    const ext = rel.split('.').pop();
    const loader = ext === 'ts' || ext === 'mts' || ext === 'cts' ? 'ts' : ext === 'tsx' ? 'tsx' : 'jsx';
    try { esbuild.transformSync(text, { loader, sourcefile: rel, format: 'esm', jsx: 'preserve' }); } catch (e) { bad.push(rel); }
  }
  process.stdout.write(JSON.stringify(bad));
});
