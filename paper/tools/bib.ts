// builds paper/refs.bib and paper/sources.jsonl from paper/lit/*.jsonl (dedupe by arXiv id / url; first file wins: mine.jsonl first)
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'fs';
const dir = import.meta.dir + '/../lit';
const files = ['mine.jsonl', ...readdirSync(dir).filter(f => f.endsWith('.jsonl') && !['mine.jsonl','fetchlog.jsonl','searchlog.jsonl'].includes(f))];
const seen = new Map<string, any>(); const keys = new Set<string>(); const out: any[] = []; const alias: Record<string,string> = {};
const norm = (u: string) => { const m = /(\d{4}\.\d{4,5})/.exec(u || ''); return m ? 'arxiv:' + m[1] : (u || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').toLowerCase(); };
for (const f of files) {
  if (!existsSync(dir + '/' + f)) continue;
  for (const l of readFileSync(dir + '/' + f, 'utf8').split('\n').filter(Boolean)) {
    let r: any; try { r = JSON.parse(l); } catch { continue; }
    if (!r.key || !r.url || !r.fetched_at) continue;
    const id = norm(r.url);
    if (seen.has(id)) { alias[r.key] = seen.get(id).key; continue; }
    if (keys.has(r.key)) continue;
    seen.set(id, r); keys.add(r.key); out.push({ ...r, file: f });
  }
}
const esc = (s: string) => String(s || '').replace(/([&%#_])/g, '\\$1');
const bib = out.map(r => {
  if (r.bibtex && /^@/.test(r.bibtex.trim())) {
    let b = r.bibtex.trim().replace(/^(@\w+\{)[^,]+,/, '$1' + r.key + ',');
    if (!/\burl\s*=/.test(b)) b = b.replace(/\}\s*$/, ',\n  url = {' + r.url + '}\n}');
    return b;
  }
  return '@misc{' + r.key + ',\n  title = {' + esc(r.title) + '},\n  author = {' + esc(String(r.authors || '').replace(/, /g, ' and ')) + '},\n  year = {' + r.year + '},\n  howpublished = {' + esc(r.venue) + '},\n  url = {' + r.url + '}\n}';
}).join('\n\n');
const safe = bib.split('\n').map(l => /^\s*(url|doi|eprint|howpublished)\s*=/.test(l) || l.includes('\\url{') ? l : l.replace(/(^|[^\\])([_#&%])/g, '$1\\$2').replace(/(^|[^\\])([_#&%])/g, '$1\\$2')).join('\n');
writeFileSync(import.meta.dir + '/../refs.bib', safe + '\n');
writeFileSync(import.meta.dir + '/../sources.jsonl', out.map(r => JSON.stringify({ key: r.key, title: r.title, url: r.url, fetched_at: r.fetched_at, via: r.via, kind: r.kind, from: r.file })).join('\n') + '\n');
writeFileSync(dir + '/aliases.json', JSON.stringify(alias, null, 1));
console.log(out.length, 'sources;', Object.keys(alias).length, 'aliases');
