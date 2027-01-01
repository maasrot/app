/* Maasrot API — Cloudflare Worker + D1 */

import type { D1Database, D1Stmt } from './d1'

export interface Env {
  DB: D1Database
  JWT_SECRET: string
  GOOGLE_CLIENT_ID: string
  ALLOWED_ORIGINS: string
  ALLOWED_EMAILS: string
  DEV_AUTH?: string
}

type EntryKind = 'income' | 'donation'
type EntryStatus = 'confirmed' | 'planned'
type Freq = 'daily' | 'weekly' | 'monthly'

interface EntryRow {
  id: string
  kind: EntryKind
  amount: number
  date: string
  status: EntryStatus
  title: string
  note: string
  rate_bp: number | null
  maaser: number | null
  currency: string
  rate: number
  amount_primary: number
  series_id: string | null
  created_at: string
  updated_at: string
}

interface SeriesRow {
  id: string
  kind: EntryKind
  amount: number
  title: string
  note: string
  freq: Freq
  interval_n: number
  weekday: number | null
  day_of_month: number | null
  start_date: string
  end_date: string | null
  active: number
  status?: EntryStatus
  currency?: string
  rate_mode: 'current' | 'fixed'
  rate_bp: number | null
  last_generated: string | null
}

/* ------------------------------------------------------------------ */
/* currencies                                                          */
/* ------------------------------------------------------------------ */

const dpCache = new Map<string, number>()

/** Minor-unit exponent for a currency: yen has none, most have two. */
function decimals(code: string): number {
  const c = (code || 'ILS').toUpperCase()
  const hit = dpCache.get(c)
  if (hit != null) return hit
  let dp = 2
  try {
    const n = new Intl.NumberFormat('en', { style: 'currency', currency: c }).resolvedOptions()
    dp = n.maximumFractionDigits ?? 2
  } catch {
    dp = 2
  }
  dpCache.set(c, dp)
  return dp
}

let isoCurrencies: Set<string> | null = null

function isCurrencyCode(code: string): boolean {
  const c = (code || '').toUpperCase()
  if (!/^[A-Z]{3}$/.test(c)) return false
  if (!isoCurrencies) {
    try {
      const list = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('currency')
      isoCurrencies = new Set(list && list.length ? list : [])
    } catch {
      isoCurrencies = new Set()
    }
  }
  if (isoCurrencies.size) return isoCurrencies.has(c)
  try {
    new Intl.NumberFormat('en', { style: 'currency', currency: c })
    return true
  } catch {
    return false
  }
}

/** An amount in one currency, expressed in the primary's minor units at the given rate. */
function convertToPrimary(amountMinor: number, code: string, primary: string, rate: number): number {
  if (code === primary) return Math.round(amountMinor)
  const major = amountMinor / 10 ** decimals(code)
  return Math.round(major * rate * 10 ** decimals(primary))
}

/* Rates, in order of preference. Both are keyless and both carry ILS and history.
   Frankfurter publishes ECB reference rates; the exchange-api feed is a daily
   snapshot built from several sources. If one is down or has no rate for the day,
   the next is tried. Nothing is guessed: no rate means no rate. */
const rateCache = new Map<string, { rate: number | null; date: string | null; source: string; at: number }>()

async function fromFrankfurter(base: string, quote: string, date?: string | null) {
  const qs = new URLSearchParams({ base, quotes: quote })
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) qs.set('date', date)
  const res = await fetch(`https://api.frankfurter.dev/v2/rates?${qs.toString()}`)
  if (!res.ok) return null
  const rows = (await res.json()) as { date?: string; quote?: string; rate?: number }[]
  const row = Array.isArray(rows) ? rows.find((r) => (r.quote ?? '').toUpperCase() === quote) : undefined
  if (!row || typeof row.rate !== 'number' || !(row.rate > 0)) return null
  return { rate: row.rate, date: row.date ?? date ?? null }
}

async function fromExchangeApi(base: string, quote: string, date?: string | null) {
  const b = base.toLowerCase()
  const q = quote.toLowerCase()
  const version = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : 'latest'
  const hosts = [
    `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${version}/v1/currencies/${b}.json`,
    `https://${version}.currency-api.pages.dev/v1/currencies/${b}.json`,
  ]
  for (const url of hosts) {
    try {
      const res = await fetch(url)
      if (!res.ok) continue
      const body = (await res.json()) as Record<string, unknown> & { date?: string }
      const table = body[b] as Record<string, number> | undefined
      const rate = table?.[q]
      if (typeof rate === 'number' && rate > 0) return { rate, date: body.date ?? date ?? null }
    } catch {
      /* try the next host */
    }
  }
  return null
}

async function lookupRate(
  from: string,
  to: string,
  date?: string | null,
): Promise<{ rate: number | null; date: string | null; source: string }> {
  const base = (from || '').toUpperCase()
  const quote = (to || '').toUpperCase()
  if (!base || !quote) return { rate: null, date: null, source: 'none' }
  if (base === quote) return { rate: 1, date: date ?? iso(new Date()), source: 'same' }

  const mode = (typeof process !== 'undefined' && process.env?.RATE_SOURCE) || 'auto'
  if (mode === 'manual') return { rate: null, date: null, source: 'manual' }

  const key = `${base}|${quote}|${date ?? 'latest'}`
  const hit = rateCache.get(key)
  const ttl = date ? 24 * 3600 * 1000 : 60 * 60 * 1000
  if (hit && Date.now() - hit.at < ttl) return { rate: hit.rate, date: hit.date, source: hit.source }

  const sources: { name: string; run: () => Promise<{ rate: number; date: string | null } | null> }[] = []
  if (mode === 'auto' || mode === 'frankfurter') {
    sources.push({ name: 'frankfurter', run: () => fromFrankfurter(base, quote, date) })
  }
  if (mode === 'auto' || mode === 'exchange-api') {
    sources.push({ name: 'exchange-api', run: () => fromExchangeApi(base, quote, date) })
  }

  for (const source of sources) {
    try {
      const found = await source.run()
      if (found) {
        const result = { rate: found.rate, date: found.date, source: source.name }
        rateCache.set(key, { ...result, at: Date.now() })
        return result
      }
    } catch {
      /* the next source gets a turn */
    }
  }
  const miss = { rate: null, date: null, source: 'none' }
  rateCache.set(key, { ...miss, at: Date.now() - ttl + 60_000 })
  return miss
}

interface Claims {
  sub: string
  email: string
  name?: string
  picture?: string
  exp?: number
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

const enc = new TextEncoder()
const dec = new TextDecoder()

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extra },
  })
}

function fail(message: string, status = 400): Response {
  return json({ error: message }, status)
}

function b64url(bytes: Uint8Array): string {
  let str = ''
  for (const b of bytes) str += String.fromCharCode(b)
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function b64urlDecode(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4)
  const raw = atob(padded)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])
}

async function signSession(claims: Claims, secret: string): Promise<string> {
  const header = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const body = b64url(enc.encode(JSON.stringify(claims)))
  const key = await hmacKey(secret)
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${header}.${body}`))
  return `${header}.${body}.${b64url(new Uint8Array(sig))}`
}

async function verifySession(token: string, secret: string): Promise<Claims | null> {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const key = await hmacKey(secret)
  const valid = await crypto.subtle.verify('HMAC', key, b64urlDecode(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`))
  if (!valid) return null
  try {
    const claims = JSON.parse(dec.decode(b64urlDecode(parts[1]))) as Claims
    if (claims.exp && claims.exp * 1000 < Date.now()) return null
    return claims
  } catch {
    return null
  }
}

/* ---- Google ID token verification ---- */

let jwksCache: { keys: Record<string, unknown>[]; fetchedAt: number } | null = null

