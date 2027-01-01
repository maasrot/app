import { useMemo, useState } from 'react'
import Sheet from './Sheet'
import type { Entry, EntryInput, Kind, Status, Tag } from '../lib/types'
import { amountInput, money, parseAmount, percent, todayIso } from '../lib/format'

interface Props {
  initial: Entry | null
  defaultKind: Kind
  rateBp: number
  currency: string
  tags: Tag[]
  onSave: (input: EntryInput) => Promise<void>
  onDelete?: () => Promise<void>
  onCreateTag: (name: string) => Promise<Tag>
  onClose: () => void
}

export default function EntrySheet({ initial, defaultKind, rateBp, currency, tags, onSave, onDelete, onCreateTag, onClose }: Props) {
  const [kind, setKind] = useState<Kind>(initial?.kind ?? defaultKind)
  const [amountText, setAmountText] = useState(initial ? amountInput(initial.amount) : '')
  const [title, setTitle] = useState(initial?.title ?? '')
  const [date, setDate] = useState(initial?.date ?? todayIso())
  const [status, setStatus] = useState<Status>(initial?.status ?? 'confirmed')
  const [note, setNote] = useState(initial?.note ?? '')
  const [tagIds, setTagIds] = useState<string[]>(initial?.tagIds ?? [])
  const [newTag, setNewTag] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const amount = parseAmount(amountText)
  const rate = initial?.rateBp ?? rateBp
  const maaser = useMemo(() => (amount == null ? 0 : Math.round((amount * rate) / 10000)), [amount, rate])

  const toggleTag = (id: string) => setTagIds((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]))

  const addTag = async () => {
    const name = newTag.trim()
    if (!name) return
    const existing = tags.find((t) => t.name.toLowerCase() === name.toLowerCase())
    if (existing) {
      if (!tagIds.includes(existing.id)) setTagIds([...tagIds, existing.id])
    } else {
      const created = await onCreateTag(name)
      setTagIds((prev) => [...prev, created.id])
    }
    setNewTag('')
  }

  const save = async () => {
    if (amount == null || amount <= 0) {
      setError('Enter an amount.')
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Pick a date.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await onSave({ kind, amount, date, status, title: title.trim(), note: note.trim(), tagIds })
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!onDelete) return
    setBusy(true)
    try {
      await onDelete()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete.')
      setBusy(false)
    }
  }

  return (
    <Sheet
      title={initial ? 'Edit' : 'New record'}
      onClose={onClose}
      footer={
        <>
          <button className="btn primary" onClick={save} disabled={busy}>
            {busy ? 'Saving…' : initial ? 'Save' : 'Add'}
          </button>
        </>
      }
    >
      <div className="seg" role="group" aria-label="Type">
        <button className={kind === 'income' ? 'on' : ''} onClick={() => setKind('income')} type="button">
          Income
        </button>
        <button className={kind === 'donation' ? 'on' : ''} onClick={() => setKind('donation')} type="button">
          Donation
        </button>
      </div>

      <div className="field">
        <label htmlFor="amount">Amount</label>
        <input
          id="amount"
          className="input amount-input num"
          value={amountText}
          onChange={(e) => setAmountText(e.target.value)}
          inputMode="decimal"
          placeholder="0"
          autoFocus={!initial}
        />
        {kind === 'income' ? (
          <div className="hint">
            Maaser at <b>{percent(rate)}</b>: <b>{money(maaser, currency)}</b>
            {initial ? ' (rate when this record was created)' : ''}
          </div>
        ) : null}
      </div>

      <div className="field">
        <label htmlFor="title">{kind === 'income' ? 'From' : 'To'}</label>
        <input
          id="title"
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={kind === 'income' ? 'Salary, a client, a gift' : 'Who you gave it to'}
        />
      </div>

      <div className="row2">
        <div className="field">
          <label htmlFor="date">Date</label>
          <input id="date" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="status">State</label>
          <select id="status" className="select" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
            {kind === 'income' ? (
              <>
                <option value="confirmed">Received</option>
                <option value="planned">Expected</option>
              </>
            ) : (
              <>
                <option value="confirmed">Given</option>
                <option value="planned">Planned</option>
              </>
            )}
          </select>
        </div>
      </div>

      <div className="field">
        <label>Tags</label>
        <div className="tag-pick">
          {tags.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`chip${tagIds.includes(t.id) ? ' on' : ''}`}
              onClick={() => toggleTag(t.id)}
            >
              {t.name}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <input
            className="input"
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void addTag()
              }
            }}
            placeholder="New tag"
            style={{ height: 40 }}
          />
          <button className="btn outline" type="button" onClick={() => void addTag()} disabled={!newTag.trim()}>
            Add
          </button>
        </div>
      </div>

      <div className="field">
        <label htmlFor="note">Note</label>
        <textarea id="note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
      </div>

      {error ? <div className="hint" style={{ color: '#b3261e' }}>{error}</div> : null}

      {onDelete ? (
        <button className="btn danger" type="button" onClick={() => void remove()} style={{ marginTop: 6 }}>
          Delete record
        </button>
      ) : null}
    </Sheet>
  )
}
