import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const MEDIA_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public', 'media')
const MEDIA_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
}

// Serves the film mirror (tools/mirror_media.py) from disk on every request, with
// byte ranges so video can seek and loop. Vite lists public/ once at startup, so
// films mirrored while the server is running would otherwise 404 until a restart.
function localMedia(): Plugin {
  const handle = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rel = decodeURIComponent((req.url || '/').split('?')[0])
    const file = path.join(MEDIA_ROOT, rel)
    const type = MEDIA_TYPES[path.extname(file)]
    if (!type || !file.startsWith(MEDIA_ROOT + path.sep)) return next()
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        res.statusCode = 404
        res.end()
        return
      }
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '')
      let start = 0
      let end = st.size - 1
      if (m && (m[1] || m[2])) {
        if (m[1]) {
          start = Number(m[1])
          if (m[2]) end = Math.min(Number(m[2]), end)
        } else {
          start = Math.max(0, st.size - Number(m[2]))
        }
        if (start > end || start >= st.size) {
          res.writeHead(416, { 'content-range': `bytes */${st.size}` })
          res.end()
          return
        }
        res.statusCode = 206
        res.setHeader('content-range', `bytes ${start}-${end}/${st.size}`)
      }
      res.setHeader('content-type', type)
      res.setHeader('accept-ranges', 'bytes')
      res.setHeader('content-length', end - start + 1)
      res.setHeader('cache-control', type === 'application/json' ? 'no-store' : 'public, max-age=3600')
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      fs.createReadStream(file, { start, end }).pipe(res)
    })
  }
  return {
    name: 'tomorrow-studio-local-media',
    configureServer(server) {
      server.middlewares.use('/media', handle)
    },
    configurePreviewServer(server) {
      server.middlewares.use('/media', handle)
    },
  }
}

const LIVE = 'https://greenlight-arctic.fly.dev'

// /live/v/<slug> reads the live buyer page so the letter can show the real launch offer.
// That page is not a plain read: the first time it is opened for an unpaid business the
// server creates a real CREEM discount code and starts that business's one-time 48 hour
// launch price (web/server.ts, the /v/:slug handler). So this proxy only passes slugs
// named here; every other business gets a 404 and the letter shows the list price.
// Widen it on purpose with GL_LIVE_OFFER_SLUGS=slug-a,slug-b (or * for all).
const OFFER_SLUGS = (process.env.GL_LIVE_OFFER_SLUGS || 'helsinkiflowerstudio')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

function liveOfferAllowed(url: string | undefined, method: string | undefined): boolean {
  const m = /^\/live\/v\/([^/?#]+)\/?(?:[?#].*)?$/.exec(url || '')
  if (!m || (method !== 'GET' && method !== 'HEAD')) return false
  return OFFER_SLUGS.includes('*') || OFFER_SLUGS.includes(decodeURIComponent(m[1]))
}

export default defineConfig({
  plugins: [localMedia(), react(), tailwindcss()],
  server: {
    proxy: {
      '/live': {
        target: LIVE,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/live/, ''),
        // Returning false makes Vite answer 404 without contacting the live site.
        bypass: (req) => (liveOfferAllowed(req.url, req.method) ? undefined : false),
      },
      // The sheet service (sheets/server.ts). Reached through the page's own address, so the letter works
      // from any device that can open the page, not only from this machine's localhost.
      '/sheet': {
        target: 'http://localhost:5180',
        changeOrigin: true,
      },
      '/api': {
        target: 'https://greenlight-arctic.fly.dev',
        changeOrigin: true,
      },
      '/m': {
        target: 'https://greenlight-arctic.fly.dev',
        changeOrigin: true,
      },
      '/go': {
        target: 'https://greenlight-arctic.fly.dev',
        changeOrigin: true,
      },
    },
  },
})
