// Lists the pages open in the lane's GPU Chrome (CDP) with what each one is doing, and closes the ones named: a crashed check leaves its page open and it keeps rendering.
// Usage (from world/): bun tools/finale/pay-pages.ts            list
//                      bun tools/finale/pay-pages.ts close <id-prefix> [<id-prefix> ...]     close only pages you opened yourself
const CDP = process.env.CDP || 'http://127.0.0.1:49324'
const [cmd, ...ids] = process.argv.slice(2)
const puppeteer = (await import('puppeteer-core')).default
const br = await puppeteer.connect({ browserURL: CDP, defaultViewport: null })
const list: any[] = await (await fetch(CDP + '/json/list')).json()
for (const p of await br.pages()) {
  const id: string = (p.target() as any)._targetId || ''
  const meta = list.find((x) => x.id === id)
  if (cmd === 'close') { if (ids.some((i) => id.startsWith(i))) { await p.close().catch(() => {}); console.log('closed', id.slice(0, 8), p.url().slice(0, 90)) } continue }
  const info: any = await Promise.race([p.evaluate(() => { const w = window as any; const f = w.__finale || {}; return { loadedAt: new Date(performance.timeOrigin).toISOString().slice(11, 19), mine_fps: w.__fps !== undefined, mine_payT: !!w.__payT, beat: f.beat, stage: f.stage, fireCalls: f.fireCalls, playing: [...document.querySelectorAll('video')].filter((v: any) => !v.paused).length, vis: document.visibilityState } }).catch((e: any) => ({ err: String(e).slice(0, 60) })), new Promise((r) => setTimeout(() => r({ err: 'no answer in 4 s' }), 4000))])
  console.log(id.slice(0, 8), (meta?.url || p.url()).slice(0, 80), JSON.stringify(info))
}
await br.disconnect(); process.exit(0)
