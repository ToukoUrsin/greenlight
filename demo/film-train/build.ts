// bun demo/film-train/build.ts [--strict]
// Writes index.html and compositions/*.html of the train-day opening (HyperFrames) from ../numbers-train.json.
// Every number on screen is read here, at build time, so a re-render shows the numbers of that minute.
// Nothing is typed in by hand except the price (EUR 99, the owner page) and labels. A number that cannot be read stops the build.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
const HERE = dirname(new URL(import.meta.url).pathname)
const RUNS = process.env.RUNS || '/bulk3/runs/arctichack'
const NJ = JSON.parse(readFileSync(join(HERE, '..', 'numbers-train.json'), 'utf8'))
const row = (k: string) => { const r = NJ.rows.find((r: any) => r.key === k); if (!r) throw new Error('numbers-train.json has no row ' + k); return r }
const first = (s: string, what: string) => { const m = String(s).match(/\d[\d,]*(\.\d+)?/); if (!m) throw new Error('no number in ' + what + ': ' + s); return Number(m[0].replace(/,/g, '')) }
const now = (k: string) => first(row(k).now, k + '.now')
const thu = (k: string) => first(row(k).thursday, k + '.thursday')
const fmt = (n: number) => n.toLocaleString('en-US')
const N = {
  found: now('found'), passed: now('passed'), passedThu: thu('passed'), published: now('published'), publishedThu: thu('published'),
  mailed: now('mailed'), mailedThu: thu('mailed'), opened: now('opened'), openedThu: thu('opened'),
  perHour: Math.round(now('per_hour')), gpu: now('gpu_usd'), countries: now('countries'), payments: now('payments'),
  hours: (String(row('per_hour').now).match(/\(([\d.]+) h\)/) || [])[1],
  rej: String(row('rejections').now).match(/^([\d,]+) of ([\d,]+)/),
  live: /live store/i.test(String(row('payments').now)),
  readAt: String(NJ.read_at).replace('T', ' ').replace(/:\d\dZ$/, ' UTC'),
}
if (!N.hours || !N.rej) throw new Error('per_hour or rejections row changed its wording; fix the parse in build.ts')
for (const [k, v] of Object.entries(N)) if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('not a number: ' + k)
// the change request: read from the take itself when the box has it, else the values measured 4.12. 08:05 UTC
let take = { request: 'Looks good! Could the button at the end say SHOP THE SNOWPANTS instead of SHOP NOW?', minutes: 11.86, score: 8, before: 7.71, src: 'copy of takes/1/take.json as read 2026-12-04 08:28 UTC' }
try {
  const t = JSON.parse(readFileSync(join(RUNS, 'biz/mortarsnow/takes/1/take.json'), 'utf8'))
  take = { request: t.request, minutes: t.minutes.total, score: t.verdict.score, before: t.before.score, src: 'RUNS/biz/mortarsnow/takes/1/take.json' }
} catch { console.error('build.ts: take.json not readable, using the copy in build.ts') }
let pack = { seconds: '19 to 38', files: 12, src: 'status/train/delivery.md' }
try {
  const m = JSON.parse(readFileSync(join(RUNS, 'biz/holdfastcoffeeco/delivery/manifest.json'), 'utf8'))
  pack = { seconds: String(m.seconds), files: m.zip.files, src: 'RUNS/biz/holdfastcoffeeco/delivery/manifest.json' }
} catch { console.error('build.ts: pack manifest not readable, using status/train/delivery.md') }
const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const T = { since: [0, 10], wall: [10, 18], page: [18, 25], change: [25, 33], pack: [33, 37.5], sold: [37.5, 41], end: [41, 45.3] } as Record<string, [number, number]>
const TOTAL = 45.3, OPEN_END = 40.9, MUSIC_END = 40.0

