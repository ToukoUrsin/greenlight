// The page server for the online copy: the same build, proxies and film folder as vite.config.ts,
// answering on port 8080 under any host name (the Fly address and a domain of our own).
//
// Online, two things on the sheet service are ours alone: reading who left an order (GET /sheets/orders,
// which holds their contact details) and forgetting a business's revisions (DELETE). They need the studio
// cookie, which /studio-key/<STUDIO_KEY> sets; without it they answer 404 and the studio page shows no orders.
import type { IncomingMessage } from 'node:http'
import { mergeConfig, type Plugin } from 'vite'
import base from '../vite.config'

const KEY = process.env.STUDIO_KEY || ''
const ours = (req: IncomingMessage) => !!KEY && (req.headers.cookie || '').split(/;\s*/).includes(`ts_studio=${KEY}`)
const guarded = (req: IncomingMessage) =>
  req.method === 'DELETE' || (req.method === 'GET' && /^\/sheets\/orders\/?(\?|$)/.test(req.url || ''))

function studioKey(): Plugin {
  return {
    name: 'tomorrow-studio-key',
    configurePreviewServer(server) {
      server.middlewares.use('/studio-key', (req, res) => {
        const given = decodeURIComponent((req.url || '/').slice(1).split('?')[0])
        const ok = !!KEY && given === KEY
        if (ok) res.setHeader('set-cookie', `ts_studio=${KEY}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`)
        res.statusCode = 302
        res.setHeader('location', ok ? '/studio' : '/')
        res.end()
      })
    },
  }
}

export default mergeConfig(base, {
  plugins: [studioKey()],
  server: {
    proxy: {
      '/sheet': { bypass: (req: IncomingMessage) => (guarded(req) && !ours(req) ? false : undefined) },
    },
  },
  preview: { host: true, port: 8080, strictPort: true, allowedHosts: true },
})
