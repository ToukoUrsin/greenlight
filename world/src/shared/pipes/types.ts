// The architecture view: one shared 3D pipes component, so the finding pipeline, CREEM and the video pipeline look like one machine.
// Owner: lane pipes (director's delegate). Lanes dossier and studio only use it; they pass real stages, real counts and real items.
// Touko 16:22 EET 3.12.2026: "take inspiration from the 3d pipes ... it shouldn't just look like clean slides but also like the real architecture with stuff happening".
export interface PipeStage {
  id: string
  /** one or two words, shown at the station */
  label: string
  /** real count at this station; counts up when the station is reached */
  count?: number
  /** one word after the count: "searches", "pages", "shots" */
  unit?: string
  /** stations with the same lane number run in parallel (drawn as a branch); default 0 */
  lane?: number
}
export interface PipeFlow {
  from: string
  to: string
  /** items a second that leave "from" towards "to"; real proportions, scaled to be readable (0.5 to 6) */
  rate: number
  /** real pictures that ride along as small cards (product photos, page captures, shot stills) */
  thumbs?: string[]
  /** of the items that arrive, the share that is dropped at "to" (falls out of the pipe); 0 to 1 */
  drop?: number
}
export interface PipesProps {
  stages: PipeStage[]
  flows: PipeFlow[]
  /** the station the presenter is talking about: the camera eases to it and it lights; the others stay visible */
  active?: string | null
  /** false = fully stopped: no frames drawn, no timers */
  on: boolean
  /** 'paid' turns the items of the last flow green (--l-paid) for the CREEM payment; default 'ink' */
  tone?: 'ink' | 'paid'
  className?: string
}
