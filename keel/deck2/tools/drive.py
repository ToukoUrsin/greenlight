#!/usr/bin/env python3
"""deck2/tools/drive.py: press through the live deck (no ?still), report JS errors, scene cost, overlays, the notes window. Software GL: fps here is not the laptop's.
    On a shared box: nice -n 15 taskset -c 0-3 python3 deck2/tools/drive.py"""
import json, os, sys
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
q = '?lite=1' if '--lite' in sys.argv else ''
errs = []
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--allow-file-access-from-files', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required'])
    SHOTS = '--shots' in sys.argv
    pg = b.new_page(viewport={'width': 640, 'height': 360}); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('file://' + HERE + '/index.html' + q); pg.wait_for_function('window.__ready === true', timeout=90000); pg.wait_for_timeout(1500)
    n = pg.evaluate('DECK.steps.length'); seen = []
    for k in range(1, n):
        pg.keyboard.press('ArrowRight')
        if k == 4 and SHOTS: pg.wait_for_timeout(420); pg.screenshot(path=HERE + '/shots/mid-move.png')
        pg.wait_for_timeout(1300); seen.append(pg.evaluate("[location.search, document.getElementById('slide').className, document.getElementById('slide').innerText.replace(/\\s+/g,' ').slice(0,60), KEELSCENE.moving()]"))
    for s in seen: print(s)
    print('info', json.dumps(pg.evaluate('KEELSCENE.info()')))
    pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(1500); pg.keyboard.press('Home'); pg.wait_for_timeout(1500); pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(1800)
    pg.keyboard.press('Enter'); print('proof', pg.evaluate("document.getElementById('proof').className + ' | ' + document.getElementById('proof').innerText.slice(0,80)")); pg.keyboard.press('Enter')
    pg.keyboard.press('v'); pg.wait_for_timeout(1500); print('clip', pg.evaluate("(function(){var v=document.querySelector('#clip video');return v?[document.getElementById('clip').className,v.currentSrc.split('/').pop(),v.readyState,v.videoWidth,v.videoHeight,v.paused]:null})()")); SHOTS and pg.screenshot(path=HERE + '/shots/clip.png'); pg.keyboard.press('Escape')
    with pg.expect_popup() as pi: pg.keyboard.press('n')
    nw = pi.value; nw.wait_for_timeout(700); print('notes', repr(nw.evaluate("document.body.innerText").replace('\n', ' / ')[:260]))
    nw.keyboard.press('ArrowRight'); nw.wait_for_timeout(1200); print('notes after right in notes window', repr(nw.evaluate("document.querySelector('header').innerText").replace('\n', ' ')), pg.evaluate('location.search'))
    nw.keyboard.press('ArrowLeft'); nw.wait_for_timeout(900); pg.bring_to_front(); pg.keyboard.press('n'); pg.wait_for_timeout(300); print('notes closed', nw.is_closed())
    pg.keyboard.press('p'); print('pair card', repr(pg.evaluate("document.getElementById('qa').innerText.replace(/\\s+/g,' ')"))); pg.keyboard.press('p')
    pg.keyboard.press('q'); pg.keyboard.press('3'); print('qa', pg.evaluate("document.getElementById('qa').innerText.replace(/\\s+/g,' ').slice(0,90)")); pg.keyboard.press('Escape')
    print('after esc', pg.evaluate("[document.body.className, document.getElementById('clip').className, document.getElementById('qa').className]"))
    b.close()
for e in sorted(set(errs))[:12]: print('ERR', e[:300])
print('errors', len(errs))
