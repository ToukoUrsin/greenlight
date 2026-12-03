// Screenshots of studio beats at 1920x1080 through the lane's GPU Chrome on Verda (CDP tunnelled to 127.0.0.1:49323).
// Never launches Chrome on the box. Usage:
//   bun tools/studio/shots.ts [beat ...] [--wait ms] [--tag x] [--t seconds (freeze station clocks)]
//   bun tools/studio/shots.ts --move <fromBeat> [--frames 8] [--every 250]   (press ArrowRight, capture the camera move)
import puppeteer from 'puppeteer-core'
const args = process.argv.slice(2)
const opt = (k: string, d?: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d }
const wait = Number(opt('--wait', '2500')), tag = opt('--tag', ''), hold = opt('--t') ? '&st_t=' + opt('--t') : ''
const move = opt('--move'), frames = Number(opt('--frames', '8')), every = Number(opt('--every', '250'))
const base = opt('--url', 'http://127.0.0.1:4783/?only=studio')!
const flags = new Set(['--wait', '--tag', '--t', '--move', '--frames', '--every', '--url'])
const beats = args.filter((a, i) => !a.startsWith('--') && !flags.has(args[i - 1]))
const list = beats.length ? beats : ['studio', 'lines', 'blender', 'finetune', 'paper', 'revision']
const out = '/bulk3/runs/arctichack/review/world/studio/'
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:49323', defaultViewport: { width: 1920, height: 1080 } })
const open = async (beat: string) => {
  const p = await b.newPage()
  const logs: string[] = []; p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') logs.push(m.type() + ': ' + m.text()) }); p.on('pageerror', (e) => logs.push('pageerror: ' + e.message))
  await p.goto(base + '&beat=' + beat + hold, { waitUntil: 'networkidle2', timeout: 60000 }).catch((e) => logs.push('goto ' + e))
  return { p, logs }
}
try {
  if (move) {
    const { p, logs } = await open(move)
    await new Promise((r) => setTimeout(r, wait))
    await p.keyboard.press('ArrowRight')
    for (let i = 0; i < frames; i++) { await p.screenshot({ path: out + 'move-' + move + '-' + i + (tag ? '-' + tag : '') + '.jpg', type: 'jpeg', quality: 80 }); await new Promise((r) => setTimeout(r, every)) }
    console.log('move', move, frames, logs.slice(0, 6).join(' | '))
    await p.close()
  } else for (const beat of list) {
    const { p, logs } = await open(beat)
    await new Promise((r) => setTimeout(r, wait))
    const f = out + beat + (tag ? '-' + tag : '') + '.jpg'
    await p.screenshot({ path: f, type: 'jpeg', quality: 88 })
    console.log(f, logs.slice(0, 6).join(' | '))
    await p.close()
  }
} finally { b.disconnect() }