async function googleKeys(): Promise<Record<string, unknown>[]> {
  if (jwksCache && Date.now() - jwksCache.fetchedAt < 60 * 60 * 1000) return jwksCache.keys
  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs')
  if (!res.ok) throw new Error('Could not reach Google to verify sign-in.')
  const body = (await res.json()) as { keys: Record<string, unknown>[] }
  jwksCache = { keys: body.keys, fetchedAt: Date.now() }
  return body.keys
}

async function verifyGoogleToken(credential: string, clientId: string): Promise<Claims> {
  const parts = credential.split('.')
  if (parts.length !== 3) throw new Error('Malformed sign-in token.')
  const header = JSON.parse(dec.decode(b64urlDecode(parts[0]))) as { alg: string; kid: string }
  if (header.alg !== 'RS256') throw new Error('Unexpected sign-in token algorithm.')
  const keys = await googleKeys()
  const jwk = keys.find((k) => k.kid === header.kid)
  if (!jwk) throw new Error('Unknown sign-in key.')
  const key = await crypto.subtle.importKey(
    'jwk',
    jwk as JsonWebKey,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64urlDecode(parts[2]),
    enc.encode(`${parts[0]}.${parts[1]}`),
  )
  if (!valid) throw new Error('Sign-in token signature did not verify.')
  const claims = JSON.parse(dec.decode(b64urlDecode(parts[1]))) as Claims & { aud: string; iss: string }
  if (claims.aud !== clientId) throw new Error('Sign-in token was issued for another app.')
  if (claims.iss !== 'accounts.google.com' && claims.iss !== 'https://accounts.google.com')
    throw new Error('Unexpected sign-in issuer.')
  if (claims.exp && claims.exp * 1000 < Date.now()) throw new Error('Sign-in expired, try again.')
  if (!claims.email) throw new Error('Google did not return an email address.')
  return claims
}

/* ---- dates ---- */

function iso(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

function parseIso(value: string): Date {
  const [y, m, d] = value.split('-').map(Number)
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1))
}

function addDays(value: string, days: number): string {
  const d = parseIso(value)
  d.setUTCDate(d.getUTCDate() + days)
  return iso(d)
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
}

export function occurrences(s: SeriesRow, from: string, to: string, limit = 200): string[] {
  const out: string[] = []
  const start = s.start_date
  const end = s.end_date && s.end_date < to ? s.end_date : to
  const interval = Math.max(1, s.interval_n || 1)

  if (s.freq === 'daily') {
    let cursor = start
    while (cursor <= end && out.length < limit) {
      if (cursor >= from) out.push(cursor)
      cursor = addDays(cursor, interval)
    }
    return out
  }

  if (s.freq === 'weekly') {
    const weekday = s.weekday == null ? parseIso(start).getUTCDay() : s.weekday
    let cursor = start
    while (parseIso(cursor).getUTCDay() !== weekday) cursor = addDays(cursor, 1)
    while (cursor <= end && out.length < limit) {
      if (cursor >= from) out.push(cursor)
      cursor = addDays(cursor, 7 * interval)
    }
    return out
  }

  // monthly
  const startDate = parseIso(start)
  let year = startDate.getUTCFullYear()
  let month = startDate.getUTCMonth()
  const day = s.day_of_month ?? startDate.getUTCDate()
  for (let i = 0; i < 1200 && out.length < limit; i++) {
    const dim = daysInMonth(year, month)
    const d = new Date(Date.UTC(year, month, Math.min(day, dim)))
    const value = iso(d)
    if (value > end) break
    if (value >= from && value >= start) out.push(value)
    month += interval
    while (month > 11) {
      month -= 12
      year += 1
    }
  }
  return out
}

/* ------------------------------------------------------------------ */
/* store                                                               */
/* ------------------------------------------------------------------ */

async function ensureUser(env: Env, claims: Claims): Promise<string> {
  const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(claims.email).first<{ id: string }>()
  const now = new Date().toISOString()
  if (existing) {
    await env.DB.prepare('UPDATE users SET name = ?, picture = ? WHERE id = ?')
      .bind(claims.name ?? '', claims.picture ?? '', existing.id)
      .run()
    return existing.id
  }
  const id = crypto.randomUUID()
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id, email, name, picture, created_at) VALUES (?, ?, ?, ?, ?)').bind(
      id,
      claims.email,
      claims.name ?? '',
      claims.picture ?? '',
      now,
    ),
    env.DB.prepare('INSERT INTO settings (user_id, rate_bp, currency, updated_at) VALUES (?, ?, ?, ?)').bind(
      id,
      1000,
      'ILS',
      now,
    ),
    env.DB.prepare('INSERT OR IGNORE INTO currencies (user_id, code, created_at) VALUES (?, ?, ?)').bind(id, 'ILS', now),
  ])
  return id
}

interface TotalsRow {
  user_id: string
  income: number
  income_maaser: number
  planned_maaser: number
  given: number
  allocated: number
  entry_count: number
}

interface MonthRow {
  month: string
  income: number
  donation: number
  entry_count: number
}

export interface LedgerFilters {
  kind?: EntryKind | null
  status?: EntryStatus | null
  tags?: string[]
  q?: string
  from?: string | null
  to?: string | null
  min?: number | null
  max?: number | null
}

interface PageOptions {
  limit?: number | null
  cursor?: string | null
  filters?: LedgerFilters
}

const ENTRY_COLUMNS =
  'id, kind, amount, date, status, title, note, rate_bp, maaser, currency, rate, amount_primary, series_id, created_at, updated_at'

