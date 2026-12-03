// Reset between rehearsals: marks the hero slug (or the given slug) UNPAID on the live site and prints the unlock state before and after.
// Usage (from world/): bun tools/finale/pay-reset.ts [slug] [--check]     --check only prints the state, changes nothing
// After a reset RELOAD the World page (Cmd+R): a page that already showed a sale keeps it and ignores a second one.
import { readFileSync } from 'node:fs'
const SITE = 'https://greenlight-arctic.fly.dev'
const KEY = readFileSync('/bulk3/runs/arctichack/env/web_key', 'utf8').trim()
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const check = process.argv.includes('--check')
const slugs = args.length ? args : [JSON.parse(readFileSync(new URL('../../public/data/finale/finale.json', import.meta.url), 'utf8')).hero.slug]
for (const slug of slugs) {
  const t = (await (await fetch(SITE + '/api/admin/link/' + slug, { headers: { 'x-gl-key': KEY } })).json()).t
  const st = async () => { const u: any = await (await fetch(SITE + '/api/unlock/' + slug + '?t=' + encodeURIComponent(t), { cache: 'no-store' } as any)).json(); return u.paid ? 'PAID ' + (u.test ? '(test) ' : '(REAL) ') + u.at + ' ' + (u.license_key || '') + ' ' + (u.order_id || '') : u.error ? 'ERROR ' + u.error : 'unpaid' }
  const before = await st()
  if (check) { console.log(slug + ': ' + before); continue }
  if (/REAL/.test(before)) { console.log(slug + ': ' + before + ' -> NOT touched (a real payment)'); continue }
  const r = await fetch(SITE + '/api/admin/unpay/' + slug, { method: 'POST', headers: { 'x-gl-key': KEY } })
  console.log(slug + ': ' + before + ' -> unpay ' + r.status + ' -> ' + (await st()))
}
