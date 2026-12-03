#!/usr/bin/env python3
"""deck/tools/check.py: drive the deck like the presenter does (real key presses, transitions on) and report.
    python3 deck/tools/check.py   -> shots/live-*.png and a line per check"""
import glob, os, sys, time
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); URL = 'file://' + HERE + '/index.html?present=1&res=0.6'
errs = []
with sync_playwright() as p:
    exe = (sorted(glob.glob(os.path.expanduser('~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome'))) or [None])[-1]
    b = p.chromium.launch(executable_path=exe, headless=True, args=['--no-sandbox', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    for (w, h) in ((1920, 1080), (1366, 768)):
        ctx = b.new_context(viewport=dict(width=w, height=h)); pg = ctx.new_page()
        pg.on('console', lambda m: errs.append('console ' + m.text[:200]) if m.type == 'error' else None); pg.on('pageerror', lambda e: errs.append('pageerror ' + str(e)[:300]))
        pg.on('requestfailed', lambda r: errs.append('requestfailed ' + r.url[-80:])); pg.on('request', lambda r: errs.append('NETWORK ' + r.url[:120]) if r.url.startswith('http') else None)
        pg.goto(URL); pg.wait_for_timeout(1200)
        n = pg.evaluate('window.DECK.steps.length'); tag = '%d' % w
        vis = lambda: pg.evaluate("[...document.querySelectorAll('.st')].filter(e => getComputedStyle(e).visibility === 'visible' && +getComputedStyle(e).opacity > .5).length")
        for i in range(2, n + 1):
            pg.keyboard.press('ArrowRight')
            if w == 1920 and i in (4, 5, 7, 9): pg.wait_for_timeout(430); pg.screenshot(path=HERE + '/shots/live-%02d-mid.png' % i); pg.wait_for_timeout(250); pg.screenshot(path=HERE + '/shots/live-%02d-mid2.png' % i); pg.wait_for_timeout(900)
            else: pg.wait_for_timeout(1900)
            on = pg.evaluate("[...document.querySelectorAll('.st.on')].length")
            if on != 1 or vis() != 1: errs.append('step %d: slides on = %s, visible = %s' % (i, on, vis()))
        hud = pg.evaluate("getComputedStyle(document.querySelector('#hud')).display + '/' + getComputedStyle(document.querySelector('#help')).display")
        if hud != 'none/none': errs.append('chrome visible in present mode: ' + hud)
        if w == 1920:
            pg.screenshot(path=HERE + '/shots/live-last.png')
            print('3D scene running:', pg.evaluate('!!(window.K3 && window.K3.ok)')); print('timer after the walk:', pg.text_content('#tm'), '| step:', pg.text_content('#hs'))
            pg.keyboard.press('2'); pg.wait_for_timeout(1200); print('key 2 ->', pg.text_content('#hs'))
            pg.keyboard.press('x'); pg.wait_for_timeout(300); print('X -> losses chart in overlay:', pg.evaluate("!!document.querySelector('#ov svg')")); pg.keyboard.press('x'); pg.wait_for_timeout(200)
            pg.keyboard.press('Enter'); pg.wait_for_timeout(500); pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(300); print('proof shows:', pg.inner_text('#proof .id')); pg.keyboard.press('Escape')
            pg.keyboard.press('q'); pg.wait_for_timeout(200); pg.keyboard.press('3'); pg.wait_for_timeout(200); print('Q, 3 ->', pg.inner_text('#ov h3')[:60]); pg.screenshot(path=HERE + '/shots/live-qa.png')
            pg.keyboard.press('Enter'); pg.wait_for_timeout(500); print('Q, Enter -> proof', pg.inner_text('#proof .id')); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
            print('overlay closed:', pg.evaluate("document.querySelector('#ov').className === ''"), '| still on', pg.text_content('#hs'))
            pg.keyboard.press('g'); pg.wait_for_timeout(200); print('G -> svg in overlay:', pg.evaluate("!!document.querySelector('#ov svg')")); pg.keyboard.press('g')
            for j in range(2): pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(1900)
            pg.keyboard.press('v'); pg.wait_for_timeout(2500); print('V on', pg.text_content('#hs'), '->', (('video ' + pg.get_attribute('#ov video', 'src')) if pg.query_selector('#ov video') else pg.inner_text('#ov pre') if pg.query_selector('#ov pre') else pg.inner_text('#toast'))[:70].replace(chr(10), ' / ')); pg.screenshot(path=HERE + '/shots/live-take.png'); pg.keyboard.press('Escape')
            pg.keyboard.press('d'); pg.wait_for_timeout(300); print('D ->', 'video' if pg.query_selector('#ov video') else pg.inner_text('#toast')[:70]); pg.keyboard.press('Escape')
            pg.keyboard.press('n'); pg.wait_for_timeout(300); print('notes on top:', pg.inner_text('#notes')[:60].replace(chr(10), ' / ')); pg.keyboard.press('n')
            with ctx.expect_page() as pop: pg.keyboard.press('w')
            nw = pop.value; nw.wait_for_timeout(1500); print('notes window:', nw.inner_text('#pos'), '|', nw.inner_text('#time'), '|', nw.inner_text('#say')[:70].replace(chr(10), ' / ')); nw.screenshot(path=HERE + '/shots/live-noteswin.png')
            nw.keyboard.press('ArrowRight'); pg.wait_for_timeout(1300); print('arrow in the notes window ->', pg.text_content('#hs'))
            pg.keyboard.press('t'); pg.wait_for_timeout(1100); print('T ->', pg.text_content('#tm'))
            fr = pg.evaluate('''async () => { const fr = []; let last = performance.now(), n = 0; window.KEEL.go(2);
                await new Promise(r => { function f(t) { fr.push(t - last); last = t; if (++n < 90) requestAnimationFrame(f); else r(); } requestAnimationFrame(f); });
                fr.sort((a, b) => a - b); return [fr[45], fr[85], fr[89]]; }''')
            print('zoom transition, frame ms (headless, software rendering; a laptop GPU is faster): median %.1f p95 %.1f max %.1f' % tuple(fr))
        ctx.close()
    b.close()
print('errors:', len(errs)); [print(' ', e) for e in errs[:20]]
