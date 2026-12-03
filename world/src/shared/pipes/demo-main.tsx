// Demo page for the shared 3D pipes view (pipes-demo.html). All three real uses are mounted at once; keys switch between them.
// Keys: 1 2 3 use, right/left stage, p paid, o on/off, b backdrop, h hide this line.
// URL: ?use=1|2|3&active=<stage id>&tone=paid&bg=city&on=0&hud=0
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../tokens.css'
import { Pipes } from './index'
import type { PipeFlow, PipeStage } from './types'

interface Use { key: string; stages: PipeStage[]; flows: PipeFlow[] }

// ---------- real pictures (served at ./media/<lane>/<file>) ----------
// New York businesses the hunt kept (find-new-york.json warm[], small map thumbs)
const NY = [
    './media/city/thumb/mightyoakroasters.jpg',
    './media/city/thumb/fatwitch.jpg',
    './media/city/thumb/marianella.jpg',
    './media/city/thumb/raakachocolate.jpg',
    './media/city/thumb/sugarhillcreamery.jpg',
    './media/city/thumb/sweetwaterlabsnyc.jpg',
    './media/city/thumb/swmsweets.jpg',
    './media/city/thumb/seycoffee.jpg',
    './media/city/thumb/daveysicecream.jpg',
    './media/city/thumb/sorate.jpg',
    './media/city/thumb/brooklyncandlestudio.jpg',
    './media/city/thumb/noonasicecream.jpg',
    './media/city/thumb/chocolatmoderne.jpg',
    './media/city/thumb/francanyc.jpg',
    './media/city/thumb/pulleycollective.jpg',
    './media/city/thumb/stonestreetcoffee.jpg',
    './media/city/thumb/apothekeco.jpg',
    './media/city/thumb/caffepanna.jpg',
    './media/city/thumb/bellocqtea.jpg',
    './media/city/thumb/wilcoxsonbrooklynceramics.jpg',
    './media/city/thumb/bonjil.jpg',
    './media/city/thumb/fineandraw.jpg',
    './media/city/thumb/gelatoville.jpg',
    './media/city/thumb/newyorkstoneware.jpg',
  ]
// Stick With Me Sweets product and shop photos (swmsweets.json photos/products, 420 px)
const SWM = [
    './media/dossier/swmsweets/assets_photo-01-420.jpg',
    './media/dossier/swmsweets/assets_photo-02-420.jpg',
    './media/dossier/swmsweets/assets_photo-03-420.jpg',
    './media/dossier/swmsweets/assets_photo-04-420.jpg',
    './media/dossier/swmsweets/assets_photo-05-420.jpg',
    './media/dossier/swmsweets/assets_photo-06-420.jpg',
    './media/dossier/swmsweets/assets_photo-07-420.jpg',
    './media/dossier/swmsweets/assets_photo-10-420.jpg',
    './media/dossier/swmsweets/assets_photo-11-420.jpg',
    './media/dossier/swmsweets/assets_photo-12-420.jpg',
    './media/dossier/swmsweets/assets_photo-14-420.jpg',
    './media/dossier/swmsweets/assets_photo-16-420.jpg',
  ]
const SWM_PEOPLE = [
    './media/dossier/swmsweets/people-logo.png',
    './media/dossier/swmsweets/people-poster.jpg',
    './media/dossier/swmsweets/assets_photo-01-420.jpg',
    './media/dossier/swmsweets/assets_photo-04-420.jpg',
    './media/dossier/swmsweets/assets_photo-07-420.jpg',
    './media/dossier/swmsweets/assets_photo-12-420.jpg',
    './media/city/thumb/swmsweets.jpg',
    './media/dossier/swmsweets/assets_photo-02-420.jpg',
  ]
// shot stills: the eight beats of the Stick With Me film, six of Kaffa Roastery (lines.json storyboard[].image)
const BEATS_SWM = [
    './media/studio/lines/swmsweets/beat-1-1.4.jpg',
    './media/studio/lines/swmsweets/beat-2-2.88.jpg',
    './media/studio/lines/swmsweets/beat-3-5.9.jpg',
    './media/studio/lines/swmsweets/beat-4-8.4.jpg',
    './media/studio/lines/swmsweets/beat-5-11.13.jpg',
    './media/studio/lines/swmsweets/beat-6-13.65.jpg',
    './media/studio/lines/swmsweets/beat-7-16.65.jpg',
    './media/studio/lines/swmsweets/beat-8-19.38.jpg',
  ]
