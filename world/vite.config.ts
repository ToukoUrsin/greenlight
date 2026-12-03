import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'

// Big media (video, posters, page images) lives outside the repo in MEDIA and is served at ./media/<lane>/<file>.
// The deploy copies MEDIA into dist/media. Range requests work, so video seeks.
const MEDIA = process.env.GL_WORLD_MEDIA || '/bulk3/runs/arctichack/world/media'
const TYPES: Record<string, string> = { '.mp4': 'video/mp4', '.webm': 'video/webm', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.ktx2': 'image/ktx2', '.bin': 'application/octet-stream' }
// The buyer site has no CORS headers, so the live payment (SSE /api/stream, /api/unlock) goes through ./glsite/* on our own origin.
const SITE = process.env.GL_SITE || 'https://greenlight-arctic.fly.dev'
const glsite = { '/glsite': { target: SITE, changeOrigin: true, rewrite: (p: string) => p.replace(/^.*\/glsite/, '') } }
function media(): Plugin {
  const handler = (req: any, res: any, next: any) => {
    const url = (req.url || '').split('?')[0]
    if (url.endsWith('/glsite/healthz')) { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ ok: true, site: SITE })) }
    const i = url.indexOf('/media/')
    if (i < 0) return next()
    const file = path.join(MEDIA, decodeURIComponent(url.slice(i + 7)))
    if (!file.startsWith(MEDIA) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; return res.end('no such media') }
    const size = fs.statSync(file).size
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream'
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '')
    res.setHeader('Accept-Ranges', 'bytes'); res.setHeader('Content-Type', type); res.setHeader('Cache-Control', 'no-cache')
    if (m) {
      const start = m[1] ? Number(m[1]) : 0, end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
      res.statusCode = 206; res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size); res.setHeader('Content-Length', end - start + 1)
      fs.createReadStream(file, { start, end }).pipe(res)
    } else { res.setHeader('Content-Length', size); fs.createReadStream(file).pipe(res) }
  }
  return { name: 'gl-media', configureServer(s) { s.middlewares.use(handler) }, configurePreviewServer(s) { s.middlewares.use(handler) } }
}

// base './' so the built app runs from any path (Fly, a file server, a subfolder)
export default defineConfig({ base: './', plugins: [react(), media()], build: { target: 'es2022', chunkSizeWarningLimit: 4000 }, server: { strictPort: true, proxy: glsite }, preview: { proxy: glsite } })
