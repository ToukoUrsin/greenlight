// bun recut/cli.ts tail <slug> --closing "..." [--offer "..."] [--rev 2]
// bun recut/cli.ts detect <slug> | --all        (same as recut/detect.ts)
import type { Sheet } from '../contracts/sheet';
import { recutTail } from './lib';

const [cmd, slug, ...rest] = process.argv.slice(2);
const opt = (name: string) => { const i = rest.indexOf('--' + name); return i >= 0 ? rest[i + 1] : undefined; };

if (cmd === 'tail' && slug && opt('closing')) {
  const studio = { by: 'studio' } as const;
  const closing = { text: opt('closing')!, source: studio };
  const sheet: Sheet = {
    v: 1, slug, rev: Number(opt('rev') || 2), language: 'fi', pushing: null,
    proposition: { text: '', source: studio }, proof: { text: '', source: studio },
    offer: opt('offer') ? { text: opt('offer')!, source: studio } : null,
    closing, options: { proof: [], closing: [closing] }, confidence: 'weak',
  };
  const out = await recutTail({ slug, sheet, rev: sheet.rev });
  console.log(JSON.stringify(out, null, 1));
  process.exit(out.ok ? 0 : 1);
} else if (cmd === 'detect' && slug) {
  const { detect } = await import('./detect');
  if (slug === '--all') { const p = Bun.spawn(['bun', import.meta.dir + '/detect.ts', '--all'], { stdout: 'inherit', stderr: 'inherit' }); process.exit(await p.exited); }
  console.log(JSON.stringify(await detect(slug), null, 1));
} else {
  console.error('usage: bun recut/cli.ts tail <slug> --closing "..." [--offer "..."] [--rev 2]\n       bun recut/cli.ts detect <slug> | --all');
  process.exit(2);
}
