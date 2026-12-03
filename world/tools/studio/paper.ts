// Station 5 "paper": page 1 of our paper and its one figure, for the studio lane of Greenlight World.
// Run: cd /home/ubuntu/work/arctichack/world && nice -n 10 bun tools/studio/paper.ts
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const REPO = '/home/ubuntu/work/arctichack';
const PAPER = join(REPO, 'paper');
const PDF = join(PAPER, 'paper.pdf');
const MEDIA = '/bulk3/runs/arctichack/world/media/studio/paper';
const URL = './media/studio/paper';
const OUT = process.env.PAPER_OUT || join(REPO, 'world/public/data/studio/paper.json');
mkdirSync(MEDIA, { recursive: true });
mkdirSync(join(REPO, 'world/public/data/studio'), { recursive: true });

const gaps: string[] = [];
const run = (cmd: string, args: string[]) => execFileSync('nice', ['-n', '10', cmd, ...args], { encoding: 'utf8', maxBuffer: 64 << 20 });
const mtime = (f: string) => (existsSync(f) ? statSync(f).mtimeMs : 0);
const fresh = (out: string, ...srcs: string[]) => existsSync(out) && srcs.every((s) => mtime(out) > mtime(s));
const size = (img: string) => {
  const j = JSON.parse(run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', img]));
  return { w: j.streams[0].width as number, h: j.streams[0].height as number };
};
// LaTeX to plain display text (only what our sections use)
const plain = (s: string) =>
  s
    .replace(/(?<!\\)%.*$/gm, '')
    .replace(/\\text(?:bf|it|rm|tt|sc)?\{([^{}]*)\}/g, '$1')
    .replace(/\\emph\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:cite[pt]?|ref|label|eqref)\{[^{}]*\}/g, '')
    .replace(/\\%/g, '%').replace(/\\&/g, '&').replace(/\\_/g, '_')
    .replace(/\$([^$]*)\$/g, (_, m) => m.replace(/\\text\{([^{}]*)\}/g, '$1').replace(/-(?=\d)/g, '−').replace(/\s*([<>=])\s*/g, ' $1 ').replace(/\\[a-zA-Z]+/g, '').replace(/[{}]/g, ''))
    .replace(/~/g, ' ').replace(/---/g, '—').replace(/--/g, '–')
    .replace(/\\\\(\[[^\]]*\])?/g, ' ')
    .replace(/\\[a-zA-Z]+\*?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const trim = (s: string, n = 140) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n - 1)).replace(/[,;:\s]+$/, '') + '…');

if (!existsSync(PDF)) throw new Error('no ' + PDF);
const pdfMtime = new Date(statSync(PDF).mtimeMs).toISOString();
let info = '';
for (let i = 0; i < 6 && !info; i++) { try { info = run('pdfinfo', [PDF]); } catch { execFileSync('sleep', ['2']); } } // the paper lane rebuilds the PDF often: wait out a half-written file
if (!info) throw new Error('paper.pdf unreadable (kept the old paper.json)');
const pages = Number(/Pages:\s+(\d+)/.exec(info)?.[1] ?? 0);

// ---- page 1 as a PNG at exactly twice the size it is shown (840 px tall on the station): sharp text, no resampling shimmer
const PAGE_PX = 1680;
const p1png = join(MEDIA, 'page1-' + PAGE_PX + '.png');
if (!fresh(p1png, PDF)) run('pdftoppm', ['-f', '1', '-l', '1', '-singlefile', '-png', '-scale-to-y', String(PAGE_PX), '-scale-to-x', '-1', PDF, p1png.replace(/\.png$/, '')]);
const p1 = size(p1png);

