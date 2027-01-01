import type { Entry, EntryInput, Series, SeriesInput, State } from './types'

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

const post = <T,>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) })
const patch = <T,>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(body) })
const del = <T,>(path: string) => request<T>(path, { method: 'DELETE' })

export const api = {
  authGoogle: (credential: string) => post<{ token: string; state: State }>('/auth/google', { credential }),
  authDev: () => post<{ token: string; state: State }>('/auth/dev', {}),
  state: () => request<State>('/state'),
  createEntry: (input: EntryInput) => post<Entry>('/entries', input),
  updateEntry: (id: string, input: Partial<EntryInput>) => patch<Entry>(`/entries/${id}`, input),
  deleteEntry: (id: string) => del<{ ok: true }>(`/entries/${id}`),
  restoreEntry: (id: string) => post<{ ok: true }>(`/entries/${id}/restore`, {}),
  createSeries: (input: SeriesInput) => post<Series>('/series', input),
  updateSeries: (id: string, input: Partial<SeriesInput>) => patch<Series>(`/series/${id}`, input),
  deleteSeries: (id: string) => del<{ ok: true }>(`/series/${id}`),
  createTag: (name: string) => post<{ id: string; name: string; color: string }>('/tags', { name }),
  updateSettings: (input: { rateBp?: number }) => patch<{ ok: true }>('/settings', input),
  importData: (payload: unknown) => post<{ imported: number }>('/import', payload),
}
