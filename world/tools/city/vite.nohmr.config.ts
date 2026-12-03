// Lane city dev server: the shared config without hot reload, so a walk on the GPU browser is never interrupted by another lane's edit.
// cd world && nice -n 10 bunx vite --config tools/city/vite.nohmr.config.ts --port 4781 --host 127.0.0.1
import { mergeConfig } from 'vite'
import base from '../../vite.config'
export default mergeConfig(base, { root: new URL('../..', import.meta.url).pathname, server: { hmr: false }, cacheDir: 'node_modules/.vite-city' })