// ---- the words of page 1 with their boxes (pdftotext -bbox): what the built PDF really says, and where on the page
const lig = (x: string) => x.replace(/ﬀ/g, 'ff').replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl').replace(/ﬃ/g, 'ffi').replace(/ﬄ/g, 'ffl').replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
const ent = (x: string) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
const bbox = run('pdftotext', ['-bbox', '-f', '1', '-l', String(Math.min(2, pages)), PDF, '-']); // page 2 too: a long abstract runs over
const pageW = Number(/<page width="([\d.]+)"/.exec(bbox)?.[1] ?? 612), pageH = Number(/<page width="[\d.]+" height="([\d.]+)"/.exec(bbox)?.[1] ?? 792);
type Word = { x0: number; y0: number; x1: number; y1: number; t: string; at: number; p: number };
const words: Word[] = bbox.split(/<page /).slice(1).flatMap((xml, p) => [...xml.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map((m) => ({ x0: +m[1], y0: +m[2], x1: +m[3], y1: +m[4], t: lig(ent(m[5])), at: 0, p })))
  .filter((w) => !(w.y0 > pageH * 0.88 && /^\d+$/.test(w.t))); // not the page numbers
const sameLine = (a: Word, b: Word) => a.p === b.p && Math.abs(a.y0 - b.y0) < 3;
/** words i..j as one string; a word broken at a line end ("dynamic-" / "creative") is joined without a space; fills word.at */
const flatten = (i: number, j: number) => {
  let out = '';
  for (let k = i; k < j; k++) {
    const w = words[k], prev = k > i ? words[k - 1] : null;
    if (prev && !(prev.t.endsWith('-') && !sameLine(prev, w))) out += ' ';
    w.at = out.length; out += w.t;
  }
  return out;
};
const iAbs = words.findIndex((w) => w.t === 'Abstract');
let iEnd = words.findIndex((w, k) => k > iAbs && /^Introduction$/.test(w.t) && words[k - 1]?.t === '1');
iEnd = iEnd > 0 ? iEnd - 1 : words.filter((w) => w.p === 0).length; // else to the end of page 1
const head = iAbs > 0 ? words.slice(0, iAbs) : [];
const abstractPdf = iAbs >= 0 ? flatten(iAbs + 1, iEnd) : '';
if (!abstractPdf) gaps.push('no "Abstract" on page 1 of paper.pdf');
/** boxes (fractions of the page) of the abstract characters a..b, one per line */
const rectsOf = (a: number, b: number) => {
  const hit = words.slice(iAbs + 1, iEnd).filter((w) => w.p === 0 && w.at < b && w.at + w.t.length > a); // only what is on page 1 can be marked
  const lines: Word[][] = [];
  for (const w of hit) { const l = lines.find((L) => sameLine(L[0], w)); if (l) l.push(w); else lines.push([w]); }
  const med = (v: number[]) => v.slice().sort((p, q) => p - q)[v.length >> 1]; // brackets and minus signs are taller than letters: take the line's usual height
  return lines.map((L) => { const x0 = Math.min(...L.map((w) => w.x0)), x1 = Math.max(...L.map((w) => w.x1)), y0 = med(L.map((w) => w.y0)), y1 = med(L.map((w) => w.y1)); return { x: +(x0 / pageW).toFixed(4), y: +(y0 / pageH).toFixed(4), w: +((x1 - x0) / pageW).toFixed(4), h: +((y1 - y0) / pageH).toFixed(4) }; });
};

// ---- title and authors (paper.tex), abstract (sections/abstract.tex)
const tex = readFileSync(join(PAPER, 'paper.tex'), 'utf8');
const titleRaw = /\\title\{([\s\S]*?)\}\s*\n\s*\\author/.exec(tex)?.[1] ?? '';
const title = plain(titleRaw.replace(/\\\\/g, ' ').replace(/\\textbf\{([^{}]*)\}/g, '$1'));
const authorRaw = /\\author\{([\s\S]*?)\}\s*\n\s*\\date/.exec(tex)?.[1] ?? '';
const authors = authorRaw.split('\\\\')[0].split('\\and').map((a) => plain(a)).filter(Boolean);
const affiliation = plain((authorRaw.split('\\\\')[1] ?? '').replace(/^\s*\[[^\]]*\]/, '').replace(/\\small/g, '').replace(/\\today/g, ''));
if (!title) gaps.push('title not found in paper/paper.tex');
const absFile = join(PAPER, 'sections/abstract.tex');
const abstractFull = existsSync(absFile) ? plain(readFileSync(absFile, 'utf8')) : '';
const sentences = abstractFull.split(/(?<=[.?!])\s+(?=[A-Z])/);
const abstract = sentences.slice(0, 2).join(' ');
if (!abstractFull) gaps.push('no paper/sections/abstract.tex');

