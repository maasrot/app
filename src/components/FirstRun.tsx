import { useState } from 'react'
import Sheet from './Sheet'
import { symbolFor } from '../lib/format'
import { api } from '../lib/api'

const COMMON = ['ILS', 'USD', 'GBP', 'EUR', 'CAD', 'AUD']

/** The one thing a new account must decide before anything else: its primary currency. */
export default function FirstRun({ initial, onDone }: { initial: string; onDone: () => Promise<void> | void }) {
  // the account already has a primary currency; show it as the answer, so one tap confirms it
  const [code, setCode] = useState(initial || 'ILS')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async (value: string) => {
    const next = value.trim().toUpperCase()
    if (!/^[A-Z]{3}$/.test(next)) {
      setError('Use a three-letter currency code, like USD.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await api.updateSettings({ currency: next })
      await onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not set it.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title="Your currency" onClose={() => undefined}>
      <p className="lead" style={{ marginTop: 0 }}>
        Everything you record is kept in one currency. Pick the one you think in.
      </p>
      <div className="hint" style={{ marginBottom: 14 }}>
        This is fixed once you add your first record, because changing it later would mean re-converting every record at its
        own day's rate.
      </div>
      <div className="field">
        <label htmlFor="primary">Currency code</label>
        <input
          id="primary"
          className="input num"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          maxLength={3}
          style={{ textTransform: 'uppercase', letterSpacing: 2 }}
          autoFocus
        />
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
        {COMMON.map((c) => (
          <button
            key={c}
            className={`chip${code === c ? ' on' : ''}`}
            onClick={() => setCode(c)}
            type="button"
          >
            {symbolFor(c)} {c}
          </button>
        ))}
      </div>
      {error ? (
        <div className="hint" style={{ color: '#b3261e' }}>
          {error}
        </div>
      ) : null}
      <button className="btn primary" disabled={busy || code.length !== 3} onClick={() => void save(code)}>
        {busy ? 'Saving…' : `Use ${symbolFor(code)} ${code}`}
      </button>
    </Sheet>
  )
}
