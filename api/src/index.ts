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
  rate_mode: 'current' | 'fixed'
  rate_bp: number | null
  last_generated: string | null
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
  ])
  return id
}

async function loadState(env: Env, userId: string) {
  const [user, settings, tags, entries, series] = await Promise.all([
    env.DB.prepare('SELECT id, email, name, picture FROM users WHERE id = ?').bind(userId).first<{
      id: string
      email: string
      name: string
      picture: string
    }>(),
    env.DB.prepare('SELECT rate_bp, currency FROM settings WHERE user_id = ?').bind(userId).first<{
      rate_bp: number
      currency: string
    }>(),
    env.DB.prepare('SELECT id, name, color FROM tags WHERE user_id = ? ORDER BY name').bind(userId).all<{
      id: string
      name: string
      color: string
    }>(),
    env.DB.prepare(
      `SELECT id, kind, amount, date, status, title, note, rate_bp, maaser, series_id, created_at, updated_at
         FROM entries WHERE user_id = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC`,
    )
      .bind(userId)
      .all<EntryRow>(),
    env.DB.prepare(
      `SELECT id, kind, amount, title, note, freq, interval_n, weekday, day_of_month, start_date, end_date,
              active, status, rate_mode, rate_bp, last_generated FROM series WHERE user_id = ? ORDER BY created_at DESC`,
    )
      .bind(userId)
      .all<SeriesRow>(),
  ])

  const entryIds = entries.results.map((e) => e.id)
  const tagLinks = new Map<string, string[]>()
  if (entryIds.length) {
    const placeholders = entryIds.map(() => '?').join(',')
    const links = await env.DB.prepare(`SELECT entry_id, tag_id FROM entry_tags WHERE entry_id IN (${placeholders})`)
      .bind(...entryIds)
      .all<{ entry_id: string; tag_id: string }>()
    for (const row of links.results) {
      const list = tagLinks.get(row.entry_id)
      if (list) list.push(row.tag_id)
      else tagLinks.set(row.entry_id, [row.tag_id])
    }
  }

  const seriesIds = series.results.map((s) => s.id)
  const seriesLinks = new Map<string, string[]>()
  if (seriesIds.length) {
    const placeholders = seriesIds.map(() => '?').join(',')
    const links = await env.DB.prepare(`SELECT series_id, tag_id FROM series_tags WHERE series_id IN (${placeholders})`)
      .bind(...seriesIds)
      .all<{ series_id: string; tag_id: string }>()
    for (const row of links.results) {
      const list = seriesLinks.get(row.series_id)
      if (list) list.push(row.tag_id)
      else seriesLinks.set(row.series_id, [row.tag_id])
    }
  }

  const today = iso(new Date())
  return {
    settings: {
      rateBp: settings?.rate_bp ?? 1000,
      currency: settings?.currency ?? 'ILS',
      profile: {
        email: user?.email ?? '',
        name: user?.name ?? '',
        picture: user?.picture ?? '',
      },
    },
    tags: tags.results,
    entries: entries.results.map((e) => ({
      id: e.id,
      kind: e.kind,
      amount: e.amount,
      date: e.date,
      status: e.status,
      title: e.title,
      note: e.note,
      rateBp: e.rate_bp,
      maaser: e.maaser,
      seriesId: e.series_id,
      tagIds: tagLinks.get(e.id) ?? [],
      createdAt: e.created_at,
      updatedAt: e.updated_at,
    })),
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
        rateMode: s.rate_mode,
        rateBp: s.rate_bp,
        nextDate: next,
        tagIds: seriesLinks.get(s.id) ?? [],
      }
    }),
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
            active, status, rate_mode, rate_bp, last_generated FROM series WHERE user_id = ? AND active = 1`,
  )
    .bind(userId)
    .all<SeriesRow>()

  if (!series.results.length) return

  const settings = await env.DB.prepare('SELECT rate_bp FROM settings WHERE user_id = ?')
    .bind(userId)
    .first<{ rate_bp: number }>()
  const currentRate = settings?.rate_bp ?? 1000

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
    const now = new Date().toISOString()
    const rate = s.rate_mode === 'fixed' && s.rate_bp != null ? s.rate_bp : currentRate
    const statements = dates.map((date) => {
      const maaser = s.kind === 'income' ? Math.round((s.amount * rate) / 10000) : null
      return env.DB.prepare(
        `INSERT INTO entries (id, user_id, kind, amount, date, status, title, note, rate_bp, maaser, series_id,
                              occurrence_key, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
        s.id,
        date,
        now,
        now,
      )
    })
    await env.DB.batch(statements)
    await env.DB.prepare('UPDATE series SET last_generated = ? WHERE id = ?').bind(dates[dates.length - 1], s.id).run()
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
    'access-control-allow-headers': 'content-type, authorization',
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
    return json({ token, state: await loadState(env, userId) })
  }

  if (path === '/auth/dev' && method === 'POST') {
    if (env.DEV_AUTH !== '1') return fail('Not available.', 404)
    const email = (env.ALLOWED_EMAILS || 'dev@localhost').split(',')[0].trim()
    const userId = await ensureUser(env, { sub: 'dev', email, name: 'Dev', picture: '' })
    const token = await signSession(
      { sub: userId, email, exp: Math.floor(Date.now() / 1000) + 30 * 24 * 3600 },
      env.JWT_SECRET,
    )
    await materialise(env, userId)
    return json({ token, state: await loadState(env, userId) })
  }

  // everything below needs a session
  const header = request.headers.get('authorization') || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  const claims = token ? await verifySession(token, env.JWT_SECRET) : null
  if (!claims) return fail('Not signed in.', 401)
  const userId = claims.sub

  if (path === '/state' && method === 'GET') {
    await materialise(env, userId)
    return json(await loadState(env, userId))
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
      await env.DB.prepare('UPDATE settings SET currency = ?, updated_at = ? WHERE user_id = ?')
        .bind(body.currency, now, userId)
        .run()
    }
    return json({ ok: true })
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
    }
    const error = validateEntry(body)
    if (error) return fail(error)
    const settings = await env.DB.prepare('SELECT rate_bp FROM settings WHERE user_id = ?')
      .bind(userId)
      .first<{ rate_bp: number }>()
    const rate = settings?.rate_bp ?? 1000
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const maaser = body.kind === 'income' ? Math.round((body.amount * rate) / 10000) : null
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO entries (id, user_id, kind, amount, date, status, title, note, rate_bp, maaser, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        now,
        now,
      ),
      ...(body.tagIds ?? []).map((tagId) =>
        env.DB.prepare('INSERT OR IGNORE INTO entry_tags (entry_id, tag_id) VALUES (?, ?)').bind(id, tagId),
      ),
    ])
    const created = await env.DB.prepare('SELECT * FROM entries WHERE id = ?').bind(id).first<EntryRow>()
    return json(mapEntry(created!, body.tagIds ?? []))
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
    }>
    const kind = body.kind ?? existing.kind
    const amount = body.amount != null ? Math.round(body.amount) : existing.amount
    if (amount <= 0) return fail('Amount must be more than zero.')
    const rateBp = kind === 'income' ? existing.rate_bp ?? 1000 : null
    const maaser = kind === 'income' ? Math.round((amount * (rateBp ?? 1000)) / 10000) : null
    const now = new Date().toISOString()
    const statements = [
      env.DB.prepare(
        `UPDATE entries SET kind = ?, amount = ?, date = ?, status = ?, title = ?, note = ?, rate_bp = ?, maaser = ?, updated_at = ?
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
        now,
        id,
        userId,
      ),
    ]
    if (body.tagIds) {
      statements.push(env.DB.prepare('DELETE FROM entry_tags WHERE entry_id = ?').bind(id))
      for (const tagId of body.tagIds) {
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
    }
    if (!body.amount || body.amount <= 0) return fail('Amount must be more than zero.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.startDate)) return fail('Start date is required.')
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO series (id, user_id, kind, amount, title, note, freq, interval_n, weekday, day_of_month,
                             start_date, end_date, active, status, rate_mode, rate_bp, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'current', NULL, ?, ?)`,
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
    }>
    const statements = [
      env.DB.prepare(
        `UPDATE series SET kind = ?, amount = ?, title = ?, note = ?, freq = ?, interval_n = ?, weekday = ?,
                           day_of_month = ?, start_date = ?, end_date = ?, active = ?, status = ?, updated_at = ?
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
          `INSERT INTO entries (id, user_id, kind, amount, date, status, title, note, rate_bp, maaser, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(id, userId, e.kind, Math.round(e.amount), e.date, e.status, e.title ?? '', e.note ?? '', rate, maaser, now, now),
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
