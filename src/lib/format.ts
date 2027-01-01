import type { Entry, Freq, Series } from './types'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function parseDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

export function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function shortDate(iso: string): string {
  const d = parseDate(iso)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

export function longDate(iso: string): string {
  const d = parseDate(iso)
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7)
}

export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number)
  return `${MONTHS_LONG[m - 1]} ${y}`
}

const dpCache = new Map<string, number>()
const symbolCache = new Map<string, string>()

/** Minor-unit exponent for a currency: yen has none, most have two. */
export function decimalsFor(code: string): number {
  const c = (code || 'ILS').toUpperCase()
  const hit = dpCache.get(c)
  if (hit != null) return hit
  let dp = 2
  try {
    dp = new Intl.NumberFormat('en', { style: 'currency', currency: c }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    dp = 2
  }
  dpCache.set(c, dp)
  return dp
}

export function symbolFor(code: string): string {
  const c = (code || 'ILS').toUpperCase()
  const hit = symbolCache.get(c)
  if (hit) return hit
  let symbol = c
  try {
    const parts = new Intl.NumberFormat('en', { style: 'currency', currency: c, currencyDisplay: 'narrowSymbol' }).formatToParts(0)
    symbol = parts.find((p) => p.type === 'currency')?.value ?? c
  } catch {
    symbol = c
  }
  symbolCache.set(c, symbol)
  return symbol
}

export function moneyParts(minor: number, currency = 'ILS') {
  const dp = decimalsFor(currency)
  const neg = minor < 0
  const abs = Math.abs(Math.round(minor))
  const scale = 10 ** dp
  const whole = Math.floor(abs / scale)
  const frac = dp ? String(abs % scale).padStart(dp, '0') : ''
  return { neg, symbol: symbolFor(currency), whole: whole.toLocaleString('en-US'), frac }
}

export function money(minor: number, currency = 'ILS'): string {
  const dp = decimalsFor(currency)
  const value = minor / 10 ** dp
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: dp,
      maximumFractionDigits: dp,
    })
      .format(value)
      .replace('-', '−')
  } catch {
    const { neg, symbol, whole, frac } = moneyParts(minor, currency)
    return `${neg ? '−' : ''}${symbol}${whole}${frac ? '.' + frac : ''}`
  }
}

/** A transaction amount with its sign: donations go out, income comes in. */
export function signed(minor: number, kind: 'income' | 'donation', currency = 'ILS'): string {
  return `${kind === 'donation' ? '−' : '+'}${money(Math.abs(minor), currency)}`
}

export function amountInput(minor: number, currency = 'ILS'): string {
  const dp = decimalsFor(currency)
  const value = (minor / 10 ** dp).toFixed(dp)
  return dp ? value.replace(/0+$/, '').replace(/\.$/, '') : value
}

export function parseAmount(text: string, currency = 'ILS'): number | null {
  const dp = decimalsFor(currency)
  const cleaned = text.replace(/[^\d.,-]/g, '').replace(/,/g, '')
  if (!cleaned) return null
  const value = Number(cleaned)
  if (!Number.isFinite(value)) return null
  return Math.round(value * 10 ** dp)
}

export function percent(bp: number): string {
  const pct = bp / 100
  return `${Number.isInteger(pct) ? pct : pct.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

export function seriesSummary(s: Series): string {
  const every = s.interval > 1 ? `every ${s.interval} ` : 'every '
  switch (s.freq) {
    case 'daily':
      return s.interval === 1 ? 'Every day' : `Every ${s.interval} days`
    case 'weekly':
      return `${every}${s.interval === 1 ? '' : 'weeks'} on ${WEEKDAYS[s.weekday ?? 0]}`
    case 'monthly':
      return `${every}${s.interval === 1 ? 'month' : 'months'} on the ${ordinal(s.dayOfMonth ?? 1)}`
  }
}

export function freqLabel(freq: Freq): string {
  return freq === 'daily' ? 'Days' : freq === 'weekly' ? 'Weeks' : 'Months'
}

export function entrySearchText(e: Entry, tagNames: string[]): string {
  return [e.title, e.note, ...tagNames].join(' ').toLowerCase()
}
