import type { CSSProperties } from 'react'
import type { Paper as P } from '../data'
import { clamp, count, easeOut, useClock } from '../common'

type Rect = { x: number; y: number; w: number; h: number }
/** a finding quoted from the abstract of the built PDF by tools/studio/paper.ts; rects = where the quoted words sit on page 1 */
type Finding = { big: string | null; text: string; quote: string; verbatim?: boolean; source?: string; rects?: Rect[]; figRow?: { label: string; y: number; h: number } }
/** a figure the paper opens to (found by its \label in the tex and its caption in the built PDF) */
type Leaf = { label: string; number: string | null; page: number | null; img: string; w: number; h: number }
/** the paper's pipeline figure as steps (tools/studio/paper.ts reads them from the script that draws the figure), so it can be drawn large */
type Step = { n: string; title: string; sub?: string; col: number; row: number; mark?: boolean }
type Flow = { steps: Step[]; arrows: { from: string; to: string; dashed: boolean }[] }
type PaperX = P & { titleShort?: string; authors?: string | string[]; findings?: Finding[]; spread?: Leaf[]; proof?: { up: number; of: number } | null; pipeline?: Flow | null }

const MARK = 'rgba(255, 214, 74, .62)' // a soft yellow marker, multiplied onto the sheet
const T_FIND = 0.1, GAP = 0.15 // the marker runs over the two findings while the cover shows
// the paper opens: the cover for a second, a page turn to Figure 1 (readable by 1.8 s, the spoken line is three seconds),
// and if the presenter stays, a turn to Figure 2, which then holds; never back to the cover, never an empty state
const T_OPEN = 1.0, TURN = 0.5, T_FIG2 = 2.3 // the spoken line is 3 s (beats.ts 17:17 EET): the cover until the camera has landed, Figure 1 by 1.5 s, the pipeline page from 2.3 s, its cards in by 3.3 s
const T_NUM = 0.3, D_NUM = 0.9 // the numbers on the left are final by 1.3 s
const BOX_H = 848 // the tilted plane comes towards the viewer on its right edge: 40 px of the 888 are left for that
const SHEET_W = 1008, PAD = 32 // the open page is the hero: 60% of the station width
const enter = (i: number, more?: CSSProperties) => ({ '--i': i, ...more }) as CSSProperties
const later = (s: number, more?: CSSProperties) => ({ '--d': s + 's', ...more }) as CSSProperties
const inOut = (x: number) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2 }
/** the paper's own row label, cut to a short unit line under the number (at most 6 words) */
const short = (x: Finding) => ('points, ' + (x.figRow?.label ?? x.text).replace(/\s*\(.*?\)/g, '').toLowerCase()).split(/\s+/).slice(0, 6).join(' ')
/** a leaf turning around its left edge: k 0 lies flat, k 1 has turned away and is gone */
const turned = (k: number): CSSProperties => ({ transformOrigin: 'left center', transform: 'rotateY(' + -88 * k + 'deg)', opacity: 1 - clamp((k - 0.3) / 0.4), backfaceVisibility: 'hidden' })
const SHEET: CSSProperties = { position: 'absolute', inset: 0, boxSizing: 'border-box', background: 'var(--l-bg)', border: '1px solid var(--l-hair)', borderRadius: 6, overflow: 'hidden' }
const FLAT: CSSProperties = { position: 'absolute', background: 'transparent', boxShadow: 'none' } // the depth class gives the height; the leaf inside carries the sheet and its shadow

// the pipeline page: four steps a row on the sheet, the figure's own places
const GAP_X = 36, GAP_Y = 68, CARD_W = (SHEET_W - 2 * PAD - 3 * GAP_X) / 4, CARD_H = 270, TOP = Math.round((BOX_H - 2 * CARD_H - GAP_Y) / 2) + 14
const cx = (s: Step) => PAD + s.col * (CARD_W + GAP_X), cy = (s: Step) => TOP + s.row * (CARD_H + GAP_Y)

