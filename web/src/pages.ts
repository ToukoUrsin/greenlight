// Server-rendered pages. Tokens: web/BRAND.md
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const safeUrl = (u: string) => (/^https?:\/\//i.test(u || '') ? u : '#');
const head = (title: string, extra = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#0B0D0C"><title>${esc(title)}</title><link rel="preload" href="/static/fonts/schibsted-grotesk-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/ops/static/gl.css?v=${V}"><link rel="icon" type="image/svg+xml" href="/static/brand/favicon.svg"><link rel="icon" type="image/png" sizes="32x32" href="/static/brand/favicon-32.png"><link rel="apple-touch-icon" href="/static/brand/apple-touch-icon.png"><script src="/static/ph.js?v=${V}"></script>${extra}</head>`;
const V = Date.now().toString(36);
// Every page loads /static/ph.js (PostHog: page views, clicks, replay). It skips the console at /ops.
const EXT = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M4.5 2.5H2.5v7h7v-2M7 2.5h2.5V5M9.5 2.5 5.5 6.5"/></svg>';
const SND_OFF = '<svg class="off" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M2.5 6v4h2.5l3.5 3V3L5 6H2.5zM11 6l3.5 4M14.5 6 11 10"/></svg>';
const SND_ON = '<svg class="onx" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M2.5 6v4h2.5l3.5 3V3L5 6H2.5zM11 5.5c1 1.4 1 3.6 0 5M12.8 3.6c2 2.5 2 6.300 0 8.800"/></svg>';

// Public pages (director 14:10 EET): the owner sees a small studio that made them an ad. No word on how it is made, no research, no sources.
// Never on a public page or in its meta: AI, agent(s), swarm, generated, model, pipeline, Keenable, LTX, Wan, Remotion, Fable, Claude, automated, bot.
const pubHead = (title: string, desc = '', image = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#0B0D0C"><title>${esc(title)}</title>${desc ? `<meta name="description" content="${esc(desc)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="website">` : ''}${image ? `<meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${esc(image)}">` : ''}<link rel="preload" href="/static/fonts/schibsted-grotesk-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/static/site.css?v=${V}"><link rel="icon" type="image/svg+xml" href="/static/brand/favicon.svg"><link rel="icon" type="image/png" sizes="32x32" href="/static/brand/favicon-32.png"><link rel="apple-touch-icon" href="/static/brand/apple-touch-icon.png"><script src="/static/ph.js?v=${V}"></script></head>`;
const MARK = '<img class="mark" src="/static/brand/tomorrow-studio-logo-white.svg" alt="Tomorrows Studio" width="102" height="40">';
const eur = (n: number) => 'EUR ' + (Number.isInteger(n) ? String(n) : n.toFixed(2));

// the business runs ads of its own now: the dossier's running ads whose advertiser or landing page is its own site (or a social handle that is its name)
function runsOwnAds(d: any): boolean {
  const myHost = host(d.url || ''); const sameSite = (u: string) => { const h = host(/^https?:/i.test(u || '') ? u : 'https://' + (u || '')); return !!h && !!myHost && (h === myHost || h.endsWith('.' + myHost) || myHost.endsWith('.' + h)); };
  const oa = d.own_ads || {}; const label = myHost.split('.')[0].replace(/[^a-z0-9]/gi, '').toLowerCase();
  const handle = (u: string) => { const m = /(?:instagram|facebook|tiktok)\.com\/(?:_u\/)?@?([\w.-]+)/i.exec(u || ''); return m ? m[1].replace(/[^a-z0-9]/gi, '').toLowerCase() : ''; };
  const sameName = (u: string) => label.length >= 6 && handle(u) === label;
  const own = Array.isArray(oa.ads) ? oa.ads.filter((a: any) => sameSite(a.advertiser) || sameSite(a.landing) || sameName(a.advertiser) || sameName(a.landing)).length : 0;
  return Number(oa.running) > 0 && own > 0;
}

export function previewPage(b: any, opt: { wide?: boolean; paidWide?: boolean; checkout: boolean; offer?: { code: string; price_eur: number; list_eur: number; expires_at: string } | null; [k: string]: unknown }) {
  const d = b.dossier || {}, f = b.files || {};
  const name = d.name || b.slug; const m = '/m/' + b.slug + '/';
  const v = (p: string) => (f[p] ? m + p + '?v=' + f[p].v : '');
  const hasV = !!f['preview.mp4'], hasW = !!opt.wide; const sold = opt.sold as { test?: boolean } | null | undefined; const ready = !sold && (hasV || !!b.paid);
  const offer = opt.offer && !b.paid ? opt.offer : null;
  const price = offer ? eur(offer.price_eur) : 'EUR 99'; const tq = encodeURIComponent(String(opt.t || '')); const goHref = '/go/' + esc(b.slug) + '?' + (offer ? 'code=' + encodeURIComponent(offer.code) + '&amp;' : '') + 't=' + tq;   // code first: the owner page (frontend/src/data/offer.ts) reads it as /go/<slug>?code=
  const until = offer ? new Date(offer.expires_at).toLocaleString('en-GB', { timeZone: 'Europe/Helsinki', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const line = runsOwnAds(d) ? 'Made to run next to the ads you already have.' : hasW ? 'Your new ad, for the phone and the wide screen. Best with the sound on.' : 'Your new ad. Best with the sound on.';
  const fmt = hasW ? `<div class="fmt" role="group" aria-label="Format"><button type="button" data-f="v" aria-pressed="true">Vertical<small>9:16</small></button><button type="button" data-f="w" aria-pressed="false">Wide<small>16:9</small></button></div>` : '';
  const data = { slug: b.slug, t: String(opt.t || ''), paid: !!b.paid, sold: !!sold, hasVideo: hasV, v: { src: v('preview.mp4'), poster: v('poster.jpg') }, w: hasW ? { src: v('preview-16x9.mp4'), poster: v('poster-16x9.jpg') } : null };
  const gets = ['Vertical film, 1080 x 1920, no watermark', ...(hasW || opt.paidWide ? ['Wide film, 1920 x 1080, no watermark'] : []), 'Yours to run anywhere, with a licence key'];
  const ogImg = f['poster-16x9.jpg'] ? String(opt.origin || '') + v('poster-16x9.jpg') : f['poster.jpg'] ? String(opt.origin || '') + v('poster.jpg') : '';
  return pubHead(name + ': your ad', 'An ad made for ' + name + '.', ogImg) + `<body class="bp${b.paid ? ' paid' : ''}">
<header class="top">${MARK}<span class="top-r">${b.paid ? 'Your ad' : 'Preview'}</span></header>
<main class="bp-main">
<div class="bp-head"><h1>${esc(name)}</h1><p class="line">${esc(line)}</p></div>
<section class="bp-film">${fmt}
<div class="frame is-v" id="frame">
<video id="clean" playsinline muted loop preload="none" aria-hidden="true"></video>
${hasV ? `<video id="wm" playsinline muted loop autoplay preload="auto" poster="${esc(v('poster.jpg'))}" src="${esc(v('preview.mp4'))}" aria-label="The ad for ${esc(name)}"></video>` : `<div id="wm" class="wait-film"><p>Your ad is almost ready.</p><p class="s">This page shows it the moment it is.</p></div>`}
<div class="sweep" id="sweep"></div>
<button class="sound" id="sound" type="button" aria-label="Sound on or off">${SND_OFF}${SND_ON}<span class="off">Sound</span><span class="onx">Sound on</span></button>
<div class="prog"><i id="prog"></i></div>
</div>
<p class="wm-note">${sold ? 'Preview, with its watermark.' : 'Preview. The watermark comes off when you buy it.'}</p>
</section>
<section class="bp-buy">
${sold ? `<p class="offer">${sold.test ? 'This ad has been paid for in a test payment.' : 'This ad has been bought.'} The films without the watermark and the licence key are on the buyer&#39;s own link.</p>` : ''}
<div class="buy" id="buy"${ready ? '' : ' hidden'}>
<div class="price"><b>${price}</b>${offer ? `<s>EUR ${esc(offer.list_eur)}</s>` : ''}</div>
${offer ? `<p class="offer">Launch price until ${esc(until)}, Helsinki time. <span id="left" data-until="${esc(offer.expires_at)}"></span>The code <code>${esc(offer.code)}</code> is applied at checkout.</p>` : '<p class="offer">One payment.</p>'}
<a class="btn cta" href="${goHref}" data-plan="single" data-price="${offer ? offer.price_eur : 99}">Buy the ad, ${price}</a>
<ul class="gets">${gets.map(g => `<li>${esc(g)}</li>`).join('')}</ul>
<ol class="next" aria-label="What happens next"><li><span><b>Pay once</b> on the secure checkout.</span></li><li><span><b>The watermark comes off</b> right here, on this page.</span></li><li><span><b>Download</b> ${hasW || opt.paidWide ? 'both films' : 'the film'} and your licence key.</span></li></ol>
</div>
<div class="unl" id="unl">
<h2>It is yours.</h2>
<p class="unl-s">Thank you. Your downloads are below.</p>
<div class="dls">
<a class="dl" data-a="9:16" aria-disabled="true"><span class="n">Vertical</span><span class="a">1080 x 1920</span><span class="s">Preparing</span></a>
<a class="dl" data-a="16:9" aria-disabled="true" hidden><span class="n">Wide</span><span class="a">1920 x 1080</span><span class="s">Preparing</span></a>
</div>
<div class="lic"><span class="k">Licence key</span><div class="key"><code id="lic"></code><button id="copy" type="button">Copy</button></div></div>
<div class="meta"><span id="paidat"></span><a id="receipt" hidden target="_blank" rel="noopener">Receipt</a><span class="flag" id="testpay" hidden>test payment</span></div>
</div>
<p class="fine">${sold ? '' : '<span class="pre">If you do not want it, do nothing: nobody is charged. </span>'}Questions, or a change you would like? Reply to the message that brought you here. Payments are handled by CREEM.</p>
</section>
</main>
<div class="bar"${ready ? '' : ' hidden'}><a class="btn cta" href="${goHref}" data-plan="single" data-price="${offer ? offer.price_eur : 99}">Buy the ad, ${price}</a><div class="wait">Confirming your payment</div><a class="btn got" id="bardl" href="#unl">Download your ad</a></div>
<script>window.GL=${JSON.stringify(data).replace(/</g, '\\u003c')}</script><script src="/static/preview.js?v=${V}"></script>
</body></html>`;
}

export function notFoundPage(title = 'Nothing here', body = 'This preview link is not valid, or the ad has been withdrawn.') {
  return pubHead('Tomorrows Studio') + `<body class="nfp"><main class="nf">${MARK}<h1>${esc(title)}</h1><p>${esc(body)}</p></main></body></html>`;
}

const agentSteps = (o: string) => [
  { h: 'Get credits', p: 'Your owner pays once through CREEM: EUR 349 for 5 ads. You get a checkout link to hand over, then claim the credential.',
    code: `curl -s -X POST ${o}/api/agent/credits \\\n  -H 'content-type: application/json' \\\n  -d '{"agent":"my-agent"}'`, out: '201 {"checkout_url":"https://...","checkout_id":"ch_...","claim_token":"..."}',
    code2: `curl -s '${o}/api/agent/credits/<checkout_id>?claim=<claim_token>'`, out2: '{"status":"pending"} until paid, then {"status":"paid","credential":"gla_...","credits":5}' },
  { h: 'Order an ad', p: 'One call, one credit. Give the website of the business the ad is for.',
    code: `curl -s -X POST ${o}/api/agent/orders \\\n  -H 'authorization: Bearer gla_...' \\\n  -H 'content-type: application/json' \\\n  -d '{"url":"https://the-business.example","agent":"my-agent"}'`, out: '201 {"id":"ord_...","status":"queued","payment":{"state":"paid","credits_left":4}}\n402 when no credits are left, 401 for a bad credential. An order exists only once it is paid for.' },
  { h: 'Poll until it is done', p: 'The ad is researched, written, rendered and checked before the status turns to done. A failed order gives the credit back.',
    code: `curl -s ${o}/api/agent/orders/<id>`, out: `{"status":"queued | making | done | failed","page":"${o}/v/<slug>","download":"${o}/dl/..."}\npage: the ad, with the evidence behind every choice\ndownload: the clean 1080 x 1920 file, through a link signed for your order, valid one hour` },
];
export function agentDoc(origin: string) {
  return `# Tomorrows Studio for agents

Our agents find a business, make its ad without being asked, and sell it to the owner. EUR 99. The ad is a finished 15 to 20 second vertical video made from what is public about the business: its reviews, its own site over the years, the ads its competitors keep running.

A side door: an agent can also order one ad for a named business over HTTP and pay with CREEM credits. One ad is one credit.

` + agentSteps(origin).map((s, i) => `${i + 1}. ${s.h}\n${s.p}\n\n${s.code}\n  -> ${s.out.replace(/\n/g, '\n  -> ')}${s.code2 ? '\n\n' + s.code2 + '\n  -> ' + s.out2 : ''}\n`).join('\n') + `
Finished ads you may look at: GET ${origin}/api/ads
`;
}
const PRE = (code: string) => `<div class="code"><pre>${esc(code)}</pre><button class="cp" type="button">Copy</button></div>`;
const COPYJS = `<script>document.addEventListener('click',function(e){var b=e.target.closest('.cp');if(!b)return;var t=b.parentNode.querySelector('pre').textContent;navigator.clipboard&&navigator.clipboard.writeText(t);b.textContent='Copied';setTimeout(function(){b.textContent='Copy'},1400)})</script>`;
export function agentsPage(origin: string, sandbox: boolean) {
  return head('Tomorrows Studio for agents') + `<body class="ag">
<header class="pv-top"><a class="gl-logo" href="/"><i></i>Tomorrows Studio</a><span class="lbl">For agents</span></header>
<main class="ag-main">
<h1>Order a finished video ad over HTTP.</h1>
<p class="lead">Give Tomorrows Studio the website of a business. It reads what is public about it, makes a 15 second vertical ad, and checks it before you get it. One ad is one CREEM credit.${sandbox ? ' <span class="flag">CREEM test mode today: no real money moves</span>' : ''}</p>
<ol class="steps">${agentSteps(origin).map(s => `<li><h2>${esc(s.h)}</h2><p>${esc(s.p)}</p>${PRE(s.code)}<pre class="out">${esc(s.out)}</pre>${s.code2 ? PRE(s.code2) + `<pre class="out">${esc(s.out2!)}</pre>` : ''}</li>`).join('')}</ol>
<h2 class="h">MCP</h2>
<p class="lead">The same four calls as tools: buy_credits, claim_credits, order_ad, order_status. Streamable HTTP, no session.</p>
${PRE(`curl -s -X POST ${origin}/mcp \\\n  -H 'content-type: application/json' \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`)}
<p class="fine">Plain text for a model to read: <a href="/llms.txt">/llms.txt</a>. Finished ads you may look at: <a href="/api/ads">/api/ads</a>. Payments are handled by CREEM.</p>
</main>${COPYJS}</body></html>`;
}
// The public front page (director 14:10 EET): the studio's reel. The wordmark, one line, the price, the films. Nothing about how they are made.
// The reel is public: every film plays with its watermark, and the page says so (F2, 14:10 UTC).
export function frontPage(o: { ads: { slug: string; name: string; v: number; poster: boolean; tile: boolean; wide: number | null; posterWide: boolean }[]; all?: boolean; origin?: string }) {
  const ads = o.ads; const anyWide = ads.some(a => a.wide);
  const card = (a: typeof ads[number], i: number) => { const m = '/m/' + esc(a.slug) + '/';
    return `<figure class="film${a.wide ? ' has-w' : ''}${i === 0 ? ' lead' : ''}"><div class="fr"><video muted loop playsinline preload="none" data-v="${m}preview.mp4?v=${a.v}"${a.poster ? ` data-vp="${m}poster.jpg?v=${a.v}"` : ''}${a.wide ? ` data-w="${m}preview-16x9.mp4?v=${a.wide}"${a.posterWide ? ` data-wp="${m}poster-16x9.jpg?v=${a.wide}"` : ''}` : ''} aria-label="Ad for ${esc(a.name)}"></video><button class="snd" type="button" aria-label="Sound on or off for ${esc(a.name)}">${SND_OFF}${SND_ON}</button></div><figcaption>${esc(a.name)}</figcaption></figure>`; };
  const lead = ads[0]; const og = lead ? String(o.origin || '') + '/m/' + lead.slug + '/' + (lead.posterWide ? 'poster-16x9.jpg?v=' + lead.wide : 'poster.jpg?v=' + lead.v) : '';
  const how = `<section class="how" aria-label="How it works"><ol><li><h2>We pick a business we would like to work for.</h2><p>A café, a bakery, a small shop. Nobody has to ask.</p></li><li><h2>We make its ad, finished.</h2><p>A vertical film for the phone and a wide one for every other screen, with sound.</p></li><li><h2>The owner gets a link to it.</h2><p>Buy it for EUR 99 and the watermark comes off. Or do nothing, and nobody is charged.</p></li></ol></section>`;
  return pubHead('Tomorrows Studio: we make the ad first', 'We make the ad first. If you like it, it is yours. EUR 99 a film.', og) + `<body class="fp${anyWide ? ' any-w' : ''}${ads.length ? '' : ' empty'}">
<header class="top">${MARK}<span class="top-r">EUR 99 a film</span></header>
<main>
<section class="fp-hero"><h1>We make the ad first.<span>If you like it, it is yours.</span></h1><p class="fp-sub">Short films for small businesses, made before we say hello. One price: EUR 99.</p></section>
${ads.length ? `<section class="reel" aria-label="Our work">${ads.map(card).join('')}</section>` : ''}
${how}
</main>
<footer class="fp-foot"><p>Every film here was made for the business it names. Each keeps its watermark until its owner buys it.</p>${MARK}</footer>
${ads.length ? `<script src="/static/front.js?v=${V}"></script>` : ''}
</body></html>`;
}

export function consolePage() {
  const tabs = [['hunt', 'Hunt'], ['factory', 'Factory'], ['wall', 'Wall'], ['learning', 'Learning']];
  return head('Tomorrows Studio console', '<link rel="stylesheet" href="/ops/static/vendor/maplibre-gl.css"><link rel="stylesheet" href="/ops/static/console.css?v=' + V + '">') + `<body class="con">
<header class="bar">
<span class="gl-logo live"><i></i>Tomorrows Studio</span>
<nav id="tabs">${tabs.map(([k, l], i) => `<button data-view="${k}"><span class="k">${i + 1}</span>${l}</button>`).join('')}</nav>
<div class="counts" id="counts"></div>
<div class="clock"><span id="mode" class="lbl"></span><span id="clock" class="mono"></span></div>
</header>
<main id="views">
<section class="view" id="v-hunt"><div id="map"></div><aside class="found" id="found"></aside><aside class="dossier" id="dossier"></aside></section>
<section class="view" id="v-factory"><aside class="jobs" id="jobs"></aside><div class="stage" id="stage"></div><aside class="fleet" id="fleet"></aside></section>
<section class="view" id="v-wall"><div class="grid" id="wall"></div><div class="wall-foot" id="wallfoot"></div></section>
<section class="view" id="v-learning"><div class="learn" id="learn"></div></section>
</main>
<div class="player" id="player" hidden></div>
<div class="replay-tag" id="replaytag" hidden></div>
<script src="/ops/static/vendor/maplibre-gl.js"></script><script src="/ops/static/console.js?v=${V}"></script>
</body></html>`;
}