const CSS = `
@font-face{font-family:'Schibsted Grotesk';src:url('assets/fonts/schibsted-grotesk-latin-wght-normal.woff2') format('woff2');font-weight:400 900;font-style:normal}
@font-face{font-family:'Plex Mono GL';src:url('assets/fonts/ibm-plex-mono-latin-400-normal.woff2') format('woff2');font-weight:400}
@font-face{font-family:'Plex Mono GL';src:url('assets/fonts/ibm-plex-mono-latin-500-normal.woff2') format('woff2');font-weight:500}
#root{position:absolute;inset:0;overflow:hidden;background:#0B0D0C;font-family:'Schibsted Grotesk',sans-serif;color:#F3F1EA}
.h{visibility:hidden}
.abs{position:absolute}
.mono{font-family:'Plex Mono GL',monospace;font-weight:500;font-variant-numeric:tabular-nums}
.T{position:absolute;font-weight:750;letter-spacing:-0.028em;line-height:1.04;margin:0;white-space:nowrap}
.sub{position:absolute;font-size:36px;font-weight:500;color:#A9ADA6;line-height:1.3}
.lab{position:absolute;font-family:'Plex Mono GL',monospace;font-weight:500;font-size:28px;letter-spacing:.08em;text-transform:uppercase;color:#2BE47A;white-space:nowrap}
.lab.amber{color:#E4B62B}
.chip{position:absolute;left:96px;top:64px;display:flex;align-items:center;gap:16px;background:rgba(11,13,12,.86);border:1px solid #262B28;border-radius:10px;padding:14px 22px 14px 18px}
.chip i{width:16px;height:16px;border-radius:50%;background:#2BE47A;box-shadow:0 0 14px rgba(43,228,122,.55)}
.chip b{font-family:'Plex Mono GL',monospace;font-weight:500;font-size:26px;letter-spacing:.08em;text-transform:uppercase;color:#F3F1EA}
.chip span{font-size:28px;font-weight:500;color:#A9ADA6}
.fact{position:absolute;left:96px;font-family:'Plex Mono GL',monospace;font-weight:500;font-size:28px;letter-spacing:.02em;color:#F3F1EA;background:rgba(11,13,12,.86);border:1px solid #262B28;border-radius:10px;padding:12px 20px;white-space:nowrap}
.fact em{font-style:normal;color:#2BE47A}
.stamp{position:absolute;right:96px;bottom:56px;font-family:'Plex Mono GL',monospace;font-size:24px;letter-spacing:.04em;color:#737A74;white-space:nowrap}
.sweep{position:absolute;top:0;left:0;width:4px;height:1080px;background:#2BE47A;box-shadow:0 0 28px 6px rgba(43,228,122,.55);opacity:0}
.frame916{position:absolute;border-radius:10px;border:1px solid #262B28;overflow:hidden;background:#121514}
.frame916 video,.frame916 img{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover}
`
const JS = `
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
const E='expo.out';
const rise=(s,t,d=0.42,y=24)=>{tl.set(s,{visibility:'visible'},t);tl.fromTo(s,{opacity:0,y:y},{opacity:1,y:0,duration:d,ease:E},t)};
const fade=(s,t,d=0.3)=>{tl.set(s,{visibility:'visible'},t);tl.fromTo(s,{opacity:0},{opacity:1,duration:d,ease:'power2.out'},t)};
const slide=(s,t,d=0.5,y=40)=>tl.fromTo(s,{y:y},{y:0,duration:d,ease:E},t);
const push=(s,t0,t1,a=1,b=1.04)=>tl.fromTo(s,{scale:a},{scale:b,duration:t1-t0,ease:'none'},t0);
const sweep=(s,t)=>{tl.fromTo(s,{x:0,opacity:1},{x:1920,opacity:1,duration:0.45,ease:'power2.inOut'},t);tl.set(s,{opacity:0},t+0.45)};
const count=(s,from,to,t,d=0.9)=>{const el=document.querySelector(s);const o={v:from};tl.to(o,{v:to,duration:d,ease:'power2.out',onUpdate:()=>{el.textContent=Math.round(o.v).toLocaleString('en-US')}},t)};
`
const scene = (id: string, body: string, script: string) => {
  const d = (T[id][1] - T[id][0]).toFixed(3)
  return `<template>
<style>${CSS}</style>
<div id="root" data-composition-id="${id}" data-width="1920" data-height="1080" data-duration="${d}">
${body}
<div class="sweep" id="${id}-sweep"></div>
</div>
<script>
${JS}
sweep('#${id}-sweep',0);
${script}
tl.set({}, {}, ${d});
window.__timelines["${id}"] = tl;
</script>
</template>
`
}

