import { useState } from 'react'
import Sheet from './Sheet'
import type { CurrencyList, Freq, Kind, Series, SeriesInput, Tag } from '../lib/types'
import { amountInput, money, parseAmount, percent, todayIso } from '../lib/format'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

interface Props {
  initial: Series | null
  defaultKind: Kind
  rateBp: number
  currency: string
  currencies: CurrencyList
  tags: Tag[]
  onSave: (input: SeriesInput) => Promise<void>
  onDelete?: () => Promise<void>
  onCreateTag: (name: string) => Promise<Tag>
  onClose: () => void
}

export default function SeriesSheet({
  initial,
  defaultKind,
  rateBp,
  currency,
  currencies,
  tags,
  onSave,
  onDelete,
  onCreateTag,
  onClose,
}: Props) {
  const primary = currencies.primary || currency
  const [code, setCode] = useState<string>(initial?.currency ?? primary)
  const [kind, setKind] = useState<Kind>(initial?.kind ?? defaultKind)
  const [amountText, setAmountText] = useState(initial ? amountInput(initial.amount, initial.currency ?? primary) : '')
  const [title, setTitle] = useState(initial?.title ?? '')
  const [freq, setFreq] = useState<Freq>(initial?.freq ?? 'monthly')
  const [interval, setInterval] = useState(String(initial?.interval ?? 1))
  const [weekday, setWeekday] = useState(String(initial?.weekday ?? 4))
  const [dayOfMonth, setDayOfMonth] = useState(String(initial?.dayOfMonth ?? 1))
  const [startDate, setStartDate] = useState(initial?.startDate ?? todayIso())
  const [hasEnd, setHasEnd] = useState(Boolean(initial?.endDate))
  const [endDate, setEndDate] = useState(initial?.endDate ?? '')
  const [status, setStatus] = useState<'confirmed' | 'planned'>(initial?.status ?? 'planned')
  const [tagIds, setTagIds] = useState<string[]>(initial?.tagIds ?? [])
  const [newTag, setNewTag] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const amount = parseAmount(amountText, code)
  const maaser = amount == null ? 0 : Math.round((amount * rateBp) / 10000)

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
    const n = Math.max(1, Number(interval) || 1)
    setBusy(true)
    setError('')
    try {
      await onSave({
        kind,
        amount,
        title: title.trim(),
        note: '',
        freq,
        interval: n,
        weekday: freq === 'weekly' ? Number(weekday) : null,
        dayOfMonth: freq === 'monthly' ? Math.min(31, Math.max(1, Number(dayOfMonth) || 1)) : null,
        startDate,
        endDate: hasEnd && endDate ? endDate : null,
        active: initial?.active ?? true,
        status,
        tagIds,
        currency: code,
      })
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.')
      setBusy(false)
    }
  }

  return (
    <Sheet
      title={initial ? 'Edit recurring' : 'New recurring'}
      onClose={onClose}
      footer={
        <button className="btn primary" onClick={save} disabled={busy}>
          {busy ? 'Saving…' : initial ? 'Save' : 'Create'}
        </button>
      }
    >
      <div className="seg">
        <button className={kind === 'income' ? 'on' : ''} onClick={() => setKind('income')} type="button">
          Income
        </button>
        <button className={kind === 'donation' ? 'on' : ''} onClick={() => setKind('donation')} type="button">
          Donation
        </button>
      </div>

      <div className="field">
        <label htmlFor="samount">Amount</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            id="samount"
            className="input amount-input num"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            inputMode="decimal"
            placeholder="0"
            style={{ flex: 1 }}
          />
          {currencies.codes.length > 1 ? (
            <select
              className="input"
              aria-label="Currency"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              style={{ width: 96 }}
            >
              {currencies.codes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        {code !== primary ? (
          <div className="hint">
            Each occurrence is converted to {primary} at the rate for its own date. If no rate can be fetched that day,
            the record waits and is added on a later try.
          </div>
        ) : null}
        {kind === 'income' ? (
          <div className="hint">
            Each occurrence takes maaser at the rate in force that day. At today's <b>{percent(rateBp)}</b> that is{' '}
            <b>{money(maaser, primary)}</b>.
          </div>
        ) : null}
      </div>

      <div className="field">
        <label htmlFor="stitle">{kind === 'income' ? 'From' : 'To'}</label>
        <input id="stitle" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'income' ? 'Salary, a client' : 'Who you give to'} />
      </div>

      <div className="field">
        <label>Each occurrence is</label>
        <div className="seg">
          <button className={status === 'planned' ? 'on' : ''} onClick={() => setStatus('planned')} type="button">
            Planned
          </button>
          <button className={status === 'confirmed' ? 'on' : ''} onClick={() => setStatus('confirmed')} type="button">
            {kind === 'income' ? 'Received' : 'Given'}
          </button>
        </div>
        <div className="hint">
          {status === 'planned'
            ? 'Use planned when you pay it yourself and confirm it once the money moves.'
            : 'Use ' + (kind === 'income' ? 'received' : 'given') + ' when it happens on its own, like a standing order, so it counts straight away.'}
        </div>
      </div>

      <div className="field">
        <label>Repeats</label>
        <div className="seg" style={{ marginBottom: 10 }}>
          <button className={freq === 'monthly' ? 'on' : ''} onClick={() => setFreq('monthly')} type="button">
            Monthly
          </button>
          <button className={freq === 'weekly' ? 'on' : ''} onClick={() => setFreq('weekly')} type="button">
            Weekly
          </button>
          <button className={freq === 'daily' ? 'on' : ''} onClick={() => setFreq('daily')} type="button">
            Days
          </button>
        </div>
        <div className="row2">
          <div>
            <label htmlFor="interval" style={{ display: 'block', fontSize: 12.5, color: 'var(--ink-3)', marginBottom: 6 }}>
              Every
            </label>
            <input id="interval" className="input num" inputMode="numeric" value={interval} onChange={(e) => setInterval(e.target.value)} />
          </div>
          <div>
            {freq === 'monthly' ? (
              <>
                <label htmlFor="dom" style={{ display: 'block', fontSize: 12.5, color: 'var(--ink-3)', marginBottom: 6 }}>
                  Day of month
                </label>
                <input id="dom" className="input num" inputMode="numeric" value={dayOfMonth} onChange={(e) => setDayOfMonth(e.target.value)} />
              </>
            ) : freq === 'weekly' ? (
              <>
                <label htmlFor="wd" style={{ display: 'block', fontSize: 12.5, color: 'var(--ink-3)', marginBottom: 6 }}>
                  Day of week
                </label>
                <select id="wd" className="select" value={weekday} onChange={(e) => setWeekday(e.target.value)}>
                  {WEEKDAYS.map((d, i) => (
                    <option key={d} value={i}>
                      {d}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <>
                <label style={{ display: 'block', fontSize: 12.5, color: 'var(--ink-3)', marginBottom: 6 }}>Days</label>
                <div className="input" style={{ display: 'flex', alignItems: 'center', color: 'var(--ink-3)' }}>
                  every {interval || 1} days
                </div>
              </>
            )}
          </div>
        </div>
        <div className="hint">
          {freq === 'monthly'
            ? `A record is created on the ${dayOfMonth || 1}${suffix(Number(dayOfMonth) || 1)} of every ${Number(interval) > 1 ? `${interval} months` : 'month'}.`
            : freq === 'weekly'
              ? `A record is created every ${Number(interval) > 1 ? `${interval} weeks` : 'week'} on ${WEEKDAYS[Number(weekday)]}.`
              : `A record is created every ${interval || 1} day${Number(interval) > 1 ? 's' : ''}.`}
        </div>
      </div>

      <div className="row2">
        <div className="field">
          <label htmlFor="start">Starts</label>
          <input id="start" className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="end">Ends</label>
          <input id="end" className="input" type="date" value={endDate} onChange={(e) => { setEndDate(e.target.value); setHasEnd(Boolean(e.target.value)) }} />
          <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6 }}>
            <input type="checkbox" checked={!hasEnd} onChange={(e) => setHasEnd(!e.target.checked)} /> No end date
          </label>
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
              onClick={() => setTagIds((prev) => (prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id]))}
            >
              {t.name}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <input className="input" value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="New tag" style={{ height: 40 }} />
          <button className="btn outline" type="button" onClick={() => void addTag()} disabled={!newTag.trim()}>
            Add
          </button>
        </div>
      </div>

      {error ? <div className="hint" style={{ color: '#b3261e' }}>{error}</div> : null}

      {onDelete ? (
        <button className="btn danger" type="button" onClick={() => void onDelete()} style={{ marginTop: 6 }}>
          Stop and delete this schedule
        </button>
      ) : null}
    </Sheet>
  )
}

function suffix(n: number) {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return s[(v - 20) % 10] || s[v] || s[0]
}
