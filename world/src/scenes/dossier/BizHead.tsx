// The business that is open: one small eyebrow on the sheet and the line from its building. Persists over open, timemachine, people, price.
import { Leader, useJSON, useLinger } from './lib'
import type { Dossier } from './types'

export function BizHead({ on, slug }: { on: boolean; slug: string | null; beat?: string | null }) {
  const d = useJSON<Dossier>(slug ? './data/dossier/' + slug + '.json' : null)
  const live = useLinger(on)
  if (!d) return null
  const street = d.address ? d.address.split(',')[0] : null
  return (
    <div className={'dz-beat' + (on ? '' : ' off')}>
      {live && <Leader on={on} lat={d.lat} lon={d.lon} to={{ x: 660, y: 78 }} />}
      <div className="bh"><i />{d.name}{street && <span>{street}</span>}</div>
    </div>
  )
}
