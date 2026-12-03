// Keenable CLI for the paper's literature sweep. Usage:
//   bun paper/tools/k.ts search "query" [--n 10] [--after 2025-01-01] [--site arxiv.org] [--mode deep]          -> JSON lines {title,url,snippet,published}
//   bun paper/tools/k.ts fetch URL [URL...] [--max 20000]  -> page text per URL (markdown), and logs each fetch to paper/lit/fetchlog.jsonl
import { search, fetchPages } from '../../hunter/lib/keenable.ts';
import { appendFileSync, mkdirSync } from 'fs';
const dir = import.meta.dir + '/../lit'; mkdirSync(dir, { recursive: true });
const [cmd, ...rest] = process.argv.slice(2);
const flag = (k: string, d: number) => { const i = rest.indexOf(k); if (i < 0) return d; const v = Number(rest[i + 1]); rest.splice(i, 2); return v; };
const now = () => new Date().toISOString();
if (cmd === 'search') {
  const n = flag('--n', 10);
  const opts: any = { max_results: n };
  for (const k of ['--after', '--site', '--mode']) { const i = rest.indexOf(k); if (i >= 0) { opts[{ '--after': 'published_after', '--site': 'site', '--mode': 'mode' }[k]!] = rest[i + 1]; rest.splice(i, 2); } }
  const q = rest.join(' ');
  const j: any = await search(null, q, opts);
  const rows = (j.results || j.data || j.items || []).slice(0, n);
  for (const r of rows) console.log(JSON.stringify({ title: r.title, url: r.url, published: r.published_at || r.published || r.date || null, snippet: String(r.snippet || r.description || r.content || '').slice(0, 300) }));
  appendFileSync(dir + '/searchlog.jsonl', JSON.stringify({ at: now(), q, n: rows.length }) + '\n');
} else if (cmd === 'fetch') {
  const max = flag('--max', 20000);
  const j: any = await fetchPages(null, rest);
  const pages = j.pages || j.results || j.data || [];
  for (const p of pages) {
    const text = String(p.content || p.markdown || p.text || '');
    const url = p.url || p.final_url;
    const ok = text.length > 200;
    appendFileSync(dir + '/fetchlog.jsonl', JSON.stringify({ url, fetched_at: now(), via: 'keenable', ok, chars: text.length, title: p.title || null }) + '\n');
    console.log('=== ' + url + ' | ' + (p.title || '') + ' | ' + text.length + ' chars' + (ok ? '' : ' | FAILED/EMPTY ' + JSON.stringify(p.error || p.status || '')));
    console.log(text.slice(0, max));
  }
} else { console.error('usage: search "q" [--n N] | fetch URL... [--max N]'); process.exit(2); }