/** SQL for the filter set the list is showing. Values come back in the same order. */
function filterClause(filters: LedgerFilters): { sql: string; values: unknown[] } {
  const parts: string[] = []
  const values: unknown[] = []
  if (filters.kind) {
    parts.push('kind = ?')
    values.push(filters.kind)
  }
  if (filters.status) {
    parts.push('status = ?')
    values.push(filters.status)
  }
  if (filters.from) {
    parts.push('date >= ?')
    values.push(filters.from)
  }
  if (filters.to) {
    parts.push('date <= ?')
    values.push(filters.to)
  }
  if (filters.min != null) {
    parts.push('amount >= ?')
    values.push(filters.min)
  }
  if (filters.max != null) {
    parts.push('amount <= ?')
    values.push(filters.max)
  }
  if (filters.tags && filters.tags.length) {
    const placeholders = filters.tags.map(() => '?').join(',')
    parts.push(`EXISTS (SELECT 1 FROM entry_tags et WHERE et.entry_id = entries.id AND et.tag_id IN (${placeholders}))`)
    values.push(...filters.tags)
  }
  const q = (filters.q || '').trim()
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`
    parts.push(
      `(title LIKE ? ESCAPE '\\' OR note LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM entry_tags et JOIN tags tg ON tg.id = et.tag_id WHERE et.entry_id = entries.id AND tg.name LIKE ? ESCAPE '\\'))`,
    )
    values.push(like, like, like)
  }
  return { sql: parts.length ? ` AND ${parts.join(' AND ')}` : '', values }
}

function encodeCursor(row: EntryRow): string {
  return `${row.date}|${row.created_at}|${row.id}`
}

function decodeCursor(cursor: string | null | undefined): { date: string; createdAt: string; id: string } | null {
  if (!cursor) return null
  const [date, createdAt, id] = cursor.split('|')
  if (!date || !createdAt || !id) return null
  return { date, createdAt, id }
}

async function countEntries(env: Env, userId: string, filters: LedgerFilters): Promise<number> {
  const where = filterClause(filters)
  const row = await env.DB.prepare(
    `SELECT count(*) AS n FROM entries WHERE user_id = ? AND deleted_at IS NULL${where.sql}`,
  )
    .bind(userId, ...where.values)
    .first<{ n: number }>()
  return row?.n ?? 0
}

async function tagsFor(env: Env, entryIds: string[]): Promise<Map<string, string[]>> {
  const links = new Map<string, string[]>()
  if (!entryIds.length) return links
  const placeholders = entryIds.map(() => '?').join(',')
  const rows = await env.DB.prepare(`SELECT entry_id, tag_id FROM entry_tags WHERE entry_id IN (${placeholders})`)
    .bind(...entryIds)
    .all<{ entry_id: string; tag_id: string }>()
  for (const row of rows.results) {
    const list = links.get(row.entry_id)
    if (list) list.push(row.tag_id)
    else links.set(row.entry_id, [row.tag_id])
  }
  return links
}

/** One page of records, newest first. No limit means the whole list (older clients still ask that way). */
async function loadEntries(
  env: Env,
  userId: string,
  opts: PageOptions,
): Promise<{ rows: EntryRow[]; nextCursor: string | null; total: number }> {
  const filters = opts.filters ?? {}
  const where = filterClause(filters)
  const limit = opts.limit && opts.limit > 0 ? Math.min(Math.round(opts.limit), 500) : 0

  if (!limit) {
    const rows = await env.DB.prepare(
      `SELECT ${ENTRY_COLUMNS} FROM entries WHERE user_id = ? AND deleted_at IS NULL${where.sql}
        ORDER BY date DESC, created_at DESC, id DESC`,
    )
      .bind(userId, ...where.values)
      .all<EntryRow>()
    return { rows: rows.results, nextCursor: null, total: rows.results.length }
  }

  const cursor = decodeCursor(opts.cursor)
  let cursorSql = ''
  const cursorValues: unknown[] = []
  if (cursor) {
    cursorSql =
      ' AND (date < ? OR (date = ? AND (created_at < ? OR (created_at = ? AND id < ?))))'
    cursorValues.push(cursor.date, cursor.date, cursor.createdAt, cursor.createdAt, cursor.id)
  }

  const rows = await env.DB.prepare(
    `SELECT ${ENTRY_COLUMNS} FROM entries WHERE user_id = ? AND deleted_at IS NULL${where.sql}${cursorSql}
      ORDER BY date DESC, created_at DESC, id DESC LIMIT ?`,
  )
    .bind(userId, ...where.values, ...cursorValues, limit + 1)
    .all<EntryRow>()

  const page = rows.results.slice(0, limit)
  const nextCursor = rows.results.length > limit ? encodeCursor(page[page.length - 1]) : null
  const total = await countEntries(env, userId, filters)
  return { rows: page, nextCursor, total }
}

/** Month subtotals for whatever the list is filtered to. */
async function monthSummary(env: Env, userId: string, filters: LedgerFilters) {
  const where = filterClause(filters)
  const rows = await env.DB.prepare(
    `SELECT substr(date, 1, 7) AS month,
            IFNULL(SUM(CASE WHEN kind = 'income' AND status = 'confirmed' THEN amount_primary ELSE 0 END), 0) AS income,
            IFNULL(SUM(CASE WHEN kind = 'donation' THEN amount_primary ELSE 0 END), 0) AS donation,
            count(*) AS entry_count
       FROM entries WHERE user_id = ? AND deleted_at IS NULL${where.sql}
       GROUP BY month ORDER BY month DESC`,
  )
    .bind(userId, ...where.values)
    .all<MonthRow>()
  return rows.results.map((m) => ({
    month: m.month,
    income: m.income,
    donation: m.donation,
    net: m.income - m.donation,
    count: m.entry_count,
  }))
}

/** The account behind a shared invitation, or null if the viewer has no live access. */
/** Where the app itself lives. The API host is not the site, so the site origin is named here. */
function publicBase(url: URL): string {
  if (url.origin.includes('localhost') || url.origin.includes('127.0.0.1')) return 'https://maasrot.github.io'
  return APP_ORIGIN
}
const APP_ORIGIN = 'https://maasrot.github.io'

async function sharedAccount(env: Env, viewerId: string, accountId: string): Promise<string | null> {
  const row = await env.DB.prepare(
    `SELECT owner_user_id FROM shares
      WHERE owner_user_id = ? AND accepted_by = ? AND status = 'accepted' AND revoked_at IS NULL`,
  )
    .bind(accountId, viewerId)
    .first<{ owner_user_id: string }>()
  return row ? row.owner_user_id : null
}

/** Every account the viewer may open: their own, then the ones shared with them. */
async function accountsFor(env: Env, viewerId: string, activeId: string) {
  const me = await env.DB.prepare('SELECT id, email, name FROM users WHERE id = ?').bind(viewerId).first<{
    id: string
    email: string
    name: string
  }>()
  const shared = await env.DB.prepare(
    `SELECT s.id AS share_id, u.id, u.email, u.name
       FROM shares s JOIN users u ON u.id = s.owner_user_id
      WHERE s.accepted_by = ? AND s.status = 'accepted' AND s.revoked_at IS NULL
      ORDER BY s.accepted_at`,
  )
    .bind(viewerId)
    .all<{ share_id: string; id: string; email: string; name: string }>()
  return {
    active: activeId,
    own: me ? { id: me.id, email: me.email, name: me.name } : null,
    shared: shared.results.map((r) => ({ id: r.id, email: r.email, name: r.name, shareId: r.share_id })),
  }
}

/** Keeps a record's tags to the account that owns them. */
async function ownedTagIds(env: Env, userId: string, tagIds: string[]): Promise<string[]> {
  const wanted = tagIds.filter(Boolean)
  if (!wanted.length) return []
  const placeholders = wanted.map(() => '?').join(',')
  const rows = await env.DB.prepare(`SELECT id FROM tags WHERE user_id = ? AND id IN (${placeholders})`)
    .bind(userId, ...wanted)
    .all<{ id: string }>()
  const keep = new Set(rows.results.map((r) => r.id))
  return wanted.filter((id) => keep.has(id))
}

async function currencyList(env: Env, userId: string, primary: string) {
  const rows = await env.DB.prepare('SELECT code FROM currencies WHERE user_id = ? ORDER BY code').bind(userId).all<{ code: string }>()
  const codes = rows.results.map((r) => r.code)
  if (!codes.includes(primary)) codes.unshift(primary)
  return { primary, codes: codes.filter((c) => c === primary || c !== primary) }
}

async function loadTotals(env: Env, userId: string) {
  let row = await env.DB.prepare(
    'SELECT user_id, income, income_maaser, planned_maaser, given, allocated, entry_count FROM totals WHERE user_id = ?',
  )
    .bind(userId)
    .first<TotalsRow>()
  if (!row) {
    await recomputeTotals(env, userId)
    row = await env.DB.prepare(
      'SELECT user_id, income, income_maaser, planned_maaser, given, allocated, entry_count FROM totals WHERE user_id = ?',
    )
      .bind(userId)
      .first<TotalsRow>()
  }
  const income = row?.income ?? 0
  const incomeMaaser = row?.income_maaser ?? 0
  const given = row?.given ?? 0
  const allocated = row?.allocated ?? 0
  const due = incomeMaaser - given
  return {
    due,
    allocated,
    unallocated: due - allocated,
    given,
    income,
    incomeMaaser,
    plannedMaaser: row?.planned_maaser ?? 0,
    count: row?.entry_count ?? 0,
  }
}

/** Full recount from the records themselves; repairs the stored totals after any drift. */
export async function recomputeTotals(env: Env, userId: string): Promise<void> {
  const now = new Date().toISOString()
  const agg = await env.DB.prepare(
    `SELECT
       IFNULL(SUM(CASE WHEN kind = 'income' AND status = 'confirmed' THEN amount_primary ELSE 0 END), 0) AS income,
       IFNULL(SUM(CASE WHEN kind = 'income' AND status = 'confirmed' THEN IFNULL(maaser, 0) ELSE 0 END), 0) AS income_maaser,
       IFNULL(SUM(CASE WHEN kind = 'income' AND status = 'planned' THEN IFNULL(maaser, 0) ELSE 0 END), 0) AS planned_maaser,
       IFNULL(SUM(CASE WHEN kind = 'donation' AND status = 'confirmed' THEN amount_primary ELSE 0 END), 0) AS given,
       IFNULL(SUM(CASE WHEN kind = 'donation' AND status = 'planned' THEN amount_primary ELSE 0 END), 0) AS allocated,
       count(*) AS entry_count
     FROM entries WHERE user_id = ? AND deleted_at IS NULL`,
  )
    .bind(userId)
    .first<{
      income: number
      income_maaser: number
      planned_maaser: number
      given: number
      allocated: number
      entry_count: number
    }>()
  await env.DB.prepare(
    `INSERT INTO totals (user_id, income, income_maaser, planned_maaser, given, allocated, entry_count, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       income = excluded.income,
       income_maaser = excluded.income_maaser,
       planned_maaser = excluded.planned_maaser,
       given = excluded.given,
       allocated = excluded.allocated,
       entry_count = excluded.entry_count,
       updated_at = excluded.updated_at`,
  )
    .bind(
      userId,
      agg?.income ?? 0,
      agg?.income_maaser ?? 0,
      agg?.planned_maaser ?? 0,
      agg?.given ?? 0,
      agg?.allocated ?? 0,
      agg?.entry_count ?? 0,
      now,
    )
    .run()

  const months = await env.DB.prepare(
    `SELECT substr(date, 1, 7) AS month,
            IFNULL(SUM(CASE WHEN kind = 'income' AND status = 'confirmed' THEN amount_primary ELSE 0 END), 0) AS income,
            IFNULL(SUM(CASE WHEN kind = 'donation' THEN amount_primary ELSE 0 END), 0) AS donation,
            count(*) AS entry_count
       FROM entries WHERE user_id = ? AND deleted_at IS NULL GROUP BY month`,
  )
    .bind(userId)
    .all<MonthRow>()
  await env.DB.prepare('DELETE FROM month_totals WHERE user_id = ?').bind(userId).run()
  const statements = months.results.map((m) =>
    env.DB.prepare('INSERT INTO month_totals (user_id, month, income, donation, entry_count) VALUES (?, ?, ?, ?, ?)').bind(
      userId,
      m.month,
      m.income,
      m.donation,
      m.entry_count,
    ),
  )
  for (let i = 0; i < statements.length; i += 40) await env.DB.batch(statements.slice(i, i + 40))
}

export async function recomputeAllTotals(env: Env): Promise<void> {
  const users = await env.DB.prepare('SELECT id FROM users').all<{ id: string }>()
  for (const user of users.results) await recomputeTotals(env, user.id)
}

async function loadState(env: Env, userId: string, viewerId: string, opts: PageOptions = {}) {
  const [user, settings, tags, series, totals] = await Promise.all([
    env.DB.prepare('SELECT id, email, name, picture FROM users WHERE id = ?').bind(userId).first<{
      id: string
      email: string
      name: string
      picture: string
    }>(),
    env.DB.prepare('SELECT rate_bp, currency, currency_chosen FROM settings WHERE user_id = ?').bind(userId).first<{
      rate_bp: number
      currency: string
      currency_chosen: number
    }>(),
    env.DB.prepare('SELECT id, name, color FROM tags WHERE user_id = ? ORDER BY name').bind(userId).all<{
      id: string
      name: string
      color: string
    }>(),
    env.DB.prepare(
      `SELECT id, kind, amount, title, note, freq, interval_n, weekday, day_of_month, start_date, end_date,
              active, status, currency, rate_mode, rate_bp, last_generated FROM series WHERE user_id = ? ORDER BY created_at DESC`,
    )
      .bind(userId)
      .all<SeriesRow>(),
    loadTotals(env, userId),
  ])

  const page = await loadEntries(env, userId, opts)
  const entryTags = await tagsFor(env, page.rows.map((e) => e.id))
  const seriesLinks = await seriesTagsFor(env, series.results.map((s) => s.id))
  const filters = opts.filters ?? {}
  const narrowed = Boolean(
    filters.kind || filters.status || filters.from || filters.to || filters.min != null || filters.max != null ||
      (filters.tags && filters.tags.length) || (filters.q || '').trim(),
  )
  const months = narrowed
    ? await monthSummary(env, userId, filters)
    : (
        await env.DB.prepare(
          'SELECT month, income, donation, entry_count FROM month_totals WHERE user_id = ? ORDER BY month DESC',
        )
          .bind(userId)
          .all<MonthRow>()
      ).results.map((m) => ({
        month: m.month,
        income: m.income,
        donation: m.donation,
        net: m.income - m.donation,
        count: m.entry_count,
      }))

  const today = iso(new Date())
  return {
    settings: {
      rateBp: settings?.rate_bp ?? 1000,
      currency: settings?.currency ?? 'ILS',
      currencyChosen: Boolean(settings?.currency_chosen) || totals.count > 0,
      profile: {
        email: user?.email ?? '',
        name: user?.name ?? '',
        picture: user?.picture ?? '',
      },
    },
    tags: tags.results,
    accounts: await accountsFor(env, viewerId, userId),
    currencies: await currencyList(env, userId, settings?.currency ?? 'ILS'),
    totals,
    months,
    page: { nextCursor: page.nextCursor, total: page.total },
    entries: page.rows.map((e) => mapEntry(e, entryTags.get(e.id) ?? [])),
    series: series.results.map((s) => {
      const next = nextOccurrence(s, today)
      return {
        id: s.id,
        kind: s.kind,
        amount: s.amount,
        title: s.title,
        note: s.note,
        freq: s.freq,
        interval: s.interval_n,
        weekday: s.weekday,
        dayOfMonth: s.day_of_month,
        startDate: s.start_date,
        endDate: s.end_date,
        active: Boolean(s.active),
        status: s.status === 'confirmed' ? 'confirmed' : 'planned',
        currency: s.currency || settings?.currency || 'ILS',
        rateMode: s.rate_mode,
        rateBp: s.rate_bp,
        nextDate: next,
        tagIds: seriesLinks.get(s.id) ?? [],
      }
    }),
  }
}

async function seriesTagsFor(env: Env, seriesIds: string[]): Promise<Map<string, string[]>> {
  const links = new Map<string, string[]>()
  if (!seriesIds.length) return links
  const placeholders = seriesIds.map(() => '?').join(',')
  const rows = await env.DB.prepare(`SELECT series_id, tag_id FROM series_tags WHERE series_id IN (${placeholders})`)
    .bind(...seriesIds)
    .all<{ series_id: string; tag_id: string }>()
  for (const row of rows.results) {
    const list = links.get(row.series_id)
    if (list) list.push(row.tag_id)
    else links.set(row.series_id, [row.tag_id])
  }
  return links
}

/** Reads the list filters from the query string; shared by /state and /entries. */
function parseFilters(url: URL): LedgerFilters {
  const params = url.searchParams
  const kind = params.get('kind')
  const status = params.get('status')
  const min = params.get('min')
  const max = params.get('max')
  return {
    kind: kind === 'income' || kind === 'donation' ? kind : null,
    status: status === 'confirmed' || status === 'planned' ? status : null,
    tags: params.getAll('tag').filter(Boolean),
    q: params.get('q') ?? '',
    from: params.get('from') || null,
    to: params.get('to') || null,
    min: min != null && min !== '' && Number.isFinite(Number(min)) ? Math.round(Number(min)) : null,
    max: max != null && max !== '' && Number.isFinite(Number(max)) ? Math.round(Number(max)) : null,
  }
}

function nextOccurrence(s: SeriesRow, today: string): string | null {
  if (!s.active) return null
  const upcoming = occurrences(s, today, addDays(today, 400), 1)
  return upcoming[0] ?? null
}

async function materialise(env: Env, userId: string): Promise<void> {
  const today = iso(new Date())
  const series = await env.DB.prepare(
    `SELECT id, kind, amount, title, note, freq, interval_n, weekday, day_of_month, start_date, end_date,
            active, status, currency, rate_mode, rate_bp, last_generated FROM series WHERE user_id = ? AND active = 1`,
  )
    .bind(userId)
    .all<SeriesRow>()

  if (!series.results.length) return

  const settings = await env.DB.prepare('SELECT rate_bp, currency FROM settings WHERE user_id = ?')
    .bind(userId)
    .first<{ rate_bp: number; currency: string }>()
  const currentRate = settings?.rate_bp ?? 1000
  const primary = settings?.currency ?? 'ILS'

  for (const s of series.results) {
    const from = s.last_generated ? addDays(s.last_generated, 1) : s.start_date
    if (from > today) continue
    const dates = occurrences(s, from, today, 120)
    if (!dates.length) {
      if (!s.last_generated) {
        await env.DB.prepare('UPDATE series SET last_generated = ? WHERE id = ?').bind(today, s.id).run()
      }
      continue
    }
    const code = (s.currency || primary).toUpperCase()
    const rate = s.rate_mode === 'fixed' && s.rate_bp != null ? s.rate_bp : currentRate
    const now = new Date().toISOString()
    const statements: D1Stmt[] = []
    let lastDone = s.last_generated ?? null
    let waitingFor: string | null = null

    for (const date of dates) {
      let fx = 1
      if (code !== primary) {
        const found = await lookupRate(code, primary, date)
        if (!found.rate) {
          // no rate for this day from any source: leave the occurrence for a later run,
          // which will come back to this date and fetch that day's rate then
          waitingFor = date
          break
        }
        fx = found.rate
      }
      const amountPrimary = code === primary ? s.amount : convertToPrimary(s.amount, code, primary, fx)
      const maaser = s.kind === 'income' ? Math.round((amountPrimary * rate) / 10000) : null
      statements.push(
        env.DB.prepare(
          `INSERT INTO entries (id, user_id, kind, amount, date, status, title, note, rate_bp, maaser, currency, rate,
                                amount_primary, series_id, occurrence_key, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT DO NOTHING`,
        ).bind(
          crypto.randomUUID(),
          userId,
          s.kind,
          s.amount,
          date,
          s.status === 'confirmed' ? 'confirmed' : 'planned',
          s.title,
          s.note,
          s.kind === 'income' ? rate : null,
          maaser,
          code,
          fx,
          amountPrimary,
          s.id,
          date,
          now,
          now,
        ),
      )
      lastDone = date
    }

    if (statements.length) await env.DB.batch(statements)
    if (lastDone && lastDone !== s.last_generated) {
      await env.DB.prepare('UPDATE series SET last_generated = ? WHERE id = ?').bind(lastDone, s.id).run()
    }
    if (waitingFor) {
      console.warn(`series ${s.id}: waiting for a ${code}->${primary} rate on ${waitingFor}`)
    }
  }
}

/* ------------------------------------------------------------------ */
/* handlers                                                            */
/* ------------------------------------------------------------------ */

export function corsHeaders(env: Env, origin: string | null): Record<string, string> {
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean)
  const ok = origin && (allowed.includes(origin) || allowed.includes('*'))
  return {
    'access-control-allow-origin': ok ? origin! : allowed[0] ?? '*',
    'access-control-allow-headers': 'content-type, authorization, x-account-id',
    'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'access-control-max-age': '86400',
    vary: 'origin',
  }
}

async function handle(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const method = request.method

  if (path === '/health') return json({ ok: true })

  if (path === '/auth/google' && method === 'POST') {
    const body = (await request.json()) as { credential?: string }
    if (!body.credential) return fail('Missing credential.')
    let claims: Claims
    try {
      claims = await verifyGoogleToken(body.credential, env.GOOGLE_CLIENT_ID)
    } catch (e) {
      return fail(e instanceof Error ? e.message : 'Sign-in failed.', 401)
    }
    const allowed = (env.ALLOWED_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
    if (allowed.length && !allowed.includes(claims.email.toLowerCase())) return fail('This account is not allowed.', 403)
    const userId = await ensureUser(env, claims)
    const token = await signSession(
      { sub: userId, email: claims.email, exp: Math.floor(Date.now() / 1000) + 180 * 24 * 3600 },
      env.JWT_SECRET,
    )
    await materialise(env, userId)
    return json({ token, state: await loadState(env, userId, userId) })
  }

  if (path === '/auth/dev' && method === 'POST') {
    if (env.DEV_AUTH !== '1') return fail('Not available.', 404)
    const body = (await request.json().catch(() => ({}))) as { email?: string }
    const allowedDev = (env.ALLOWED_EMAILS || 'dev@localhost').split(',').map((s) => s.trim()).filter(Boolean)
    const wanted = (body.email || '').trim()
    const email = wanted && (allowedDev.length === 0 || allowedDev.includes(wanted)) ? wanted : allowedDev[0]
    const userId = await ensureUser(env, { sub: 'dev', email, name: 'Dev', picture: '' })
    const token = await signSession(
      { sub: userId, email, exp: Math.floor(Date.now() / 1000) + 30 * 24 * 3600 },
      env.JWT_SECRET,
    )
    await materialise(env, userId)
    return json({ token, state: await loadState(env, userId, userId) })
  }

  // everything below needs a session
  const header = request.headers.get('authorization') || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  const claims = token ? await verifySession(token, env.JWT_SECRET) : null
  if (!claims) return fail('Not signed in.', 401)
  const viewerId = claims.sub
  const requested = (request.headers.get('x-account-id') || '').trim()
  const userId = requested && requested !== viewerId ? await sharedAccount(env, viewerId, requested) : viewerId
  if (!userId) return fail('You do not have access to that account.', 403)

  if (path === '/state' && method === 'GET') {
    await materialise(env, userId)
    const limit = url.searchParams.get('limit')
    const opts: PageOptions = {
      limit: limit != null && limit !== '' && Number.isFinite(Number(limit)) ? Number(limit) : null,
      cursor: url.searchParams.get('cursor'),
      filters: parseFilters(url),
    }
    return json(await loadState(env, userId, viewerId, opts))
  }

  if (path === '/entries' && method === 'GET') {
    const limitParam = url.searchParams.get('limit')
    const limit = limitParam != null && limitParam !== '' && Number.isFinite(Number(limitParam)) ? Number(limitParam) : 50
    const filters = parseFilters(url)
    const page = await loadEntries(env, userId, { limit, cursor: url.searchParams.get('cursor'), filters })
    const tags = await tagsFor(env, page.rows.map((e) => e.id))
    return json({
      entries: page.rows.map((e) => mapEntry(e, tags.get(e.id) ?? [])),
      nextCursor: page.nextCursor,
      total: page.total,
      months: url.searchParams.get('cursor') ? undefined : await monthSummary(env, userId, filters),
    })
  }

  if (path === '/totals' && method === 'GET') {
    return json(await loadTotals(env, userId))
  }

  if (path === '/recompute' && method === 'POST') {
    await recomputeTotals(env, userId)
    return json(await loadTotals(env, userId))
  }

  if (path === '/settings' && method === 'PATCH') {
    const body = (await request.json()) as { rateBp?: number; currency?: string }
    const now = new Date().toISOString()
    if (body.rateBp != null) {
      const rate = Math.round(body.rateBp)
      if (!Number.isFinite(rate) || rate < 0 || rate > 10000) return fail('Rate must be between 0 and 100%.')
      await env.DB.prepare('UPDATE settings SET rate_bp = ?, updated_at = ? WHERE user_id = ?').bind(rate, now, userId).run()
    }
    if (body.currency) {
      const code = body.currency.toUpperCase()
      if (!isCurrencyCode(code)) return fail('Unknown currency.')
      const row = await env.DB.prepare('SELECT currency, currency_chosen FROM settings WHERE user_id = ?')
        .bind(userId)
        .first<{ currency: string; currency_chosen: number }>()
      const used = await env.DB.prepare('SELECT count(*) AS n FROM entries WHERE user_id = ? AND deleted_at IS NULL')
        .bind(userId)
        .first<{ n: number }>()
      if ((row?.currency_chosen ?? 0) === 1 || (used?.n ?? 0) > 0) {
        // the primary is fixed: changing it would need every record re-based at its own historical rate
        return fail('Your primary currency cannot be changed.', 403)
      }
      await env.DB.batch([
        env.DB.prepare('UPDATE settings SET currency = ?, currency_chosen = 1, updated_at = ? WHERE user_id = ?').bind(code, now, userId),
        env.DB.prepare('DELETE FROM currencies WHERE user_id = ?').bind(userId),
        env.DB.prepare('INSERT OR IGNORE INTO currencies (user_id, code, created_at) VALUES (?, ?, ?)').bind(userId, code, now),
      ])
      return json({ ok: true, currency: code })
    }
    return json({ ok: true })
  }

  if (path === '/shares' && method === 'GET') {
    const owned = await env.DB.prepare(
      `SELECT id, target_email, status, created_at, accepted_at, accepted_by, revoked_at, left_at
         FROM shares WHERE owner_user_id = ? ORDER BY created_at DESC`,
    )
      .bind(viewerId)
      .all<{
        id: string
        target_email: string
        status: string
        created_at: string
        accepted_at: string | null
        accepted_by: string | null
        revoked_at: string | null
        left_at: string | null
      }>()
    const mine = await env.DB.prepare(
      `SELECT s.id, u.email AS owner_email, u.name AS owner_name, s.status, s.accepted_at
         FROM shares s JOIN users u ON u.id = s.owner_user_id
        WHERE s.accepted_by = ? AND s.status = 'accepted' AND s.revoked_at IS NULL`,
    )
      .bind(viewerId)
      .all<{ id: string; owner_email: string; owner_name: string; status: string; accepted_at: string | null }>()
    return json({
      owned: owned.results.map((r) => ({
        id: r.id,
        email: r.target_email,
        status: r.left_at ? 'left' : r.revoked_at ? 'revoked' : r.status,
        createdAt: r.created_at,
        acceptedAt: r.accepted_at,
        link: `${publicBase(url)}/app/#invite=${r.id}`,
      })),
      sharedWithMe: mine.results,
    })
  }

  if (path === '/shares' && method === 'POST') {
    const body = (await request.json()) as { email?: string }
    const email = (body.email || '').trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('Enter the email address of the person you are sharing with.')
    const me = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(viewerId).first<{ email: string }>()
    if (me && me.email.toLowerCase() === email) return fail('That is your own account.')
    const existing = await env.DB.prepare(
      `SELECT id, status, revoked_at, left_at FROM shares WHERE owner_user_id = ? AND target_email = ?`,
    )
      .bind(viewerId, email)
      .first<{ id: string; status: string; revoked_at: string | null; left_at: string | null }>()
    if (existing && !existing.revoked_at && !existing.left_at) {
      return json({ id: existing.id, status: existing.status, link: `${publicBase(url)}/app/#invite=${existing.id}` })
    }
    const id = crypto.randomUUID()
    await env.DB.prepare(
      `INSERT INTO shares (id, owner_user_id, target_email, token, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)`,
    )
      .bind(id, viewerId, email, crypto.randomUUID(), new Date().toISOString())
      .run()
    return json({ id, status: 'pending', link: `${publicBase(url)}/app/#invite=${id}` })
  }

  if (path === '/shares/accept' && method === 'POST') {
    const body = (await request.json()) as { id?: string }
    const id = (body.id || '').trim()
    const share = await env.DB.prepare('SELECT * FROM shares WHERE id = ?').bind(id).first<{
      id: string
      owner_user_id: string
      target_email: string
      status: string
      revoked_at: string | null
      accepted_by: string | null
    }>()
    if (!share) return fail('That invitation does not exist.', 404)
    if (share.revoked_at) return fail('That invitation was withdrawn.', 410)
    if (share.status !== 'pending' && share.accepted_by !== viewerId) return fail('That invitation is no longer open.', 409)
    const me = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(viewerId).first<{ email: string }>()
    if (!me || me.email.toLowerCase() !== share.target_email.toLowerCase()) {
      return fail(`This invitation is for ${share.target_email}.`, 403)
    }
    await env.DB.prepare(`UPDATE shares SET status = 'accepted', accepted_at = ?, accepted_by = ? WHERE id = ?`)
      .bind(new Date().toISOString(), viewerId, id)
      .run()
    return json({ ok: true, account: share.owner_user_id })
  }

  if (path === '/shares/invite' && method === 'GET') {
    const id = (url.searchParams.get('id') || '').trim()
    const share = await env.DB.prepare(
      `SELECT s.id, s.target_email, s.status, s.revoked_at, s.accepted_by, u.email AS owner_email, u.name AS owner_name
         FROM shares s JOIN users u ON u.id = s.owner_user_id WHERE s.id = ?`,
    )
      .bind(id)
      .first<{
        id: string
        target_email: string
        status: string
        revoked_at: string | null
        accepted_by: string | null
        owner_email: string
        owner_name: string
      }>()
    if (!share) return fail('That invitation does not exist.', 404)
    const me = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(viewerId).first<{ email: string }>()
    return json({
      id: share.id,
      ownerEmail: share.owner_email,
      ownerName: share.owner_name,
      targetEmail: share.target_email,
      status: share.revoked_at ? 'revoked' : share.status,
      forMe: Boolean(me && me.email.toLowerCase() === share.target_email.toLowerCase()),
      alreadyMine: share.accepted_by === viewerId && !share.revoked_at,
    })
  }

  const shareMatch = path.match(/^\/shares\/([\w-]+)$/)
  if (shareMatch && method === 'DELETE') {
    const share = await env.DB.prepare('SELECT id, owner_user_id, accepted_by FROM shares WHERE id = ?')
      .bind(shareMatch[1])
      .first<{ id: string; owner_user_id: string; accepted_by: string | null }>()
    if (!share) return fail('Not found.', 404)
    const now = new Date().toISOString()
    if (share.owner_user_id === viewerId) {
      await env.DB.prepare(`UPDATE shares SET status = 'revoked', revoked_at = ? WHERE id = ?`).bind(now, share.id).run()
      return json({ ok: true })
    }
    if (share.accepted_by === viewerId) {
      await env.DB.prepare(`UPDATE shares SET status = 'left', left_at = ? WHERE id = ?`).bind(now, share.id).run()
      return json({ ok: true })
    }
    return fail('Not found.', 404)
  }

  if (path === '/currencies' && method === 'GET') {
    const row = await env.DB.prepare('SELECT currency FROM settings WHERE user_id = ?')
      .bind(userId)
      .first<{ currency: string }>()
    return json(await currencyList(env, userId, row?.currency ?? 'ILS'))
  }

  if (path === '/currencies' && method === 'POST') {
    const body = (await request.json()) as { code?: string }
    const code = (body.code || '').toUpperCase()
    if (!isCurrencyCode(code)) return fail('Unknown currency.')
    await env.DB.prepare('INSERT OR IGNORE INTO currencies (user_id, code, created_at) VALUES (?, ?, ?)')
      .bind(userId, code, new Date().toISOString())
      .run()
    const row = await env.DB.prepare('SELECT currency FROM settings WHERE user_id = ?')
      .bind(userId)
      .first<{ currency: string }>()
    return json(await currencyList(env, userId, row?.currency ?? 'ILS'))
  }

  const currencyMatch = path.match(/^\/currencies\/([A-Za-z]{3})$/)
  if (currencyMatch && method === 'DELETE') {
    const code = currencyMatch[1].toUpperCase()
    const row = await env.DB.prepare('SELECT currency FROM settings WHERE user_id = ?')
      .bind(userId)
      .first<{ currency: string }>()
    const primary = row?.currency ?? 'ILS'
    if (code === primary) return fail('Your primary currency cannot be removed.', 403)
    const used = await env.DB.prepare('SELECT count(*) AS n FROM entries WHERE user_id = ? AND currency = ? AND deleted_at IS NULL')
      .bind(userId, code)
      .first<{ n: number }>()
    if ((used?.n ?? 0) > 0) return fail(`You have ${used?.n} record(s) in ${code}.`, 409)
    await env.DB.prepare('DELETE FROM currencies WHERE user_id = ? AND code = ?').bind(userId, code).run()
    return json(await currencyList(env, userId, primary))
  }

  if (path === '/rates' && method === 'GET') {
    const from = (url.searchParams.get('from') || '').toUpperCase()
    const to = (url.searchParams.get('to') || '').toUpperCase()
    const date = url.searchParams.get('date')
    if (!isCurrencyCode(from) || !isCurrencyCode(to)) return fail('Unknown currency.')
    return json(await lookupRate(from, to, date))
  }

  if (path === '/tags' && method === 'POST') {
    const body = (await request.json()) as { name?: string }
    const name = (body.name || '').trim()
    if (!name) return fail('Tag name is required.')
    const existing = await env.DB.prepare('SELECT id, name, color FROM tags WHERE user_id = ? AND lower(name) = lower(?)')
      .bind(userId, name)
      .first<{ id: string; name: string; color: string }>()
    if (existing) return json(existing)
    const tag = { id: crypto.randomUUID(), name, color: '' }
    await env.DB.prepare('INSERT INTO tags (id, user_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(tag.id, userId, name, '', new Date().toISOString())
      .run()
    return json(tag)
  }

  if (path === '/entries' && method === 'POST') {
    const body = (await request.json()) as {
      kind: EntryKind
      amount: number
      date: string
      status: EntryStatus
      title?: string
      note?: string
      tagIds?: string[]
      currency?: string
      rate?: number
    }
    const error = validateEntry(body)
    if (error) return fail(error)
    const settings = await env.DB.prepare('SELECT rate_bp, currency FROM settings WHERE user_id = ?')
      .bind(userId)
      .first<{ rate_bp: number; currency: string }>()
    const rate = settings?.rate_bp ?? 1000
    const primary = settings?.currency ?? 'ILS'
    const code = (body.currency || primary).toUpperCase()
    if (!isCurrencyCode(code)) return fail('Unknown currency.')
    const allowed = await env.DB.prepare('SELECT code FROM currencies WHERE user_id = ? AND code = ?').bind(userId, code).first()
    if (!allowed) return fail('That currency is not in your list.')
    const fx = code === primary ? 1 : Number(body.rate)
    if (code !== primary && !(fx > 0)) return fail(`Enter the rate from ${code} to ${primary}.`)
    const amountPrimary = convertToPrimary(Math.round(body.amount), code, primary, fx)
    const tagIds = await ownedTagIds(env, userId, body.tagIds ?? [])
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const maaser = body.kind === 'income' ? Math.round((amountPrimary * rate) / 10000) : null
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO entries (id, user_id, kind, amount, date, status, title, note, rate_bp, maaser, currency, rate, amount_primary, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        id,
        userId,
        body.kind,
        Math.round(body.amount),
        body.date,
        body.status,
        body.title ?? '',
        body.note ?? '',
        body.kind === 'income' ? rate : null,
        maaser,
        code,
        fx,
        amountPrimary,
        now,
        now,
      ),
      ...tagIds.map((tagId) =>
        env.DB.prepare('INSERT OR IGNORE INTO entry_tags (entry_id, tag_id) VALUES (?, ?)').bind(id, tagId),
      ),
    ])
    const created = await env.DB.prepare('SELECT * FROM entries WHERE id = ?').bind(id).first<EntryRow>()
    return json(mapEntry(created!, tagIds))
  }

  const entryMatch = path.match(/^\/entries\/([\w-]+)$/)
  if (entryMatch && method === 'PATCH') {
    const id = entryMatch[1]
    const existing = await env.DB.prepare('SELECT * FROM entries WHERE id = ? AND user_id = ?')
      .bind(id, userId)
      .first<EntryRow>()
    if (!existing) return fail('Not found.', 404)
    const body = (await request.json()) as Partial<{
      kind: EntryKind
      amount: number
      date: string
      status: EntryStatus
      title: string
      note: string
      tagIds: string[]
      currency: string
      rate: number
    }>
    const kind = body.kind ?? existing.kind
    const amount = body.amount != null ? Math.round(body.amount) : existing.amount
    if (amount <= 0) return fail('Amount must be more than zero.')
    const settingsRow = await env.DB.prepare('SELECT currency FROM settings WHERE user_id = ?')
      .bind(userId)
      .first<{ currency: string }>()
    const primary = settingsRow?.currency ?? 'ILS'
    const code = (body.currency || existing.currency || primary).toUpperCase()
    if (!isCurrencyCode(code)) return fail('Unknown currency.')
    const allowed = await env.DB.prepare('SELECT code FROM currencies WHERE user_id = ? AND code = ?').bind(userId, code).first()
    if (!allowed) return fail('That currency is not in your list.')
    const fx = code === primary ? 1 : Number(body.rate ?? existing.rate)
    if (code !== primary && !(fx > 0)) return fail(`Enter the rate from ${code} to ${primary}.`)
    const amountPrimary = convertToPrimary(amount, code, primary, fx)
    const rateBp = kind === 'income' ? existing.rate_bp ?? 1000 : null
    const maaser = kind === 'income' ? Math.round((amountPrimary * (rateBp ?? 1000)) / 10000) : null
    const now = new Date().toISOString()
    const statements = [
      env.DB.prepare(
        `UPDATE entries SET kind = ?, amount = ?, date = ?, status = ?, title = ?, note = ?, rate_bp = ?, maaser = ?,
                            currency = ?, rate = ?, amount_primary = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      ).bind(
        kind,
        amount,
        body.date ?? existing.date,
        body.status ?? existing.status,
        body.title ?? existing.title,
        body.note ?? existing.note,
        rateBp,
        maaser,
        code,
        fx,
        amountPrimary,
        now,
        id,
        userId,
      ),
    ]
    if (body.tagIds) {
      const owned = await ownedTagIds(env, userId, body.tagIds)
      statements.push(env.DB.prepare('DELETE FROM entry_tags WHERE entry_id = ?').bind(id))
      for (const tagId of owned) {
        statements.push(env.DB.prepare('INSERT OR IGNORE INTO entry_tags (entry_id, tag_id) VALUES (?, ?)').bind(id, tagId))
      }
    }
    await env.DB.batch(statements)
    const updated = await env.DB.prepare('SELECT * FROM entries WHERE id = ?').bind(id).first<EntryRow>()
    const tagRows = await env.DB.prepare('SELECT tag_id FROM entry_tags WHERE entry_id = ?').bind(id).all<{ tag_id: string }>()
    return json(mapEntry(updated!, tagRows.results.map((t) => t.tag_id)))
  }

  if (entryMatch && method === 'DELETE') {
    await env.DB.prepare('UPDATE entries SET deleted_at = ? WHERE id = ? AND user_id = ?')
      .bind(new Date().toISOString(), entryMatch[1], userId)
      .run()
    return json({ ok: true })
  }

  const restoreMatch = path.match(/^\/entries\/([\w-]+)\/restore$/)
  if (restoreMatch && method === 'POST') {
    await env.DB.prepare('UPDATE entries SET deleted_at = NULL WHERE id = ? AND user_id = ?')
      .bind(restoreMatch[1], userId)
      .run()
    return json({ ok: true })
  }

  if (path === '/series' && method === 'POST') {
    const body = (await request.json()) as {
      kind: EntryKind
      amount: number
      title?: string
      note?: string
      freq: Freq
      interval: number
      weekday: number | null
      dayOfMonth: number | null
      startDate: string
      endDate: string | null
      active?: boolean
      status?: EntryStatus
      tagIds?: string[]
      currency?: string
    }
    if (!body.amount || body.amount <= 0) return fail('Amount must be more than zero.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.startDate)) return fail('Start date is required.')
    const settingsRow = await env.DB.prepare('SELECT currency FROM settings WHERE user_id = ?')
      .bind(userId)
      .first<{ currency: string }>()
    const primaryCode = settingsRow?.currency ?? 'ILS'
    const seriesCode = (body.currency || primaryCode).toUpperCase()
    if (!isCurrencyCode(seriesCode)) return fail('Unknown currency.')
    const listed = await env.DB.prepare('SELECT code FROM currencies WHERE user_id = ? AND code = ?').bind(userId, seriesCode).first()
    if (!listed) return fail('That currency is not in your list.')
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO series (id, user_id, kind, amount, title, note, freq, interval_n, weekday, day_of_month,
                             start_date, end_date, active, status, currency, rate_mode, rate_bp, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'current', NULL, ?, ?)`,
      ).bind(
        id,
        userId,
        body.kind,
        Math.round(body.amount),
        body.title ?? '',
        body.note ?? '',
        body.freq,
        Math.max(1, Math.round(body.interval || 1)),
        body.weekday,
        body.dayOfMonth,
        body.startDate,
        body.endDate,
        body.active === false ? 0 : 1,
        body.status === 'confirmed' ? 'confirmed' : 'planned',
        seriesCode,
        now,
        now,
      ),
      ...(body.tagIds ?? []).map((tagId) =>
        env.DB.prepare('INSERT OR IGNORE INTO series_tags (series_id, tag_id) VALUES (?, ?)').bind(id, tagId),
      ),
    ])
    await materialise(env, userId)
    return json({ id })
  }

  const seriesMatch = path.match(/^\/series\/([\w-]+)$/)
  if (seriesMatch && method === 'PATCH') {
    const id = seriesMatch[1]
    const existing = await env.DB.prepare('SELECT * FROM series WHERE id = ? AND user_id = ?')
      .bind(id, userId)
      .first<SeriesRow & { created_at: string }>()
    if (!existing) return fail('Not found.', 404)
    const body = (await request.json()) as Partial<{
      kind: EntryKind
      amount: number
      title: string
      note: string
      freq: Freq
      interval: number
      weekday: number | null
      dayOfMonth: number | null
      startDate: string
      endDate: string | null
      active: boolean
      status: EntryStatus
      tagIds: string[]
      currency: string
    }>
    const statements = [
      env.DB.prepare(
        `UPDATE series SET kind = ?, amount = ?, title = ?, note = ?, freq = ?, interval_n = ?, weekday = ?,
                           day_of_month = ?, start_date = ?, end_date = ?, active = ?, status = ?, currency = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      ).bind(
        body.kind ?? existing.kind,
        body.amount != null ? Math.round(body.amount) : existing.amount,
        body.title ?? existing.title,
        body.note ?? existing.note,
        body.freq ?? existing.freq,
        body.interval != null ? Math.max(1, Math.round(body.interval)) : existing.interval_n,
        body.weekday !== undefined ? body.weekday : existing.weekday,
        body.dayOfMonth !== undefined ? body.dayOfMonth : existing.day_of_month,
        body.startDate ?? existing.start_date,
        body.endDate !== undefined ? body.endDate : existing.end_date,
        body.active === undefined ? existing.active : body.active ? 1 : 0,
        body.status === undefined ? existing.status ?? 'planned' : body.status === 'confirmed' ? 'confirmed' : 'planned',
        body.currency ? body.currency.toUpperCase() : existing.currency ?? '',
        new Date().toISOString(),
        id,
        userId,
      ),
    ]
    if (body.tagIds) {
      statements.push(env.DB.prepare('DELETE FROM series_tags WHERE series_id = ?').bind(id))
      for (const tagId of body.tagIds) {
        statements.push(env.DB.prepare('INSERT OR IGNORE INTO series_tags (series_id, tag_id) VALUES (?, ?)').bind(id, tagId))
      }
    }
    await env.DB.batch(statements)
    await materialise(env, userId)
    return json({ ok: true })
  }

  if (seriesMatch && method === 'DELETE') {
    await env.DB.prepare('DELETE FROM series WHERE id = ? AND user_id = ?').bind(seriesMatch[1], userId).run()
    await env.DB.prepare('DELETE FROM series_tags WHERE series_id = ?').bind(seriesMatch[1]).run()
    return json({ ok: true })
  }

  if (path === '/import' && method === 'POST') {
    const body = (await request.json()) as {
      entries: {
        kind: EntryKind
        amount: number
        date: string
        status: EntryStatus
        title?: string
        note?: string
        rateBp?: number | null
        maaser?: number | null
        tag?: string
      }[]
      rateBp?: number
    }
    const existing = await env.DB.prepare('SELECT count(*) AS n FROM entries WHERE user_id = ?')
      .bind(userId)
      .first<{ n: number }>()
    if ((existing?.n ?? 0) > 0) return fail('This account already has records; import runs once.', 409)
    const primaryRow = await env.DB.prepare('SELECT currency FROM settings WHERE user_id = ?')
      .bind(userId)
      .first<{ currency: string }>()
    const primary = primaryRow?.currency ?? 'ILS'

    const now = new Date().toISOString()
    const tagIds = new Map<string, string>()
    const tagNames = new Set<string>()
    for (const e of body.entries) if (e.tag) tagNames.add(e.tag)

    for (const name of tagNames) {
      const id = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO tags (id, user_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(id, userId, name, '', now)
        .run()
      tagIds.set(name.toLowerCase(), id)
    }

    const statements: D1Stmt[] = []
    for (const e of body.entries) {
      const id = crypto.randomUUID()
      const rate = e.kind === 'income' ? e.rateBp ?? body.rateBp ?? 1000 : null
      const maaser = e.kind === 'income' ? e.maaser ?? Math.round((e.amount * (rate ?? 1000)) / 10000) : null
      statements.push(
        env.DB.prepare(
          `INSERT INTO entries (id, user_id, kind, amount, date, status, title, note, rate_bp, maaser, currency, rate,
                                amount_primary, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          id,
          userId,
          e.kind,
          Math.round(e.amount),
          e.date,
          e.status,
          e.title ?? '',
          e.note ?? '',
          rate,
          maaser,
          primary,
          1,
          Math.round(e.amount),
          now,
          now,
        ),
      )
      if (e.tag) {
        const tagId = tagIds.get(e.tag.toLowerCase())
        if (tagId) statements.push(env.DB.prepare('INSERT OR IGNORE INTO entry_tags (entry_id, tag_id) VALUES (?, ?)').bind(id, tagId))
      }
    }
    if (body.rateBp) {
      statements.push(env.DB.prepare('UPDATE settings SET rate_bp = ?, updated_at = ? WHERE user_id = ?').bind(body.rateBp, now, userId))
    }
    for (let i = 0; i < statements.length; i += 40) {
      await env.DB.batch(statements.slice(i, i + 40))
    }
    return json({ imported: body.entries.length })
  }

  return fail('Not found.', 404)
}

function validateEntry(body: { kind: EntryKind; amount: number; date: string; status: EntryStatus }): string | null {
  if (body.kind !== 'income' && body.kind !== 'donation') return 'Unknown record type.'
  if (body.status !== 'confirmed' && body.status !== 'planned') return 'Unknown state.'
  if (!body.amount || body.amount <= 0) return 'Amount must be more than zero.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date)) return 'Date is required.'
  return null
}

function mapEntry(row: EntryRow, tagIds: string[]) {
  return {
    id: row.id,
    kind: row.kind,
    amount: row.amount,
    date: row.date,
    status: row.status,
    title: row.title,
    note: row.note,
    rateBp: row.rate_bp,
    maaser: row.maaser,
    currency: row.currency || 'ILS',
    rate: row.rate ?? 1,
    amountPrimary: row.amount_primary ?? row.amount,
    seriesId: row.series_id,
    tagIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function materialiseAll(env: Env): Promise<void> {
  const users = await env.DB.prepare('SELECT id FROM users').all<{ id: string }>()
  for (const user of users.results) await materialise(env, user.id)
}

export { handle }
