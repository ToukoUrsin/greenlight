/* keel deck engine: one 3D scene (js/scene.js), each press flies one level down the stack; text is a headline and a number.
   Every number comes from js/data.js (deck/build.py <- claims/claims.json). Present mode (?present=1) shows no chrome. */
(function () {
'use strict';
var D = window.DECK, Q = new URLSearchParams(location.search), STILL = Q.has('still'), PRESENT = Q.has('present');
var $ = function (s, r) { return (r || document).querySelector(s); };
function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function pad(n) { return (n < 10 ? '0' : '') + n; }
function pr(s, cls) { var p = String(s).split(' → '); return p.length < 2 ? '<span class="w">' + esc(s) + '</span>' : '<span class="b">' + esc(p[0]) + '</span><span class="ar"> → </span><span class="' + (cls === 'loss' ? 'ls' : 'k') + '">' + esc(p[1]) + '</span>'; }
function fitpx(t, w, max) { return Math.floor(Math.min(max, w / (0.59 * String(t).length))); }
if (Q.has('print')) { document.body.className = 'print'; D.steps.forEach(function (s, i) { var im = new Image(); im.src = 'shots/s' + pad(i + 1) + '.png'; document.body.appendChild(im); }); return; }
if (STILL) document.body.classList.add('still');
if (PRESENT) document.body.classList.add('present');
if (Q.has('lite')) document.body.classList.add('lite');   /* ?lite=1: cross-fades only, for a weak GPU */
var CH = ['', 'The verify loop', 'How is that possible', 'What we measured', 'Losses and the ask', 'The demo'];
var IX = {}; D.steps.forEach(function (s, i) { IX[s.id] = i; });

/* a slide is a headline, a number and one tiny label; the picture is the 3D scene behind it (js/scene.js) */
function nb(t) { return esc(t).replace(/(\d) (ms|s|CPU-s)\b/g, '$1 $2'); }
function col(r) { var p = String(r.pair).split(' → '); return '<div><h3>' + esc(r.name) + '</h3><p>' + esc(r.what) + '</p><b class="b">' + nb(p[0]) + '</b><i style="width:' + r.bar[0] + '%"></i><b class="k">' + nb(p[1] || '') + '</b><u style="width:' + r.bar[1] + '%"></u></div>'; }
function slide(s) {
  if (s.kind === 'title') return '<div class="tw"><h1>keel</h1><p class="sub">' + esc(s.head) + '</p></div>' + (s.repo ? '<div class="repo">' + (s.qr || '') + esc(s.repo) + '</div>' : '');
  if (s.kind === 'scale') return '<div class="sc"><h2>' + nb(s.head) + '</h2><div class="cols">' + s.rows.map(col).join('') + '</div>' + (s.line ? '<p class="grey">' + nb(s.line) + '</p>' : '') + '</div>';
  var hero = s.hero ? '<div class="hero' + (s.big ? ' big' : '') + '" style="font-size:' + (s.big ? (String(s.hero).length < 6 ? 320 : fitpx(s.hero, 1000, 150)) : fitpx(s.hero, 900, 104)) + 'px">' + pr(s.hero, s.cls) + '</div>' : '', h2 = s.big ? '<p class="sub2">' + nb(s.head) + '</p>' : '<h2>' + nb(s.head) + '</h2>';
  return '<div class="blk">' + (s.big ? hero + h2 : h2 + hero) + '</div>'; }

/* build */
var stage = $('#stage'), ST = [];
D.steps.forEach(function (s) { var e = el('div', 'st k-' + s.kind + ' s-' + s.id, slide(s)); stage.appendChild(e); ST.push(e); });
$('#fit').appendChild(el('div', 'brand', 'keel')); var OV = el('div'); OV.id = 'ov'; $('#fit').appendChild(OV);
$('#help').textContent = '→ next · ← back · Enter proof · X losses · Q questions · G chart · W notes window · F full screen';
function fit() { var s = Math.min(innerWidth / 1920, innerHeight / 1080), f = $('#fit'); f.style.transform = 'scale(' + s + ')'; f.style.left = (innerWidth - 1920 * s) / 2 + 'px'; f.style.top = (innerHeight - 1080 * s) / 2 + 'px'; }
addEventListener('resize', fit); fit();
var VIZ = {}; D.steps.forEach(function (s) { if (s.viz) VIZ[s.viz.k] = s.viz; });
var GL = !Q.has('lite') && window.K3 && window.K3.init($('#gl'), STILL, +(Q.get('res') || 1), VIZ);
if (!GL) document.body.classList.add('no3d');

/* state */
var cur = -1, t0 = null, proofOn = false, proofIx = 0, notesOn = Q.has('notes'), notesWin = null;
function place() { ST.forEach(function (e, i) { e.classList.toggle('on', i === cur); }); document.body.setAttribute('data-kind', D.steps[cur].kind); document.body.setAttribute('data-step', D.steps[cur].id); }
function mmss(s) { return Math.floor(s / 60) + ':' + pad(s % 60); }
function elapsed() { return t0 ? Math.floor((Date.now() - t0) / 1000) : 0; }
function go(i, first) { i = Math.max(0, Math.min(D.steps.length - 1, i)); if (i === cur) return; if (!first && t0 === null) t0 = Date.now();
  var s = D.steps[i]; cur = i; proofIx = 0; place();
  if (GL) { window.K3.go(s.cam || 'out', STILL || !!first); window.K3.dim(s.dim == null ? 1 : s.dim); }
  closeOv();
  try { history.replaceState(null, '', '#' + (i + 1)); } catch (e) {}
  hud(); proof(); notes(); }
function hud() { var s = D.steps[cur]; $('#hc').textContent = s.ch + '/5 ' + CH[s.ch]; $('#hs').textContent = 'step ' + (cur + 1) + '/' + D.steps.length; var e = elapsed(), t = $('#tm'); t.textContent = mmss(e); t.className = e >= D.total ? 'over' : ''; post(); }
var proofIds = null;
function proof() { var p = $('#proof'), s = D.steps[cur], ids = proofIds || s.proofs || []; p.classList.toggle('show', proofOn && ids.length > 0); if (!proofOn || !ids.length) return; var c = D.proof[ids[proofIx % ids.length]] || {};
  p.innerHTML = '<div class="pk"><span>Proof · ' + (proofIx % ids.length + 1) + ' of ' + ids.length + '</span><span>↑ ↓ · esc</span></div><div class="id">' + esc(c.id) + '</div><div class="sh">' + esc(c.short) + '</div>' +
    (c.base || c.ours ? '<div class="nv">' + pr((c.base || '–') + ' → ' + (c.ours || '–')) + ' <small>' + esc(c.unit) + '</small></div>' : '') +
    '<dl>' + (c.eq && c.eq !== '-' ? '<dt>Outputs equal</dt><dd>' + esc(c.eq) + '</dd>' : '') + '<dt>Claim</dt><dd>' + esc(c.claim) + '</dd><dt>Result file</dt><dd class="m">' + esc(c.file || '–') + '</dd><dt>Recompute from raw data</dt><dd><div class="cmd">$ ' + esc(c.rerun) + '</div></dd><dt>Measured</dt><dd>' + esc(c.at) + ' · ' + esc(c.verdict) + '</dd>' +
    (D.repo ? '<dt>Repository</dt><dd class="m">' + esc(D.repo) + '</dd>' : '') + '</dl>' +
    '<div class="ls">' + ids.map(function (x, j) { return j === proofIx % ids.length ? '<b>▸ ' + esc(x) + '</b>' : '&nbsp; ' + esc(x); }).join('<br>') + '</div>'; }
function notes() { var n = $('#notes'), s = D.steps[cur]; n.classList.toggle('show', notesOn); if (notesOn) n.innerHTML = s.say.map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('') + '<div class="do">' + esc(s.do) + ' · ' + s.secs + ' s</div>'; }
function post() { if (!notesWin || notesWin.closed) return; var s = D.steps[cur], nx = D.steps[cur + 1], b = 0; for (var j = 0; j <= cur; j++) b += D.steps[j].secs;
  notesWin.postMessage({ type: 'keel', i: cur + 1, of: D.steps.length, ch: s.ch, chName: CH[s.ch], title: s.title, say: s.say, act: s.do, secs: s.secs, due: b, next: nx ? nx.title : '', nextLine: nx ? nx.say[0] : '', elapsed: elapsed(), total: D.total, started: t0 !== null }, '*'); }
function toast(t) { var e = $('#toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(function () { e.classList.remove('show'); }, 3500); }
/* overlays: not part of the 3:00 path */
var ovKind = null, qi = 0, castT = null, backTo = null;
function closeOv() { if (castT) { clearTimeout(castT); castT = null; } ovKind = null; OV.className = ''; OV.innerHTML = ''; }
function openOv(kind, html) { closeOv(); ovKind = kind; OV.innerHTML = html; OV.className = 'show'; }
function showQa() { var q = D.qa[qi] || { q: '', a: [] };
  openOv('qa', '<div class="tag">Questions · 1-' + D.qa.length + ' or ↑ ↓ · Enter = proof · Esc</div><div class="qa"><ol>' + D.qa.map(function (x, j) { return '<li class="' + (j === qi ? 'on' : '') + '"><i>' + (j + 1) + '</i><span>' + esc(x.q) + '</span></li>'; }).join('') +
    '</ol><div class="ans' + (q.a.join(' ').length > 420 ? ' long' : '') + '"><h3>' + esc(q.q) + '</h3>' + q.a.map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('') + '<small>' + esc((q.proofs || []).join(' · ')) + '</small></div></div>'); }
function showGfx() { var s = D.steps[cur]; if (!s.g || !D.gfx[s.g]) return toast('No chart for this step'); openOv('g', D.gfx[s.g]); }
function playCast(c) { openOv('clip', '<div class="tag">Terminal take · ' + esc(c.name) + (c.title ? ' · ' + esc(c.title) : '') + ' · V or Esc closes</div><div class="term"><pre></pre></div>');
  var pre = OV.querySelector('pre'), lines = [''], cr = false, i = 0, shown = 0;
  function put(s) { s = s.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b[=>()][0-9A-Za-z]?/g, '');
    for (var j = 0; j < s.length; j++) { var ch = s[j]; if (ch === '\n') { lines.push(''); cr = false; } else if (ch === '\r') cr = true; else { if (cr) { lines[lines.length - 1] = ''; cr = false; } lines[lines.length - 1] += ch; } } }
  function draw() { pre.textContent = lines.slice(-24).join('\n'); }
  function step() { if (ovKind !== 'clip') return; put(c.cast[i][1]); shown = c.cast[i][0]; i++; draw(); if (i < c.cast.length) castT = setTimeout(step, Math.min(1200, Math.max(0, (c.cast[i][0] - shown) * 1000))); }
  if (STILL) { c.cast.forEach(function (e) { put(e[1]); }); draw(); } else step(); }
function playVideo(src, tag) { openOv('clip', '<div class="tag">' + esc(tag) + '</div><div class="clipv"><video src="' + src + '" muted playsinline autoplay controls></video></div>'); }
function key(k) {
  var lk = k.length === 1 ? k.toLowerCase() : k;
  if (ovKind) {
    if (ovKind === 'qa') { var n = D.qa.length;
      if (/^[1-9]$/.test(k) && +k <= n) { qi = +k - 1; return showQa(); }
      if (proofOn && (k === 'ArrowDown' || k === 'ArrowUp')) { var L2 = proofIds.length; proofIx = (proofIx + (k === 'ArrowDown' ? 1 : L2 - 1)) % L2; return proof(); }
      if (k === 'ArrowDown') { qi = (qi + 1) % n; return showQa(); }
      if (k === 'ArrowUp') { qi = (qi + n - 1) % n; return showQa(); }
      if (k === 'Enter') { var ids = (D.qa[qi].proofs || []).filter(function (x) { return D.proof[x]; }); if (ids.length) { proofIds = ids; proofIx = 0; proofOn = !proofOn; proof(); } return; } }
    if (k === 'Escape' || lk === 'x' || lk === 'q' || lk === 'g' || lk === 'v' || lk === 'd' || k === 'ArrowRight' || k === 'ArrowLeft' || k === ' ') { proofOn = false; proofIds = null; proof(); return closeOv(); }
    if (ovKind !== 'qa') return; return; }
  if (lk === 'q') { if (!D.qa.length) return toast('No question cards'); return showQa(); }
  if (lk === 'g') return showGfx();
  if (lk === 'v') { var cl = D.clips[D.steps[cur].clip]; if (!cl) return toast('No terminal take for this step'); return cl.video ? playVideo(cl.video, 'Terminal take · ' + cl.name + ' · V or Esc closes') : playCast(cl); }
  if (lk === 'x') { if (D.gfx.losses) return openOv('g', D.gfx.losses); return toast('No losses chart in the deck'); }
  if (lk === 'd') { if (D.demo.video) return playVideo(D.demo.video, 'The demo pair, recorded · left plain Boat, right keel · D or Esc closes'); return toast('No recording in the deck yet (live/demo/pair.mp4, then python3 deck/build.py)'); }
  if (proofOn && (k === 'ArrowDown' || k === 'ArrowUp')) { var L = (proofIds || D.steps[cur].proofs).length || 1; proofIx = (proofIx + (k === 'ArrowDown' ? 1 : L - 1)) % L; return proof(); }
  if (k === 'Escape') { proofOn = false; notesOn = false; proof(); return notes(); }
  if (k === 'Enter') { proofOn = !proofOn; return proof(); }
  if (k === 'ArrowRight' || k === ' ' || k === 'PageDown' || k === 'ArrowDown') { proofOn = false; return go(cur + 1); }
  if (k === 'ArrowLeft' || k === 'PageUp' || k === 'ArrowUp' || k === 'Backspace') { proofOn = false; return go(cur - 1); }
  if (k === 'Home') return go(0); if (k === 'End') return go(D.steps.length - 1);
  if (/^[1-5]$/.test(k)) { for (var j = 0; j < D.steps.length; j++) if (D.steps[j].ch === +k) return go(j); }
  k = k.toLowerCase();
  if (k === 'n') { notesOn = !notesOn; return notes(); }
  if (k === 'w') { notesWin = window.open('notes.html', 'keelnotes', 'width=900,height=700'); setTimeout(post, 600); return; }
  if (k === 't') { t0 = null; return hud(); }
  if (k === 'f') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); return; }
  if (k === 'l') { var u = Q.get('live') || (function () { try { return localStorage.getItem('keel_live'); } catch (e) { return null; } })(); if (u) window.open(u, 'keellive'); else toast('Live pair: switch to the terminals (bash live/demo.sh). Or open the deck with ?live=<url>'); return; }
}
addEventListener('keydown', function (e) { if (e.metaKey || e.ctrlKey || e.altKey) return; key(e.key); if ([' ', 'ArrowUp', 'ArrowDown', 'PageDown', 'PageUp'].indexOf(e.key) >= 0) e.preventDefault(); });
addEventListener('message', function (e) { var d = e.data || {}; if (d.type === 'notes-key') key(d.key); if (d.type === 'notes-ready') post(); });
setInterval(hud, 1000);
if (Q.get('auto')) setInterval(function () { go(cur + 1); }, +Q.get('auto'));   /* rehearsal: ?auto=4000 walks the steps by itself */
var start = parseInt(Q.get('step') || (location.hash || '').slice(1) || '1', 10) - 1;
if (Q.has('proof')) proofOn = true;
var OPEN = Q.get('ov');
if (STILL) go(start || 0, true); else { requestAnimationFrame(function () { requestAnimationFrame(function () { go(start || 0, true); }); }); }
if (OPEN) setTimeout(function () { key(OPEN); }, STILL ? 0 : 400);
window.KEEL = { go: go, key: key };
})();