// ---- the PDF is the truth: title and authors as typeset on page 1 (by type size), the .tex only when it says the same
const squash = (x: string) => lig(x).toLowerCase().replace(/[^a-z0-9]+/g, '');
const hh = (w: Word) => w.y1 - w.y0;
const maxH = Math.max(0, ...head.map(hh));
const titlePdf = head.filter((w) => hh(w) > maxH * 0.85).map((w) => w.t).join(' ');
const authorLine = head.filter((w) => hh(w) <= maxH * 0.85).sort((a, b) => a.y0 - b.y0);
const firstLine = authorLine.filter((w) => authorLine[0] && sameLine(w, authorLine[0])).sort((a, b) => a.x0 - b.x0);
const authorsPdf: string[] = [];
firstLine.forEach((w, k) => { if (k && w.x0 - firstLine[k - 1].x1 < 12) authorsPdf[authorsPdf.length - 1] += ' ' + w.t; else authorsPdf.push(w.t); });
let titleShown = title, authorsShown = authors;
if (titlePdf && squash(titlePdf) !== squash(title)) { titleShown = titlePdf; gaps.push('title in paper.tex differs from page 1 of the built PDF; showing the PDF title'); }
if (authorsPdf.length && squash(authorsPdf.join('')) !== squash(authors.join(''))) { authorsShown = authorsPdf; gaps.push('authors in paper.tex differ from page 1 of the built PDF; showing the PDF authors'); }
const texMatchesPdf = !!abstractFull && squash(abstractFull) === squash(abstractPdf);
if (abstractFull && abstractPdf && !texMatchesPdf) gaps.push('sections/abstract.tex differs from the abstract in the built PDF (PDF older than the .tex?); findings are quoted from the PDF');
const abstractShown = abstractPdf || abstractFull;

// ---- findings: quoted from the abstract of the built PDF, with the quoted words and their place on page 1.
// Known sentences get a plain-words line; if the abstract no longer has them, the station shows the abstract's own clauses with a number, never an old one.
type Finding = { big: string | null; text: string; quote: string; verbatim: boolean; source: string; rects: { x: number; y: number; w: number; h: number }[]; row?: RegExp; figRow?: { label: string; y: number; h: number; source: string } };
const NUM = '(\\d+(?:\\.\\d+)?)', CI = '(?: ?\\[[^\\]]*\\])?';
const perfDays = /performers \(shown (\d+) days or more\)/i.exec(abstractShown)?.[1];
const longRun = perfDays ? 'to run ' + perfDays + '+ days' : 'to be performers';
// PAPER_NO_RULES=1 (with PAPER_OUT=/tmp/x.json) rehearses an abstract that lost both sentences
const RULES: { re: RegExp; big: (m: RegExpExecArray) => string; text: string; row: RegExp }[] = process.env.PAPER_NO_RULES ? [] : [
  { re: new RegExp('dynamic-? ?creative ads are ' + NUM + ' percentage points' + CI + ' more likely to be performers', 'i'), big: (m) => '+' + m[1], text: 'points more likely ' + longRun + ': ads in dynamic-creative format', row: /^dynamic creative/i },
  { re: new RegExp('a price in the ad text ' + NUM + ' (?:percentage )?points' + CI + ' less', 'i'), big: (m) => '\u2212' + m[1], text: 'points less likely: ads with a price in the text', row: /^price in (?:the )?ad text/i },
];
const findings: Finding[] = [];
const SRC = 'paper/paper.pdf page 1, abstract (pdftotext -bbox)';
for (const r of RULES) {
  const m = r.re.exec(abstractShown);
  if (m) findings.push({ big: r.big(m), text: r.text, quote: m[0], verbatim: false, source: SRC, rects: abstractPdf ? rectsOf(m.index, m.index + m[0].length) : [], row: r.row });
}
if (findings.length < 2 && abstractShown) {
  gaps.push('the abstract no longer has ' + (findings.length ? 'one of ' : '') + 'the two within-brand sentences; showing its own clauses instead');
  // clauses of the abstract that carry a measured number, in the order written (a clause ends at ". ", "; " or ": ", never inside 17.2)
  const clauses = abstractShown.split(/(?<=[.;:])\s+/).map((c) => c.replace(/[.;:]$/, '').trim().replace(/^(?:and|while|although)\s+/i, ''));
  for (const quote of clauses) {
    if (findings.length >= 2) break;
    if (!/\d[^]*?(?:percentage points|points|%)|AUC[^]*?\d/.test(quote)) continue;
    if (findings.some((f) => quote.includes(f.quote) || f.quote.includes(quote))) continue;
    const start = abstractShown.indexOf(quote);
    findings.push({ big: null, text: trim(quote, 150), quote, verbatim: true, source: SRC, rects: abstractPdf && start >= 0 ? rectsOf(start, start + quote.length) : [] });
  }
  if (!findings.length) for (const q of abstractShown.split(/(?<=[.?!])\s+(?=[A-Z])/).slice(0, 2)) findings.push({ big: null, text: trim(q, 150), quote: q, verbatim: true, source: SRC, rects: [] });
}