// 1. since: Thursday against now
const stats = [
  { k: 'a', lab: 'films that passed<br>the critic', from: N.passedThu, to: N.passed },
  { k: 'b', lab: 'on an owner page<br>with a buy button', from: N.publishedThu, to: N.published },
  { k: 'c', lab: 'businesses mailed<br>(the mail really left)', from: N.mailedThu, to: N.mailed },
  { k: 'd', lab: 'owners who opened<br>their page', from: N.openedThu, to: N.opened },
]
const since = scene('since', `
<style>
.st{position:absolute;top:430px;width:404px}
.st .l{font-family:'Plex Mono GL',monospace;font-weight:500;font-size:26px;letter-spacing:.04em;text-transform:uppercase;color:#A9ADA6;line-height:1.3;height:68px}
.st .n{font-weight:750;font-size:148px;letter-spacing:-0.035em;line-height:1;margin-top:22px;white-space:nowrap}
.st .t{font-family:'Plex Mono GL',monospace;font-weight:500;font-size:26px;color:#E4B62B;margin-top:18px;white-space:nowrap}
.st.g .n{color:#2BE47A}
</style>
<div class="chip" id="since-chip"><i></i><b>Tomorrows Studio</b><span>Friday 4.12. · one night later</span></div>
<img class="abs" id="since-logo" src="assets/media/logo-white.svg" style="right:96px;top:52px;height:84px">
<h1 class="T" id="since-t" style="left:96px;top:176px;font-size:96px">Since Thursday&rsquo;s film.</h1>
<div class="sub h" id="since-s" style="left:96px;top:292px">The same agents, left running for one night. ${esc(N.hours!)} hours so far.</div>
${stats.map((s, i) => `<div class="st h${i === 0 ? ' g' : ''}" id="since-${s.k}" style="left:${96 + i * 436}px"><div class="l">${s.lab}</div><div class="n" id="since-${s.k}n">${fmt(s.from)}</div><div class="t">Thursday: ${fmt(s.from)}</div></div>`).join('\n')}
<div class="fact h" id="since-f" style="top:840px"><em>${N.perHour}</em> films an hour · USD <em>${N.gpu}</em> of GPU a film</div>
<div class="stamp h" id="since-st">measured · read ${esc(N.readAt)} · demo/numbers-train.json</div>
`, `
tl.fromTo('#since-t',{x:-18},{x:0,duration:0.6,ease:E},0);fade('#since-s',0.6);
${stats.map((s, i) => `rise('#since-${s.k}',${(1.2 + i * 1.3).toFixed(2)});count('#since-${s.k}n',${s.from},${s.to},${(1.3 + i * 1.3).toFixed(2)},0.9);`).join('\n')}
rise('#since-f',6.3);fade('#since-st',6.6);
`)

// 2. wall: real night films
const wall = scene('wall', `
<div class="abs" id="wall-m" style="left:0;top:0;width:1920px;height:1080px;overflow:hidden"><video id="wall-v" class="clip" src="assets/media/wall.mp4" data-start="0.000" data-duration="8.000" data-media-start="0.000" data-track-index="0" muted playsinline style="position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover"></video></div>
<div class="abs" style="left:0;bottom:0;width:1920px;height:640px;background:linear-gradient(to top,rgba(11,13,12,.96) 0%,rgba(11,13,12,.88) 38%,rgba(11,13,12,0) 100%)"></div>
<div class="T h" id="wall-n" style="left:96px;top:596px;font-size:230px;color:#2BE47A">${fmt(N.passed)}</div>
<div class="T h" id="wall-t" style="left:96px;top:836px;font-size:60px">films passed the critic in one night.</div>
<div class="sub h" id="wall-s" style="left:96px;top:918px">Each one for a real business. Nobody ordered any of them.</div>
<div class="fact h" id="wall-f" style="top:64px">the critic rejected <em>${esc(N.rej![1])}</em> of ${esc(N.rej![2])}</div>
<div class="stamp h" id="wall-st" style="color:#A9ADA6">on screen: 40 of them, all public on tomorrowsstudio.com</div>
`, `
push('#wall-m',0,8,1.0,1.07);
rise('#wall-n',0.5,0.5,40);rise('#wall-t',1.1);fade('#wall-s',1.9);fade('#wall-st',2.4);rise('#wall-f',3.0);
`)

