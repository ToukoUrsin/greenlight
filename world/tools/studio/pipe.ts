// Real counts for the video pipeline strip (shared Pipes component) that have no other studio JSON: films finished and films with a 4K copy.
// Run: cd world && nice -n 10 bun tools/studio/pipe.ts
import { readdirSync, existsSync, writeFileSync } from 'node:fs'
const RUNS = '/bulk3/runs/arctichack'
const biz = readdirSync(RUNS + '/biz').filter((s) => existsSync(RUNS + '/biz/' + s + '/final.mp4'))
const k4 = existsSync(RUNS + '/upscale4k') ? readdirSync(RUNS + '/upscale4k').filter((f) => f.endsWith('.mp4') && !f.includes('16x9')) : []
const out = {
  generatedAt: new Date().toISOString(),
  films: biz.length, filmsSource: 'ls ' + RUNS + '/biz/*/final.mp4',
  films4k: k4.length, films4kSource: 'ls ' + RUNS + '/upscale4k/*.mp4 without the 16x9 cuts (status/upscale4k.md)',
}
writeFileSync(new URL('../../public/data/studio/pipe.json', import.meta.url), JSON.stringify(out, null, 1))
console.log(out)
