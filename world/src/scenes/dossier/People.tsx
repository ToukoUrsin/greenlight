// Beat people, one pipeline step: the people of the business (cards) -> every way to reach them as named chips (one per kind, with its count), lit one by one as checked
// -> the others fall back to grey, the chosen one connects to the chat -> the drafted message as that channel's own chat. Shown, never sent. (The lane's pipes are the shared component, not drawn here.)
// Data: public/data/dossier/people-<slug>.json (world/tools/dossier/people.ts from RUNS/biz/<slug>/reachout.json).
// Depth: the director's one rule (tokens.css): .l-deck > .l-plane.is-right holds the cards, the chips and the chat card (.l-z1), the film still (.l-z2),
// the chosen person and the message bubble (.l-z3). The headline and the two numbers stay outside the plane, flat.
// Drive: no per-frame React state. One landed step (the pick) re-renders; everything else is CSS animation with a delay,
// the count is a ref write. Off the beat: nothing mounted, no timers.
import './people.css'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useEntry, useFrame, useJSON, useLinger, useSteps, warmImage } from './lib'

interface Ch { i: number; type: string; label: string; person: string | null; state: 'chosen' | 'backup' | 'pass' }
interface Pe { name: string; role: string; role_short?: string; initials?: string; channels: number[]; chosen: boolean }
interface PeopleData {
  slug: string
  people: Pe[]; shared: number[]; channels: Ch[]
  chosen: { person: string; person_short: string; label: string }
  message: { form: string; to: string; to_name: string | null; text: string; text_show?: string; sent: false }
  avatar?: { img: string; dark: boolean } | null
  account?: { followers: string | null; verified: boolean } | null
  film?: { poster: string; wide?: string | null; seconds: number | null } | null
  warm?: string[]
}

export function People({ on, slug }: { on: boolean; slug: string | null }) {
  const d = useJSON<PeopleData>(slug ? './data/dossier/people-' + slug + '.json' : null)
  const n = useEntry(on)
  // the pictures of this beat are decoded as soon as its data is there, long before the beat is entered
  useEffect(() => { d?.warm?.forEach(warmImage) }, [d])
  // the board stays mounted (frozen where it stood) through the beat's fade-out, then goes: off the beat nothing is mounted
  const mounted = useLinger(on)
  if (!d) return <div className="dz-beat off" />
  return <div className={'dz-beat' + (on ? '' : ' off')}>{mounted && <Board key={n} d={d} on={on} />}</div>
}

// the pace of the beat, ms: people, the ways in, the check walks them, the pick, the message written (about 5.5 s in all)
const T_CARDS = 140, T_ICONS = 500, ICON_GAP = 70, T_CHECK = 1250, CHECK = 190, PICK_HOLD = 340, T_WRITE = 520, CHIPS_TOP = 528, CHAT_X = 676

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
const ICON: Record<string, ReactNode> = {
  ig: <g {...S}><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17" cy="7" r=".6" fill="currentColor" /></g>,
  mail: <g {...S}><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M3.8 7.5 12 13.2l8.2-5.7" /></g>,
  form: <g {...S}><rect x="5" y="3.5" width="14" height="17" rx="2.5" /><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" /></g>,
  phone: <g {...S}><path d="M8.6 4.2 6.3 4.6c-.9.2-1.5 1-1.4 1.9.7 6.3 5.6 11.6 11.9 12.6.9.1 1.7-.5 1.9-1.4l.5-2.3c.1-.6-.2-1.2-.8-1.5l-2.7-1.2c-.5-.2-1.1-.1-1.5.3l-1.1 1.1c-1.8-.9-3.3-2.4-4.2-4.2l1.1-1.1c.4-.4.5-1 .3-1.5L10.1 5c-.3-.6-.9-.9-1.5-.8Z" /></g>,
  fb: <g {...S}><path d="M14.8 20.5v-7h2.6l.5-3h-3.1V8.7c0-1 .5-1.6 1.7-1.6h1.5V4.4c-.5-.1-1.4-.2-2.3-.2-2.5 0-4.1 1.5-4.1 4.2v2.1H9v3h2.6v7" /></g>,
  x: <g {...S}><path d="M5 4.5 19 19.5M19 4.5 5 19.5" /></g>,
  li: <g {...S}><circle cx="6.3" cy="6.5" r=".9" fill="currentColor" /><path d="M6.3 10.5v8M11 18.5v-8M11 14.2c0-2.2 1.4-3.7 3.3-3.7s3.2 1.3 3.2 3.7v4.3" /></g>,
  any: <g {...S}><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.3 3.8 5.2 3.8 8.5s-1.3 6.2-3.8 8.5c-2.5-2.3-3.8-5.2-3.8-8.5S9.5 5.8 12 3.5Z" /></g>,
}
const iconOf = (t: string) => (/instagram/.test(t) ? 'ig' : /mail/.test(t) ? 'mail' : /form/.test(t) ? 'form' : /phone|tel/.test(t) ? 'phone' : /facebook|messenger/.test(t) ? 'fb' : t === 'x' || /twitter/.test(t) ? 'x' : /linkedin/.test(t) ? 'li' : 'any')
// the kinds of channel, in words (how the chip names a kind; the channels themselves and their count are the data's)
const KIND: Record<string, string> = { ig: 'Instagram', mail: 'Email', form: 'Contact form', phone: 'Phone', fb: 'Facebook', x: 'X', li: 'LinkedIn', any: 'Other' }
function Icon({ type, size = 24 }: { type: string; size?: number }) { return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>{ICON[iconOf(type)]}</svg> }

