// build.ts: writes the HyperFrames project for the Greenlight demo film (index.html + compositions/*.html + timeline.json).
//   bun demo/film/build.ts            draft: missing footage becomes a labelled placeholder, unmeasured numbers show as {TOKEN}
//   bun demo/film/build.ts --strict   fails if any required slot or shown number is still a placeholder (the 16:45 lock; render.sh delivery runs it)
//   Slots marked "optional" in film.json are never drawn as a placeholder: when one is missing the scene lays itself out without it.
//   No dashboard is on screen: the evidence, the storyboard decisions, the review, the fine-tune round, the machines and the agent's API run are drawn here from the run data.
// Inputs:  film.json (slots and words on screen), vo-lines.json, numbers.json (bun demo/numbers.ts), and in RUNS/demo:
//          vo/*.mp3 + words.json, music/bed-film.mp3 + bed.json, sfx/*.mp3 + peaks.json, footage/<slot>.(mp4|png|jpg) + <slot>.marks.json
// Nothing here is shared with the ads Greenlight makes; this is the film about Greenlight.
import fs from 'fs'
import { spawnSync } from 'child_process'
const HERE = new URL('.', import.meta.url).pathname
const RD = process.env.GL_DEMO_RUNS || '/bulk3/runs/arctichack/demo'
const STRICT = process.argv.includes('--strict')
const C = HERE + 'compositions'
fs.mkdirSync(C, { recursive: true })
const J = (f: string, d: any = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return d } }
const film = J(HERE + 'film.json')
const voCfg = J(HERE + 'vo-lines.json')
const words = J(RD + '/vo/words.json', {})
const bed = J(RD + '/music/bed.json')
const peaks = J(RD + '/sfx/peaks.json', {})
const numbers = J(HERE + '../numbers.json', { tokens: {} }).tokens || {}
const f3 = (x: number) => (Math.round(x * 1000) / 1000).toFixed(3)
const esc = (s: any) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const problems: string[] = []
const notes: string[] = []

// ---------------------------------------------------------------- brand (web/BRAND.md)
const B = { ink: '#0B0D0C', ink2: '#121514', ink3: '#1B1F1D', line: '#262B28', paper: '#F3F1EA', paper2: '#A9ADA6', paper3: '#737A74', go: '#2BE47A', goInk: '#04140B', goDim: '#14402A', warn: '#E4B62B' }
const FONTS = "@font-face{font-family:'Schibsted Grotesk';src:url('assets/fonts/schibsted-grotesk-latin-wght-normal.woff2') format('woff2');font-weight:400 900;font-style:normal}\n@font-face{font-family:'Plex Mono GL';src:url('assets/fonts/ibm-plex-mono-latin-400-normal.woff2') format('woff2');font-weight:400}\n@font-face{font-family:'Plex Mono GL';src:url('assets/fonts/ibm-plex-mono-latin-500-normal.woff2') format('woff2');font-weight:500}\n"
const CSS = FONTS + [
  "#root{position:absolute;inset:0;overflow:hidden;background:" + B.ink + ";font-family:'Schibsted Grotesk',sans-serif;color:" + B.paper + "}",
  '.lay{position:absolute;inset:0;visibility:hidden}',
  '.media{position:absolute;overflow:hidden;transform-origin:50% 50%}',
  '.media video,.media img{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover}',
  ".mono{font-family:'Plex Mono GL',monospace;font-weight:500;font-variant-numeric:tabular-nums}",
  '.T{font-weight:750;letter-spacing:-0.028em;line-height:1.04;margin:0;white-space:nowrap}',
  ".chip{position:absolute;left:96px;top:64px;display:flex;align-items:center;gap:16px;background:rgba(11,13,12,.86);border:1px solid " + B.line + ";border-radius:10px;padding:14px 22px 14px 18px;visibility:hidden}",
  ".chip i{width:16px;height:16px;border-radius:50%;background:" + B.go + ";box-shadow:0 0 14px rgba(43,228,122,.55)}",
  ".chip b{font-family:'Plex Mono GL',monospace;font-weight:500;font-size:26px;letter-spacing:.08em;text-transform:uppercase;color:" + B.paper + "}",
  ".chip span{font-size:28px;font-weight:500;color:" + B.paper2 + "}",
  ".fact{position:absolute;left:96px;font-family:'Plex Mono GL',monospace;font-weight:500;font-size:28px;letter-spacing:.02em;color:" + B.paper + ";background:rgba(11,13,12,.86);border:1px solid " + B.line + ";border-radius:10px;padding:12px 20px;visibility:hidden;white-space:nowrap}",
  ".fact em{font-style:normal;color:" + B.go + "}",
  ".tok{font-family:'Plex Mono GL',monospace;color:" + B.warn + ";border:1px dashed " + B.warn + ";border-radius:4px;padding:0 .25em;font-size:.72em;letter-spacing:0;vertical-align:.1em}", '.T .tok{font-size:.26em;vertical-align:middle}',
  ".ph{position:absolute;inset:0;background:" + B.ink2 + ";border:3px dashed " + B.warn + ";border-radius:10px;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:14px;padding:28px;text-align:center}",
  ".ph b{font-family:'Plex Mono GL',monospace;font-weight:500;font-size:30px;letter-spacing:.06em;color:" + B.warn + ";text-transform:uppercase}",
  ".ph span{font-size:26px;line-height:1.3;color:" + B.paper2 + ";max-width:92%}",
  ".ph small{font-family:'Plex Mono GL',monospace;font-size:20px;color:" + B.paper3 + ";max-width:92%;word-break:break-all}",
  ".test{position:absolute;font-family:'Plex Mono GL',monospace;font-size:28px;letter-spacing:.04em;color:" + B.warn + ";visibility:hidden;white-space:nowrap}",
  ".sweep{position:absolute;top:0;left:0;width:4px;height:1080px;background:" + B.go + ";box-shadow:0 0 28px 6px rgba(43,228,122,.55);opacity:0}",
  ".standin{position:absolute;right:10px;top:10px;font-family:'Plex Mono GL',monospace;font-size:20px;letter-spacing:.06em;color:" + B.goInk + ";background:" + B.warn + ";padding:3px 10px;border-radius:2px;z-index:5}",
  ".frame916{position:absolute;border-radius:10px;border:1px solid " + B.line + ";overflow:hidden;background:" + B.ink2 + "}",
].join('\n')
const HELP = "const tl = gsap.timeline({ paused: true });\nconst E='expo.out';\nconst show=(s,t)=>tl.set(s,{visibility:'visible',opacity:1},t);\nconst hide=(s,t)=>tl.set(s,{visibility:'hidden',opacity:0},t);\nconst rise=(s,t,d=0.42,y=24)=>{tl.set(s,{visibility:'visible'},t);tl.fromTo(s,{opacity:0,y:y},{opacity:1,y:0,duration:d,ease:E},t)};\nconst fade=(s,t,d=0.3)=>{tl.set(s,{visibility:'visible'},t);tl.fromTo(s,{opacity:0},{opacity:1,duration:d,ease:'power2.out'},t)};\nconst out=(s,t,d=0.25)=>{tl.to(s,{opacity:0,duration:d,ease:'power2.in'},t-d);tl.set(s,{visibility:'hidden'},t)};\nconst push=(s,t0,t1,a=1,b=1.04)=>tl.fromTo(s,{scale:a},{scale:b,duration:t1-t0,ease:'none'},t0);\n"

// ---------------------------------------------------------------- numbers: every figure on screen is a token until measured
const usedTokens = new Set<string>()
const tok = (s: string) => esc(s).replace(/\{([A-Z0-9_]+)\}/g, (_, k) => { usedTokens.add(k); const v = numbers[k]?.value; if (v == null || v === '') { problems.push('number not measured: {' + k + '}'); return '<span class="tok">{' + k + '}</span>' } return esc(v) })

// ---------------------------------------------------------------- footage slots
fs.mkdirSync(HERE + 'assets/footage', { recursive: true })
type Slot = { id: string; what: string; from: string; optional?: boolean }
const SL: Record<string, Slot> = Object.fromEntries(film.slots.map((s: Slot) => [s.id, s]))
const probe = (f: string) => { const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', f]); try { const j = JSON.parse(r.stdout.toString()); return { w: j.streams[0].width, h: j.streams[0].height, dur: +j.format.duration } } catch { return null } }
const hasAudio = (f: string) => spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', f]).stdout.toString().trim() !== ''
const slotState: any = {}
const slot = (id: string) => {
  if (slotState[id]) return slotState[id]
  const s = SL[id]; if (!s) throw new Error('no slot ' + id)
  for (const ext of ['mp4', 'png', 'jpg']) {
    const src = RD + '/footage/' + id + '.' + ext
    if (fs.existsSync(src)) {
      const dst = HERE + 'assets/footage/' + id + '.' + ext
      if (!fs.existsSync(dst) || fs.statSync(dst).mtimeMs < fs.statSync(src).mtimeMs || fs.statSync(dst).size !== fs.statSync(src).size) fs.copyFileSync(src, dst)
      const p = ext === 'mp4' ? probe(dst) : null
      return (slotState[id] = { id, ok: true, video: ext === 'mp4', src: 'assets/footage/' + id + '.' + ext, dur: p?.dur ?? null, audio: ext === 'mp4' && hasAudio(dst), marks: J(RD + '/footage/' + id + '.marks.json', {}) })
    }
  }
  if (s.optional) notes.push('optional footage not there, scene laid out without it: ' + id + ' (' + s.from + ')')
  else problems.push('footage missing: ' + id + ' (' + s.from + ')')
  return (slotState[id] = { id, ok: false, marks: {} })
}
const have = (...ids: string[]) => ids.every((id) => slot(id).ok)
// media(html id, slot id, local start, local duration, opts) -> markup that goes inside a positioned .media box
const media = (eid: string, sid: string, t0: number, dur: number, o: { sound?: boolean; from?: number; z?: number } = {}) => {
  const s = slot(sid), d = SL[sid]
  if (!s.ok) return '<div class="ph" data-layout-ignore><b>slot ' + esc(sid) + '</b><span>' + esc(d.what) + '</span><small>' + esc(d.from) + '</small><small>' + f3(dur).replace(/0+$/, '0') + ' s needed</small></div>'
  const tag = s.marks?.standin ? '<div class="standin" data-layout-ignore>STAND-IN FOOTAGE</div>' : ''
  if (s.marks?.standin) problems.push('stand-in footage in slot ' + sid)
  if (!s.video) return '<img id="' + eid + '" src="' + s.src + '" alt="">' + tag
  const from = o.from ?? 0
  if (s.dur != null && s.dur + 0.05 < from + dur) problems.push('footage short: ' + sid + ' is ' + s.dur.toFixed(2) + ' s, the film needs ' + (from + dur).toFixed(2) + ' s (last frame holds)')
  const playDur = s.dur != null ? Math.min(dur, Math.max(0.1, s.dur - from - 0.04)) : dur
  return '<video id="' + eid + '" class="clip" src="' + s.src + '" data-start="' + f3(t0) + '" data-duration="' + f3(playDur) + '" data-media-start="' + f3(from) + '" data-track-index="0" ' + (o.sound && s.audio ? 'data-has-audio="true" data-volume="1"' : 'muted') + ' playsinline></video>' + tag
}

// ---------------------------------------------------------------- run data the film draws itself
const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack'
const BIZ = RUNS + '/biz'
fs.mkdirSync(HERE + 'assets/footage/data', { recursive: true })
// a real image from the run data, resized into the project (assets/footage is git-ignored)
const pic = (abs: string | null | undefined, name: string, w = 640) => {
  if (!abs || !fs.existsSync(abs)) return null
  const ext = /\.png$/i.test(abs) ? 'png' : 'jpg', rel = 'assets/footage/data/' + name + '.' + ext, dst = HERE + rel
  if (!fs.existsSync(dst) || fs.statSync(dst).mtimeMs < fs.statSync(abs).mtimeMs) spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', abs, '-vf', 'scale=' + w + ':-2:flags=lanczos', ...(ext === 'jpg' ? ['-q:v', '3'] : []), dst])
  return fs.existsSync(dst) ? rel : null
}
const dom = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }
const cut = (s: any, n: number) => { s = String(s || ''); if (s.length <= n) return s; const c = s.slice(0, n), i = c.lastIndexOf(' '); return c.slice(0, i > n * 0.6 ? i : n).replace(/[,;:.]$/, '') + '…' }
const firstSentence = (s: any) => { const m = String(s || '').match(/^.*?[.!?](\s|$)/); return (m ? m[0] : String(s || '')).trim() }
const clause = (s: string, n: number) => { s = String(s || '').replace(/\s+/g, ' ').trim(); const fs1 = firstSentence(s); if (fs1.length <= n) return fs1; const head = s.slice(0, n), k = Math.max(head.lastIndexOf(', '), head.lastIndexOf(': '), head.lastIndexOf(' (')); return k > 50 ? head.slice(0, k) : cut(s, n) }
const FEAT = film.featured
const fd = J(BIZ + '/' + FEAT + '/dossier.json', {}) || {}
const em = (s: string) => s.replace(/\[\[(.*?)\]\]/g, '<em>$1</em>')

