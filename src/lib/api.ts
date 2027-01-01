import type { CurrencyList, Entry, EntryInput, Invite, MonthSummary, Series, SeriesInput, ShareRow, SharedAccount, State } from './types'

const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) || 'http://localhost:8787').replace(/\/$/, '')
const TOKEN_KEY = 'maasrot.token'

export const devAuth = import.meta.env.VITE_DEV_AUTH === '1'
const configuredClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || ''
// only a real client id counts; a placeholder keeps the button from pretending to work
export const googleClientId = configuredClientId.endsWith('.apps.googleusercontent.com') ? configuredClientId : ''

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}
export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

// which account the requests act on: your own, or one shared with you
let activeAccount: string | null = null
export function setActiveAccount(id: string | null) {
  activeAccount = id
}
export function getActiveAccount(): string | null {
  return activeAccount
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('content-type', 'application/json')
  const token = getToken()
  if (token) headers.set('authorization', `Bearer ${token}`)
  if (activeAccount) headers.set('x-account-id', activeAccount)
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers })
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection.', 0)
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`
    try {
      const body = await res.json()
      if (body && typeof body.error === 'string') message = body.error
    } catch {
      /* keep default */
    }
    throw new ApiError(message, res.status)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

// two renders asking for the same list share one request
const inflight = new Map<string, Promise<unknown>>()
function dedupe<T>(key: string, run: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key) as Promise<T> | undefined
  if (existing) return existing
  const promise = run().finally(() => inflight.delete(key))
  inflight.set(key, promise)
  return promise
}

const post = <T,>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) })
const patch = <T,>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(body) })
const del = <T,>(path: string) => request<T>(path, { method: 'DELETE' })

export interface ListQuery {
  limit?: number
  cursor?: string | null
  q?: string
  kind?: string
  status?: string
  tags?: string[]
  from?: string
  to?: string
  min?: string
  max?: string
}

function listParams(o: ListQuery): string {
  const p = new URLSearchParams()
  if (o.limit) p.set('limit', String(o.limit))
  if (o.cursor) p.set('cursor', o.cursor)
  if (o.q) p.set('q', o.q)
  if (o.kind && o.kind !== 'all') p.set('kind', o.kind)
  if (o.status && o.status !== 'all') p.set('status', o.status)
  for (const t of o.tags ?? []) p.append('tag', t)
  if (o.from) p.set('from', o.from)
  if (o.to) p.set('to', o.to)
  if (o.min) p.set('min', o.min)
  if (o.max) p.set('max', o.max)
  const s = p.toString()
  return s ? `?${s}` : ''
}

export interface EntryPage {
  entries: Entry[]
  nextCursor: string | null
  total: number
  months?: MonthSummary[]
}

export const api = {
  authGoogle: (credential: string) => post<{ token: string; state: State }>('/auth/google', { credential }),
  authDev: () => post<{ token: string; state: State }>('/auth/dev', {}),
  state: (query: ListQuery = {}) => dedupe(`/state${listParams(query)}`, () => request<State>(`/state${listParams(query)}`)),
  entries: (query: ListQuery) => dedupe(`/entries${listParams(query)}`, () => request<EntryPage>(`/entries${listParams(query)}`)),
  createEntry: (input: EntryInput) => post<Entry>('/entries', input),
  updateEntry: (id: string, input: Partial<EntryInput>) => patch<Entry>(`/entries/${id}`, input),
  deleteEntry: (id: string) => del<{ ok: true }>(`/entries/${id}`),
  restoreEntry: (id: string) => post<{ ok: true }>(`/entries/${id}/restore`, {}),
  createSeries: (input: SeriesInput) => post<Series>('/series', input),
  updateSeries: (id: string, input: Partial<SeriesInput>) => patch<Series>(`/series/${id}`, input),
  deleteSeries: (id: string) => del<{ ok: true }>(`/series/${id}`),
  createTag: (name: string) => post<{ id: string; name: string; color: string }>('/tags', { name }),
  updateSettings: (input: { rateBp?: number; currency?: string }) => patch<{ ok: true; currency?: string }>('/settings', input),
  currencies: () => request<CurrencyList>('/currencies'),
  addCurrency: (code: string) => post<CurrencyList>('/currencies', { code }),
  removeCurrency: (code: string) => del<CurrencyList>(`/currencies/${code}`),
  shares: () => request<{ owned: ShareRow[]; sharedWithMe: SharedAccount[] }>('/shares'),
  createShare: (email: string) => post<{ id: string; status: string; link: string }>('/shares', { email }),
  acceptShare: (id: string) => post<{ ok: true; account: string }>('/shares/accept', { id }),
  revokeShare: (id: string) => del<{ ok: true }>(`/shares/${id}`),
  invite: (id: string) => request<Invite>(`/shares/invite?id=${encodeURIComponent(id)}`),
  rate: (from: string, to: string, date?: string) =>
    request<{ rate: number | null; date: string | null; source: string }>(
      `/rates?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${date ? `&date=${encodeURIComponent(date)}` : ''}`,
    ),
  importData: (payload: unknown) => post<{ imported: number }>('/import', payload),
}