// ---- the one figure: named in paper/ONE-PAGER.md ("## The one figure"), else the first \fig in the sections
const onePager = existsSync(join(PAPER, 'ONE-PAGER.md')) ? readFileSync(join(PAPER, 'ONE-PAGER.md'), 'utf8') : '';
let figRel = /##\s*The one figure[\s\S]*?paper\/(figs\/[\w.-]+\.pdf)/i.exec(onePager)?.[1];
let figSourceNote = figRel ? 'paper/ONE-PAGER.md names it as the one figure' : '';
const secDir = join(PAPER, 'sections');
const order = ['abstract', 'intro', 'related', 'data', 'analysis', 'method', 'experiments', 'loop', 'limits', 'appendix'];
const secFiles = readdirSync(secDir).filter((f) => f.endsWith('.tex')).sort((a, b) => (order.indexOf(a.replace('.tex', '')) + 99) % 99 - (order.indexOf(b.replace('.tex', '')) + 99) % 99);
type FigDef = { path: string; caption: string; label: string; file: string };
const figs: FigDef[] = [];
for (const f of secFiles) {
  const s = readFileSync(join(secDir, f), 'utf8');
  // \fig{path}{width}{caption}{label}; caption may hold one level of braces
  const re = /\\fig\{([^{}]+)\}\{[^{}]*\}\{((?:[^{}]|\{[^{}]*\})*)\}\{([^{}]*)\}/g;
  for (let m; (m = re.exec(s)); ) figs.push({ path: m[1], caption: m[2], label: m[3], file: 'paper/sections/' + f });
  const re2 = /\\includegraphics(?:\[[^\]]*\])?\{([^{}]+)\}/g;
  for (let m; (m = re2.exec(s)); ) figs.push({ path: m[1], caption: '', label: '', file: 'paper/sections/' + f });
}
if (!figRel) { figRel = figs[0]?.path; figSourceNote = 'first figure in paper/sections'; }
let figure: any = null;
if (!figRel) gaps.push('no figure found in paper/ONE-PAGER.md or paper/sections/*.tex');
else {
  const def = figs.find((d) => d.path === figRel);
  const figPdf = join(PAPER, figRel);
  const caption = def ? plain(def.caption) : '';
  if (!def) gaps.push(figRel + ' is not placed with \\fig in paper/sections; caption unknown');
  // which page of paper.pdf holds it, and its number: find the caption text in pdftotext output
  let page: number | null = null, number: string | null = null;
  if (caption) {
    const key = caption.slice(0, 24).replace(/[^A-Za-z0-9]+/g, '');
    for (let p = 1; p <= pages; p++) {
      const t = run('pdftotext', ['-f', String(p), '-l', String(p), '-layout', PDF, '-']).replace(/ﬀ/g, 'ff').replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl');
      const flat = t.replace(/[^A-Za-z0-9:]+/g, '');
      const m = new RegExp('Figure(\\d+):' + key).exec(flat);
      if (m) { page = p; number = m[1]; break; }
    }
    if (!page) gaps.push('figure caption not found in the text of paper.pdf (figure may not be placed in this build)');
  }
  const name = figRel.split('/').pop()!.replace(/\.pdf$/, '');
  const png = join(MEDIA, 'figure-' + name + '.png');
  if (existsSync(figPdf)) {
    if (!fresh(png, figPdf)) run('pdftoppm', ['-f', '1', '-l', '1', '-singlefile', '-png', '-scale-to-x', '2000', '-scale-to-y', '-1', figPdf, png.replace(/\.png$/, '')]);
  } else if (page) {
    gaps.push(figRel + ' missing; rendered the whole PDF page ' + page + ' instead');
    if (!fresh(png, PDF)) run('pdftoppm', ['-f', String(page), '-l', String(page), '-singlefile', '-png', '-scale-to-x', '2000', '-scale-to-y', '-1', PDF, png.replace(/\.png$/, '')]);
  }
  if (existsSync(png)) {
    const sz = size(png);
    figure = {
      img: URL + '/' + png.split('/').pop(), w: sz.w, h: sz.h,
      number: number ? 'Figure ' + number : null,
      caption: trim(caption), captionFull: caption,
      page, source: 'paper/' + figRel + ' (' + figSourceNote + '; caption from ' + (def?.file ?? '?') + ')',
    };
  }
}