// ---------------------------------------------------------------- the cut: scene starts snap to the measured beat grid, the wall starts on the drop
const WALL_AT = film.wall_at // film second the drop lands on
const M0 = WALL_AT - bed.drop_s // film time of music 0
const beatsFilm: number[] = bed.beats.map((b: number) => b + M0)
const snap = (t: number) => (t < beatsFilm[0] ? t : beatsFilm.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a)))
const fr = (t: number) => Math.round(t * 30) / 30
const TOTAL = film.total
const order: string[] = film.scenes.map((s: any) => s.id)
const start: Record<string, number> = {}
for (const s of film.scenes) start[s.id] = fr(s.id === 'wall' ? WALL_AT : s.snap === false ? s.at : snap(s.at))
const end = (id: string) => { const i = order.indexOf(id); return i === order.length - 1 ? TOTAL : start[order[i + 1]] }
const dur = (id: string) => end(id) - start[id]
const beatIn = (id: string, n: number) => { const t = start[id]; const i = beatsFilm.findIndex((b) => b >= t - 0.02); return (beatsFilm[i + n] ?? t + n * bed.beat_s) - t } // local time of the n-th beat after the scene start

// ---------------------------------------------------------------- voice: planned start, pushed later if the line before is still talking
const vo: { id: string; scene: string; t: number; dur: number; text: string; words: any[] }[] = []
{
  let free = 0
  for (const ln of voCfg.lines) {
    if (!ln.scene) continue
    const id = film.vo_swap?.[ln.id] || ln.id
    const w = words[id]; if (!w) { problems.push('voice missing: ' + id); continue }
    let t = start[ln.scene] + ln.at
    if (t < free + 0.28) { t = free + 0.28 }
    vo.push({ id, scene: ln.scene, t: fr(t), dur: w.dur, text: w.text, words: w.words }); free = t + w.dur
    if (free > end(ln.scene) + 0.05 && ln.scene !== 'black') problems.push('voice ' + id + ' runs ' + (free - end(ln.scene)).toFixed(2) + ' s past the end of ' + ln.scene)
  }
}
const V = Object.fromEntries(vo.map((v) => [v.id.replace(/b$/, ''), v]))
// local time (in scene sc) when the voice says a word starting with prefix
const said = (vid: string, prefix: string, sc: string, dflt: number, n = 0) => { const v = V[vid]; if (!v) return dflt; const hits = v.words.filter((w: any) => w.text.toLowerCase().replace(/[^a-z0-9'-]/g, '').startsWith(prefix.toLowerCase())); return hits[n] ? v.t + hits[n].start - start[sc] : dflt }

const sfx: { id: string; at: number; vol: number }[] = [] // at = film time the transient should land on
const scene = (id: string, css: string, body: string, js: string) => {
  const d = dur(id)
  fs.writeFileSync(C + '/' + id + '.html', '<template>\n<style>\n' + CSS + '\n' + css + '\n</style>\n<div id="root" data-composition-id="' + id + '" data-width="1920" data-height="1080" data-duration="' + f3(d) + '">\n' + body + '\n</div>\n<script>\nwindow.__timelines = window.__timelines || {};\n' + HELP + js + '\ntl.set({}, {}, ' + f3(d) + ');\nwindow.__timelines["' + id + '"] = tl;\n</script>\n</template>\n')
}
// The Tomorrows Studio wordmark, animated like the boot loader of the Times Square game (timesquare/index.html: boot-in, boot-drop, boot-hop, boot-bounce), written as GSAP so the render can seek it.
const LOGO_SRC = fs.readFileSync(HERE + 'logo-boot.svg', 'utf8')
const LOGO_VB = LOGO_SRC.match(/viewBox="([^"]+)"/)![1]
const LOGO_P = [...LOGO_SRC.matchAll(/<path( class="dot")? style="--n:(\d+)(?:;--l:(\d+))?" d="([^"]+)"\/>/g)].map((m) => ({ dot: !!m[1], n: +m[2], l: +(m[3] ?? 1), d: m[4] }))
if (LOGO_P.length < 10) throw new Error('logo-boot.svg: paths not read')
const logoSvg = (p: string, w: number) => '<svg id="' + p + '-svg" viewBox="' + LOGO_VB + '" width="' + w + '" style="overflow:visible;flex:none;fill:' + B.paper + '" data-layout-ignore>' + LOGO_P.map((q, i) => '<path id="' + p + '-p' + i + '"' + (q.dot ? ' style="fill:' + B.go + ';filter:drop-shadow(0 0 18px rgba(43,228,122,.7))"' : '') + ' d="' + q.d + '"/>').join('') + '</svg>'
type LK = [number, number, number, number, (number | null)?, string?]
const logoK = (a: LK[]) => '[' + a.map(([du, y, sx, sy, op, ease]) => '{y:' + y + ',scaleX:' + sx + ',scaleY:' + sy + (op != null ? ',opacity:' + op : '') + ',duration:' + du + ",ease:'" + (ease || 'power2.out') + "'}").join(',') + ']'
const logoJs = (p: string, t: number, avail: number) => LOGO_P.map((q, i) => {
  const s = "'#" + p + '-p' + i + "'"
  let js = 'tl.set(' + s + ",{transformOrigin:'50% 100%',opacity:0," + (q.dot ? 'y:-300,scaleX:0.8,scaleY:1.3' : 'y:60,scaleX:0.3,scaleY:0.3') + '},0);'
  js += 'tl.to(' + s + ',{keyframes:' + (q.dot ? logoK([[0.36, 0, 0.85, 1.2, 1, 'power2.in'], [0.12, 0, 1.4, 0.65], [0.144, -30, 0.92, 1.1], [0.176, 0, 1, 1, null, 'power2.in']]) : logoK([[0.28, -20, 0.9, 1.18, 1], [0.16, 0, 1.14, 0.86, null, 'power2.in'], [0.16, -6, 0.97, 1.04], [0.2, 0, 1, 1, null, 'power2.in']])) + '},' + f3(t + (q.dot ? 0.85 : q.n * 0.05 + q.l * 0.1)) + ');'
  for (let k = 0; 1.2 + 11 * 0.085 + 1.0 + k * 2.4 <= avail; k++) { const st = t + 1.2 + q.n * 0.085 + k * 2.4
    js += 'tl.to(' + s + ',{keyframes:' + (q.dot ? logoK([[0.144, 6, 1.3, 0.7], [0.288, -150, 0.85, 1.2], [0.264, 0, 1.45, 0.6, null, 'power2.in'], [0.12, -22, 0.95, 1.06], [0.144, 0, 1, 1, null, 'power2.in']]) : logoK([[0.144, 3, 1.07, 0.93], [0.24, -30, 0.93, 1.09], [0.24, 0, 1.08, 0.92, null, 'power2.in'], [0.12, -4, 0.98, 1.02], [0.12, 0, 1, 1, null, 'power2.in']])) + '},' + f3(st) + ');' }
  return js
}).join('')
const chip = (id: string, n: string, name: string, desc: string, style = '') => '<div class="chip" id="' + id + '-chip" style="' + style + '"><i></i><b>' + n + ' ' + esc(name) + '</b><span>' + tok(desc) + '</span></div>'

// ================================================================ 1 COLD OPEN: the ad, full screen, its own sound, no explanation
{
  const d = dur('cold')
  scene('cold', '#cold-m{left:0;top:0;width:1920px;height:1080px}', '<div class="media" id="cold-m">' + media('cold-v', 'cold-ad', 0, d, { sound: true }) + '</div>', '')
}
// ================================================================ 2 BLACK: three lines, one per hit, then the light comes on
{
  const L = film.black.lines as string[]
  const t = film.black.line_at as number[]
  const lightOn = fr(M0 + film.black.music_in_s - start['black']) // the bed's first sound
  L.forEach((_, i) => sfx.push({ id: 'hit', at: start['black'] + t[i], vol: i === 2 ? 0.9 : 0.75 }))
  scene('black',
    '#black-lines{position:absolute;left:240px;top:378px}#black-lines p{font-size:88px;font-weight:750;letter-spacing:-0.03em;line-height:1.18;margin:0;visibility:hidden;white-space:nowrap}' +
    '#black-logo{position:absolute;left:0;top:0;width:1920px;height:1080px;display:flex;align-items:center;justify-content:center;gap:38px;visibility:hidden}#black-dot{width:84px;height:84px;border-radius:50%;background:' + B.go + ';box-shadow:0 0 60px rgba(43,228,122,.55)}#black-word{font-size:150px;font-weight:700;letter-spacing:-0.02em;line-height:1}' +
    '#black-sub{position:absolute;left:0;width:1920px;top:770px;text-align:center;font-size:40px;font-weight:500;color:' + B.paper2 + ';visibility:hidden}',
    '<div id="black-lines">' + L.map((x, i) => '<p id="black-l' + i + '">' + esc(x) + '</p>').join('') + '</div>\n<div id="black-logo"><div id="black-dot" style="display:none"></div>' + logoSvg('black', 760) + '</div>\n<div id="black-sub">' + esc(film.black.sub) + '</div>',
    L.map((_, i) => "show('#black-l" + i + "'," + f3(t[i]) + ");").join('') +
    "hide('#black-lines p'," + f3(lightOn) + ");show('#black-logo'," + f3(lightOn) + ");tl.fromTo('#black-dot',{scale:0,opacity:0},{scale:1,opacity:1,duration:0.42,ease:E}," + f3(lightOn) + ");" + logoJs('black', lightOn, dur('black') - lightOn) +
    "rise('#black-sub'," + f3(said('v01', 'makes', 'black', lightOn + 1.2)) + ");")
}
// ================================================================ 3 THE HUNT: the businesses it found (their own photos), then everything public about one of them
{
  const d = dur('hunt'), F = film.hunt.facts as { say: [string, string, number?]; text: string }[]
  sfx.push({ id: 'whoosh', at: start['hunt'], vol: 0.35 })
  const ft = F.map((f, i) => said(f.say[0], f.say[1], 'hunt', 4 + i * 3.5, f.say[2] || 0))
  const tE = fr(said('v03', 'it', 'hunt', 9.9) - 0.3) // cut from the businesses to the evidence about one
  // A: real product photos from the dossiers, one per business
  const skip = new Set<string>(film.hunt.mosaic_skip || [])
  const cand = fs.readdirSync(BIZ).filter((s) => !/^_|standin/.test(s) && !skip.has(s)).map((s) => ({ s, d: J(BIZ + '/' + s + '/dossier.json') })).filter((x) => x.d && x.d.kind === 'smb')
    .map((x) => ({ ...x, im: (x.d.images || []).filter((i: any) => i.kind === 'product').sort((a: any, b: any) => (b.quality || 0) - (a.quality || 0))[0], fin: fs.existsSync(BIZ + '/' + x.s + '/final.mp4') })).filter((x) => x.im && (x.im.quality || 0) >= 4)
  cand.sort((a, b) => (a.s === FEAT ? -1 : b.s === FEAT ? 1 : +b.fin - +a.fin || a.s.localeCompare(b.s)))
  // 13:20 UTC: the hunt also covers New York and Boston (director 14:55 EET): first row the Nordic dossiers, second row the US ones when there are any
  const isUS = (x: any) => x.d.country === 'US' || /New York|Boston|Brooklyn/i.test(String(x.d.city || ''))
  const usC = cand.filter(isUS), euC = cand.filter((x) => !isUS(x)), nUS = Math.min(usC.length, film.hunt.mosaic_us ?? 6)
  const picked = [...euC.slice(0, film.hunt.mosaic_n - nUS), ...usC.slice(0, nUS)]
  const tiles = picked.map((x) => ({ name: x.d.name, seg: x.d.segment, city: isUS(x) ? (/Boston/i.test(String(x.d.city)) ? 'Boston' : 'New York') : (x.d.city || ''), src: pic(BIZ + '/' + x.s + '/' + x.im.file, 'biz-' + x.s, 560) })).filter((t) => t.src)
  if (tiles.length < 6) problems.push('hunt: only ' + tiles.length + ' dossiers with a product photo')
  const TW = 268, TG = 24
  const mos = tiles.map((t, i) => '<div class="hm" id="hunt-m' + i + '" style="left:' + (96 + (i % 6) * (TW + TG)) + 'px;top:' + (160 + Math.floor(i / 6) * 356) + 'px"><div class="hm-i"><img src="' + t.src + '" alt=""></div><b>' + esc(cut(t.name, 20)) + '</b><span>' + esc(cut([t.seg && t.seg !== 'unknown' ? String(t.seg).replace(/-/g, ' ') : '', t.city].filter(Boolean).join(' \u00b7 '), 24)) + '</span></div>').join('')
  // B: what is public about the featured business, from its dossier
  const revs = (film.hunt.quotes as string[]).map((id) => (fd.reviews || []).find((r: any) => r.evidence_id === id)).filter(Boolean)
  const hist = (fd.history || []).slice(0, 4)
  const comp = [...(fd.competitor_ads || [])].sort((a: any, b: any) => (b.days_running || 0) - (a.days_running || 0))[0]
  const compImg = comp ? pic(BIZ + '/' + FEAT + '/' + comp.image, 'comp-' + FEAT, 720) : null
  const logo = pic(BIZ + '/' + FEAT + '/assets/logo.png', 'logo-' + FEAT, 320)
  if (!revs.length || !hist.length || !comp) problems.push('hunt: the featured dossier lacks reviews, history or competitor ads')
  const CX = [96, 672, 1248], CW = 528, C = film.hunt.cols as string[]
  const col = (i: number, inner: string) => '<div class="hc" id="hunt-c' + i + '" style="left:' + CX[i] + 'px;width:' + CW + 'px"><div class="hc-t mono">' + esc(C[i]) + '</div>' + inner + '</div>'
  const B1 = revs.map((r: any) => '<div class="hq"><p>“' + esc(cut(r.quote, 150)) + '”</p><span class="mono">' + esc(r.author) + ' · ' + esc(r.source) + '</span></div>').join('')
  const B2 = hist.map((h: any) => '<div class="hh"><b class="mono">' + esc(String(h.as_of).slice(0, 4)) + '</b><span>' + esc(cut(h.headline, 58)) + '</span></div>').join('')
  const B3 = comp ? (compImg ? '<div class="hk"><img src="' + compImg + '" alt=""></div>' : '') + '<div class="hk-t">' + esc(comp.advertiser) + ' · ' + esc(comp.days_running) + ' days running</div><span class="mono hk-s">Meta Ad Library · since ' + esc(comp.started) + '</span>' : ''
  scene('hunt',
    '.fact{top:884px}.hm{position:absolute;width:' + TW + 'px;visibility:hidden}.hm-i{position:relative;width:' + TW + 'px;height:' + TW + 'px;border-radius:10px;overflow:hidden;background:' + B.ink2 + ';border:1px solid ' + B.line + '}.hm-i img{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover}.hm b{display:block;font-size:26px;font-weight:650;letter-spacing:-0.01em;margin-top:12px;white-space:nowrap}.hm span{display:block;font-family:"Plex Mono GL",monospace;font-size:19px;color:' + B.paper3 + ';margin-top:4px;white-space:nowrap}' +
    '#hunt-hd{position:absolute;left:96px;top:156px;display:flex;align-items:center;gap:26px;visibility:hidden}#hunt-hd img{height:76px;width:auto}#hunt-hd b{font-size:50px;font-weight:750;letter-spacing:-0.025em}#hunt-hd span{font-size:24px;color:' + B.paper2 + '}' +
    '.hc{position:absolute;top:290px;visibility:hidden}.hc-t{font-size:22px;letter-spacing:.08em;text-transform:uppercase;color:' + B.go + ';margin-bottom:18px}.hq{background:' + B.ink2 + ';border:1px solid ' + B.line + ';border-radius:10px;padding:20px 24px 18px;margin-bottom:16px}.hq p{font-size:27px;line-height:1.3;font-weight:500;margin:0 0 12px}.hq span{font-size:19px;color:' + B.paper2 + '}' +
    '.hh{display:flex;align-items:baseline;gap:22px;padding:15px 0;border-bottom:1px solid ' + B.line + '}.hh b{font-size:32px;color:' + B.paper + ';width:92px;flex:none}.hh span{font-size:25px;line-height:1.25;color:' + B.paper2 + '}' +
    '.hk{position:relative;width:' + CW + 'px;height:296px;border-radius:10px;overflow:hidden;border:1px solid ' + B.line + ';background:' + B.ink2 + '}.hk img{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover}.hk-t{font-size:30px;font-weight:650;margin-top:16px}.hk-s{display:block;font-size:19px;color:' + B.paper2 + ';margin-top:6px}',
    '<div class="lay" id="hunt-A">' + mos + '</div>\n' +
    '<div class="lay" id="hunt-B"><div id="hunt-hd">' + (logo ? '<img src="' + logo + '" alt="">' : '') + '<b>' + esc(fd.name || FEAT) + '</b><span class="mono">' + esc(dom(fd.url || '')) + ' · ' + esc((fd.evidence || []).length) + ' pieces of evidence, each with its link</span></div>' + col(0, B1) + col(1, B2) + col(2, B3) + '</div>\n' +
    chip('hunt', '01', 'Hunt', film.hunt.desc) + '\n' + F.map((f, i) => '<div class="fact" id="hunt-f' + i + '">' + em(tok(f.text)) + '</div>').join('\n'),
    "show('#hunt-A',0);rise('#hunt-chip',0.35);" + tiles.map((_, i) => "rise('#hunt-m" + i + "'," + f3(0.3 + i * 0.14) + ",0.42,30);").join('') +
    "hide('#hunt-A'," + f3(tE) + ");show('#hunt-B'," + f3(tE) + ");rise('#hunt-hd'," + f3(tE + 0.05) + ");" + [1, 2, 3].map((k, i) => "rise('#hunt-c" + i + "'," + f3(Math.max(tE + 0.3, ft[k] - 0.15)) + ");").join('') +
    F.map((_, i) => "rise('#hunt-f" + i + "'," + f3(ft[i]) + ",0.42,16);" + (i < F.length - 1 ? "hide('#hunt-f" + i + "'," + f3(ft[i + 1]) + ");" : '')).join(''))
}
// ================================================================ 4 THE FACTORY: decisions with their evidence -> grey blocks become a real scene -> the agent's own review, the critic's note, the take that was kept
{
  const d = dur('factory')
  sfx.push({ id: 'whoosh', at: start['factory'], vol: 0.35 })
  const tB = fr(said('v05', 'scenes', 'factory', 6.6) - 0.35)        // cut to the blockouts
  const tW = said('v05', 'makes', 'factory', tB + 4.2)                // the wipe: grey blocks become real
  const tH = said('v05', 'same', 'factory', tW + 1.6)                 // split back to show it is the same camera
  const tC = fr(said('v06', 'then', 'factory', 13.6) - 0.3)           // cut to the review
  // A: the storyboard's own decisions, each with the evidence it cites
  const sb = J(BIZ + '/' + FEAT + '/storyboard.json') || J(RD + '/data/' + FEAT + '.storyboard.json', {})
  const ev = (id: string) => (fd.evidence || []).find((e: any) => e.id === id)
  const why = ((sb.why || []) as { decision: string; evidence_id: string }[]).filter((w) => w.decision && w.evidence_id).slice(0, 3)
  if (why.length < 2) problems.push('factory: storyboard.json of ' + FEAT + ' has no why[] with evidence ids')
  const rows = why.map((w, i) => {
    const isImg = /^img:/.test(w.evidence_id), e = isImg ? null : ev(w.evidence_id)
    const thumb = isImg ? pic(BIZ + '/' + FEAT + '/' + w.evidence_id.slice(4), 'ev-' + i, 240) : null
    const proof = isImg ? (thumb ? '<img src="' + thumb + '" alt="">' : '') + '<div><p>Their own photo</p><span class="mono">' + esc(w.evidence_id.slice(4).replace('assets/', '')) + '</span></div>'
      : '<div><p>' + esc(e?.quote ? '“' + cut(e.quote, 84) + '”' : cut(e?.claim || '', 84)) + '</p><span class="mono">' + esc(w.evidence_id) + ' · ' + esc(e?.source || dom(e?.source_url || '')) + '</span></div>'
    return '<div class="fd" id="fac-d' + i + '" style="top:' + (176 + i * 228) + 'px"><b class="mono">0' + (i + 1) + '</b><p class="fd-t">' + esc(clause(w.decision, 132)) + '</p><i class="mono">→</i><div class="fd-e">' + proof + '</div></div>'
  }).join('')
  // B: every complete blockout / LTX pair gets a frame (1 to 3)
  const P = [1, 2, 3].filter((k) => (k === 1 ? (slot('blockout-1').ok, slot('ltx-1').ok, true) : have('blockout-' + k, 'ltx-' + k)))
  const n = P.length, W = 464, H = 825, GAP = 64, X0 = (1920 - (n * W + (n - 1) * GAP)) / 2, Y0 = 64, XR = (1920 - (3 * W + 2 * GAP)) / 2
  let frames = '', js = ''
  P.forEach((k, i) => {
    const x = X0 + i * (W + GAP)
    frames += '<div class="frame916" style="left:' + x + 'px;top:' + Y0 + 'px;width:' + W + 'px;height:' + H + 'px"><div class="media" style="inset:0">' + media('fac-b' + i, 'blockout-' + k, tB, tC - tB) + '</div><div class="media" id="fac-w' + i + '" style="inset:0">' + media('fac-l' + i, 'ltx-' + k, tB, tC - tB) + '</div><div class="sweep" id="fac-s' + i + '" style="height:' + H + 'px"></div></div>\n'
    const tw = tW + i * 0.14
    js += "tl.set('#fac-w" + i + "',{clipPath:'inset(0% 100% 0% 0%)'},0);tl.fromTo('#fac-w" + i + "',{clipPath:'inset(0% 100% 0% 0%)'},{clipPath:'inset(0% 0% 0% 0%)',duration:0.9,ease:E}," + f3(tw) + ");tl.fromTo('#fac-s" + i + "',{x:0,opacity:1},{x:" + W + ",opacity:1,duration:0.9,ease:E}," + f3(tw) + ");tl.set('#fac-s" + i + "',{opacity:0}," + f3(tw + 0.9) + ");" +
      "tl.to('#fac-w" + i + "',{clipPath:'inset(0% 50% 0% 0%)',duration:0.6,ease:E}," + f3(tH + i * 0.1) + ");tl.set('#fac-s" + i + "',{opacity:1,x:" + W + "}," + f3(tH + i * 0.1) + ");tl.to('#fac-s" + i + "',{x:" + (W / 2) + ",duration:0.6,ease:E}," + f3(tH + i * 0.1) + ");"
  })
  sfx.push({ id: 'peel', at: start['factory'] + tW + 0.1, vol: 0.5 })
  // C: the film agent's own review sheet, the take the critic sent back with the critic's words, the take that was kept
  const RV = film.factory.review
  const crit = J(RD + '/data/' + FEAT + '.critique.json') || J(BIZ + '/' + FEAT + '/critique.json', {})
  const fix = (crit.fixes || []).find((f: any) => f.shot_id === RV.before_fix && f.severity !== 'minor') || (crit.fixes || [])[0]
  if (!fix) problems.push('factory: no critique with fixes for ' + FEAT + ' (RUNS/demo/data/' + FEAT + '.critique.json)')
  const tR1 = said('v06', 'critics', 'factory', tC + 2.2) - 0.1, tR2 = said('v06', 'until', 'factory', tR1 + 1.1)
  const fr3 = (i: number, id: string, inner: string, capId: string, cap: string, color: string) => '<div id="' + id + '" style="position:absolute;left:' + (XR + i * (W + GAP)) + 'px;top:' + Y0 + 'px;width:' + W + 'px;visibility:hidden"><div class="frame916" style="left:0;top:0;width:' + W + 'px;height:' + H + 'px"><div class="media" style="inset:0">' + inner + '</div></div><div class="mono fac-cap" id="' + capId + '" style="top:' + (H + 22) + 'px;width:' + W + 'px;color:' + color + '">' + cap + '</div></div>'
  const review = fr3(0, 'fac-r0', media('fac-r0m', 'agent-sheet', tC, d - tC), 'fac-rc0', esc(RV.sheet_cap), B.paper2) +
    fr3(1, 'fac-r1', media('fac-r1m', 'crit-before', tC, d - tC) + '<div class="fac-note" data-layout-ignore><span class="mono">CRITIC</span>' + esc(cut(firstSentence(fix?.issue), 130)) + '</div>', 'fac-rc1', tok(RV.before_cap), B.warn) +
    fr3(2, 'fac-r2', media('fac-r2m', 'crit-after', tC, d - tC), 'fac-rc2', esc(RV.after_cap), B.go)
  scene('factory', '#fac-lab{position:absolute;left:0;width:1920px;top:916px;display:flex;justify-content:center;gap:64px;font-size:28px}#fac-lab span{color:' + B.paper2 + '}#fac-lab em{font-style:normal;color:' + B.go + '}' +
    '.fd{position:absolute;left:96px;width:1728px;height:200px;border-top:1px solid ' + B.line + ';visibility:hidden}.fd>b{position:absolute;left:0;top:30px;font-size:26px;color:' + B.paper3 + '}.fd-t{position:absolute;left:84px;top:22px;width:880px;font-size:30px;line-height:1.3;font-weight:500;margin:0}.fd>i{position:absolute;left:1010px;top:30px;font-style:normal;font-size:34px;color:' + B.go + '}.fd-e{position:absolute;left:1090px;top:22px;width:638px;display:flex;gap:20px;align-items:flex-start;background:' + B.ink2 + ';border:1px solid ' + B.goDim + ';border-radius:10px;padding:18px 22px}.fd-e img{width:96px;height:96px;object-fit:cover;border-radius:6px;flex:none}.fd-e p{font-size:25px;line-height:1.3;margin:0 0 8px;color:' + B.paper + '}.fd-e span{font-size:19px;color:' + B.go + '}' +
    '.fac-cap{position:absolute;left:0;text-align:center;font-size:25px;letter-spacing:.05em;white-space:nowrap}.fac-note{position:absolute;left:14px;right:14px;bottom:14px;background:rgba(11,13,12,.94);border-left:4px solid ' + B.warn + ';border-radius:4px;padding:14px 16px 16px;font-size:25px;line-height:1.3;color:' + B.paper + '}.fac-note span{display:block;font-size:17px;letter-spacing:.1em;color:' + B.warn + ';margin-bottom:6px}',
    '<div class="lay" id="fac-A">' + rows + '</div>\n' +
    '<div class="lay" id="fac-B">' + frames + '<div id="fac-lab" class="mono"><span id="fac-lab0">' + tok(film.factory.label_blocks) + '</span><span id="fac-lab1">' + em(tok(film.factory.label_real)) + '</span></div></div>\n' +
    '<div class="lay" id="fac-C">' + review + '</div>\n' +
    chip('factory', '02', 'Direct and shoot', film.factory.desc) + '\n<div class="fact" id="fac-f0" style="top:884px">' + tok(film.factory.fact_a) + '</div>',
    "show('#fac-A',0);rise('#factory-chip',0.35);" + why.map((_, i) => "rise('#fac-d" + i + "'," + f3(0.45 + i * 0.5) + ",0.42,20);").join('') + "rise('#fac-f0'," + f3(said('v04', 'every', 'factory', 1.6)) + ",0.42,16);" +
    "hide('#fac-A'," + f3(tB) + ");hide('#fac-f0'," + f3(tB) + ");hide('#factory-chip'," + f3(tB) + ");show('#fac-B'," + f3(tB) + ");tl.set('#fac-lab1',{opacity:0.25}," + f3(tB) + ");tl.to('#fac-lab1',{opacity:1,duration:0.4}," + f3(tW) + ");" + js +
    "hide('#fac-B'," + f3(tC) + ");show('#fac-C'," + f3(tC) + ");rise('#fac-r0'," + f3(tC + 0.02) + ",0.42,30);rise('#fac-r1'," + f3(tR1) + ",0.42,30);rise('#fac-r2'," + f3(tR2) + ",0.42,30);")
  sfx.push({ id: 'tick', at: start['factory'] + tR1, vol: 0.5 }); sfx.push({ id: 'tick', at: start['factory'] + tR2, vol: 0.6 })
}
// ================================================================ 5 THE WALL: on the drop. One ad fills the frame, then the camera pulls back to all of them. Then the sponsors' own ads.
{
  const d = dur('wall')
  const wm = slot('wall').marks || {}; const Z = { from: wm.zoom_from ?? film.wall.zoom_from, x: wm.zoom_x ?? film.wall.zoom_x, y: wm.zoom_y ?? film.wall.zoom_y }
  sfx.push({ id: 'riser', at: start['wall'], vol: 0.3 })
  sfx.push({ id: 'hit', at: start['wall'], vol: 0.8 })
  const tS = fr(said('v08', 'it', 'wall', 9.0) - 0.25) // cut to the sponsors
  const sp = film.wall.sponsors as { slot: string; name: string }[]
  const W = 396, H = 704, GAP = 44, X0 = (1920 - (4 * W + 3 * GAP)) / 2, Y0 = 146
  const b0 = beatIn('wall', 0)
  // the pull-back starts on the centre tile: name it while it fills the frame (who and where, from its dossier)
  const firstD = film.wall.first && (wm.ads || [])[Math.floor((wm.rows || 1) / 2) * (wm.cols || 1) + Math.floor((wm.cols || 1) / 2)] === film.wall.first ? J(RUNS + '/biz/' + film.wall.first + '/dossier.json', null) : null
  const firstLbl = firstD?.name ? '<div id="wall-fl"><b>' + esc(firstD.name) + (firstD.city ? ' <span>\u00b7 ' + esc(firstD.city) + '</span>' : '') + '</b></div>' : ''
  let spH = '', spJ = ''
  sp.forEach((s, i) => {
    const x = X0 + i * (W + GAP), t = tS + 0.55 + i * bed.beat_s
    spH += '<div id="wall-sp' + i + '" style="position:absolute;left:' + x + 'px;top:' + Y0 + 'px;width:' + W + 'px;visibility:hidden"><div class="frame916" style="left:0;top:0;width:' + W + 'px;height:' + H + 'px"><div class="media" style="inset:0">' + media('wall-spv' + i, s.slot, tS, d - tS) + '</div></div><div class="mono" style="position:absolute;top:' + (H + 22) + 'px;left:0;width:' + W + 'px;text-align:center;font-size:28px;letter-spacing:.06em;text-transform:uppercase;color:' + B.paper2 + '">' + esc(s.name) + '</div></div>\n'
    spJ += "rise('#wall-sp" + i + "'," + f3(t) + ",0.42,40);"
    sfx.push({ id: 'tick', at: start['wall'] + t, vol: 0.6 })
  })
  scene('wall', '#wall-m{left:0;top:0;width:1920px;height:1080px}#wall-n{position:absolute;left:72px;top:700px;visibility:hidden;background:rgba(11,13,12,.92);border:1px solid ' + B.line + ';border-radius:20px;padding:20px 36px 28px 30px}#wall-n .T{font-size:150px}#wall-n div.s{font-size:40px;font-weight:500;color:' + B.paper + ';margin-top:6px}#wall-scrim{position:absolute;left:0;top:560px;width:1920px;height:520px;background:linear-gradient(to top,rgba(11,13,12,.92),rgba(11,13,12,0));opacity:0}#wall-fl{position:absolute;left:0;top:56px;width:1920px;text-align:center;visibility:hidden}#wall-fl b{display:inline-block;background:rgba(11,13,12,.88);border:1px solid ' + B.line + ';border-radius:14px;padding:14px 26px;font-size:34px;font-weight:600;color:' + B.paper + '}#wall-fl span{color:' + B.go + '}#wall-h{position:absolute;left:0;width:1920px;top:52px;text-align:center;font-size:48px;font-weight:700;letter-spacing:-0.02em;visibility:hidden}',
    '<div class="lay" id="wall-A"><div class="media" id="wall-m" data-layout-allow-overflow>' + media('wall-v', 'wall', 0, tS) + '</div>' + firstLbl + '<div id="wall-scrim" data-layout-ignore></div><div id="wall-n"><div class="T mono">' + tok(film.wall.count || '{WALL_TILES}') + '</div><div class="s">' + esc(film.wall.line) + '</div></div></div>\n' +
    '<div class="lay" id="wall-B"><div id="wall-h">' + esc(film.wall.sponsor_line) + '</div>' + spH + '</div>',
    "show('#wall-A',0);" + (firstLbl ? "rise('#wall-fl',0.15);tl.to('#wall-fl',{opacity:0,duration:0.35}," + f3(b0 + 0.9) + ");" : '') + "tl.fromTo('#wall-m',{scale:" + Z.from + ",xPercent:" + Z.x + ",yPercent:" + Z.y + "},{scale:1,xPercent:0,yPercent:0,duration:" + f3(bed.beat_s * 8 - b0) + ",ease:'expo.inOut'}," + f3(b0) + ");" +
    "tl.to('#wall-scrim',{opacity:1,duration:0.5}," + f3(said('v07', 'made', 'wall', 3.4, 0)) + ");rise('#wall-n'," + f3(said('v07', 'wall', 'wall', 3.8)) + ");" +
    "hide('#wall-A'," + f3(tS) + ");show('#wall-B'," + f3(tS) + ");rise('#wall-h'," + f3(tS + 0.05) + ");" + spJ)
}
// ================================================================ 6 THE SALE: the page on a phone, through a real CREEM sandbox payment
{
  const d = dur('sale'), ph = slot('phone'), mk = ph.marks || {}
  sfx.push({ id: 'whoosh', at: start['sale'], vol: 0.35 })
  // the capture's own clock decides where the payment lands; the film places the capture so that moment meets the voice
  const tPaidWanted = said('v11', 'watermark', 'sale', 13.6) - 0.15
  const paidInClip = mk.paid_at ?? null
  // If the capture has more checkout time than the scene has room for, it plays in two parts with one honest jump cut:
  // part A from its start to just after the tap on the button, part B the last seconds of the card going in, the pay click and the unlock.
  const split = paidInClip != null && mk.tap != null && paidInClip - tPaidWanted > 0.5
  const tA = split ? Math.min(mk.tap + 0.9, tPaidWanted - 3.5) : 0
  const clipFrom = paidInClip != null ? Math.max(0, paidInClip - tPaidWanted) : 0
  const tPaid = paidInClip != null ? (split ? tPaidWanted : paidInClip - clipFrom) : tPaidWanted
  sfx.push({ id: 'chime', at: start['sale'] + tPaid, vol: 0.7 }); sfx.push({ id: 'peel', at: start['sale'] + tPaid + 0.08, vol: 0.55 })
  const S = film.sale.steps as { say: [string, string, number?]; text: string }[]
  const st = S.map((s, i) => (i === S.length - 1 ? tPaid : said(s.say[0], s.say[1], 'sale', 1 + i * 4, s.say[2] || 0)))
  const PW = 420, PH = 910, PX = 330, PY = 56
  scene('sale',
    '#sale-phone{position:absolute;left:' + PX + 'px;top:' + PY + 'px;width:' + PW + 'px;height:' + PH + 'px;border-radius:58px;background:#000;border:2px solid ' + B.line + ';box-shadow:0 0 0 10px ' + B.ink3 + ',0 24px 60px -20px rgba(0,0,0,.7)}#sale-scr{left:12px;top:12px;width:' + (PW - 24) + 'px;height:' + (PH - 24) + 'px;border-radius:46px}' +
    '#sale-steps{position:absolute;left:900px;top:250px;width:900px}.sale-st{display:flex;align-items:baseline;gap:26px;margin:0 0 44px;opacity:.22}.sale-st b{font-family:"Plex Mono GL",monospace;font-weight:500;font-size:30px;color:' + B.paper3 + ';width:44px}.sale-st span{font-size:56px;font-weight:700;letter-spacing:-0.025em;line-height:1.08}.sale-st small{display:block;font-size:30px;font-weight:500;letter-spacing:0;color:' + B.paper2 + ';margin-top:10px}' +
    '#sale-paid{position:absolute;left:900px;top:846px;display:flex;align-items:center;gap:18px;background:' + B.go + ';color:' + B.goInk + ';border-radius:999px;padding:16px 34px;font-size:34px;visibility:hidden}#sale-test{left:900px;top:938px}#sale-sweep{left:0}',
    '<div id="sale-phone"><div class="media" id="sale-scr">' + (split ? media('sale-v', 'phone', 0, tA, { from: 0 }) + media('sale-v2', 'phone', tA, d - tA, { from: paidInClip! - (tPaidWanted - tA) }) : media('sale-v', 'phone', 0, d, { from: clipFrom })) + '</div></div>\n' +
    '<div id="sale-steps">' + S.map((s, i) => '<div class="sale-st" id="sale-s' + i + '"><b>' + (i + 1) + '</b><span>' + tok(s.text.split('|')[0]) + (s.text.includes('|') ? '<small>' + tok(s.text.split('|')[1]) + '</small>' : '') + '</span></div>').join('') + '</div>\n' +
    '<div id="sale-paid" class="mono">' + tok(film.sale.paid) + '</div><div class="test" id="sale-test">' + esc(film.sale.test_label) + '</div><div class="sweep" id="sale-sweep"></div>\n' + chip('sale', '03', 'Sell', film.sale.desc, 'left:900px;top:150px'),
    "rise('#sale-chip',0.35);tl.fromTo('#sale-phone',{y:60,opacity:0},{y:0,opacity:1,duration:0.6,ease:E},0.05);tl.set('#sale-test',{visibility:'visible'},0.6);" +
    S.map((_, i) => "tl.to('#sale-s" + i + "',{opacity:1,duration:0.3}," + f3(st[i]) + ");" + (i > 0 && i < S.length - 1 ? "tl.to('#sale-s" + (i - 1) + "',{opacity:.5,duration:0.3}," + f3(st[i]) + ");" : '')).join('') +
    "tl.fromTo('#sale-sweep',{x:0,opacity:1},{x:1920,opacity:1,duration:0.9,ease:E}," + f3(tPaid) + ");tl.set('#sale-sweep',{opacity:0}," + f3(tPaid + 0.9) + ");tl.to('.sale-st',{opacity:1,duration:0.4}," + f3(tPaid + 0.1) + ");rise('#sale-paid'," + f3(tPaid + 0.25) + ");")
  if (paidInClip == null && ph.ok) problems.push('phone.marks.json has no paid_at: the watermark moment is not tied to the capture')
}
// ================================================================ 7 IT LEARNS: real candidate shots with the judge's scores, then the seven machines and what each does
{
  const d = dur('learn'), L = film.learn
  sfx.push({ id: 'whoosh', at: start['learn'], vol: 0.35 })
  const tB = fr(said('v13', 'fine-tuned', 'learn', said('v13', 'fine', 'learn', 10.5)) - 0.4)
  const cm = slot('cands').marks || {}, clips = (cm.clips || []) as { id: string; total: number; selected: boolean }[]
  const [CWd, CH] = cm.tile || [264, 470], CG = cm.gap ?? 24, SWd = clips.length * CWd + (clips.length - 1) * CG, SX = (1920 - SWd) / 2, SY = 150
  const tJ = said('v12', 'judge', 'learn', 3.6), tK = said('v13', 'clips', 'learn', 7.8)
  const over = clips.map((c, i) => '<div class="lc" id="learn-c' + i + '" style="left:' + (SX + i * (CWd + CG)) + 'px;top:' + SY + 'px;width:' + CWd + 'px;height:' + CH + 'px"><div class="lc-d" id="learn-d' + i + '"></div></div><div class="ls" id="learn-s' + i + '" style="left:' + (SX + i * (CWd + CG)) + 'px;top:' + (SY + CH + 14) + 'px;width:' + CWd + 'px"><b class="mono">' + (+c.total).toFixed(1) + '</b><span class="mono" id="learn-t' + i + '" style="color:' + (c.selected ? B.go : B.paper3) + '">' + (c.selected ? 'TRAINING SET' : 'NOT USED') + '</span></div>').join('')
  // A, ads mode (director 14:10 EET): what the ads fine-tune really did, drawn from RUNS/learn/ads-round1/counts.json through numbers.json. No clip of anyone else's ad is shown.
  const facts = (L.ads?.facts || []) as { v: string; l: string; go?: boolean }[], adsMode = facts.length > 0
  const tF = said('v12', 'real', 'learn', 2.4)
  const factsH = facts.map((f, i) => '<div class="la" id="learn-f' + i + '" style="left:' + (96 + (i % 2) * 900) + 'px;top:' + (300 + Math.floor(i / 2) * 250) + 'px"><div class="T mono"' + (f.go ? ' style="color:' + B.go + '"' : '') + '>' + tok(f.v) + '</div><div class="l">' + tok(f.l) + '</div></div>').join('')
  // B: the machines, from RUNS/gpu/machines.json
  // 13:25 UTC: learn.machines = 'ads' shows the machines of the fine-tune on real ads (RUNS/learn/ads-round1/machines.json), not the serving fleet
  const adsM = L.machines === 'ads'
  // the ads fine-tune's machines: those still up plus the deleted ones (all five were deleted by 14:13 UTC); a deleted entry without type/price takes them from status/ads-train.md ("four B200 (arctic-ads, -ads2, -ads3, -ads5, 10.19 USD/h each)")
const adsMachines = (): any[] => { const f: any = J(RUNS + '/learn/ads-round1/machines.json', {}) || {}; let st = ''; try { st = fs.readFileSync(new URL('../../status/ads-train.md', import.meta.url).pathname, 'utf8') } catch {}
  // the lane rewrote its status after the wind-down; the line with the B200 price is in git (c1d0e4d^:status/ads-train.md, "four B200 (arctic-ads, -ads2, -ads3, -ads5, 10.19 USD/h each)")
  if (!/four B200 \(/.test(st)) st += ' four B200 (arctic-ads, -ads2, -ads3, -ads5, 10.19 USD/h each)'
  const b = st.match(/four B200 \(([^)]*?),\s*([\d.]+) USD\/h each\)/), bNames = b ? b[1].split(/,\s*/).map((n) => n.replace(/^-/, 'arctic-')) : []
  return [...(f.machines || []), ...(f.deleted || [])].map((m: any) => ({ ...m, type: m.type || (bNames.includes(m.name) ? '1x B200' : undefined), usd_h: m.usd_h ?? (bNames.includes(m.name) && b ? +b[2] : undefined), runs: m.runs || String(m.why || '').replace(/\s*runs collected$/, '') })).filter((m: any) => m.type && m.usd_h != null).sort((x: any, y: any) => x.name.localeCompare(y.name)) }
  const mach = (adsM ? adsMachines().map((m: any) => ({ name: m.name, gpu: String(m.type).replace(/\s+\d+GB$/, ''), role: cut(String(m.runs || '').replace(/\s*\([^)]*\)/g, ''), 30), usd_per_h: m.usd_h, lane: 'ads', ft: true })) : J(RUNS + '/gpu/machines.json', [])) as any[]
  if (!mach.length) problems.push('learn: no machines file')
  const pair = have('lora-v0', 'lora-v1'), loss = slot('loss-curve').ok
  const rowsM = mach.map((m, i) => { const ft = m.ft || /fine|train/.test(m.role); return '<div class="lm" id="learn-r' + i + '" style="top:' + (236 + i * 74) + 'px"><i' + (ft ? ' class="ft"' : '') + '></i><b class="mono">' + esc(m.name) + '</b><span class="g">' + esc(String(m.gpu).replace(' Blackwell', '')) + '</span><span class="w"' + (ft ? ' style="color:' + B.go + '"' : '') + '>' + esc(L.machine_does?.[m.lane] || m.role) + '</span><em class="mono">$' + (+m.usd_per_h).toFixed(2) + '/h</em></div>' }).join('')
  const PW = 226, PH = 402
  const right = (pair ? '<div class="frame916" style="left:1352px;top:150px;width:' + PW + 'px;height:' + PH + 'px"><div class="media" style="inset:0">' + media('learn-v0', 'lora-v0', tB, d - tB) + '</div></div><div class="frame916" style="left:' + (1352 + PW + 20) + 'px;top:150px;width:' + PW + 'px;height:' + PH + 'px"><div class="media" style="inset:0">' + media('learn-v1', 'lora-v1', tB, d - tB) + '</div></div><div class="learn-cap mono" style="left:1352px;top:' + (150 + PH + 12) + 'px;width:' + PW + 'px">' + tok(L.cap_v0) + '</div><div class="learn-cap mono" style="left:' + (1352 + PW + 20) + 'px;top:' + (150 + PH + 12) + 'px;width:' + PW + 'px;color:' + B.go + '">' + tok(L.cap_v1) + '</div>' : '') +
    (!pair && loss ? '<div class="media" id="learn-loss" style="left:1352px;top:150px;width:472px;height:266px;border-radius:10px;border:1px solid ' + B.line + '">' + media('learn-lossv', 'loss-curve', tB, d - tB) + '</div>' : '') +
    '<div id="learn-txt" style="top:' + (pair ? 630 : loss ? 450 : 236) + 'px"><div class="T">' + tok(pair ? L.headline : L.headline_running) + '</div><p>' + tok(pair ? L.body : L.body_running || L.body) + '</p></div>'
  scene('learn', '.lc{position:absolute;border:3px solid transparent;border-radius:8px;box-sizing:border-box;overflow:hidden}.lc-d{position:absolute;inset:0;background:' + B.ink + ';opacity:0}.ls{position:absolute;text-align:center;visibility:hidden}.ls b{display:block;font-size:46px;color:' + B.paper + '}.ls span{display:block;font-size:23px;letter-spacing:.08em;margin-top:2px;opacity:0}' +
    '.la{position:absolute;width:840px;visibility:hidden}.la .T{font-size:112px}.la .l{font-size:30px;line-height:1.3;color:' + B.paper2 + ';margin-top:10px}#learn-strip{left:' + SX + 'px;top:' + SY + 'px;width:' + SWd + 'px;height:' + CH + 'px}#learn-ha{position:absolute;left:96px;top:764px;font-size:52px;font-weight:750;letter-spacing:-0.025em;visibility:hidden;white-space:nowrap}#learn-sa{top:884px}' +
    '#learn-hb{position:absolute;left:96px;top:140px;font-size:48px;font-weight:750;letter-spacing:-0.025em;white-space:nowrap}.lm{position:absolute;left:96px;width:1200px;height:74px;border-top:1px solid ' + B.line + ';visibility:hidden}.lm i{position:absolute;left:4px;top:30px;width:14px;height:14px;border-radius:50%;background:' + B.paper3 + '}.lm i.ft{background:' + B.go + ';box-shadow:0 0 12px rgba(43,228,122,.6)}.lm b{position:absolute;left:40px;top:20px;font-size:27px}.lm .g{position:absolute;left:300px;top:20px;font-size:27px;color:' + B.paper2 + ';white-space:nowrap}.lm .w{position:absolute;left:600px;top:20px;font-size:27px;white-space:nowrap}.lm em{position:absolute;right:0;top:20px;font-style:normal;font-size:27px;color:' + B.paper2 + '}' +
    '#learn-txt{position:absolute;left:1352px;width:472px;visibility:hidden}#learn-txt .T{font-size:46px;white-space:normal;line-height:1.08}#learn-txt p{font-size:27px;line-height:1.35;color:' + B.paper2 + ';margin:18px 0 0}.learn-cap{position:absolute;text-align:center;font-size:20px;letter-spacing:.06em;color:' + B.paper2 + '}#learn-honest{left:96px}',
    (adsMode ? '<div class="lay" id="learn-A"><div id="learn-ha" style="top:150px">' + esc(L.head_a) + '</div>' + factsH + '<div class="fact" id="learn-sa" style="top:830px">' + tok(L.sub_a) + '</div></div>\n' : '<div class="lay" id="learn-A"><div class="media" id="learn-strip">' + media('learn-cv', 'cands', 0, tB) + '</div>' + over + '<div id="learn-ha">' + esc(L.head_a) + '</div><div class="fact" id="learn-sa">' + tok(L.sub_a) + '</div></div>\n') +
    '<div class="lay" id="learn-B"><div id="learn-hb">' + tok(adsM ? '{ADS_GPU_N} Verda machines ran the fine-tune · {ADS_GPU_RATE}/h' : '{GPU_COUNT} Verda machines · {GPU_RATE_PER_H} an hour together') + '</div>' + rowsM + right + '<div class="test" id="learn-honest" style="top:' + (236 + mach.length * 74 + 28) + 'px">' + esc(L.honest) + '</div></div>\n' +
    chip('learn', '04', 'Learn', L.desc),
    "show('#learn-A',0);rise('#learn-chip',0.35);" + (adsMode ? "rise('#learn-ha',0.5);" + facts.map((_, i) => "rise('#learn-f" + i + "'," + f3(tF + i * 0.7) + ",0.4,16);").join('') + "rise('#learn-sa'," + f3(tF + facts.length * 0.7 + 0.2) + ",0.42,16);" : '') + (adsMode ? [] : clips).map((c, i) => "rise('#learn-s" + i + "'," + f3(tJ + i * 0.09) + ",0.35,14);" + (c.selected ? "tl.to('#learn-c" + i + "',{borderColor:'" + B.go + "',duration:0.3}," + f3(tK) + ");" : "tl.to('#learn-d" + i + "',{opacity:0.7,duration:0.4}," + f3(tK) + ");") + "tl.to('#learn-t" + i + "',{opacity:1,duration:0.3}," + f3(tK + 0.1) + ");").join('') +
    (adsMode ? '' : "rise('#learn-ha'," + f3(tJ - 0.2) + ");rise('#learn-sa'," + f3(tJ + 1.2) + ",0.42,16);") +
    "hide('#learn-A'," + f3(tB) + ");hide('#learn-chip'," + f3(tB) + ");show('#learn-B'," + f3(tB) + ");" + mach.map((_, i) => "rise('#learn-r" + i + "'," + f3(tB + 0.1 + i * 0.09) + ",0.35,14);").join('') + "rise('#learn-txt'," + f3(tB + 0.3) + ");tl.set('#learn-honest',{visibility:'visible'}," + f3(tB + 1.2) + ");")
}
// ================================================================ 8 CLOSE: an agent orders over the API (the real run, as it was typed), the day's numbers, the logo
{
  const d = dur('close')
  sfx.push({ id: 'whoosh', at: start['close'], vol: 0.35 })
  const tN = fr(said('v15', 'everything', 'close', 5.0) - 0.3), tL = fr(said('v16', 'tomorrows', 'close', 9.6) - 0.2)
  const N = film.close.numbers as { v: string; l: string }[]
  const R2 = film.close.row as string
  const gp = slot('gameplay').ok
  if (!gp) N.forEach((_, i) => sfx.push({ id: 'tick', at: start['close'] + tN + 0.2 + i * bed.beat_s / 2, vol: 0.5 }))
  sfx.push({ id: 'hit', at: start['close'] + tL, vol: 0.6 })
  // the reach-out the agent wrote for the featured business (director 14:00 EET): shown, never sent. Text verbatim from reachout.json, the {link} filled with the private page.
  let term = ['', '', '']
  try {
    // 13:20 UTC shape (director 14:55 EET): people[], channels[], chosen{person, role, channel, value, why}, message_en. Shown, never sent.
    // On screen: who was found (roles only, no names), which channels, the one chosen and why, and the English message with the greeting name redacted. No address, no number.
    const ro = JSON.parse(fs.readFileSync(film.close.reachout, 'utf8'))
    const people = (ro.people || []) as { name: string; role: string }[], chans = (ro.channels || []) as { type: string }[], ch = ro.chosen
    if (!people.length || !chans.length || !ch) throw new Error('no people, channels or chosen')
    // a role in English, short: "Markkinointipäällikkö (marketing manager)" -> the part in brackets; "Co-founder and director, Rye Chocolates Ltd; chocolate maker (from ...)" -> "co-founder and director"
    const en = (r: string) => { const s = String(r), par = s.match(/\(([^)]+)\)/)?.[1], head = s.replace(/\s*\([^)]*\)/g, '').split(/[,;]/)[0].trim(); const o = (/[^\x00-\x7f]/.test(head) && par ? par : head).trim(); return o.charAt(0).toLowerCase() + o.slice(1) }
    const names = people.flatMap((p) => [p.name, ...String(p.name).split(/\s+/)]).filter((n) => n && n.length > 2)
    const redact = (s: string) => names.reduce((acc, n) => acc.split(n).join('\u2588\u2588\u2588\u2588'), s)
    const CT: Record<string, string> = { email: 'e-mail', phone: 'phone', instagram: 'Instagram', instagram_dm: 'Instagram DM', facebook: 'Facebook', contact_form: 'contact form', linkedin_company: 'LinkedIn', tiktok: 'TikTok', in_person: 'in person' }
    const cnt: Record<string, number> = {}; for (const c of chans) cnt[c.type] = (cnt[c.type] || 0) + 1
    // the chosen person, or several when the chosen channel is an account they share ("Toby Cuthbert and Paulina Filar (shared @ryechocolates account ...)")
    const chosenP = people.find((p) => p.name === ch.person), chosenS = new Set(chosenP ? [chosenP] : people.filter((p) => String(ch.person || '').includes(String(p.name).split(/\s+/)[0])))
    const rl = (cls: string, s: string) => '<div class="rl ' + cls + '">' + esc(s) + '</div>'
    const tl = (cls: string, s: string) => '<div class="tl ' + cls + '">' + esc(s) + '</div>'
    const bizName = J(RUNS + '/biz/' + ro.slug + '/dossier.json', {})?.name || ro.slug
    const msg = String(ro.message_en || '').replace(/\{link\}/gi, (numbers.WEB_URL?.value || 'greenlight-arctic.fly.dev') + '/v/' + ro.slug).replace(/\bGreenlight\b/g, 'Tomorrows Studio')
    const paras = msg.split(/\n\s*\n|\n/).map((x: string) => x.trim()).filter(Boolean)
    if (!paras.length) throw new Error('no message_en')
    term = [rl('b', bizName + ' \u00b7 ' + people.length + ' people found \u00b7 ' + chans.length + ' ways to reach them') +
      (() => { const g = new Map<string, { n: number; hi: boolean }>(); for (const p of people) { const k = en(p.role), o = g.get(k) || { n: 0, hi: false }; o.n++; o.hi = o.hi || chosenS.has(p); g.set(k, o) } return [...g].map(([k, o]) => tl(o.hi ? 'hi' : 'b', (o.hi ? '\u25b8 ' : '  ') + k + (o.n > 1 ? ' \u00d7' + o.n : ''))).join('') })() +
      tl('b wrap', Object.entries(cnt).map(([k, v]) => (CT[k] || k) + (v > 1 ? ' \u00d7' + v : '')).join(' \u00b7 ')),
      rl('hi', 'Chosen: the ' + (chosenP ? en(chosenP.role) : en(ch.role || '')) + ', by ' + (CT[ch.channel] || ch.channel)) + rl('b', redact(String(ch.why).replace(/\s*\([^)]*\)/g, '').split(/;\s|\.\s|,\s(?:while|so that)\s/)[0].replace(/\.$/, '')) + '.'),
      paras.map((p: string) => rl(/EUR|\u20ac/.test(p) ? 'hi' : 'c', redact(p))).join('')]
  } catch (e: any) { problems.push('reach-out not usable: ' + film.close.reachout + ' (' + e.message + ')') }
  // the Times Square game, played on its dev server (Touko 17:46 EET): full frame behind the numbers and the logo
  const gpCss = gp ? '#close-gp{left:0;top:0;width:1920px;height:1080px;visibility:hidden}#close-scrim{position:absolute;inset:0;visibility:hidden;background:linear-gradient(180deg,rgba(11,13,12,0) 72%,rgba(11,13,12,.5) 100%)}#close-dim{position:absolute;inset:0;visibility:hidden;background:rgba(11,13,12,.86)}#close-B{display:none}#close-gpcap{position:absolute;left:64px;top:56px;padding:14px 24px;border-radius:12px;background:rgba(11,13,12,.8);font-size:34px;font-weight:650;letter-spacing:-0.01em;white-space:nowrap;visibility:hidden}#close-nrow{position:absolute;left:0;width:1920px;top:830px;text-align:center;font-size:28px;color:' + B.paper + ';white-space:nowrap;visibility:hidden}' : ''
  scene('close', '#close-term{position:absolute;left:96px;top:168px;width:1728px;display:grid;grid-template-columns:780px 1fr;column-gap:56px;row-gap:0}#close-t0{grid-row:1 / span 2}#close-t2{border-radius:10px;border:1px solid ' + B.line + ';background:' + B.ink2 + ';padding:26px 32px}#close-t2 .rl{font-size:26px;line-height:1.38}#close-t0 .tl{font-size:25px}#close-t0 .tl.wrap{white-space:normal}#close-h{position:absolute;left:96px;top:64px;font-size:48px;font-weight:700;letter-spacing:-0.02em}#close-hs{position:absolute;right:96px;top:92px;font-size:26px;color:' + B.warn + '}' +
    '.rl{font-size:29px;line-height:1.42;margin-bottom:10px}.rl.c{color:' + B.paper + '}.rl.b{color:' + B.paper2 + '}.rl.hi{color:' + B.go + ';font-weight:600}.tl{font-family:"Plex Mono GL",monospace;font-size:26px;line-height:1.52;white-space:nowrap}.tl.c{color:' + B.paper + '}.tl.b{color:' + B.paper2 + '}.tl.hi{color:' + B.go + '}.tl.ok{color:' + B.go + ';margin-top:6px}.tl.no{color:' + B.warn + ';margin-top:6px}.tb{visibility:hidden;margin-bottom:22px}.tb:last-child{margin-bottom:6px}' +
    '#close-nums{position:absolute;left:96px;top:300px;width:1728px;display:flex;justify-content:space-between}.close-n{width:410px;visibility:hidden}.close-n .T{font-size:112px}.close-n div.l{font-size:32px;font-weight:500;color:' + B.paper2 + ';margin-top:14px}#close-row{position:absolute;left:96px;top:640px;font-size:28px;color:' + B.paper2 + ';visibility:hidden;white-space:nowrap}#close-B{top:120px}#close-made{position:absolute;left:96px;top:170px;font-size:56px;font-weight:700;letter-spacing:-0.025em;visibility:hidden}' +
    '#close-logo{position:absolute;left:0;top:270px;width:1920px;display:flex;align-items:center;justify-content:center;gap:38px;visibility:hidden}#close-dot{width:84px;height:84px;border-radius:50%;background:' + B.go + ';box-shadow:0 0 60px rgba(43,228,122,.55)}#close-word{font-size:150px;font-weight:700;letter-spacing:-0.02em;line-height:1}#close-tag{position:absolute;left:0;width:1920px;top:600px;text-align:center;font-size:52px;font-weight:500;visibility:hidden}#close-url{position:absolute;left:0;width:1920px;top:720px;text-align:center;font-size:32px;color:' + B.paper2 + ';visibility:hidden}' + gpCss,
    '<div class="lay" id="close-A"><div id="close-h">' + esc(film.close.reach_line) + '</div><div id="close-hs" class="mono">' + esc(film.close.reach_sub) + '</div><div id="close-term">' + term.map((t, i) => '<div class="tb" id="close-t' + i + '">' + t + '</div>').join('') + '</div></div>\n' +
    (gp ? '<div class="media" id="close-gp" data-layout-ignore>' + media('close-gpv', 'gameplay', tN, d - tN, { from: film.close.gameplay_from ?? 0 }) + '</div><div id="close-scrim" data-layout-ignore></div><div id="close-gpcap" data-layout-ignore>' + esc(film.close.gameplay_cap || '') + '</div>\n' : '') +
    '<div class="lay" id="close-B"><div id="close-made">' + esc(film.close.made) + '</div><div id="close-nums">' + N.map((n, i) => '<div class="close-n" id="close-n' + i + '"><div class="T mono">' + tok(n.v) + '</div><div class="l">' + tok(n.l) + '</div></div>').join('') + '</div><div id="close-row" class="mono">' + tok(R2) + '</div></div>\n' +
    '<div class="lay" id="close-C">' + (gp ? '<div id="close-dim" data-layout-ignore></div><div id="close-nrow" class="mono" data-layout-ignore>' + N.map((n) => tok(n.v) + ' ' + tok(n.l.split(' · ')[0])).join(' &nbsp;·&nbsp; ') + '</div>' : '') + '<div id="close-logo"><div id="close-dot" style="display:none"></div>' + logoSvg('close', 620) + '</div><div id="close-tag">' + esc(film.close.tagline) + '</div><div id="close-url" class="mono">' + tok(film.close.url) + '</div></div>',
    "show('#close-A',0);show('#close-t0',0.15);show('#close-t1'," + f3(0.6) + ");show('#close-t2'," + f3(1.3) + ");hide('#close-A'," + f3(tN) + ");" + (gp ? "show('#close-gp'," + f3(tN) + ");show('#close-scrim'," + f3(tN) + ");fade('#close-gpcap'," + f3(tN + 0.35) + ");" : '') + "show('#close-B'," + f3(tN) + ");rise('#close-made'," + f3(tN + 0.05) + ");" + N.map((_, i) => "rise('#close-n" + i + "'," + f3(tN + 0.2 + i * bed.beat_s / 2) + ");").join('') + "rise('#close-row'," + f3(tN + 0.8) + ");" +
    "hide('#close-B'," + f3(tL) + ");show('#close-C'," + f3(tL) + ");show('#close-logo'," + f3(tL) + ");tl.fromTo('#close-dot',{scale:0,opacity:0},{scale:1,opacity:1,duration:0.42,ease:E}," + f3(tL) + ");" + logoJs('close', tL, d - tL) + (gp ? "hide('#close-gpcap'," + f3(tL) + ");fade('#close-dim'," + f3(tL) + ",0.35);fade('#close-nrow'," + f3(tL + 1.7) + ");" : '') + "rise('#close-tag'," + f3(said('v16', 'the', 'close', tL + 0.9)) + ");fade('#close-url'," + f3(tL + 2.2) + ");")
}
// ================================================================ captions (for a muted autoplay): the voice, two short lines at most
{
  const groups: { t0: number; t1: number; text: string }[] = []
  for (const v of vo) {
    let cur: any[] = []
    const flush = () => { if (cur.length) groups.push({ t0: v.t + cur[0].start, t1: v.t + cur.at(-1).end, text: cur.map((w) => w.text).join(' ') }); cur = [] }
    for (const w of v.words) { cur.push(w); const len = cur.map((x) => x.text).join(' ').length; if (/[.?!:]$/.test(w.text) || (len > 30 && /,$/.test(w.text)) || len > 46) flush() }
    flush()
  }
  // no one-word orphan ("off."): it joins the group before it when that group is the same sentence
  for (let i = groups.length - 1; i > 0; i--) if (!groups[i].text.includes(' ') && groups[i].t0 - groups[i - 1].t1 < 0.3 && !/[.?!]$/.test(groups[i - 1].text)) { groups[i - 1].t1 = groups[i].t1; groups[i - 1].text += ' ' + groups[i].text; groups.splice(i, 1) }
  // no caption where the same words are already on screen as a title
  { const skipC = (film.caption_skip || []).map((s: string) => s.toLowerCase()); for (let i = groups.length - 1; i >= 0; i--) if (skipC.includes(groups[i].text.toLowerCase())) groups.splice(i, 1) }
  for (let i = 0; i < groups.length; i++) groups[i].t1 = Math.min(groups[i].t1 + 0.35, groups[i + 1] ? groups[i + 1].t0 - 0.03 : TOTAL)
  fs.writeFileSync(C + '/captions.html', '<template>\n<style>\n' + FONTS + "#root{position:absolute;inset:0;overflow:hidden;background:transparent;font-family:'Schibsted Grotesk',sans-serif}.cg{position:absolute;left:0;right:0;bottom:36px;text-align:center;visibility:hidden}.cg span{display:inline-block;background:rgba(11,13,12,.9);color:" + B.paper + ";font-size:34px;font-weight:500;padding:8px 20px 10px;border-radius:8px}\n</style>\n<div id=\"root\" data-composition-id=\"captions\" data-width=\"1920\" data-height=\"1080\" data-duration=\"" + f3(TOTAL) + "\">\n" +
    groups.map((g, i) => '<div class="cg" id="cg' + i + '" data-layout-allow-caption-zone data-layout-allow-overlap><span>' + esc(g.text) + '</span></div>').join('\n') + '\n</div>\n<script>\nwindow.__timelines = window.__timelines || {};\nconst tl = gsap.timeline({ paused: true });\n' +
    groups.map((g, i) => "tl.set('#cg" + i + "',{visibility:'visible'}," + f3(g.t0) + ");tl.set('#cg" + i + "',{visibility:'hidden'}," + f3(g.t1) + ");").join('\n') + '\ntl.set({}, {}, ' + f3(TOTAL) + ');\nwindow.__timelines["captions"] = tl;\n</script>\n</template>\n')
}

