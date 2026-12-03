// Dev page for the subway ride alone (not part of the show): /src/scenes/finale/world/subway-dev.html
// ?t=1.8 one still frame · ?play loops the 3.6 s ride with a 0.8 s hold on the last colour · ?slow=4 plays 4x slower
// window.__subway = { ready, render(t), fps (measured while playing), bench(n) -> ms per frame with the GPU forced to finish }
import { Subway, SUBWAY_S } from './subway'

const canvas = document.getElementById('c') as HTMLCanvasElement
const q = new URLSearchParams(location.search)
const sub = new Subway(canvas)
const dev = { ready: false, fps: 0, minFps: 0, loadMs: 0, error: '', render: (t: number) => sub.render(t), bench, raf: 0 }
;(window as unknown as { __subway: typeof dev }).__subway = dev

function bench(n = 120): number {
  const gl = canvas.getContext('webgl2')!
  const px = new Uint8Array(4)
  sub.render(1.3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
  const t0 = performance.now()
  for (let i = 0; i < n; i++) { sub.render((i / n) * SUBWAY_S); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) }
  return (performance.now() - t0) / n
}

const t0 = performance.now()
sub.resize(innerWidth, innerHeight)
addEventListener('resize', () => { sub.resize(innerWidth, innerHeight); if (!q.has('play')) sub.render(Number(q.get('t') || 0)) })
sub.load().then(() => {
  dev.loadMs = performance.now() - t0
  dev.ready = true
  if (!q.has('play')) { sub.render(Number(q.get('t') || 0)); return }
  const slow = Number(q.get('slow') || 1)
  const hold = 0.8
  let start = performance.now(), frames = 0, mark = start, worst = 0, last = start
  const tick = (now: number) => {
    const t = ((now - start) / 1000 / slow) % (SUBWAY_S + hold)
    sub.render(Math.min(t, SUBWAY_S))
    frames++; worst = Math.max(worst, now - last); last = now
    if (now - mark >= 3000) { dev.fps = (frames * 1000) / (now - mark); dev.minFps = 1000 / worst; frames = 0; mark = now; worst = 0 }
    dev.raf = requestAnimationFrame(tick)
  }
  dev.raf = requestAnimationFrame(tick)
}).catch((e) => { dev.error = String(e); console.error(e) })
