import type { Entry, Tag } from '../lib/types'
import { money, monthKey, monthLabel, shortDate } from '../lib/format'
import { RepeatIcon } from './Icons'

interface Props {
  entries: Entry[]
  tags: Tag[]
  currency: string
  onSelect: (entry: Entry) => void
  /** Month subtotal: the server's figure unless a filter is narrowing the list. */
  monthNet: (month: string, loaded: Entry[]) => number
}

export default function EntryList({ entries, tags, currency, onSelect, monthNet }: Props) {
  const tagName = new Map(tags.map((t) => [t.id, t.name]))
  const groups = new Map<string, Entry[]>()
  for (const e of entries) {
    const key = monthKey(e.date)
    const list = groups.get(key)
    if (list) list.push(e)
    else groups.set(key, [e])
  }
  const keys = [...groups.keys()].sort((a, b) => (a < b ? 1 : -1))

  if (!entries.length) {
    return (
      <div className="empty">
        <h3>Nothing here yet</h3>
        <p>Add an income or a donation with the button below.</p>
      </div>
    )
  }

  return (
    <div>
      {keys.map((key) => {
        const list = groups.get(key)!
        const net = monthNet(key, list)
        return (
          <section className="month" key={key}>
            <div className="month-head">
              <span className="month-name">{monthLabel(key)}</span>
              <span className="month-net num">{money(net, currency)}</span>
            </div>
            {list.map((e) => {
              const names = e.tagIds.map((id) => tagName.get(id)).filter(Boolean) as string[]
              return (
                <button className="row" key={e.id} onClick={() => onSelect(e)}>
                  <span className="row-title">{e.title || (e.kind === 'income' ? 'Income' : 'Donation')}</span>
                  <span className={`amount num ${e.kind}${e.status === 'planned' ? ' planned' : ''}`}>
                    {e.kind === 'donation' ? '−' : ''}
                    {money(e.amountPrimary ?? e.amount, currency)}
                    {e.currency && e.currency !== currency ? (
                      <span className="small" style={{ display: 'block', fontSize: 11, opacity: 0.6, fontWeight: 400 }}>
                        {e.kind === 'donation' ? '−' : ''}
                        {money(e.amount, e.currency)}
                      </span>
                    ) : null}
                  </span>
                  <span className="row-meta">
                    <span>{shortDate(e.date)}</span>
                    {names.length ? <span className="sep">·</span> : null}
                    {names.slice(0, 2).map((n) => (
                      <span className="tag" key={n}>
                        {n}
                      </span>
                    ))}
                    {e.seriesId ? <RepeatIcon /> : null}
                    {e.status === 'planned' ? <span className="pill">Planned</span> : null}
                  </span>
                </button>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}