/** Figure 2 drawn on the page: the steps of the paper's pipeline figure, numbered, with its arrows; the fine-tune step is the ink card. */
function Pipeline({ flow, label, t }: { flow: Flow; label: string | null; t: number }) {
  const by = (n: string) => flow.steps.find((s) => s.n === n)
  const order = [...flow.steps].sort((a, b) => a.n.localeCompare(b.n, 'en', { numeric: true }))
  const lines = flow.arrows.map((a) => {
    const f = by(a.from), g = by(a.to)
    if (!f || !g || f.row + f.col === g.row + g.col || (f.row !== g.row && f.col !== g.col)) return null
    const E = 6 // the arrow stands clear of both cards
    if (f.row === g.row) { const y = cy(f) + CARD_H / 2, right = g.col > f.col; return { ...a, x1: right ? cx(f) + CARD_W + E : cx(f) - E, y1: y, x2: right ? cx(g) - E : cx(g) + CARD_W + E, y2: y } }
    const x = cx(f) + CARD_W / 2, down = g.row > f.row
    return { ...a, x1: x, y1: down ? cy(f) + CARD_H + E : cy(f) - E, x2: x, y2: down ? cy(g) - E : cy(g) + CARD_H + E }
  })
  return (
    <>
      {label && <div className="st-label st-enter" style={later(T_FIG2 + 0.3, { position: 'absolute', left: PAD, top: 30, fontSize: 22 })}>{label}</div>}
      <svg width={SHEET_W} height={BOX_H} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
        {lines.map((l, i) => {
          if (!l) return null
          const len = Math.hypot(l.x2 - l.x1, l.y2 - l.y1), ux = (l.x2 - l.x1) / len, uy = (l.y2 - l.y1) / len, H = 11
          const bx = l.x2 - ux * H, by2 = l.y2 - uy * H
          return (
            <g key={i} opacity={easeOut((t - T_FIG2 - 0.45 - i * 0.05) / 0.4)} stroke="var(--l-ink-2)" fill="var(--l-ink-2)" strokeWidth={2.5} strokeLinecap="round">
              <line x1={l.x1} y1={l.y1} x2={bx} y2={by2} strokeDasharray={l.dashed ? '5 6' : undefined} />
              <path d={'M' + l.x2 + ' ' + l.y2 + 'L' + (bx - uy * 6) + ' ' + (by2 + ux * 6) + 'L' + (bx + uy * 6) + ' ' + (by2 - ux * 6) + 'Z'} strokeWidth={1} />
            </g>
          )
        })}
      </svg>
      {flow.steps.map((s) => (
        <div key={s.n} className={'st-enter' + (s.mark ? '' : ' st-card')} style={later(T_FIG2 + 0.15, { '--i': order.indexOf(s), position: 'absolute', left: cx(s), top: cy(s), width: CARD_W, height: CARD_H, boxSizing: 'border-box', padding: 14, borderRadius: 'var(--l-radius)', ...(s.mark ? { background: 'var(--l-ink)', boxShadow: 'var(--l-shadow)' } : null) } as CSSProperties)}>
          <div className="st-name" style={{ fontSize: 40, color: s.mark ? 'rgba(255,255,255,.6)' : 'var(--l-ink-3)' }}>{s.n}</div>
          <div className="st-name" style={{ fontSize: 32, marginTop: 10, color: s.mark ? 'var(--l-bg)' : undefined }}>{s.title}</div>
          {s.sub && <div className="st-label" style={{ fontSize: 22, marginTop: 10, whiteSpace: 'pre-line', color: s.mark ? 'rgba(255,255,255,.78)' : undefined }}>{s.sub}</div>}
        </div>
      ))}
    </>
  )
}

