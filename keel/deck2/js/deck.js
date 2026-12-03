/* keel deck2: slides, keys, overlays. Text is the backdrop; he says the details. */
(function () {
'use strict';
const D = window.DECK, S = D.steps, qs = new URLSearchParams(location.search), STILL = qs.has('still');
const $ = id => document.getElementById(id), stage = $('stage'), slide = $('slide'), proofEl = $('proof'), qaEl = $('qa');
const esc = s => String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const ARROW = '<svg class="arr" viewBox="0 0 56 24" aria-hidden="true"><path d="M2 12h50M41 3l11 9-11 9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const pairH = p => !p ? '' : '<div class="pair">' + (p.base ? '<span class="base">' + esc(p.base) + '</span>' : '') + (p.base && p.ours ? ARROW : '') + (p.ours ? '<span class="ours">' + esc(p.ours) + '</span>' : '') + '</div>';
const rowsH = rows => '<div class="rows">' + rows.map(r => '<div class="row">' + (r.pair ? pairH(r.pair) : '<span class="txt">' + esc(r.text) + '</span>') + '<span class="what">' + esc(r.what) + '</span></div>').join('') + '</div>';
const headH = s => { const h = esc(s.head); return s.num && h.indexOf(esc(s.num)) >= 0 ? h.replace(esc(s.num), '<span class="ours">' + esc(s.num).replace(/ /g, '&nbsp;') + '</span>') : h; };
function html(s) {
  const col = x => '<div class="col">' + x + '</div>';
  switch (s.kind) {
    case 'title': return col('<h1 class="mega grad">' + esc(s.head) + '</h1><p class="sub">' + esc(s.sub) + '</p>');
    case 'hero': return col('<div class="hero grad">' + esc(s.hero || '') + '</div><p class="sub">' + esc(s.sub) + '</p>');
    case 'heropair': return col(pairH(s.pair) + '<p class="sub">' + esc(s.sub) + '</p>');
    case 'stop2': return col(s.heads.map(h => '<h2 class="grad">' + headH(h) + '</h2>').join(''));
    case 'stop': return col('<h2 class="grad">' + headH(s) + '</h2>' + pairH(s.pair));
    case 'chart': return col('<h2 class="grad">' + esc(s.head) + '</h2><p class="sub">' + (s.lines || [s.sub]).map(esc).join('<br>') + '</p>');
    case 'live': return col('<h1 class="grad">' + esc(s.head) + '</h1>');
    case 'end': return col('<h1 class="mega grad">' + esc(s.head) + '</h1>' + (s.sub ? '<p class="sub">' + esc(s.sub) + '</p>' : s.url ? '<p class="url">' + esc(s.url) + '</p>' : ''));
  }
  return '';
}
/* chart numbers float above their columns: projected from the scene every frame */
const labels = $('labels');
function chartLabels(s) {
  if (!s || s.kind !== 'chart') { labels.innerHTML = ''; labels.className = ''; return; }
  labels.innerHTML = s.groups.map((g, gi) => (g.base == null ? '' : '<b class="base" data-a="c' + gi + 'base">' + esc(g.base_t) + '</b>') + (g.ours == null ? '' : '<b class="ours" data-a="c' + gi + 'ours">' + esc(g.ours_t) + '</b>') + (g.ratio ? '<em data-a="r' + gi + '">' + esc(g.ratio) + '</em>' : '') + '<span data-a="g' + gi + '">' + esc(g.label) + '</span>').join('');
  placeLabels(); labels.className = 'on';
}
function placeLabels() { const k = Math.min(innerWidth / 1920, innerHeight / 1080); labels.style.setProperty('--k', k); for (const el of labels.children) { const p = KEELSCENE.project(el.dataset.a); if (p) el.style.transform = 'translate(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px) translate(' + (el.tagName === 'EM' ? '0,-50%' : el.tagName === 'B' ? '-50%,-100%' : '-50%,0') + ')'; } }
const proofH = list => !list || !list.length ? '' : list.map(p => '<div class="p"><span class="id">' + esc(p.id) + '</span><span class="fig">' + esc(p.fig) + '</span><span class="eq">' + esc(p.eq) + '</span></div>').join('') + '<div class="run">bash claims/run.sh &lt;id&gt;</div>';

const clipEl = $('clip'); let clipOn = -1, pairOn = qs.has('pair') && !!D.paircard;
let i = Math.max(0, Math.min(S.length - 1, (parseInt(qs.get('step') || '1', 10) || 1) - 1)), proofOn = qs.has('proof'), qi = qs.has('qa') ? Math.max(0, (parseInt(qs.get('qa'), 10) || 1) - 1) : -1, swapT = 0;
function paint() {
  const s = S[i]; slide.className = s.kind; slide.innerHTML = html(s); chartLabels(s);
  const hp = slide.querySelector('.heropair .pair'); if (hp && hp.scrollWidth > 830) hp.style.fontSize = Math.floor(parseFloat(getComputedStyle(hp).fontSize) * 830 / hp.scrollWidth) + 'px';
  const cl = (s.clips || [])[clipOn]; if (cl) { if (clipEl.dataset.src !== cl) { clipEl.dataset.src = cl; clipEl.innerHTML = '<video src="' + cl + '" autoplay loop muted playsinline></video>'; } clipEl.className = 'on'; } else { clipEl.className = ''; clipEl.innerHTML = ''; clipEl.dataset.src = ''; clipOn = -1; }
  const pl = pairOn ? D.paircard.proof : qi >= 0 ? D.qa[qi].proof : s.proof; proofEl.innerHTML = proofH(pl); proofEl.className = proofOn && pl && pl.length ? 'on' : '';
  if (pairOn) { const c = D.paircard; document.body.classList.add('qa'); qaEl.className = 'on pc'; qaEl.innerHTML = '<div class="qcard">' + pairH(c.pair) + '<p class="sub">' + esc(c.sub) + (c.first ? '<br>First time on the ticket: ' + esc(c.first) : '') + '</p></div>'; }
  else if (qi >= 0) { const c = D.qa[qi]; document.body.classList.add('qa'); qaEl.className = 'on' + (proofOn && pl && pl.length ? ' wp' : ''); qaEl.innerHTML = '<div class="qcard"><div class="n">Q ' + (qi + 1) + ' / ' + D.qa.length + '</div><h2 class="grad">' + esc(c.q) + '</h2>' + rowsH(c.rows || []) + '</div>'; } else { qaEl.className = ''; document.body.classList.remove('qa'); }
}
/* speaker notes: N opens a second window with the script's words for this step; it follows the deck and takes the same keys */
let nw = null, clock0 = 0;
const secs = c => { const m = /(\d+):(\d\d)/.exec(c || ''); return m ? +m[1] * 60 + +m[2] : 0; }, mmss = t => Math.floor(t / 60) + ':' + ('0' + Math.floor(t % 60)).slice(-2);
const label = s => s ? (s.hero || s.head || (s.heads && s.heads.map(h => h.head).join(' ')) || s.id) : '';
const NCSS = 'html,body{margin:0;background:#070709;color:#fff;font-family:Geist,system-ui,sans-serif;-webkit-font-smoothing:antialiased}#n{padding:36px 44px;max-width:1100px}' +
  'header{display:flex;align-items:baseline;gap:22px;padding-bottom:22px;border-bottom:1px solid rgba(255,255,255,.1)}header b{font-size:22px;color:#8b8e97;font-weight:500}header span{font-size:30px;font-weight:600;flex:1}' +
  '#clk{font-style:normal;font-size:44px;font-weight:600;font-variant-numeric:tabular-nums;color:#4be39a}' +
  '.c{font-size:20px;color:#8b8e97;margin:30px 0 10px}p{font-size:34px;line-height:1.38;margin:0;max-width:30em}footer{margin-top:40px;padding-top:20px;border-top:1px solid rgba(255,255,255,.1);font-size:22px;line-height:1.4;color:#8b8e97}';
function notesOpen() {
  if (nw && !nw.closed) { nw.close(); nw = null; return; }
  nw = window.open('', 'keelnotes', 'width=1000,height=760'); if (!nw) return;
  nw.document.open(); nw.document.write('<!doctype html><meta charset="utf-8"><title>keel: notes</title><style>' + NCSS + '</style><div id="n"></div>'); nw.document.close();
  nw.document.addEventListener('keydown', onKey); notesPaint();
}
function notesPaint() {
  if (!nw || nw.closed) return; const el = nw.document.getElementById('n'); if (!el) return;
  const s = S[i], nx = S[i + 1];
  el.innerHTML = '<header><b>' + (i + 1) + ' / ' + S.length + '</b><span>' + esc(label(s)) + '</span><i id="clk"></i></header>' +
    ((s.notes || []).map(r => '<div class="c">' + esc(r.clock) + ' · ' + esc(r.screen) + '</div><p>' + esc(r.say) + '</p>').join('') || '<div class="c">no words on this step</div>') +
    (nx ? '<footer>Next: ' + esc(label(nx)) + (nx.notes && nx.notes[0] ? '. ' + esc(nx.notes[0].say.slice(0, 110)) : '') + '</footer>' : '');
  tick();
}
function tick() { if (!nw || nw.closed) return; const c = nw.document.getElementById('clk'); if (c) c.textContent = clock0 ? mmss((Date.now() - clock0) / 1000) : '0:00'; }
setInterval(tick, 500);
function go(n, instant) {
  n = Math.max(0, Math.min(S.length - 1, n)); if (n === i && !instant) return; if (!instant && !clock0 && n > i) clock0 = Date.now() - 1000 * secs(S[n].notes && S[n].notes[0] && S[n].notes[0].clock); i = n; clipOn = -1; notesPaint();
  KEELSCENE.setStep(S[i].id, instant);
  clearTimeout(swapT);
  if (instant || STILL) { paint(); return; }
  slide.classList.add('out'); labels.className = ''; swapT = setTimeout(() => { paint(); slide.classList.add('out'); void slide.offsetWidth; slide.classList.remove('out'); }, 430);
  try { history.replaceState(null, '', '?step=' + (i + 1) + (qs.has('lite') ? '&lite=1' : '') + (qs.has('present') ? '&present=1' : '')); } catch (e) {}
}
function fit() { const k = Math.min(innerWidth / 1920, innerHeight / 1080); stage.style.transform = 'scale(' + k + ') translate(-50%,-50%)'; }
addEventListener('resize', fit);
let first = qs.has('present');
addEventListener('keydown', onKey);
function onKey(e) {
  const k = e.key;
  if (first) { first = false; if (!nw) { notesOpen(); if (k !== 'f' && k !== 'F') { e.preventDefault(); return; } } }
  if (k === 'n' || k === 'N') { notesOpen(); return; }
  if (k === 't' || k === 'T') { clock0 = Date.now(); tick(); return; }
  if (k === 'f' || k === 'F') { const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); if (p && p.catch) p.catch(() => {}); return; }
  if (k === 'Enter') { proofOn = !proofOn; paint(); e.preventDefault(); return; }
  if (k === 'q' || k === 'Q') { qi = qi >= 0 ? -1 : 0; pairOn = false; paint(); return; }
  if ((k === 'p' || k === 'P') && D.paircard) { pairOn = !pairOn; qi = -1; paint(); return; }
  if (k === 'v' || k === 'V') { clipOn = clipOn + 1 >= (S[i].clips || []).length ? -1 : clipOn + 1; paint(); return; }
  if (k === 'Escape') { qi = -1; proofOn = false; clipOn = -1; pairOn = false; paint(); return; }
  const fwd = k === 'ArrowRight' || k === ' ' || k === 'PageDown', back = k === 'ArrowLeft' || k === 'PageUp';
  if (pairOn) { if (fwd || back) { pairOn = false; paint(); e.preventDefault(); } return; }
  if (qi >= 0) { if (fwd) qi = (qi + 1) % D.qa.length; else if (back) qi = (qi + D.qa.length - 1) % D.qa.length; else if (/^[1-9]$/.test(k) && +k <= D.qa.length) qi = +k - 1; else return; paint(); e.preventDefault(); return; }
  if (fwd) { go(i + 1); e.preventDefault(); } else if (back) { go(i - 1); e.preventDefault(); } else if (k === 'Home') go(0); else if (k === 'End') go(S.length - 1);
}
let idleT = 0; addEventListener('mousemove', () => { document.body.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add('idle'), 1500); });
document.body.classList.add('idle');
KEELSCENE.onFrame(() => { if (labels.firstChild) placeLabels(); });
fit(); KEELSCENE.start(); go(i, true);
(document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => { const w = () => { if (!STILL || window.__sceneReady) window.__ready = true; else setTimeout(w, 50); }; w(); });
})();
