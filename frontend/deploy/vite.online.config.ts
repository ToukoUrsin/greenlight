// The page server for the online copy: the same build, proxies and film folder as vite.config.ts,
// answering on port 8080 under any host name (the Fly address and a domain of our own).
//
// Online, three things on the sheet service are ours alone: reading who left an order (GET /sheets/orders,
// which holds their contact details), reading owners' change requests (GET /sheets/feedback, which can hold
// theirs too) and forgetting a business's revisions (DELETE). They need the studio
// cookie, which /studio-key/<STUDIO_KEY> sets; without it they answer 404 and the studio page shows no orders.
import type { IncomingMessage } from 'node:http'
import { mergeConfig, type Plugin } from 'vite'
import base from '../vite.config'

const KEY = process.env.STUDIO_KEY || ''
const ours = (req: IncomingMessage) => !!KEY && (req.headers.cookie || '').split(/;\s*/).includes(`ts_studio=${KEY}`)
// The live wall's reservations hold contact details too: the full list and confirming one are ours alone.
const guarded = (req: IncomingMessage) =>
  req.method === 'DELETE' ||
  (req.method === 'GET' && /^\/sheets\/(orders|feedback|wall\/all)\/?(\?|$)/.test(req.url || '')) ||
  (req.method === 'POST' && /^\/sheets\/wall\/confirm\/?(\?|$)/.test(req.url || ''))

// The full snapshot (every business, with the evidence and the reasons we picked it) is for our own console only. With SNAPSHOT_PRIVATE=1
// it answers 404 unless the request carries the studio cookie (/studio-key/<STUDIO_KEY>) or the header x-studio-key. It is off until the box's
// own readers send that header (pipeline/night-publish.ts liveSnapshot, pipeline/night-sender.ts sendReady: status/train/owner-page-build/).
const PRIVATE = process.env.SNAPSHOT_PRIVATE === '1' && !!KEY
function privateSnapshot(): Plugin {
  return {
    name: 'tomorrow-studio-private-snapshot',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!PRIVATE || !/^\/data\/snapshot\.json(\?|$)/.test(req.url || '')) return next()
        if (ours(req) || req.headers['x-studio-key'] === KEY) return next()
        res.statusCode = 404
        res.setHeader('cache-control', 'no-store')
        res.end()
      })
    },
  }
}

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
  plugins: [privateSnapshot(), studioKey()],
  server: {
    proxy: {
      '/sheet': { bypass: (req: IncomingMessage) => (guarded(req) && !ours(req) ? false : undefined) },
    },
  },
  preview: { host: true, port: 8080, strictPort: true, allowedHosts: true },
})