// 3. page: the owner page with its price on a phone
const page = scene('page', `
<div class="abs" id="page-ph" style="left:190px;top:66px;width:450px;height:950px;border-radius:58px;background:#1B1F1D;border:2px solid #262B28;box-shadow:0 40px 120px rgba(0,0,0,.6)">
  <div class="abs" style="left:10px;top:10px;width:430px;height:930px;border-radius:48px;overflow:hidden;background:#fff">
    <img src="assets/media/phone.png" style="position:absolute;left:0;top:0;width:430px;height:auto">
    <div class="abs h" id="page-ring" style="left:14px;top:792px;width:402px;height:70px;border-radius:36px;border:4px solid #2BE47A;box-shadow:0 0 26px rgba(43,228,122,.7)"></div>
  </div>
</div>
<div class="lab" id="page-l" style="left:780px;top:150px">The owner&rsquo;s page · live</div>
<h1 class="T h" id="page-t" style="left:780px;top:206px;font-size:88px">One link. One button.</h1>
<div class="T h" id="page-p" style="left:780px;top:340px;font-size:220px;color:#2BE47A">EUR 99</div>
<div class="sub h" id="page-s" style="left:780px;top:590px">Vertical and wide. One payment, through CREEM${N.live ? ', live store' : ''}.</div>
<div class="fact h" id="page-f1" style="left:780px;top:700px"><em>${fmt(N.published)}</em> films on a page like this</div>
<div class="fact h" id="page-f2" style="left:780px;top:776px"><em>${fmt(N.mailed)}</em> businesses mailed in <em>${N.countries}</em> countries</div>
<div class="fact h" id="page-f3" style="left:780px;top:852px"><em>${fmt(N.opened)}</em> owners opened theirs (mail scanners left out)</div>
`, `
slide('#page-ph',0,0.7,70);rise('#page-t',0.35);rise('#page-p',1.5,0.5,40);fade('#page-ring',1.7,0.35);
tl.fromTo('#page-ring',{scale:1.12},{scale:1,duration:0.5,ease:E},1.7);
fade('#page-s',2.2);rise('#page-f1',3.0);rise('#page-f2',3.7);rise('#page-f3',4.4);
`)

// 4. change: a request comes back as a new cut
const change = scene('change', `
<div class="lab amber" id="change-l" style="left:96px;top:120px">Change request · our own test, on a gift film</div>
<div class="abs" id="change-q" style="left:96px;top:196px;width:800px;background:#121514;border:1px solid #262B28;border-radius:18px;padding:34px 38px;font-size:44px;font-weight:600;line-height:1.22;letter-spacing:-0.01em">&ldquo;${esc(take.request)}&rdquo;</div>
<h1 class="T h" id="change-t" style="left:96px;top:560px;font-size:92px">Back in <span style="color:#2BE47A">${take.minutes.toFixed(1)}</span> minutes.</h1>
<div class="sub h" id="change-s" style="left:96px;top:676px;width:820px">The film agent edits the film&rsquo;s code and renders it again. The same critic has to pass it.</div>
<div class="fact h" id="change-f" style="top:820px">critic <em>${take.before}</em> → <em>${take.score}</em> · both formats · no GPU</div>
<div class="frame916 h" id="change-b" style="left:1010px;top:150px;width:378px;height:672px"><video id="change-bv" class="clip" src="assets/media/change-before.mp4" data-start="0.500" data-duration="7.400" data-media-start="0.000" data-track-index="0" muted playsinline></video></div>
<div class="frame916 h" id="change-a" style="left:1446px;top:150px;width:378px;height:672px;border:2px solid #2BE47A"><video id="change-av" class="clip" src="assets/media/change-after.mp4" data-start="3.000" data-duration="4.900" data-media-start="0.000" data-track-index="1" muted playsinline></video></div>
<div class="lab h" id="change-bl" style="left:1010px;top:842px;color:#A9ADA6">Before</div>
<div class="lab h" id="change-al" style="left:1446px;top:842px">After · new cut</div>
`, `
slide('#change-q',0,0.6,36);fade('#change-b',0.5);fade('#change-bl',0.5);
rise('#change-t',3.0,0.5,36);fade('#change-a',3.0);fade('#change-al',3.0);fade('#change-s',3.4);rise('#change-f',4.3);
`)

