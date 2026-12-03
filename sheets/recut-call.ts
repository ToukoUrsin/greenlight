// Child process of the sheet service: calls the re-cut lane once and writes its answer to a file.
//   bun sheets/recut-call.ts <in.json> <out.json> [lib.ts]      in: { slug, sheet, rev }
// Kept out of the server process so the service always runs the lane's current code and survives its failures.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [input, output, libPath] = process.argv.slice(2);
try {
  const args = JSON.parse(readFileSync(input, 'utf8'));
  const lib = await import(libPath || join(dirname(import.meta.dir), 'recut', 'lib.ts'));
  if (typeof lib.recutTail !== 'function') throw new Error('recut/lib.ts exports no recutTail');
  const result = await lib.recutTail(args);
  writeFileSync(output, JSON.stringify(result ?? { ok: false, why: 'the re-cut returned nothing' }));
} catch (err) {
  writeFileSync(output, JSON.stringify({ threw: (err as Error).message }));
}
