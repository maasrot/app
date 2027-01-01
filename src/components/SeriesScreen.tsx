import type { Series, Tag } from '../lib/types'
import { seriesSummary, shortDate, signed } from '../lib/format'

interface Props {
  series: Series[]
  tags: Tag[]
  currency: string
  onEdit: (s: Series) => void
  onToggle: (s: Series) => void
  onCreate: () => void
}

export default function SeriesScreen({ series, tags, currency, onEdit, onToggle, onCreate }: Props) {
  return (
    <div>
      <section className="section">
        <h2>Recurring</h2>
        <p className="lead">
          Each schedule adds a record on its own: planned for you to confirm when the money moves, or
          counted straight away when it happens by itself.
        </p>
        {series.length === 0 ? (
          <div className="empty">
            <h3>No schedules yet</h3>
            <p>Set up a salary, a monthly donation, anything that repeats.</p>
          </div>
        ) : (
          <div className="card">
            {series.map((s) => (
              <div className="series-row" key={s.id}>
                <button onClick={() => onEdit(s)} style={{ textAlign: 'left', gridColumn: '1', minWidth: 0 }}>
                  <div className="row-title">{s.title || (s.kind === 'income' ? 'Income' : 'Donation')}</div>
                  <div className="when">
                    {seriesSummary(s)}
                    {s.nextDate ? ` · next ${shortDate(s.nextDate)}` : ''}
                    {s.currency && s.currency !== currency ? ` · in ${s.currency}` : ''}
                    {s.status === 'confirmed' ? ' · counts straight away' : ' · you confirm each one'}
                    {!s.active ? ' · paused' : ''}
                  </div>
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span className={`amt num ${s.kind}`} style={{ color: s.kind === 'donation' ? 'var(--neg)' : 'var(--pos)' }}>
                    {signed(s.amount, s.kind, currency)}
                  </span>
                  <button
                    className={`switch${s.active ? ' on' : ''}`}
                    onClick={() => onToggle(s)}
                    aria-label={s.active ? 'Pause schedule' : 'Resume schedule'}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
        <button className="btn outline" style={{ marginTop: 14, width: '100%' }} onClick={onCreate}>
          New recurring schedule
        </button>
      </section>
      {tags.length ? <div className="small" style={{ textAlign: 'center' }}>{tags.length} tags in use</div> : null}
    </div>
  )
}