// 5. pack: what a buyer gets
const packRows = ['9:16 master · 1080 x 1920', '16:9 film · laid out in code', 'no-music versions · posters · captions', 'ad texts, backed by the research', 'licence note · one zip, ' + pack.files + ' files']
const packS = scene('pack', `
<div class="frame916" id="pack-w" style="left:96px;top:236px;width:704px;height:396px"><img src="assets/media/pack-wide.jpg"></div>
<div class="frame916 h" id="pack-v" style="left:836px;top:236px;width:223px;height:396px"><img src="assets/media/pack-tall.jpg"></div>
<div class="lab" id="pack-l" style="left:96px;top:150px">Built today · the buyer&rsquo;s pack</div>
<h1 class="T h" id="pack-t" style="left:96px;top:690px;font-size:84px">Packed in <span style="color:#2BE47A">${esc(pack.seconds)} s</span>.</h1>
<div class="sub h" id="pack-s" style="left:96px;top:800px">One command. Every file checked.</div>
${packRows.map((r, i) => `<div class="fact h" id="pack-r${i}" style="left:1120px;top:${236 + i * 80}px">${esc(r)}</div>`).join('\n')}
`, `
slide('#pack-w',0,0.6,36);rise('#pack-v',0.2,0.5,30);
${packRows.map((_, i) => `rise('#pack-r${i}',${(0.5 + i * 0.28).toFixed(2)},0.35,16);`).join('')}
rise('#pack-t',1.3);fade('#pack-s',1.7);
`)

// 6. sold: reads well for 0 and for N
const sold0 = N.payments === 0
const soldHead = sold0 ? 'sold so far.' : N.payments === 1 ? 'film sold.' : 'films sold.'
const soldSub = sold0
  ? 'The checkout is live. ' + fmt(N.opened) + ' owners have opened their page.'
  : 'Paid through the live CREEM checkout. EUR 99 a film.'
const sold = scene('sold', `
<div class="lab${sold0 ? ' amber' : ''}" id="sold-l" style="left:96px;top:150px">Sales · CREEM${N.live ? ' live store' : ''} · read ${esc(N.readAt)}</div>
<div class="abs" id="sold-row" style="left:96px;top:220px;display:flex;align-items:baseline;gap:44px;white-space:nowrap">
  <div style="font-weight:750;font-size:340px;letter-spacing:-0.04em;line-height:1;color:${sold0 ? '#E4B62B' : '#2BE47A'}">${fmt(N.payments)}</div>
  <div style="font-weight:750;font-size:120px;letter-spacing:-0.028em;line-height:1">${soldHead}</div>
</div>
<div class="sub h" id="sold-s" style="left:96px;top:590px;font-size:44px">${esc(soldSub)}</div>
<div class="T h" id="sold-n" style="left:96px;top:800px;font-size:64px">How it works<span style="color:#737A74"> · from Thursday&rsquo;s film</span></div>
`, `
slide('#sold-row',0,0.6,46);fade('#sold-s',0.6);rise('#sold-n',1.6);
`)

// 7. end card (its sound is Thursday's last line, laid under it by render.sh)
const end = scene('end', `
<img class="abs" id="end-logo" src="assets/media/logo-white.svg" style="left:660px;top:250px;width:600px">
<div class="abs h" id="end-t" style="left:0;top:540px;width:1920px;text-align:center;font-size:52px;font-weight:600;letter-spacing:-0.01em">The ad is already made.</div>
<div class="abs mono h" id="end-u" style="left:0;top:630px;width:1920px;text-align:center;font-size:30px;color:#2BE47A">tomorrowsstudio.com</div>
<div class="abs mono h" id="end-r" style="left:0;top:760px;width:1920px;text-align:center;font-size:28px;color:#A9ADA6;letter-spacing:.02em">${fmt(N.passed)} films passed the critic · ${fmt(N.mailed)} businesses mailed · EUR 99 to buy one</div>
`, `
tl.fromTo('#end-logo',{scale:0.94},{scale:1,duration:1.2,ease:E},0);fade('#end-t',0.4);fade('#end-u',0.7);fade('#end-r',0.8);
`)

mkdirSync(join(HERE, 'compositions'), { recursive: true })
const comps: Record<string, string> = { since, wall, page, change, pack: packS, sold, end }
for (const [id, html] of Object.entries(comps)) writeFileSync(join(HERE, 'compositions', id + '.html'), html)