const BEATS_KAFFA = [
    './media/studio/lines/kaffaroastery/beat-1-1.9.jpg',
    './media/studio/lines/kaffaroastery/beat-2-3.62.jpg',
    './media/studio/lines/kaffaroastery/beat-3-7.4.jpg',
    './media/studio/lines/kaffaroastery/beat-4-11.4.jpg',
    './media/studio/lines/kaffaroastery/beat-5-13.4.jpg',
    './media/studio/lines/kaffaroastery/beat-6-15.9.jpg',
  ]
const FIRST_FRAMES = [
    './media/studio/lines/swmsweets/ff-01.jpg',
    './media/studio/lines/swmsweets/ff-02.jpg',
    './media/studio/lines/swmsweets/ff-03.jpg',
    './media/studio/lines/swmsweets/ff-04.jpg',
    './media/studio/lines/swmsweets/ff-05.jpg',
    './media/studio/lines/swmsweets/ff-06.jpg',
    './media/studio/lines/swmsweets/ff-07.jpg',
  ]
// Blender blockout frame and the finished take on the same camera (blender.json pairs[])
const BLOCKOUT = [
    './media/studio/blender/xocolab-flat1-before.jpg',
    './media/studio/blender/kaffaroastery-s2-before.jpg',
    './media/studio/blender/ekberg-s2b-before.jpg',
    './media/studio/blender/helsinkiflowerstudio-s2-before.jpg',
    './media/studio/blender/piilola-door2-before.jpg',
    './media/studio/blender/stadinpanimo-tap2-before.jpg',
  ]
const TAKE = [
    './media/studio/blender/xocolab-flat1-after.jpg',
    './media/studio/blender/kaffaroastery-s2-after.jpg',
    './media/studio/blender/ekberg-s2b-after.jpg',
    './media/studio/blender/helsinkiflowerstudio-s2-after.jpg',
    './media/studio/blender/piilola-door2-after.jpg',
    './media/studio/blender/stadinpanimo-tap2-after.jpg',
  ]
// takes before and after a revision note (revision.json items[], revise-live.json)
const REV_BEFORE = [
    './media/studio/revision/kaffaroastery-v2r-before.jpg',
    './media/studio/revision/verda-r2-before.jpg',
    './media/studio/revision/kaffaroastery-r2-before.jpg',
    './media/studio/revision/boat-r2-before.jpg',
    './media/studio/revision/stadinpanimo-v2r-before.jpg',
    './media/studio/revise/swmsweets-before.jpg',
  ]
const REV_AFTER = [
    './media/studio/revision/kaffaroastery-v2r-after.jpg',
    './media/studio/revision/verda-r2-after.jpg',
    './media/studio/revision/kaffaroastery-r2-after.jpg',
    './media/studio/revision/boat-r2-after.jpg',
    './media/studio/revision/stadinpanimo-v2r-after.jpg',
    './media/studio/revise/swmsweets-after.jpg',
  ]

// ---------- use 1: finding a business (dossier/find-new-york.json totals, swmsweets) ----------
const FIND: Use = {
  key: 'find',
  stages: [
    { id: 'search', label: 'Search', count: 251, unit: 'searches' },
    { id: 'pages', label: 'Pages read', count: 667, unit: 'pages' },
    { id: 'kept', label: 'Kept', count: 29, unit: 'businesses' },
    { id: 'research', label: 'Research', count: 32, unit: 'dossiers' },
    { id: 'people', label: 'People', count: 3, unit: 'people' },
    { id: 'offer', label: 'Offer', count: 99, unit: 'euros' },
  ],
  flows: [
    { from: 'search', to: 'pages', rate: 6, thumbs: ['chip:chocolate maker New York founder story'] },
    // 120 sites judged, 29 kept as pins: 76 % fall out here
    { from: 'pages', to: 'kept', rate: 4.5, drop: 0.76, thumbs: NY.slice(12, 24) },
    { from: 'kept', to: 'research', rate: 1.6, thumbs: SWM },
    { from: 'research', to: 'people', rate: 1, thumbs: SWM_PEOPLE },
    { from: 'people', to: 'offer', rate: 0.5, thumbs: [BEATS_SWM[0], BEATS_SWM[2], BEATS_SWM[3], BEATS_SWM[4], BEATS_SWM[5], BEATS_SWM[6], BEATS_SWM[7], SWM_PEOPLE[1]] },
  ],
}

