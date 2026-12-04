#!/usr/bin/env bun
// The web lane's preview watermark as transparent PNGs (720x1280 and 1280x720): a faint repeating diagonal label that cannot be cropped out,
// and a small "Tomorrows Studio preview" chip in the bottom-right corner, clear of the films' own headlines (checker 13:05 UTC).
//   bun web/tools/wm-png.ts   -> RUNS/web/wm/wm-720x1280.png, wm-1280x720.png
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const OUT = process.env.WM_OUT || '/bulk3/runs/arctichack/web/wm'; mkdirSync(OUT, { recursive: true });
const FONT = 'data:font/woff2;base64,' + Buffer.from(await Bun.file(import.meta.dir + '/../public/fonts/schibsted-grotesk-latin-wght-normal.woff2').arrayBuffer()).toString('base64');
const html = (w: number, h: number) => { const s = Math.min(w, h) / 720; const rows = Array.from({ length: 16 }, (_, i) => '<div style="margin-left:' + (i % 2) * 210 * s + 'px">' + Array(8).fill('TOMORROWS STUDIO PREVIEW').join('<i></i>') + '</div>').join('');
  return '<!doctype html><html><head><style>@font-face{font-family:G;src:url(' + FONT + ') format("woff2");font-weight:400 900}html,body{margin:0;width:' + w + 'px;height:' + h + 'px;overflow:hidden;background:transparent}'
  + '.d{position:absolute;left:' + (-0.9 * Math.max(w, h)) + 'px;top:' + (-0.6 * Math.max(w, h)) + 'px;width:' + 2.8 * Math.max(w, h) + 'px;height:' + 2.2 * Math.max(w, h) + 'px;transform:rotate(-30deg);display:flex;flex-direction:column;justify-content:space-between;font:700 ' + 26 * s + 'px G;letter-spacing:.24em;color:rgba(255,255,255,.2);-webkit-text-stroke:' + s + 'px rgba(0,0,0,.2);white-space:nowrap}'
  + '.d i{display:inline-block;width:' + 90 * s + 'px}'
  + '.c{position:absolute;right:' + 18 * s + 'px;bottom:' + 22 * s + 'px;display:flex;align-items:center;gap:' + 8 * s + 'px;padding:' + 7 * s + 'px ' + 12 * s + 'px ' + 7 * s + 'px ' + 10 * s + 'px;border-radius:' + 999 + 'px;background:rgba(11,13,12,.58);color:#F3F1EA;font:600 ' + 15 * s + 'px/1 G;letter-spacing:.01em}'
  + '.c b{width:' + 8 * s + 'px;height:' + 8 * s + 'px;border-radius:50%;background:#2BE47A}</style></head><body><div class="d">' + rows + '</div><div class="c"><b></b>Tomorrows Studio preview</div></body></html>'; };
const b = await chromium.launch();
for (const [w, h] of [[720, 1280], [1280, 720]]) { const p = await b.newPage({ viewport: { width: w, height: h } }); await p.setContent(html(w, h)); await p.evaluate(() => (document as any).fonts.ready); await p.waitForTimeout(300); await p.screenshot({ path: OUT + '/wm-' + w + 'x' + h + '.png', omitBackground: true }); await p.close(); }
await b.close(); console.log(OUT);
