// The architecture view: white stage slabs on one rail, real counts on the slabs, real items riding the rail and changing at every stage.
// Props in ./types (fixed). One WebGL canvas per mounted view; only the view with on=true draws (no frames and no timers while off).
// A mounted view with on=false is already built, compiled and has its pictures: nothing loads on a key press.
import { useEffect, useRef } from 'react'
import { PipesEngine } from './engine'
import type { PipesProps } from './types'
import './pipes.css'
export type { PipeStage, PipeFlow, PipesProps } from './types'

declare global { interface Window { __pipesFps?: () => { fps: number; slow: number; ms: number; build?: number } | null } }

export function Pipes({ stages, flows, active = null, on, tone = 'ink', className }: PipesProps) {
  const host = useRef<HTMLDivElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const eng = useRef<PipesEngine | null>(null)
  const sig = JSON.stringify([stages, flows])
  useEffect(() => {
    const e = (eng.current = new PipesEngine(host.current!, labels.current!))
    return () => { e.dispose(); eng.current = null }
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { eng.current?.setData(stages, flows) }, [sig])
  useEffect(() => { eng.current?.setActive(active) }, [active, sig])
  useEffect(() => { eng.current?.setTone(tone) }, [tone, sig])
  useEffect(() => {
    const e = eng.current
    if (!e) return
    e.setOn(on)
    if (on) window.__pipesFps = () => ({ fps: Math.round(e.fps() * 10) / 10, slow: Math.round(e.slow() * 1000) / 1000, ms: Math.round(e.ms() * 100) / 100, build: Math.round(e.buildMs) })
    return () => { e.setOn(false) }
  }, [on])
  return (
    <div className={'gl-pipes' + (className ? ' ' + className : '')}>
      <div className="gl-pipes-gl" ref={host} />
      <div className="gl-pipes-labels" ref={labels} />
    </div>
  )
}
