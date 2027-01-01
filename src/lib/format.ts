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

export function moneyParts(cents: number, currency = 'ILS') {
  const neg = cents < 0
  const abs = Math.abs(Math.round(cents))
  const whole = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  const symbol = currency === 'ILS' ? '₪' : currency
  return { neg, symbol, whole: whole.toLocaleString('en-US'), frac }
}

export function money(cents: number, currency = 'ILS'): string {
  const { neg, symbol, whole, frac } = moneyParts(cents, currency)
  return `${neg ? '−' : ''}${symbol}${whole}.${frac}`
}

export function signed(cents: number, kind: 'income' | 'donation', currency = 'ILS'): string {
  return `${kind === 'donation' ? '−' : ''}${money(Math.abs(cents), currency)}`
}

export function amountInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(/\.00$/, '')
}

export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[^\d.,-]/g, '').replace(/,/g, '')
  if (!cleaned) return null
  const value = Number(cleaned)
  if (!isFinite(value)) return null
  return Math.round(value * 100)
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
