import { useState } from 'react'
import type { CurrencyList, Settings, Tag } from '../lib/types'
import type { Summary } from '../lib/summary'
import { money, percent, symbolFor } from '../lib/format'
import { api } from '../lib/api'
import SharingSection from './SharingSection'

interface Props {
  settings: Settings
  summary: Summary
  tags: Tag[]
  currencies: CurrencyList
  onCurrencies: (next: CurrencyList) => void
  onSaveRate: (bp: number) => Promise<void>
  onSignOut: () => void
}

export default function SettingsScreen({
  settings,
  summary,
  tags,
  currencies,
  onCurrencies,
  onSaveRate,
  onSignOut,
}: Props) {
  const [rate, setRate] = useState(String(settings.rateBp / 100))
  const [newCode, setNewCode] = useState('')
  const [currencyError, setCurrencyError] = useState('')
  const [currencyBusy, setCurrencyBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  const save = async () => {
    const value = Number(rate.replace(',', '.'))
    if (!Number.isFinite(value) || value <= 0 || value > 100) {
      setError('Enter a percentage between 0 and 100.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await onSaveRate(Math.round(value * 100))
      setSaved(true)
      setTimeout(() => setSaved(false), 1800)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <section className="section">
        <h2>Maaser rate</h2>
        <p className="lead">
          New income takes the rate in force on the day the record is created. Changing it never alters records that
          already exist.
        </p>
        <div className="card">
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}>
              <label htmlFor="rate" className="small" style={{ display: 'block', marginBottom: 6 }}>
                Percentage of income
              </label>
              <input id="rate" className="input num" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
            <span className="small" style={{ paddingBottom: 14 }}>
              %
            </span>
            <button className="btn primary" style={{ flex: 'none', minWidth: 96 }} onClick={() => void save()} disabled={busy}>
              {busy ? 'Saving…' : saved ? 'Saved' : 'Save'}
            </button>
          </div>
          {error ? <div className="hint" style={{ color: '#b3261e' }}>{error}</div> : null}
          <div className="hint">
            Currently taking <b>{percent(settings.rateBp)}</b> of every new income.
          </div>
        </div>
      </section>

      <section className="section">
        <h2>Currencies</h2>
        <p className="lead">
          Everything is shown in your primary currency. Records you add in another currency keep their own amount and
          the rate you used.
        </p>
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <span className="small">Primary</span>
            <b className="num">
              {symbolFor(currencies.primary)} {currencies.primary}
            </b>
          </div>
          <div className="hint">Your primary currency is fixed and cannot be changed.</div>
          {currencies.codes.filter((c) => c !== currencies.primary).length ? (
            <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {currencies.codes
                .filter((c) => c !== currencies.primary)
                .map((c) => (
                  <span className="chip" key={c} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                    {symbolFor(c)} {c}
                    <button
                      aria-label={`Remove ${c}`}
                      style={{ opacity: 0.6 }}
                      onClick={async () => {
                        setCurrencyError('')
                        try {
                          onCurrencies(await api.removeCurrency(c))
                        } catch (e) {
                          setCurrencyError(e instanceof Error ? e.message : 'Could not remove it.')
                        }
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
            </div>
          ) : (
            <div className="hint" style={{ marginTop: 12 }}>
              No other currencies yet.
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <input
              className="input"
              placeholder="USD"
              value={newCode}
              maxLength={3}
              onChange={(e) => setNewCode(e.target.value.toUpperCase())}
              style={{ flex: 1, textTransform: 'uppercase' }}
            />
            <button
              className="btn outline"
              style={{ flex: 'none', minWidth: 96 }}
              disabled={currencyBusy || newCode.trim().length !== 3}
              onClick={async () => {
                setCurrencyBusy(true)
                setCurrencyError('')
                try {
                  onCurrencies(await api.addCurrency(newCode.trim().toUpperCase()))
                  setNewCode('')
                } catch (e) {
                  setCurrencyError(e instanceof Error ? e.message : 'Could not add it.')
                } finally {
                  setCurrencyBusy(false)
                }
              }}
            >
              Add
            </button>
          </div>
          {currencyError ? (
            <div className="hint" style={{ color: '#b3261e' }}>
              {currencyError}
            </div>
          ) : null}
        </div>
      </section>

      <section className="section">
        <h2>Where you stand</h2>
        <div className="stat-grid">
          <div className="stat">
            <div className="k">{summary.due < 0 ? 'Maaser ahead' : 'Maaser due'}</div>
            <div className="v num">{money(Math.abs(summary.due), settings.currency)}</div>
          </div>
          <div className="stat">
            <div className="k">Total income</div>
            <div className="v num">{money(summary.income, settings.currency)}</div>
          </div>
          <div className="stat">
            <div className="k">Given</div>
            <div className="v num">{money(summary.given, settings.currency)}</div>
          </div>
          <div className="stat">
            <div className="k">Income maaser</div>
            <div className="v num">{money(summary.incomeMaaser, settings.currency)}</div>
          </div>
          <div className="stat">
            <div className="k">Planned</div>
            <div className="v num">{money(summary.allocated, settings.currency)}</div>
          </div>
        </div>
      </section>

      <SharingSection accountEmail={settings.profile.email} />

      <section className="section">
        <h2>Account</h2>
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {settings.profile.picture ? (
            <img src={settings.profile.picture} alt="" width={40} height={40} style={{ borderRadius: 999 }} />
          ) : null}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15 }}>{settings.profile.name || 'Signed in'}</div>
            <div className="small" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {settings.profile.email}
            </div>
          </div>
          <button className="btn ghost" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </section>

      <section className="section">
        <div className="small" style={{ textAlign: 'center' }}>
          Maasrot · {tags.length} tags · amounts in {settings.currency === 'ILS' ? 'shekels' : settings.currency}
        </div>
      </section>
    </div>
  )
}
