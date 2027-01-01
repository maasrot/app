import { useState } from 'react'
import Sheet from './Sheet'
import type { Tag } from '../lib/types'
import { emptyFilters, type Filters } from '../lib/filters'

interface Props {
  filters: Filters
  tags: Tag[]
  onApply: (f: Filters) => void
  onClose: () => void
}

export default function FilterSheet({ filters, tags, onApply, onClose }: Props) {
  const [draft, setDraft] = useState<Filters>(filters)
  const toggle = (id: string) =>
    setDraft((d) => ({ ...d, tags: d.tags.includes(id) ? d.tags.filter((t) => t !== id) : [...d.tags, id] }))

  return (
    <Sheet
      title="Filters"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={() => setDraft(emptyFilters)}>
            Clear
          </button>
          <button
            className="btn primary"
            onClick={() => {
              onApply(draft)
              onClose()
            }}
          >
            Apply
          </button>
        </>
      }
    >
      <div className="field">
        <label>Tags</label>
        <div className="tag-pick">
          {tags.length ? (
            tags.map((t) => (
              <button key={t.id} type="button" className={`chip${draft.tags.includes(t.id) ? ' on' : ''}`} onClick={() => toggle(t.id)}>
                {t.name}
              </button>
            ))
          ) : (
            <span className="small">No tags yet.</span>
          )}
        </div>
      </div>
      <div className="row2">
        <div className="field">
          <label htmlFor="min">Smallest amount</label>
          <input id="min" className="input num" inputMode="decimal" value={draft.min} onChange={(e) => setDraft({ ...draft, min: e.target.value })} placeholder="Any" />
        </div>
        <div className="field">
          <label htmlFor="max">Largest amount</label>
          <input id="max" className="input num" inputMode="decimal" value={draft.max} onChange={(e) => setDraft({ ...draft, max: e.target.value })} placeholder="Any" />
        </div>
      </div>
      <div className="row2">
        <div className="field">
          <label htmlFor="from">From</label>
          <input id="from" className="input" type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="to">To</label>
          <input id="to" className="input" type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
        </div>
      </div>
    </Sheet>
  )
}