function Board({ d, on }: { d: PeopleData; on: boolean }) {
  const plan = useMemo(() => {
    // the agent checks channels in the order it recorded them: people's own first, then the business's shared ones
    const order = [...d.people.flatMap((p) => p.channels), ...d.shared].filter((i) => d.channels[i])
    const N = order.length
    // one chip per kind of channel with how many of that kind there are, in the order first checked; the kind of the chosen channel is checked last
    const kinds: { key: string; type: string; n: number; chosen: boolean }[] = []
    for (const i of order) {
      const c = d.channels[i], key = iconOf(c.type)
      let g = kinds.find((k) => k.key === key)
      if (!g) kinds.push((g = { key, type: c.type, n: 0, chosen: false }))
      g.n++
      if (c.state === 'chosen') g.chosen = true
    }
    kinds.sort((a, b) => Number(a.chosen) - Number(b.chosen))
    let s = 0
    const cum = kinds.map((g) => (s += g.n))
    const tPick = T_CHECK + kinds.length * CHECK + PICK_HOLD
    // at most three cards: the decider is always among them
    const first = d.people.slice(0, 3)
    const people = first.some((p) => p.chosen) ? first : [...d.people.filter((p) => p.chosen), ...first].slice(0, 3)
    return { order, N, kinds, cum, times: [tPick], people }
  }, [d])
  // one landed step, the pick; while the beat fades out it stands still (useSteps has no timer then)
  const live = useSteps(on, plan.times)
  const held = useRef(0)
  if (on) held.current = live
  const picked = (on ? live : held.current) > 0
  const { kinds, cum } = plan
  // the plane settles from twice its tilt: .is-in goes on one frame after the first paint
  const [inn, setInn] = useState(false)
  useEffect(() => { const r = requestAnimationFrame(() => setInn(true)); return () => cancelAnimationFrame(r) }, [])
  // the count of ways in rises with the chips as they land: a ref write, no render
  const num = useRef<HTMLSpanElement>(null), shown = useRef(-1)
  useFrame(on, (ms) => {
    const v = cum[Math.max(0, Math.min(cum.length - 1, Math.floor((ms - T_ICONS) / ICON_GAP)))] ?? 0
    if (v !== shown.current && num.current) { shown.current = v; num.current.textContent = String(v) }
  })
  // the line from the chosen chip to the chat: where the chip stands is read once on entry and once at the pick, the line itself grows by transform
  const chosenRef = useRef<HTMLSpanElement>(null), lineRef = useRef<HTMLElement>(null), dockRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = chosenRef.current, ln = lineRef.current
    if (!el || !ln) return
    const x = el.offsetLeft + el.offsetWidth, y = CHIPS_TOP + el.offsetTop + el.offsetHeight / 2
    ln.style.left = x + 'px'; ln.style.top = y + 'px'; ln.style.width = Math.max(0, CHAT_X - x) + 'px'
    if (dockRef.current) dockRef.current.style.top = y + 'px'
  }, [picked, plan])
  const text = d.message.text_show || d.message.text
  const body = text.split('\n').filter((l) => l.trim() !== '{LINK}').join('\n').trim()
  const link = /\{LINK\}/.test(text)
  const nWords = body.split(/\s+/).filter(Boolean).length
  const typeMs = Math.min(2100, Math.max(1100, nWords * 42))
  const ig = d.message.form === 'instagram'

  return (
    <>
      <div className="pp-deck l-deck">
        <div className={'pp-plane l-plane is-right' + (inn ? ' is-in' : '')}>
            <i ref={lineRef} className={'pp-link' + (picked ? ' on' : '')} />
            {/* in: the people */}
            <div className="pp-cards">
              {plan.people.map((p, k) => (
                <div key={p.name} className="pp-card-w dz-land" style={{ animationDelay: T_CARDS + k * 70 + 'ms' }}>
                  <div className={'pp-card ' + (picked ? (p.chosen ? 'l-z3 pick' : 'l-z1 rest') : 'l-z1')}>
                    <i className="pp-av">{p.initials || p.name.slice(0, 1)}</i>
                    <div className="pp-name">{p.name}</div>
                    <div className="pp-role">{p.role_short || p.role}</div>
                  </div>
                </div>
              ))}
            </div>
            {/* what the agent does: every kind of way in, named, lit one after another as checked; then all but the chosen fall back to grey */}
            <div className="pp-chips">
              {kinds.map((g, k) => (
                <span key={g.key} ref={g.chosen ? chosenRef : undefined} className="pp-chip-w dz-land" style={{ animationDelay: T_ICONS + k * ICON_GAP + 'ms' }}>
                  <span className={'pp-chip' + (picked ? (g.chosen ? ' pick' : ' rest') : '')} style={{ animationDelay: T_CHECK + k * CHECK + 'ms' }}>
                    {g.key !== 'x' && <Icon type={g.type} />}{g.key === 'x' ? 'X.com' : KIND[g.key]}{g.n > 1 && <b>{g.n}</b>}
                  </span>
                </span>
              ))}
            </div>
          {/* out: the message in the chosen channel's own form */}
          <div className="pp-phone-w dz-land" style={{ animationDelay: '260ms' }}>
            {picked && <i ref={dockRef} className="pp-dock" />}
            <div className="pp-phone l-z1">
              {!picked && <div className="pp-try">{kinds.map((g, k) => g.key === 'x' ? null : <span key={g.key} style={{ animationDelay: T_CHECK + k * CHECK + 'ms' }}><Icon type={g.type} size={112} /></span>)}</div>}
              {picked && (
                <>
                  <div className="pp-acct dz-land" style={{ animationDelay: '160ms' }}>
                    <i className={'pp-logo' + (d.avatar?.dark ? ' dark' : '')}>{d.avatar ? <img src={d.avatar.img} alt="" /> : <Icon type={d.message.form} size={32} />}</i>
                    <div>
                      <b>{ig ? d.message.to.replace(/^@/, '') : d.message.to_name || d.chosen.person_short}{ig && d.account?.verified && <svg width="24" height="24" viewBox="0 0 20 20"><polygon points={BADGE} fill="#0095f6" /><path d="M6 10.2l2.7 2.7L14.2 7.4" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}</b>
                      <span>{d.chosen.label}{ig && d.account?.followers ? ' · ' + d.account.followers + ' followers' : ''}</span>
                    </div>
                  </div>
                  <div className="pp-thread">
                    <div className={'pp-bubble l-z3' + (ig ? ' ig' : '')} style={{ animationDelay: T_WRITE - 220 + 'ms' }}><Written text={body} typeMs={typeMs} /></div>
                    {link && d.film && (
                      <div className="pp-film l-z2" style={{ animationDelay: T_WRITE + typeMs + 80 + 'ms' }}>
                        <img src={d.film.wide || d.film.poster} alt="" />
                        <svg width="48" height="48" viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="#fff" /><path d="M26 21v22l19-11z" fill="#0B0B0C" /></svg>
                      </div>
                    )}
                    <div className="pp-not dz-land" style={{ animationDelay: T_WRITE + typeMs + 520 + 'ms' }}>Drafted, not sent.</div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
      {/* flat, outside the plane: the headline and the two numbers */}
      <div className="pp-left">
        <h2 className="dz-headline pp-h">
          <span className="dz-land">Who to talk to:</span>
          {picked && <span className="dz-land">{d.chosen.person_short}.</span>}
        </h2>
        <div className="pp-nums">
          <div className="dz-land" style={{ animationDelay: T_ICONS + 'ms' }}><span className="dz-num" ref={num}>{cum[0] ?? 0}</span><span className="dz-cap">ways in</span></div>
          {picked && <div className="dz-land" style={{ animationDelay: '120ms' }}><span className="dz-num">1</span><span className="dz-cap">chosen</span></div>}
        </div>
      </div>

    </>
  )
}

/** the message, written word by word over typeMs by CSS alone (each word fades in at its own delay) */
function Written({ text, typeMs }: { text: string; typeMs: number }) {
  const lines = useMemo(() => text.split('\n').filter((l) => l.trim()).map((l) => l.split(/(\{LINK\}|\s+)/).filter((w) => w !== '')), [text])
  const total = lines.flat().filter((w) => /\S/.test(w)).length
  let k = 0
  const at = () => ({ animationDelay: Math.round(T_WRITE + (k++ / Math.max(1, total)) * typeMs) + 'ms' })
  return (
    <div className="pp-text">
      {lines.map((ws, l) => (
        <span key={l} className="pp-l">
          {ws.map((w, i) => (!/\S/.test(w) ? ' ' : <span key={i} className="pp-w" style={at()}>{w === '{LINK}' ? 'link to the film' : w}</span>))}
        </span>
      ))}
    </div>
  )
}

// Instagram's verified badge: a scalloped disc with a tick
const BADGE = Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2, r = i % 2 ? 9.1 : 10; return (10 + Math.cos(a) * r).toFixed(2) + ',' + (10 + Math.sin(a) * r).toFixed(2) }).join(' ')
