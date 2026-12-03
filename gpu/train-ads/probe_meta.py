import sys, json, re, asyncio
from playwright.async_api import async_playwright
url = sys.argv[1]; proxy = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] != '-' else None
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True, proxy={'server': proxy} if proxy else None)
        ctx = await b.new_context(user_agent='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', locale='en-US', viewport={'width':1400,'height':2000})
        page = await ctx.new_page()
        bodies = []
        async def on_resp(r):
            if 'graphql' in r.url:
                try:
                    t = await r.text(); bodies.append(t)
                except Exception: pass
        page.on('response', lambda r: asyncio.create_task(on_resp(r)))
        await page.goto(url, wait_until='domcontentloaded', timeout=60000)
        await page.wait_for_timeout(6000)
        html = await page.content()
        for _ in range(3):
            await page.mouse.wheel(0, 6000); await page.wait_for_timeout(2500)
        print(json.dumps({'title': await page.title(), 'html_len': len(html), 'mp4_in_html': len(re.findall(r'video_hd_url', html)), 'sd': len(re.findall(r'video_sd_url', html)), 'gql': len(bodies), 'gql_hd': sum(len(re.findall(r'video_hd_url', x)) for x in bodies), 'login': 'login' in page.url, 'url': page.url, 'ids': len(set(re.findall(r'ad_archive_id":"?(\d+)', html)))}))
        open(sys.argv[3], 'w').write(html)
        open(sys.argv[3] + '.gql', 'w').write('\n'.join(bodies))
        await b.close()
asyncio.run(main())