// ---- where each finding sits in the figure: the row whose label (the figure PDF's own text) names it
if (figure && figRel && existsSync(join(PAPER, figRel))) {
  try {
    const fb = run('pdftotext', ['-bbox', join(PAPER, figRel), '-']);
    const fh = Number(/<page width="[\d.]+" height="([\d.]+)"/.exec(fb)?.[1] ?? 0);
    const fw = [...fb.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map((m) => ({ x0: +m[1], y0: +m[2], y1: +m[4], t: lig(ent(m[5])) }));
    const rows: { y0: number; y1: number; label: string }[] = [];
    for (const w of fw.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)) { const r = rows.find((q) => Math.abs(q.y0 - w.y0) < 3); if (r) r.label += ' ' + w.t; else rows.push({ y0: w.y0, y1: w.y1, label: w.t }); }
    for (const f of findings) {
      const hit = f.row && fh ? rows.filter((r) => f.row!.test(r.label)) : [];
      if (hit.length === 1) f.figRow = { label: hit[0].label.replace(/\s+[\d−-].*$/, ''), y: +(hit[0].y0 / fh).toFixed(4), h: +((hit[0].y1 - hit[0].y0) / fh).toFixed(4), source: 'paper/' + figRel + ' (its own text, pdftotext -bbox)' };
    }
  } catch { /* a figure without text: no row marks */ }
}
for (const f of findings) delete f.row;

// ---- the pages the station opens to: Figure 1 (before/after pictures) and Figure 2 (the loop), found by their \label and their caption
// in the built PDF, never by a fixed page number. The picture is the figure's own file (paper/figs/ads or gpu/train-ads/figs).
const SPREAD = ['fig:qual-choice', 'fig:pipeline'];
const adsfig = /\\providecommand\{\\adsfig\}\{([^{}]*)\}/.exec(tex)?.[1] ?? 'figs/ads';
const braced = (s: string, i: number) => { let d = 0; for (let k = i; k < s.length; k++) { if (s[k] === '{' && s[k - 1] !== '\\') d++; else if (s[k] === '}' && s[k - 1] !== '\\') { d--; if (!d) return s.slice(i + 1, k); } } return ''; };
const pageText: Record<number, string> = {};
const textOf = (p: number) => (pageText[p] ??= lig(run('pdftotext', ['-f', String(p), '-l', String(p), '-layout', PDF, '-'])).replace(/[^A-Za-z0-9:]+/g, ''));
const locate = (caption: string) => {
  const key = caption.slice(0, 24).replace(/[^A-Za-z0-9]+/g, '');
  if (key) for (let p = 1; p <= pages; p++) { const m = new RegExp('Figure(\\d+):' + key).exec(textOf(p)); if (m) return { page: p, number: 'Figure ' + m[1] }; }
  return null;
};
const envs: { label: string; path: string; caption: string; file: string }[] = figs.filter((d) => d.label).map((d) => ({ label: d.label, path: d.path, caption: plain(d.caption), file: d.file }));
for (const f of secFiles) {
  const s = readFileSync(join(secDir, f), 'utf8');
  for (const m of s.matchAll(/\\begin\{figure\}[\s\S]*?\\end\{figure\}/g)) {
    const b = m[0], g = /\\includegraphics(?:\[[^\]]*\])?\{([^{}]+)\}/.exec(b), c = b.indexOf('\\caption{'), l = /\\label\{([^{}]+)\}/.exec(b);
    // a figure drawn in the tex itself (tikz) has no picture path: its picture is looked up by the label's name in gpu/train-ads/figs
    if (l) envs.push({ label: l[1], path: g ? g[1] : 'figs/' + l[1].replace(/^fig:/, ''), caption: c >= 0 ? plain(braced(b, c + 8)) : '', file: 'paper/sections/' + f });
  }
}
const spread: { label: string; number: string | null; page: number | null; img: string; w: number; h: number; caption: string; source: string }[] = [];
for (const label of SPREAD) {
  const e = envs.find((x) => x.label === label);
  if (!e) { gaps.push('no figure with \\label{' + label + '} in paper/sections: the station does not open to it'); continue; }
  const stem = e.path.replace(/\\adsfig\b/, adsfig).replace(/\.(pdf|png|jpe?g)$/i, ''), name = stem.split('/').pop()!;
  const stems = [join(PAPER, stem), join(REPO, 'gpu/train-ads/figs', name)];
  const raster = stems.flatMap((d) => ['.jpg', '.png'].map((x) => d + x)).find((p) => existsSync(p));
  const vector = stems.map((d) => d + '.pdf').find((p) => existsSync(p));
  let out = '';
  if (raster) { out = join(MEDIA, 'spread-' + name + raster.slice(raster.lastIndexOf('.'))); if (!fresh(out, raster)) copyFileSync(raster, out); }
  else if (vector) { out = join(MEDIA, 'spread-' + name + '.png'); if (!fresh(out, vector)) run('pdftoppm', ['-f', '1', '-l', '1', '-singlefile', '-png', '-scale-to-x', '2000', '-scale-to-y', '-1', vector, out.replace(/\.png$/, '')]); }
  if (!out) { gaps.push(label + ': no picture file for ' + e.path); continue; }
  const at = locate(e.caption);
  if (!at) gaps.push(label + ': caption not found in the text of paper.pdf (page and number unknown in this build)');
  const sz = size(out);
  spread.push({ label, number: at?.number ?? null, page: at?.page ?? null, img: URL + '/' + out.split('/').pop(), w: sz.w, h: sz.h, caption: trim(e.caption, 220), source: (raster ?? vector)!.replace(REPO + '/', '') + ' (placed in ' + e.file + ' with \\label{' + label + '})' });
}

