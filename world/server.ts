// Serves the built pitch screen on Fly: dist/ and media/, with range requests (video seeks) and one shared key.
// Open it once as https://<app>.fly.dev/?k=<key> (key: RUNS/env/world_key on the box); a cookie keeps it open after that. Without the key: 404.
import { existsSync, statSync } from 'node:fs'
import { join, normalize } from 'node:path'

const KEY = process.env.WORLD_KEY || ''
const ROOT = join(import.meta.dir, 'dist')
const MEDIA = join(import.meta.dir, 'media')
// The buyer site has no CORS headers: the live payment (SSE /api/stream, /api/unlock) is read through /glsite/* here.
const SITE = (process.env.GL_SITE || 'https://greenlight-arctic.fly.dev').replace(/\/$/, '')

function pick(pathname: string): string | null {
  const p = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '')
  if (p.includes('..')) return null
  const i = p.indexOf('media/')
  const f = i >= 0 ? join(MEDIA, p.slice(i + 6)) : join(ROOT, p || 'index.html')
  if (existsSync(f) && statSync(f).isFile()) return f
  const idx = join(f, 'index.html')
  return existsSync(idx) ? idx : null
}

Bun.serve({
  port: Number(process.env.PORT || 8080),
  hostname: '0.0.0.0',
  idleTimeout: 255,
  fetch(req) {
    const url = new URL(req.url)
    if (url.pathname === '/healthz') return new Response('ok')
    const cookie = req.headers.get('cookie') || ''
    const k = url.searchParams.get('k')
    const open = !KEY || cookie.includes('glw=' + KEY) || k === KEY
    if (!open) return new Response('not found', { status: 404 })
    const gi = url.pathname.indexOf('/glsite/')
    if (gi >= 0) {
      const rest = url.pathname.slice(gi + 7)
      if (rest === '/healthz') return Response.json({ ok: true, site: SITE })
      const q = new URLSearchParams(url.search); q.delete('k')
      const qs = q.toString()
      return fetch(SITE + rest + (qs ? '?' + qs : ''), { method: req.method, headers: { accept: req.headers.get('accept') || '*/*' }, signal: req.signal }).then((r) => new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' } })).catch(() => new Response('site unreachable', { status: 502 }))
    }
    const f = pick(url.pathname)
    if (!f) return new Response('not found', { status: 404 })
    const file = Bun.file(f)
    const size = file.size
    const headers: Record<string, string> = { 'Accept-Ranges': 'bytes', 'Content-Type': file.type || 'application/octet-stream', 'Cache-Control': f.endsWith('.html') || f.endsWith('.json') ? 'no-cache' : 'public, max-age=600' }
    if (k === KEY && KEY) headers['Set-Cookie'] = 'glw=' + KEY + '; Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax'
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '')
    if (m) {
      const start = m[1] ? Number(m[1]) : 0
      const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size
      headers['Content-Length'] = String(end - start + 1)
      return new Response(file.slice(start, end + 1), { status: 206, headers })
    }
    return new Response(file, { headers })
  },
})
console.log('greenlight world up')
