import type { Summary } from '../lib/summary'
import { money, moneyParts } from '../lib/format'

export default function Hero({ summary, currency }: { summary: Summary; currency: string }) {
  const { due, allocated, unallocated, given, expectedMaaser } = summary
  const parts = moneyParts(due, currency)
  const total = Math.max(due, 0)
  const allocShare = total > 0 ? Math.min(allocated / total, 1) : 0
  const freeShare = total > 0 ? Math.min(Math.max(unallocated, 0) / total, 1) : 0
  const nothingOwed = due <= 0

  return (
    <section className="hero">
      <div className="hero-label">Maaser to give</div>
      <div className="hero-amount num">
        <span className="cur">{parts.symbol}</span>
        <span>{parts.whole}</span>
        {parts.frac !== '00' ? <span className="frac">.{parts.frac}</span> : null}
      </div>
      <div className="hero-note">
        {nothingOwed ? (
          <>You have given <strong>{money(given, currency)}</strong> so far.</>
        ) : (
          <>
            <strong>{money(allocated, currency)}</strong> is set aside, <strong>{money(unallocated, currency)}</strong> is
            not yet allocated.
          </>
        )}
      </div>

      {!nothingOwed ? (
        <>
          <div className="split" aria-hidden="true">
            <div className="split-seg alloc" style={{ flexGrow: allocShare || 0.001 }} />
            <div className="split-seg free" style={{ flexGrow: freeShare || 0.001 }} />
          </div>
          <div className="legend">
            <span className="item">
              <span className="dot alloc" />
              Set aside <b>{money(allocated, currency)}</b>
            </span>
            <span className="item">
              <span className="dot free" />
              Unallocated <b>{money(unallocated, currency)}</b>
            </span>
          </div>
        </>
      ) : null}

      <div className="hero-foot">
        <span>
          Given so far <b>{money(given, currency)}</b>
        </span>
        {expectedMaaser > 0 ? (
          <span>
            Expected <b>{money(expectedMaaser, currency)}</b>
          </span>
        ) : null}
      </div>
    </section>
  )
}
