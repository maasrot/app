import Sheet from './Sheet'
import type { Entry, Tag } from '../lib/types'
import { longDate, money, percent, signed } from '../lib/format'

interface Props {
  entry: Entry
  tags: Tag[]
  currency: string
  onEdit: () => void
  onDelete: () => void
  onConfirm: () => void
  onClose: () => void
}

export default function DetailSheet({ entry, tags, currency, onEdit, onDelete, onConfirm, onClose }: Props) {
  const names = entry.tagIds.map((id) => tags.find((t) => t.id === id)?.name).filter(Boolean) as string[]
  const isIncome = entry.kind === 'income'
  return (
    <Sheet
      title={entry.title || (isIncome ? 'Income' : 'Donation')}
      onClose={onClose}
      footer={
        <>
          <button className="btn outline" onClick={onEdit}>
            Edit
          </button>
          {entry.status === 'planned' ? (
            <button className="btn primary" onClick={onConfirm}>
              {isIncome ? 'Mark received' : 'Mark given'}
            </button>
          ) : null}
        </>
      }
    >
      <div
        className="hero-amount num"
        style={{ fontSize: 40, marginTop: 4, color: isIncome ? 'var(--pos)' : 'var(--neg)' }}
      >
        {signed(entry.amountPrimary ?? entry.amount, entry.kind, currency)}
      </div>
      {entry.currency && entry.currency !== currency ? (
        <div className="small" style={{ marginTop: 2 }}>
          {signed(entry.amount, entry.kind, entry.currency)} at 1 {entry.currency} = {entry.rate} {currency}
        </div>
      ) : null}
      <div className="hero-note" style={{ marginBottom: 18 }}>
        {isIncome ? 'Income' : 'Donation'} · {longDate(entry.date)} ·{' '}
        {entry.status === 'confirmed' ? (isIncome ? 'received' : 'given') : isIncome ? 'expected' : 'planned'}
      </div>

      {isIncome && entry.maaser != null ? (
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <span className="small">Maaser at {percent(entry.rateBp ?? 0)}</span>
          <b className="num">{money(entry.maaser, currency)}</b>
        </div>
      ) : null}

      {names.length ? (
        <div className="field">
          <label>Tags</label>
          <div className="tag-pick">
            {names.map((n) => (
              <span className="chip" key={n}>
                {n}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {entry.note ? (
        <div className="field">
          <label>Note</label>
          <div style={{ fontSize: 15, color: 'var(--ink-2)', whiteSpace: 'pre-wrap' }}>{entry.note}</div>
        </div>
      ) : null}

      <button className="btn danger" style={{ marginTop: 14 }} onClick={onDelete}>
        Delete
      </button>
    </Sheet>
  )
}
