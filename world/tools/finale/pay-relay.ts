// Same-origin relay for the finale payment: serves a World page origin (default the dev server 127.0.0.1:4784) and sends /glsite/* on,
// so the page's ./glsite/... calls (pay.ts siteBase) reach https://greenlight-arctic.fly.dev without CORS. Streams SSE through unbuffered.
// Usage: bun world/tools/finale/pay-relay.ts [port=4786] [upstream=http://127.0.0.1:4784] [glsite=https://greenlight-arctic.fly.dev]
//   then open http://127.0.0.1:<port>/?only=finale&beat=ad
// vite.config.ts (dev and preview) and world/server.ts (Fly) have their own /glsite proxy now, so this is only needed
//   a) for a static host with no proxy, or
//   b) to prove world/server.ts's proxy without a dist on the box: start  WORLD_KEY=<k> PORT=4787 bun world/server.ts  and pass
//      glsite=http://127.0.0.1:4787/glsite with WORLD_KEY=<k> in this process's env; the page then hears the payment through server.ts's own code.
const PORT = Number(process.argv[2] || 4786)
const UP = (process.argv[3] || 'http://127.0.0.1:4784').replace(/\/$/, '')
const SITE = 'https://greenlight-arctic.fly.dev'
const GL = (process.argv[4] || SITE).replace(/\/$/, '')
const GLK = GL === SITE ? '' : process.env.WORLD_KEY || ''
const hop = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'host', 'content-length', 'content-encoding', 'accept-encoding'])
const clean = (h: Headers) => { const o = new Headers(); h.forEach((v, k) => { if (!hop.has(k.toLowerCase())) o.set(k, v) }); return o }
Bun.serve({
  port: PORT, hostname: '127.0.0.1', idleTimeout: 0,
  async fetch(req) {
    const u = new URL(req.url)
    const site = u.pathname === '/glsite' || u.pathname.startsWith('/glsite/')
    const q = new URLSearchParams(u.search); if (site && GLK) q.set('k', GLK)
    const qs = q.toString() ? '?' + q.toString() : ''
    const target = site ? GL + (u.pathname.slice(7) || '/') + qs : UP + u.pathname + u.search
    const h = clean(req.headers); if (site) { h.delete('cookie'); h.delete('origin'); h.delete('referer') }
    try {
      const r = await fetch(target, { method: req.method, headers: h, body: ['GET', 'HEAD'].includes(req.method) ? undefined : await req.arrayBuffer(), redirect: 'manual', decompress: true, signal: req.signal } as any)
      const oh = clean(r.headers); if (site) oh.set('cache-control', 'no-store')
      if (site && u.pathname.startsWith('/glsite/api/stream')) console.log(new Date().toISOString(), 'stream open', u.pathname, '->', GL, r.status, r.headers.get('content-type'))
      return new Response(r.body, { status: r.status, headers: oh })
    } catch (e) { return new Response('relay: ' + String(e), { status: 502 }) }
  },
})
console.log('pay-relay on http://127.0.0.1:' + PORT + '  (/glsite -> ' + GL + ', rest -> ' + UP + ')')
