// A frozen dev server for world/tools/music/check.ts: no HMR and no file watching, so the page is not reloaded under a running
// check while other lanes edit. nice -n 10 bunx vite --config tools/music/vite.check.config.ts --port 4783 --host 127.0.0.1 (from world/)
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mergeConfig } from 'vite'
import base from '../../vite.config'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export default mergeConfig(base, { root, cacheDir: 'node_modules/.vite-music-check', server: { hmr: false, watch: null, strictPort: true } })