// ---- the pipeline of Figure 2 as steps, so the station can draw it large: titles, places and arrows from the script that builds
// figs/pipeline.png (gpu/train-ads/figs.py, pipeline_fig); arrow directions from the figure in the paper's tex when it draws it itself.
type Step = { n: string; title: string; sub?: string; col: number; row: number; mark?: boolean; source: string };
let pipeline: { steps: Step[]; arrows: { from: string; to: string; dashed: boolean }[]; gpus: { type: string; machines: number }[]; source: string } | null = null;
try {
  const FIGS = join(REPO, 'gpu/train-ads/figs.py'), MACH = '/bulk3/runs/arctichack/learn/ads-round1/machines.json';
  const py = readFileSync(FIGS, 'utf8'), fn = py.slice(py.indexOf('def pipeline_fig'), py.indexOf("save(fig, 'pipeline')"));
  // the script names its row heights (YT, HT, ... = 2.65, 2.0, ...; MT = YT + HT / 2): read those names, then plain arithmetic only
  const env0: Record<string, number> = {};
  const num = (s: string): number => { const x = s.trim().replace(/[A-Za-z_]\w*/g, (k) => String(env0[k] ?? NaN)); if (!/^[\d\s.+\-*/()]+$/.test(x)) return NaN; try { return Number(new Function('return (' + x + ')')()); } catch { return NaN; } };
  for (const st of fn.split(/[;\n]/)) { const m = /^\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*=\s*([^=].*)$/.exec(st); if (!m) continue; const ks = m[1].split(','), vs = m[2].split(','); if (ks.length === vs.length) ks.forEach((k, i) => { const v = num(vs[i]); if (!isNaN(v)) env0[k.trim()] = v; }); }
  const raw = [...fn.matchAll(/\bbox\(([^,']+), ([^,']+), ([^,']+), ([^,']+), '([^']*)', '([^']*)'/g)].map((m) => ({ x: num(m[1]), y: num(m[2]), w: num(m[3]), h: num(m[4]), head: m[5], body: m[6].replace(/\\n/g, ' ') })).filter((b) => !isNaN(b.x + b.y + b.w + b.h));
  const xs = [...new Set(raw.map((b) => b.x))].sort((a, b) => a - b), ys = [...new Set(raw.map((b) => b.y))].sort((a, b) => b - a);
  const secAll = secFiles.map((f) => readFileSync(join(secDir, f), 'utf8')).join('\n');
  const verda = /On Verda (cloud )?GPUs/i.test(secAll);
  const mj = JSON.parse(readFileSync(MACH, 'utf8')), types: Record<string, number> = {};
  for (const m of [...(mj.machines ?? []), ...(mj.deleted ?? [])]) if (m.type) types[m.type] = (types[m.type] ?? 0) + 1;
  const steps: (Step & { x: number; y: number; w: number; h: number })[] = raw.map((b) => {
    const m = /^(\d+[a-z]?)\.\s*(.+)$/.exec(b.head), n = m ? m[1] : '', title = m ? m[2] : b.head;
    const s: Step & { x: number; y: number; w: number; h: number } = { n, title, col: xs.indexOf(b.x), row: ys.indexOf(b.y), source: 'gpu/train-ads/figs.py pipeline_fig, box title "' + b.head + '"', x: b.x, y: b.y, w: b.w, h: b.h };
    if (/fine-tune/i.test(title)) {
      s.mark = true;
      const on = /^(.*?)\s+(on Verda GPUs)$/i.exec(title);
      if (on) { s.title = on[1]; s.sub = on[2]; } else if (verda) { s.sub = 'on Verda GPUs'; s.source += '; "on Verda GPUs": paper/sections (step 4a and caption of the figure)'; }
      // the caption of the figure says what is fine-tuned: "fine-tuning the video model on Verda cloud GPUs (4a)"
      if (s.sub && /^fine-tune$/i.test(s.title) && /fine-tuning the video model/i.test(secAll)) { s.title = 'Fine-tune the video model'; s.source += '; "the video model": caption of the figure in paper/sections ("fine-tuning the video model on Verda cloud GPUs (4a)")'; }
      s.source += '; machines in ' + MACH;
    }
    if (/none passes/i.test(b.body)) { s.sub = 'none passed yet'; s.source += '; "none passed yet": its body "20 candidates: none passes / the base model is served"'; }
    else if (/\(none yet\)/i.test(b.body)) { s.sub = 'none yet'; s.source += '; "none yet": its body "(none yet)"'; }
    return s;
  });
  // the names the presenter uses are those of the pitch drawing of the same figure (gpu/train-ads/figs_slide.py -> figs/pipeline_slide.png):
  // same eight boxes at the same places. Its Verda line carries the totals of machines.json; they are read here, never typed.
  let slideSource = '';
  try {
    const SL = join(REPO, 'gpu/train-ads/figs_slide.py'), sp = readFileSync(SL, 'utf8'), tot = mj.totals ?? {};
    for (const m of sp.matchAll(/\bbox\(X\[(\d)\], (Y[TB]), '([^']*)', f?(['"])(.*?)\4/g)) {
      const s = steps.find((q) => q.col === +m[1] && q.row === (m[2] === 'YT' ? 0 : 1));
      if (!s) continue;
      s.title = m[3]; s.source = 'gpu/train-ads/figs_slide.py box "' + m[3] + '" (number ' + s.n + ': the same box in gpu/train-ads/figs.py pipeline_fig)' + (s.sub ? '; "' + s.sub + '": ' + (s.source.split('"' + s.sub + '": ')[1] ?? 'figs.py') : '');
      if (s.mark) {
        const line = m[5].split('\\n').find((l) => /\{T\[/.test(l));
        const filled = line?.replace(/\{T\['(\w+)'\]\}/g, (_, k) => (tot[k] === undefined ? '?' : String(tot[k])));
        if (filled && !filled.includes('?')) { s.sub = filled.split(/\s*·\s*/).join('\n'); s.source = 'gpu/train-ads/figs_slide.py box "' + m[3] + '"; numbers: ' + MACH + ' totals (gpus, gpu_hours_rented)'; }
      }
      slideSource = 'names: gpu/train-ads/figs_slide.py (figs/pipeline_slide.png); ';
    }
  } catch { gaps.push('no gpu/train-ads/figs_slide.py: the pipeline page keeps the step names of the paper figure'); }
  if (/H100/i.test(JSON.stringify(steps))) throw new Error('a step names H100');
  const at = (x: number, y: number) => steps.find((s) => x >= s.x - 0.05 && x <= s.x + s.w + 0.05 && y >= s.y - 0.05 && y <= s.y + s.h + 0.05)?.n;
  let arrows = [...fn.matchAll(/\barr\(([^,;]+), ([^,;]+), ([^,;]+), ([^,;)]+)(, [A-Z]+)?/g)].map((m) => ({ from: at(num(m[1]), num(m[2])) ?? '', to: at(num(m[3]), num(m[4])) ?? '', dashed: !!m[5] })).filter((a) => a.from && a.to && a.from !== a.to);
  let arrowSource = 'gpu/train-ads/figs.py pipeline_fig, arr(...)';
  const env = [...secAll.matchAll(/\\begin\{figure\}[\s\S]*?\\end\{figure\}/g)].map((m) => m[0]).find((b) => b.includes('\\label{fig:pipeline}') && b.includes('tikzpicture'));
  if (env) {
    const ids: Record<string, string> = {};
    for (const m of env.matchAll(/\\node\[[^\]]*\]\s*\((\w+)\)\s*\{\{[^{}]*?(\d+[a-z]?)\./g)) ids[m[1]] = m[2];
    const tz = [...env.matchAll(/\\draw\[arr(, dashed)?\]\s*\((\w+)\)\s*--\s*\((\w+)\)/g)].map((m) => ({ from: ids[m[2]] ?? '', to: ids[m[3]] ?? '', dashed: !!m[1] })).filter((a) => steps.some((s) => s.n === a.from) && steps.some((s) => s.n === a.to));
    if (tz.length >= 4) { arrows = tz; arrowSource = 'paper/sections (tikz figure with \\label{fig:pipeline}), \\draw[arr]'; }
  }
  if (steps.length >= 4) pipeline = { steps: steps.map(({ x, y, w, h, ...s }) => s), arrows, gpus: Object.entries(types).map(([type, machines]) => ({ type, machines })), source: slideSource + 'steps: ' + FIGS.replace(REPO + '/', '') + ' (the script that draws figs/pipeline.png); arrows: ' + arrowSource + '; machines: ' + MACH };
  else gaps.push('pipeline_fig in gpu/train-ads/figs.py has no boxes: Figure 2 stays a picture');
} catch (e) { gaps.push('pipeline steps not read (' + String(e).slice(0, 80) + '): Figure 2 stays a picture'); }

// ---- the number said over Figure 1: on how many held-out product photos the chosen shot beats the handheld shot
const PROOF = '/bulk3/runs/arctichack/learn/ads-round2-policy/proof/slide.json';
let proof: { up: number; of: number; what: string; limits: string; source: string } | null = null;
try {
  const sl = JSON.parse(readFileSync(PROOF, 'utf8'));
  if (sl.headline?.up > 0 && sl.headline?.of > 0) proof = { up: sl.headline.up, of: sl.headline.of, what: sl.what ?? '', limits: sl.limits ?? '', source: PROOF + ' headline (' + (sl.headline.source ?? '') + ')' };
} catch { gaps.push('no ' + PROOF + ': the station keeps the cover numbers'); }

const json = {
  generatedAt: new Date().toISOString(),
  pdf: 'paper/paper.pdf', pdfMtime, pages,
  title: titleShown, titleShort: titleShown.split(':')[0], authors: authorsShown, affiliation,
  abstract: texMatchesPdf ? abstract : abstractShown.split(/(?<=[.?!])\s+(?=[A-Z])/).slice(0, 2).join(' '), abstractFull: texMatchesPdf ? abstractFull : abstractShown,
  findings,
  page1: { img: URL + '/' + p1png.split('/').pop(), w: p1.w, h: p1.h, source: 'paper/paper.pdf page 1 (pdftoppm, ' + PAGE_PX + ' px tall)' },
  figure,
  spread, proof, pipeline,
  source: { title: 'paper/paper.tex, checked against page 1 of paper/paper.pdf', abstract: texMatchesPdf ? 'paper/sections/abstract.tex (same words as page 1 of paper/paper.pdf)' : 'paper/paper.pdf page 1', findings: SRC, pages: 'pdfinfo paper/paper.pdf', figure: 'paper/ONE-PAGER.md, paper/sections/*.tex' },
  gaps,
};
writeFileSync(OUT, JSON.stringify(json, null, 2) + '\n');
console.log(JSON.stringify({ out: OUT, pages, title: titleShown, authors: authorsShown, findings: findings.map((f) => [f.big, f.text, f.quote, f.rects.length]), page1: p1, figure: figure && { img: figure.img, page: figure.page, number: figure.number }, spread: spread.map((s) => [s.label, s.number, s.page, s.img, s.w, s.h]), proof: proof && [proof.up, proof.of], gaps }, null, 1));