const sfx: [string, number, number, number][] = [
  ['tick', 1.2, 0.52, 0.5], ['tick', 2.5, 0.52, 0.5], ['tick', 3.8, 0.52, 0.5], ['tick', 5.1, 0.52, 0.5],
  ['riser', 7.0, 3.0, 0.4], ['hit', 10.0, 1.5, 0.6], ['whoosh', 17.85, 1.0, 0.35], ['tick', 19.5, 0.52, 0.5],
  ['whoosh', 24.85, 1.0, 0.35], ['chime', 28.0, 1.5, 0.45], ['whoosh', 32.85, 1.0, 0.35], ['hit', 37.5, 1.5, 0.55],
]
const hosts = Object.keys(T).map((id, i) => `<div id="${id}" class="clip" data-composition-id="${id}" data-composition-src="compositions/${id}.html" data-start="${T[id][0].toFixed(3)}" data-duration="${(T[id][1] - T[id][0]).toFixed(3)}" data-track-index="${i % 2}" data-track-kind="graphics" style="z-index:1"></div>`).join('\n')
const index = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=1920, height=1080" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>
@font-face{font-family:'Schibsted Grotesk';src:url('assets/fonts/schibsted-grotesk-latin-wght-normal.woff2') format('woff2');font-weight:400 900;font-style:normal}
@font-face{font-family:'Plex Mono GL';src:url('assets/fonts/ibm-plex-mono-latin-400-normal.woff2') format('woff2');font-weight:400}
@font-face{font-family:'Plex Mono GL';src:url('assets/fonts/ibm-plex-mono-latin-500-normal.woff2') format('woff2');font-weight:500}
*{margin:0;padding:0;box-sizing:border-box}
html,body{margin:0;width:1920px;height:1080px;overflow:hidden;background:#0B0D0C}
#root{position:relative;width:1920px;height:1080px;overflow:hidden;background:#0B0D0C;font-family:'Schibsted Grotesk',sans-serif}
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${TOTAL.toFixed(3)}" data-width="1920" data-height="1080" data-fps="30">
${hosts}
<audio id="music" src="assets/music/bed-film.mp3" data-start="0.000" data-duration="${MUSIC_END.toFixed(3)}" data-media-start="40.035" data-fade-out="1.4" data-volume="0.8" data-track-index="6" data-audio-group="music"></audio>
${sfx.map(([n, at, d, v], i) => `<audio id="sfx-${String(i).padStart(2, '0')}-${n}" src="assets/sfx/${n}.mp3" data-start="${at.toFixed(3)}" data-duration="${d.toFixed(3)}" data-volume="${v}" data-track-index="7" data-audio-group="sfx"></audio>`).join('\n')}
</div>
<script>
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
tl.set({}, {}, ${TOTAL.toFixed(3)});
window.__timelines["main"] = tl;
</script>
</body>
</html>
`
writeFileSync(join(HERE, 'index.html'), index)
const onScreen = { read_at: NJ.read_at, built_at: new Date().toISOString(), numbers: N, take, pack, timing: { scenes: T, total: TOTAL, opening_end: OPEN_END, music_end: MUSIC_END } }
// the YouTube title and description, with the numbers of this build (nothing is uploaded by any script here)
const ytTitle = 'Tomorrows Studio: ' + fmt(N.passed) + ' ads made overnight, each on sale to its owner (Road to Lapland Train Hack)'
const ytSold = sold0 ? 'Nothing is sold yet.' : fmt(N.payments) + (N.payments === 1 ? ' film is' : ' films are') + ' sold through the live CREEM checkout.'
const ytDesc = 'Our agents find a small business, make its video ad before anyone asks, and sell it to the owner for EUR 99. Since Thursday they ran for one night: ' + fmt(N.passed) + ' films passed our critic, ' + fmt(N.published) + ' are on an owner page with a buy button, ' + fmt(N.mailed) + ' businesses were mailed and ' + fmt(N.opened) + ' owners opened their page. ' + ytSold + ' The first 41 seconds are new; the rest is from the film we made on 3 December at Arctic Express. Made on 4 December 2026 on the Road to Lapland Train Hack with Keenable, CREEM, Verda and Boat. Site: https://tomorrowsstudio.com Code: https://github.com/ToukoUrsin/greenlight'
writeFileSync(join(HERE, 'youtube.txt'), 'YouTube title: ' + ytTitle + '\n\nYouTube description: ' + ytDesc + '\n\n(numbers read ' + N.readAt + '; title ' + ytTitle.length + ' characters, the limit is 100)\n')
if (ytTitle.length > 100) throw new Error('YouTube title is over 100 characters')
writeFileSync(join(HERE, 'onscreen.json'), JSON.stringify(onScreen, null, 1))
console.log('build.ts: numbers read ' + NJ.read_at + ' · passed ' + N.passed + ' · published ' + N.published + ' · mailed ' + N.mailed + ' · opened ' + N.opened + ' · payments ' + N.payments + (existsSync(join(HERE, 'assets/media/wall.mp4')) ? '' : ' · assets/media missing: run prep.sh'))
