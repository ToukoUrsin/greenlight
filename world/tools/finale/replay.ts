// Records a real CREEM sandbox sale for key P (the venue-network fallback): reads GET /api/unlock/<slug> of a slug that is paid right now
// (test mode) and CREEM's own transaction for that order (the amount really charged), and writes public/data/finale/replay.json.
// Usage (from world/): bun tools/finale/replay.ts [slug]     default: the hero slug of public/data/finale/finale.json
// Make the sale first (bun tools/finale/pay-live.ts --tag rec), run this, then unpay the slug (bun tools/finale/pay-reset.ts).
// Fails (exit 2) and leaves replay.json alone when the slug is not paid, has no licence key, or CREEM has no transaction for the order.
import { createHmac } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import * as C from '../../../creem/index.ts'
const SITE = 'https://greenlight-arctic.fly.dev'
const KEY = readFileSync('/bulk3/runs/arctichack/env/web_key', 'utf8').trim()
const SIGN = createHmac('sha256', KEY).update('gl-sign-v1').digest('hex')
const vt = (slug: string) => createHmac('sha256', SIGN).update('view:' + slug).digest('base64url').slice(0, 16)
const fin = (() => { try { return JSON.parse(readFileSync(new URL('../../public/data/finale/finale.json', import.meta.url), 'utf8')) } catch { return null } })()
const slug = process.argv[2] || fin?.hero?.slug
if (!slug) { console.error('usage: replay.ts <slug>'); process.exit(2) }
const u: any = await (await fetch(SITE + '/api/unlock/' + slug + '?t=' + vt(slug), { cache: 'no-store' } as any)).json()
console.log(slug, 'paid', u.paid, u.at, u.license_key, 'test', u.test, u.order_id)
if (!u.paid || !u.license_key || !u.order_id) { console.error('not recorded: ' + slug + ' is not paid with a licence key and an order id right now'); process.exit(2) }
// the amount is what CREEM charged for this very order, not a constant
const r: any = await C.creem('GET', '/v1/transactions/search', undefined, { page_size: 50 })
const tx = (r.items || []).find((x: any) => x.order === u.order_id)
if (!tx) { console.error('not recorded: CREEM lists no transaction for ' + u.order_id); process.exit(2) }
if (tx.status !== 'paid') { console.error('not recorded: CREEM transaction ' + tx.id + ' is ' + tx.status); process.exit(2) }
const name = JSON.parse(readFileSync('/bulk3/runs/arctichack/biz/' + slug + '/dossier.json', 'utf8')).name as string
if (fin?.hero?.slug && fin.hero.slug !== slug) console.log('WARNING: the hero in finale.json is ' + fin.hero.slug + ', this replay is ' + slug + ' (key P would show another name over the hero film)')
const out = {
  slug, name, at: u.at, license_key: u.license_key, order_id: u.order_id, test: !!u.test,
  amount: tx.amount_paid / 100, currency: tx.currency, tax_amount: tx.tax_amount / 100, transaction_id: tx.id, mode: tx.mode,
  source: 'GET ' + SITE + '/api/unlock/' + slug + ' and CREEM GET /v1/transactions/search (order ' + u.order_id + ') at ' + new Date().toISOString() + '. A real CREEM sandbox (test mode) sale of ' + name + ', paid through /go/' + slug + ' with the test card by tools/finale/pay-live.ts; the slug was unpaid again afterwards. Key P replays it on the hero film.',
}
writeFileSync(new URL('../../public/data/finale/replay.json', import.meta.url), JSON.stringify(out, null, 2) + '\n')
console.log('wrote replay.json', JSON.stringify(out, null, 1))