// ---------- use 2: CREEM payment (dossier/price.json creem.steps: one test-mode sale) ----------
const CREEM: Use = {
  key: 'creem',
  stages: [
    { id: 'checkout', label: 'Checkout', count: 99, unit: 'euros' },
    { id: 'tax', label: 'Tax', count: 16.09, unit: 'VAT' },
    { id: 'licence', label: 'Licence key', count: 1, unit: 'key' },
    { id: 'webhook', label: 'Webhook', count: 46, unit: 'events' },
    { id: 'watermark', label: 'Watermark off' },
  ],
  flows: [
    { from: 'checkout', to: 'tax', rate: 1.5 },
    { from: 'tax', to: 'licence', rate: 1.5 },
    { from: 'licence', to: 'webhook', rate: 2.5 },
    { from: 'webhook', to: 'watermark', rate: 2.5 },
  ],
}

// ---------- use 3: the video pipeline (studio/*.json) ----------
const VIDEO: Use = {
  key: 'video',
  stages: [
    { id: 'research', label: 'Research', count: 30, unit: 'businesses' },
    { id: 'lines', label: 'Lines', count: 33, unit: 'words' },
    { id: 'blender', label: 'Blender blockout', count: 38, unit: 'blockouts' },
    { id: 'model', label: 'Video model', count: 8, unit: 'shots' },
    { id: 'critic-a', label: 'Product', lane: 1 },
    { id: 'critic-b', label: 'Motion', lane: 2 },
    { id: 'critic-c', label: 'Brand', lane: 3 },
    { id: 'revision', label: 'Revision', count: 94, unit: 'revisions' },
    { id: 'finish', label: '4K finish', count: 26, unit: 'films' },
  ],
  flows: [
    { from: 'research', to: 'lines', rate: 3, thumbs: [...SWM.slice(0, 3), ...FIRST_FRAMES.slice(0, 3)].map((x) => 'frame:' + x) },
    { from: 'lines', to: 'blender', rate: 2.4, thumbs: ['line:Handcrafted luxury chocolate'] },
    { from: 'blender', to: 'model', rate: 2.4, thumbs: BLOCKOUT },
    { from: 'model', to: 'critic-a', rate: 1.2, thumbs: [...BEATS_SWM.slice(0, 4), ...TAKE.slice(0, 4)] },
    { from: 'model', to: 'critic-b', rate: 1.2, thumbs: [...BEATS_SWM.slice(4), ...TAKE.slice(2)] },
    { from: 'model', to: 'critic-c', rate: 1.2, thumbs: [...BEATS_KAFFA, ...TAKE.slice(4)] },
    { from: 'critic-a', to: 'revision', rate: 1, thumbs: [...BEATS_SWM.slice(0, 4), ...REV_BEFORE.slice(0, 4)] },
    { from: 'critic-b', to: 'revision', rate: 1, thumbs: [...BEATS_SWM.slice(4), ...REV_BEFORE.slice(2)] },
    { from: 'critic-c', to: 'revision', rate: 1, thumbs: [...BEATS_KAFFA, ...REV_BEFORE.slice(0, 2)] },
    // the loop: a note sends the shot back to the model
    { from: 'revision', to: 'model', rate: 0.8, thumbs: [...REV_BEFORE, ...BEATS_KAFFA.slice(0, 2)] },
    { from: 'revision', to: 'finish', rate: 0.6, thumbs: [...REV_AFTER, ...BEATS_SWM.slice(0, 3)] },
  ],
}

const USES: Use[] = [FIND, CREEM, VIDEO]