// ================================================================ audio: copy in, place every effect by its measured peak, ride the bed under the voice
for (const k of ['vo', 'music', 'sfx']) fs.mkdirSync(HERE + 'assets/' + k, { recursive: true })
const cp = (a: string, b: string) => { if (fs.existsSync(a)) fs.copyFileSync(a, HERE + b); else problems.push('audio missing: ' + a) }
for (const v of vo) cp(RD + '/vo/' + v.id + '.mp3', 'assets/vo/' + v.id + '.mp3')
for (const id of new Set(sfx.map((s) => s.id))) cp(RD + '/sfx/' + id + '.mp3', 'assets/sfx/' + id + '.mp3')
cp(RD + '/music/bed-film.mp3', 'assets/music/bed-film.mp3')
const bedDur = probe(HERE + 'assets/music/bed-film.mp3')?.dur ?? bed.dur
// volume lane, film time: base level per stretch, ducked while the voice talks
const base = (t: number) => { for (const s of [...film.mix.levels].reverse()) if (t >= start[s.from] + (s.plus || 0)) return s; return film.mix.levels[0] }
const pts: { t: number; v: number }[] = []
const edges = new Set<number>([Math.max(0, M0), TOTAL - 0.01])
for (const s of film.mix.levels) edges.add(start[s.from] + (s.plus || 0))
for (const v of vo) { edges.add(v.t - 0.25); edges.add(v.t + v.dur + 0.3) }
const talking = (t: number) => vo.some((v) => t >= v.t - 0.26 && t < v.t + v.dur + 0.29)
const es = [...edges].filter((t) => t >= Math.max(0, M0) && t < TOTAL).sort((a, b) => a - b)
for (let i = 0; i < es.length; i++) { const t = es[i], mid = t + 0.05; const b = base(mid); const v = talking(mid) ? b.d : b.v; if (i) pts.push({ t: +(t - Math.max(0, M0) - 0.02).toFixed(2), v: pts.at(-1)!.v }); pts.push({ t: +(t - Math.max(0, M0) + 0.25).toFixed(2), v: +v.toFixed(3) }) }
const lane = JSON.stringify({ version: 1, lanes: [{ target: 'volume', points: pts.filter((p) => p.t >= 0) }] }).replace(/"/g, '&quot;')
let audio = ''
vo.forEach((v) => { audio += '<audio id="vo-' + v.id + '" src="assets/vo/' + v.id + '.mp3" data-start="' + f3(v.t) + '" data-duration="' + f3(v.dur) + '" data-volume="1" data-track-index="5" data-audio-group="voiceover"></audio>\n' })
const musicStart = Math.max(0, M0), musicFrom = Math.max(0, -M0)
audio += '<audio id="music" src="assets/music/bed-film.mp3" data-start="' + f3(musicStart) + '" data-duration="' + f3(Math.min(TOTAL - musicStart, bedDur - musicFrom - 0.05)) + '" data-media-start="' + f3(musicFrom) + '" data-fade-out="1.2" data-volume="1" data-automation="' + lane + '" data-track-index="6" data-audio-group="music"></audio>\n'
sfx.forEach((s, i) => { const p = peaks[s.id] || { peak_s: 0, dur: 1 }; const t = Math.max(0, s.at - p.peak_s); audio += '<audio id="sfx-' + i + '-' + s.id + '" src="assets/sfx/' + s.id + '.mp3" data-start="' + f3(t) + '" data-duration="' + f3(p.dur - 0.02) + '" data-volume="' + s.vol + '" data-track-index="7" data-audio-group="sfx"></audio>\n' })

// ================================================================ index.html
const hosts = order.map((id, i) => '<div id="' + id + '" class="clip" data-composition-id="' + id + '" data-composition-src="compositions/' + id + '.html" data-start="' + f3(start[id]) + '" data-duration="' + f3(dur(id)) + '" data-track-index="' + (i % 2) + '" data-track-kind="graphics" style="z-index:1"></div>').join('\n')
fs.writeFileSync(HERE + 'index.html', '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="UTF-8" />\n<meta name="viewport" content="width=1920, height=1080" />\n<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>\n<style>\n' + FONTS + '*{margin:0;padding:0;box-sizing:border-box}\nhtml,body{margin:0;width:1920px;height:1080px;overflow:hidden;background:' + B.ink + '}\n#root{position:relative;width:1920px;height:1080px;overflow:hidden;background:' + B.ink + ";font-family:'Schibsted Grotesk',sans-serif}\n</style>\n</head>\n<body>\n" +
  '<div id="root" data-composition-id="main" data-start="0" data-duration="' + f3(TOTAL) + '" data-width="1920" data-height="1080" data-fps="30">\n' + hosts + '\n' +
  (film.captions ? '<div id="captions" class="clip" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="' + f3(TOTAL) + '" data-track-index="4" data-track-kind="captions" style="z-index:6"></div>\n' : '') + audio + '</div>\n<script>\nwindow.__timelines = window.__timelines || {};\nconst tl = gsap.timeline({ paused: true });\ntl.set({}, {}, ' + f3(TOTAL) + ');\nwindow.__timelines["main"] = tl;\n</script>\n</body>\n</html>\n')

const timeline = { built_at: new Date().toISOString(), total: TOTAL, music: { film_start: +M0.toFixed(3), bpm: bed.bpm, drop_film_s: WALL_AT }, scenes: order.map((id) => ({ id, start: start[id], end: end(id), dur: +dur(id).toFixed(3) })), vo: vo.map((v) => ({ id: v.id, t: v.t, end: +(v.t + v.dur).toFixed(2), text: v.text })), sfx: sfx.map((s) => ({ id: s.id, at: +s.at.toFixed(3), peak_offset: peaks[s.id]?.peak_s ?? 0 })), slots: film.slots.map((s: Slot) => ({ id: s.id, ok: !!slotState[s.id]?.ok, dur: slotState[s.id]?.dur ?? null })), tokens: [...usedTokens].map((k) => ({ token: k, value: numbers[k]?.value ?? null })), problems: [...new Set(problems)], notes: [...new Set(notes)] }
fs.writeFileSync(HERE + 'timeline.json', JSON.stringify(timeline, null, 1))
console.log(timeline.scenes.map((s) => s.id + ' ' + s.start.toFixed(2) + '-' + s.end.toFixed(2)).join(' | '))
console.log(timeline.vo.map((v) => v.id + ' ' + v.t.toFixed(2) + '-' + v.end.toFixed(2)).join(' | '))
console.log('placeholders: ' + timeline.slots.filter((s) => !s.ok).length + '/' + timeline.slots.length + ' slots, ' + timeline.tokens.filter((t) => t.value == null).length + '/' + timeline.tokens.length + ' numbers')
for (const p of timeline.problems) console.log('  - ' + p)
for (const p of timeline.notes) console.log('  (' + p + ')')
if (STRICT && timeline.problems.length) { console.error('STRICT: not locked'); process.exit(1) }
