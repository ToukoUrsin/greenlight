// Caption and screen every training clip with Claude vision (Claude gateway). One call per clip: 4 frames + the ad's own text.
// The caption is written the way the serving lanes prompt LTX (camera move, subject in plain words, surface, light, background),
// so the LoRA learns the look and motion of the clip, not a new vocabulary. The screen decides what may enter training:
//   niche        a small business that makes or serves its own thing (food, cafe, shop, product); apps, games, courses, chains out
//   text_overlay none | small | heavy     heavy burned-in text is dropped: it is what makes a video model garble letters
//   face         a recognisable face is the main subject: dropped (privacy, and the director's rule for what we show)
//   dated        the ad is about a dated event or offer: a short run is then by design, so it is never a non-performer
//   hook_type    how the shot opens; the same vocabulary the bandit in learn/ can use for its hook arms
// The caption model never sees the label (performer / non-performer).
//
//   hsec exec --only CLAUDE_GATEWAY_KEY -- claude-gateway bun gpu/train-ads/caption.ts --clips RUNS/learn/ads-round1/clips.jsonl --frames DIR --out RUNS/learn/ads-round1/captions.jsonl
import { existsSync } from 'node:fs';
import { appendJsonl, arg, claude, imageBlock, parseJson, pool, readJsonl, tokens } from '../../learn/lib.ts';

export const CAPTION_MODEL = arg('model', 'claude-opus-5-5')!;
export const HOOKS = ['product-closeup', 'making-or-pouring', 'reveal', 'person-to-camera', 'place-ambience', 'text-first', 'before-after', 'offer', 'hands-with-product', 'eating-or-using', 'other'];
export const SEGMENTS = ['cafe', 'coffee-roastery', 'bakery', 'restaurant', 'chocolate', 'icecream', 'ceramics', 'florist', 'candles', 'skincare', 'craft-brewery', 'tea', 'jewellery', 'fashion', 'design', 'food-product', 'drink-product', 'shop', 'other'];
const SYSTEM = `You describe single shots cut from real social video ads so they can train a video model. You get 4 frames of one 2 to 3 second vertical shot, in order, plus the ad's own text for context.
Return JSON only, no code fence:
{"caption": "...", "niche": true|false, "segment": "<one of: ${SEGMENTS.join(', ')}>", "content": "product|food|drink|place|hands|people|graphic|screen|other", "text_overlay": "none|small|heavy", "overlay_text": "<the burned-in text if any, else empty>", "face": true|false, "dated": true|false, "hook_type": "<one of: ${HOOKS.join(', ')}>", "camera": "static|push-in|pull-back|pan|tilt|orbit|handheld|tracking|other", "craft": 0-10}
caption: 60 to 110 words, one paragraph, present tense, plain words, no brand names. Start with the camera (move or locked off), then the subject exactly as seen, the surface and setting, the light and its direction, what moves between the frames, then the look (lens feel, depth of field, colour). If there is burned-in text, end with: 'On-screen text reads "<text>".'
niche: true only if this is an ad of a small or independent business that makes, serves or sells its own physical thing (cafe, bakery, restaurant, roastery, chocolate, ceramics, flowers, candles, skincare, brewery, a small shop or product brand). False for apps, games, courses, software, real estate, recruiting, big chains, marketplaces, politics, events without a product.
text_overlay: none; small (a logo, a short caption or sticker covering under about 10% of the frame); heavy (titles or captions that dominate the frame, or a text-only card).
face: true if a recognisable human face is the main subject of the shot.
dated: true if the ad text is about something with a date (an event, a weekend, a holiday offer, a sale that ends, an opening day), so that stopping it early was planned.
craft: how well the shot is made as an ad shot (light, composition, focus, stability). 5 is a decent phone clip, 8 is professional.`;

if (import.meta.main) {
  const clips = readJsonl<any>(arg('clips')!), out = arg('out')!, fdir = arg('frames');
  const have = new Set(readJsonl<any>(out).map((c) => c.clip_id));
  const todo = clips.filter((c) => !have.has(c.clip_id));
  let done = 0, failed = 0;
  await pool(todo, Number(arg('concurrency', '10')), async (c) => {
    try {
      const fr = (c.frames as string[]).map((f) => (fdir ? `${fdir}/${f.split('/').pop()}` : f)).filter((f) => existsSync(f));
      if (fr.length < 3) throw new Error('frames missing');
      const ctx = `Ad text: ${JSON.stringify((c.ad_text ?? '').slice(0, 400))}. Ad title: ${JSON.stringify(c.ad_title ?? '')}. Advertiser page: ${JSON.stringify(c.brand ?? '')}. Call to action: ${JSON.stringify(c.cta ?? '')}.`;
      const j = parseJson(await claude([{ type: 'text', text: 'Frames in order:' }, ...fr.map(imageBlock), { type: 'text', text: ctx + ' Describe and screen this shot. JSON only.' }], { system: SYSTEM, model: CAPTION_MODEL, max_tokens: 1500 }));
      appendJsonl(out, { clip_id: c.clip_id, ...j, caption_model: CAPTION_MODEL });
      done++;
    } catch (e) { failed++; console.error('caption failed', c.clip_id, String(e).slice(0, 160)); }
    if ((done + failed) % 50 === 0) console.error(`[caption] ${done + failed}/${todo.length}`);
  });
  console.log(JSON.stringify({ captioned_now: done, failed, total: readJsonl(out).length, tokens }));
}