/** 05 Paper: the cover with its two findings marked, then the paper opens to its before/after figure and then to its pipeline, drawn large on the page. */
export function Paper({ d, on }: { d: PaperX | null; on: boolean }) {
  const t = useClock(on)
  if (!d) return <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}><div className="st-sub">The paper is not rendered yet.</div></div>
  const pageH = BOX_H, pageW = Math.round(pageH * d.page1.w / d.page1.h)
  const words = (d.titleShort ?? d.title.split(':')[0]).trim().split(/\s+/)
  const fs = (d.findings ?? []).filter((x) => x.big).slice(0, 2)
  const authors = Array.isArray(d.authors) ? d.authors.join(', ') : d.authors
  const leaves = (d.spread ?? []).filter((x) => x.img && x.w > 0 && x.h > 0).slice(0, 1) // judge review 17:30 EET: cover, then Figure 1, hold; no turn to the pipeline page
  const opens = leaves.length > 0
  // k0: the cover has turned away. k1: Figure 1 has turned away and Figure 2 shows, for good
  const k0 = opens ? inOut((t - T_OPEN) / TURN) : 0
  const k1 = leaves.length < 2 ? 0 : inOut((t - T_FIG2) / TURN)
  const under = clamp((t - T_OPEN) / 0.3) // the pages under the cover show once it lifts
  const proof = opens && d.proof && d.proof.up > 0 ? d.proof : null
  const flow = d.pipeline && d.pipeline.steps?.length >= 4 ? d.pipeline : null // without the steps, Figure 2 stays the paper's own picture
  const pic = (x: Leaf) => { const s = Math.min((SHEET_W - 2 * PAD) / x.w, (BOX_H - 2 * PAD) / x.h); return { width: Math.round(x.w * s), height: Math.round(x.h * s) } }
  return (
    <div className="l-deck" style={{ position: 'absolute', inset: 0, display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', columnGap: 24 }}>
      <div style={{ gridColumn: '1 / span 4', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <h1 className="st-h1 st-enter" style={enter(0, { fontSize: 76 })}>{words.slice(0, -1).join(' ')} <em>{words[words.length - 1]}</em></h1>
        {authors && <div className="st-sub st-enter" style={enter(1, { whiteSpace: 'nowrap' })}>{authors}</div>}
        {/* at most three numbers ever: the figure's result and the page count; without the result file, the two findings of the abstract instead */}
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 30 }}>
          {proof ? (
            <div className="st-enter" style={enter(2)}>
              <div className="st-num" style={{ fontSize: 120, whiteSpace: 'nowrap' }}>{proof.up}<small> of </small>{proof.of}</div>
              <div className="st-label" style={{ marginTop: 8, fontSize: 24 }}>beat a handheld shot</div>
            </div>
          ) : fs.map((x, i) => {
            const m = /^([+\u2212-]?)(\d+(?:\.(\d+))?)$/.exec(x.big ?? '')
            return (
              <div key={i} className="st-enter" style={enter(2 + i)}>
                <div className="st-num" style={{ fontSize: 120 }}>{m ? m[1] + count(Number(m[2]), t, T_NUM, D_NUM, m[3]?.length ?? 0) : x.big}</div>
                <div className="st-label" style={{ marginTop: 8, fontSize: 24 }}>{short(x)}</div>
              </div>
            )
          })}
          {typeof d.pages === 'number' && d.pages > 0 && (
            <div className="st-enter" style={enter(4)}>
              <div className="st-num" style={{ fontSize: 120 }}>{count(d.pages, t, T_NUM, D_NUM)}</div>
              <div className="st-label" style={{ marginTop: 8, fontSize: 24 }}>pages</div>
            </div>
          )}
        </div>
      </div>
      {/* the paper is the tilted plane (shared depth classes of tokens.css): the pages lie on each other, the one being read on top */}
      <div className={'l-plane is-right' + (on ? ' is-in' : '')} style={{ gridColumn: '5 / span 8', alignSelf: 'center', justifySelf: 'end', position: 'relative', width: SHEET_W, height: BOX_H }}>
        {leaves.map((x, i) => i < 2 && (
          <div key={x.label} className={i === 0 ? 'l-z2' : 'l-z1'} style={{ ...FLAT, inset: 0, zIndex: 2 - i, opacity: under }}>
            <div style={{ ...SHEET, display: 'grid', placeItems: 'center', boxShadow: i === 0 ? 'var(--l-shadow-2)' : 'var(--l-shadow-1)', ...(i === 0 ? turned(k1) : null) }}>
              {i === 1 && flow ? <Pipeline flow={flow} label={x.number} t={t} /> : <img src={x.img} alt="" style={{ ...pic(x), display: 'block' }} />}
            </div>
          </div>
        ))}
        <div className="l-z3" style={{ ...FLAT, left: Math.round((SHEET_W - pageW) / 2), top: 0, width: pageW, height: pageH, zIndex: 3 }}>
          <div style={{ ...SHEET, boxShadow: 'var(--l-shadow-3)', ...turned(k0) }}>
            <div className="st-push" style={{ position: 'absolute', inset: 0, transformOrigin: '50% 34%' }}>
              <img src={d.page1.img} alt="" style={{ width: '100%', height: '100%', display: 'block' }} />
              {fs.map((x, i) => (x.rects ?? []).map((r, j) => (
                // the marker runs over the quoted words line by line, as the number lands on the left
                <div key={i + '-' + j} style={{ position: 'absolute', left: 'calc(' + r.x * 100 + '% - 3px)', top: 'calc(' + r.y * 100 + '% - 2px)', width: 'calc(' + r.w * 100 + '% + 6px)', height: 'calc(' + r.h * 100 + '% + 4px)', background: MARK, mixBlendMode: 'multiply', borderRadius: 3, transformOrigin: 'left center', transform: 'scaleX(' + easeOut((t - T_FIND - i * GAP - j * 0.1) / 0.4) + ')' }} />
              )))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