// a dusk city from above: slate-blue ground, a darker river band, warm street and window lights
const CITY_BG = [
  'radial-gradient(circle at 18% 72%, rgba(255,186,104,0.55) 0, rgba(255,186,104,0) 9%)',
  'radial-gradient(circle at 31% 58%, rgba(255,205,140,0.42) 0, rgba(255,205,140,0) 7%)',
  'radial-gradient(circle at 46% 80%, rgba(255,170,90,0.48) 0, rgba(255,170,90,0) 11%)',
  'radial-gradient(circle at 63% 64%, rgba(255,214,160,0.36) 0, rgba(255,214,160,0) 8%)',
  'radial-gradient(circle at 78% 76%, rgba(255,180,100,0.5) 0, rgba(255,180,100,0) 10%)',
  'radial-gradient(circle at 88% 52%, rgba(255,200,130,0.3) 0, rgba(255,200,130,0) 6%)',
  'radial-gradient(circle at 54% 44%, rgba(255,190,120,0.26) 0, rgba(255,190,120,0) 7%)',
  'radial-gradient(ellipse 60% 34% at 50% 78%, rgba(226,138,84,0.3) 0, rgba(226,138,84,0) 100%)',
  'repeating-linear-gradient(64deg, rgba(255,214,170,0.05) 0 2px, rgba(0,0,0,0) 2px 46px)',
  'repeating-linear-gradient(154deg, rgba(255,214,170,0.04) 0 2px, rgba(0,0,0,0) 2px 62px)',
  'linear-gradient(118deg, rgba(0,0,0,0) 0 38%, rgba(9,16,30,0.75) 41% 47%, rgba(0,0,0,0) 50%)',
  'linear-gradient(180deg, #55617C 0%, #36415A 22%, #232C40 52%, #161C2B 100%)',
].join(', ')

const qs = new URLSearchParams(location.search)
const useFromUrl = Math.min(2, Math.max(0, (Number(qs.get('use')) || 1) - 1))
const activeFromUrl = USES[useFromUrl].stages.findIndex((s) => s.id === qs.get('active'))

function Demo() {
  const [use, setUse] = useState(useFromUrl)
  // per use: index of the active stage, -1 = none
  const [at, setAt] = useState<number[]>(() => USES.map((_, i) => (i === useFromUrl ? activeFromUrl : -1)))
  const [on, setOn] = useState<boolean[]>(() => USES.map((_, i) => !(i === useFromUrl && qs.get('on') === '0')))
  const [paid, setPaid] = useState(qs.get('tone') === 'paid')
  const [city, setCity] = useState(qs.get('bg') === 'city')
  const [hud, setHud] = useState(qs.get('hud') !== '0')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
      if (k === '1' || k === '2' || k === '3') setUse(Number(k) - 1)
      else if (k === 'ArrowRight' || k === 'ArrowLeft') {
        e.preventDefault()
        const d = k === 'ArrowRight' ? 1 : -1
        setAt((a) => a.map((v, i) => (i === use ? Math.min(USES[i].stages.length - 1, Math.max(-1, v + d)) : v)))
      } else if (k === 'p') setPaid((v) => !v)
      else if (k === 'o') setOn((a) => a.map((v, i) => (i === use ? !v : v)))
      else if (k === 'b') setCity((v) => !v)
      else if (k === 'h') setHud((v) => !v)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [use])

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: city ? CITY_BG : '#FFFFFF' }}>
      {USES.map((u, i) => (
        <div key={u.key} data-use={u.key} style={{ position: 'absolute', inset: 0, visibility: i === use ? 'visible' : 'hidden' }}>
          <Pipes
            stages={u.stages}
            flows={u.flows}
            active={at[i] < 0 ? null : u.stages[at[i]].id}
            on={i === use && on[i]}
            tone={u.key === 'creem' && paid ? 'paid' : 'ink'}
          />
        </div>
      ))}
      {hud && (
        <div style={{ position: 'absolute', left: 24, bottom: 18, font: '400 18px var(--l-body)', color: 'var(--l-ink-3)', pointerEvents: 'none', userSelect: 'none' }}>
          1 2 3 use · ← → stage · p paid · o on/off · b backdrop · h hide
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Demo />)
