import { useEffect, useMemo, type CSSProperties } from 'react'
import type { Ad, ResearchBiz } from '../data'
import { data, warmImage, video } from '../data'
import { Vid, count, useClock } from '../common'

/** 01 Research, one step of the pipeline: the ads go in (theirs, their competitors', ads that were stopped), the agent
 *  reads how many days each was paid for in Meta's Ad Library, and out comes what lasts and what dies.
 *  One row of the real ads as pictures, an ink bar under each growing to its run time, one number per group. */
type XAd = Ad & { off?: boolean }
type XBiz = ResearchBiz & { own: ResearchBiz['own'] & { logo?: string } }
type Card = { key: string; img?: string; clip?: string; logo?: boolean; name?: string; chip?: string; days: number; num: number; unit: string; grey?: boolean; faded?: boolean }
type Group = { label: string; cards: Card[] }

const DBG = new URLSearchParams(location.search).get('st_research') // screenshots: another business (Helsinki must not crash)
const CW = 296, CH = 500 // five cards fill the 1680 px station edge to edge
const P3D: CSSProperties = { transformStyle: 'preserve-3d' } // wrappers between the plane and its raised pictures must not flatten
const EASE = 'cubic-bezier(.2,.8,.2,1)'
const enter = (i: number, extra?: CSSProperties) => ({ ...extra, ['--i' as string]: i }) as CSSProperties
const brandOf = (a: Ad) => (/[A-Za-z]/.test(a.brand) || !a.domain ? a.brand : a.domain)
const ad = (a: XAd, key: string, more?: Partial<Card>): Card => ({ key, img: a.image, name: brandOf(a), days: a.days ?? 0, num: Math.round(a.days ?? 0), unit: 'days', ...more })

function build(biz: XBiz): { groups: Group[]; max: number } {
  const own = biz.own
  const ownAd = (own.ads as XAd[]).filter((a) => a.days != null).sort((x, y) => (y.days ?? 0) - (x.days ?? 0))[0]
  const ownImg = own.ads.find((a) => a.image)?.image
  const comp = (biz.competitors as XAd[]).filter((a) => (a.image || a.clip) && a.days != null)
  const trade = comp.filter((a) => !a.off)
  const comps = (trade.length >= 2 ? trade : comp).slice().sort((x, y) => (y.days ?? 0) - (x.days ?? 0)).slice(0, 3)
  const dead = (biz.market as XAd[]).filter((a) => a.label === 'died' && a.days != null && (a.clip || a.image)).slice(0, 1) // one stopped ad
  const groups: Group[] = []
  if (ownImg || own.logo) {
    const noVideo = own.checked && !own.hasVideo
    const stills = (ownAd ?? own.ads[0])?.format === 'carousel'
    groups.push({ label: 'Theirs', cards: [{
      key: 'own', img: ownImg ?? own.logo, logo: !ownImg, name: (ownAd ?? own.ads[0])?.brand, grey: true,
      days: ownAd?.days ?? 0, num: ownAd ? Math.round(ownAd.days ?? 0) : own.running ?? 0, unit: ownAd ? 'days' : 'running',
      chip: noVideo ? (stills ? 'stills, no video' : 'no video') : undefined,
    }] })
  }
  // only one clip plays at a time in the station: the first competitor that has one, else the stopped ad
  const playing = comps.findIndex((a) => a.clip)
  if (comps.length) groups.push({ label: 'Competitors', cards: comps.map((a, i) => ad(a, 'c' + i, { clip: i === playing ? a.clip : undefined })) })
  if (dead.length) groups.push({ label: 'Stopped', cards: dead.map((a, i) => ad(a, 'd' + i, { clip: playing < 0 && i === 0 ? a.clip : undefined, faded: true })) })
  const max = Math.max(1, ...groups.flatMap((g) => g.cards.map((c) => c.days)))
  return { groups, max }
}

export function Research({ biz: b0, on }: { biz: ResearchBiz | null; on: boolean }) {
  const t = useClock(on)
  const biz = ((DBG && data.research?.bySlug[DBG]) || b0) as XBiz | null
  const model = useMemo(() => (biz ? build(biz) : null), [biz])
  useEffect(() => {
    if (!model) return
    for (const g of model.groups) for (const c of g.cards) { if (c.img) warmImage(c.img); if (c.clip) video(c.clip) }
  }, [model])
  if (!biz || !model) return null
  let n = 1
  return (
    <div className="l-deck" style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
      <h1 className="st-h1 st-enter" style={enter(0)}>What already <em>sells?</em></h1>
      {/* the row of ads is the tilted plane (shared depth rule in tokens.css); the headline stays flat */}
      <div className={'l-plane is-left' + (on ? ' is-in' : '')} style={{ marginTop: 'auto', marginBottom: 28, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        {model.groups.map((g, gi) => (
          <div key={gi} style={{ ...P3D, width: g.cards.length * CW + (g.cards.length - 1) * 24 }}>
            <div className="st-label st-enter" style={enter(n, { fontSize: 22, marginBottom: 14 })}>{g.label}</div>
            <div style={{ ...P3D, display: 'flex', gap: 24 }}>
              {g.cards.map((c) => <AdCard key={c.key} c={c} i={n++} t={t} on={on} max={model.max} />)}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function AdCard({ c, i, t, on, max }: { c: Card; i: number; t: number; on: boolean; max: number }) {
  const start = 0.75 + i * 0.09
  const grown = on && t > start
  const w = Math.max(8, (c.days / max) * CW)
  return (
    <div style={{ ...P3D, width: CW }}>
      <div className={'st-media ' + (c.clip && !c.faded ? 'l-z3' : 'l-z2')} style={{ width: CW, height: CH, borderRadius: 20, border: c.logo ? '1px solid var(--l-hair)' : undefined, boxSizing: 'border-box', opacity: c.faded ? 0.5 : 1, filter: c.faded ? 'grayscale(1)' : undefined }}>
        {c.clip ? <Vid src={c.clip} on={on} style={{ width: CW, height: CH, background: 'var(--l-bg-2)' }} />
          : c.img ? <img className="st-push" src={c.img} style={{ width: '100%', height: '100%', objectFit: c.logo ? 'contain' : 'cover', display: 'block', padding: c.logo ? 20 : 0, boxSizing: 'border-box' }} /> : null}
        {c.chip && <span className="st-chip" style={{ position: 'absolute', left: 14, top: 14, fontSize: 22 }}>{c.chip}</span>}
      </div>
      <div className="st-enter" style={enter(i)}>
      <div style={{ height: 8, marginTop: 16, borderRadius: 999, background: 'var(--l-bg-2)', overflow: 'hidden' }}>
        <div className="st-bar" style={{ width: w, background: c.grey || c.faded ? 'var(--l-ink-3)' : undefined, transform: grown ? 'none' : 'translateX(-101%)', transition: 'transform 1.1s ' + EASE }} />
      </div>
      <div className="st-num" style={{ fontSize: 64, marginTop: 14, whiteSpace: 'nowrap', color: c.faded ? 'var(--l-ink-3)' : undefined }}>
        {count(c.num, t, start, 1.2)}<small style={{ color: 'var(--l-ink-2)', fontWeight: 500 }}>{c.unit}</small>
      </div>
      <div className="st-name" style={{ marginTop: 6, height: 30, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name ?? ''}</div>
      </div>
    </div>
  )
}
