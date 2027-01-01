import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, api, getToken, setActiveAccount, setToken, type ListQuery } from './lib/api'
import type { Entry, EntryInput, Kind, MonthSummary, Series, SeriesInput, State, Tag } from './lib/types'
import { summaryFromTotals } from './lib/summary'
import { emptyFilters, filterCount, type Filters } from './lib/filters'
import { money } from './lib/format'
import Hero from './components/Hero'
import Toolbar, { type KindFilter, type StatusFilter } from './components/Toolbar'
import EntryList from './components/EntryList'
import EntrySheet from './components/EntrySheet'
import DetailSheet from './components/DetailSheet'
import FilterSheet from './components/FilterSheet'
import SeriesScreen from './components/SeriesScreen'
import SeriesSheet from './components/SeriesSheet'
import SettingsScreen from './components/SettingsScreen'
import SignIn from './components/SignIn'
import FirstRun from './components/FirstRun'
import InviteSheet from './components/InviteSheet'
import type { Invite } from './lib/types'
import Toast, { type ToastState } from './components/Toast'
import { ChevronIcon, Logo, PlusIcon, RepeatIcon, SettingsIcon } from './components/Icons'

type View = 'home' | 'settings' | 'recurring'
type SheetState =
  | { type: 'entry'; entry: Entry | null; kind: Kind }
  | { type: 'detail'; entry: Entry }
  | { type: 'filters' }
  | { type: 'series'; series: Series | null; kind: Kind }

/** Records fetched per request; the list asks for the next page as it scrolls. */
const PAGE_SIZE = 50

interface ListState {
  key: string
  entries: Entry[]
  nextCursor: string | null
  total: number
  months: MonthSummary[]
  loading: boolean
}

type CachedPage = { entries: Entry[]; nextCursor: string | null; total: number; months: MonthSummary[] }

const emptyList: ListState = { key: '', entries: [], nextCursor: null, total: 0, months: [], loading: false }

const EMPTY_QUERY: ListQuery = { q: '', kind: 'all', status: 'all', tags: [], from: '', to: '', min: '', max: '' }
const queryKey = (q: ListQuery) => JSON.stringify(q)

export default function App() {
  const [state, setState] = useState<State | null>(null)
  const [booting, setBooting] = useState(true)
  const [view, setView] = useState<View>('home')
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<KindFilter>('all')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [filters, setFilters] = useState<Filters>(emptyFilters)
  const [sheet, setSheet] = useState<SheetState | null>(null)
  const [fabOpen, setFabOpen] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [scrolled, setScrolled] = useState(false)
  const [list, setList] = useState<ListState>(emptyList)
  const [accountId, setAccountId] = useState<string | null>(() => localStorage.getItem('maasrot.account'))
  const [invite, setInvite] = useState<Invite | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)

  // one page set per filter combination, kept so switching back is instant
  const pages = useRef(new Map<string, CachedPage>())
  const loadingMore = useRef(false)
  const sentinel = useRef<HTMLDivElement | null>(null)

  const query = useMemo<ListQuery>(
    () => ({
      q: q.trim(),
      kind,
      status,
      tags: filters.tags,
      from: filters.from,
      to: filters.to,
      min: filters.min ? String(Math.round(Number(filters.min) * 100)) : '',
      max: filters.max ? String(Math.round(Number(filters.max) * 100)) : '',
    }),
    [q, kind, status, filters],
  )
  const key = queryKey(query)
  const filtered = useMemo(
    () =>
      Boolean(
        query.q ||
          (kind !== 'all') ||
          (status !== 'all') ||
          filters.tags.length ||
          filters.from ||
          filters.to ||
          filters.min ||
          filters.max,
      ),
    [query, kind, status, filters],
  )
  const signedIn = state !== null

  // a share can be withdrawn while it is open: drop back to your own account instead of breaking
  const dropWithdrawn = useCallback(() => {
    localStorage.removeItem('maasrot.account')
    setActiveAccount(null)
    setAccountId(null)
    setToast({ message: 'That account is no longer shared with you.' })
  }, [])

  const refresh = useCallback(async () => {
    setActiveAccount(accountId)
    let next
    try {
      next = await api.state({ ...query, limit: PAGE_SIZE })
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 403 || !accountId) throw e
      dropWithdrawn()
      next = await api.state({ ...query, limit: PAGE_SIZE })
    }
    pages.current.clear()
    pages.current.set(key, { entries: next.entries, nextCursor: next.page.nextCursor, total: next.page.total, months: next.months })
    setState(next)
    setList({ key, entries: next.entries, nextCursor: next.page.nextCursor, total: next.page.total, months: next.months, loading: false })
    return next
  }, [key, query, accountId, dropWithdrawn])

  const switchAccount = useCallback(async (id: string | null) => {
    if (id) localStorage.setItem('maasrot.account', id)
    else localStorage.removeItem('maasrot.account')
    pages.current.clear()
    setActiveAccount(id)
    setAccountId(id)
    setPickerOpen(false)
    setView('home')
    setQ('')
    setKind('all')
    setStatus('all')
    setFilters(emptyFilters)
    try {
      const next = await api.state({ ...EMPTY_QUERY, limit: PAGE_SIZE })
      const first = { entries: next.entries, nextCursor: next.page.nextCursor, total: next.page.total, months: next.months }
      pages.current.set(queryKey(EMPTY_QUERY), first)
      setState(next)
      setList({ key: queryKey(EMPTY_QUERY), ...first, loading: false })
    } catch {
      /* the picker stays closed and the next load will pick it up */
    }
  }, [])

  const signOut = useCallback(() => {
    setToken(null)
    // forget which account was open, so the next person to sign in on this device starts on their own
    localStorage.removeItem('maasrot.account')
    setActiveAccount(null)
    setAccountId(null)
    setPickerOpen(false)
    setInvite(null)
    pages.current.clear()
    setState(null)
    setList(emptyList)
    setView('home')
  }, [])

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    let cancelled = false
    const boot = async () => {
      if (!getToken()) {
        setBooting(false)
        return
      }
      try {
        const stored = localStorage.getItem('maasrot.account')
        setActiveAccount(stored)
        let next
        try {
          next = await api.state({ ...EMPTY_QUERY, limit: PAGE_SIZE })
        } catch (e) {
          if (!(e instanceof ApiError) || e.status !== 403 || !stored) throw e
          dropWithdrawn()
          next = await api.state({ ...EMPTY_QUERY, limit: PAGE_SIZE })
        }
        if (!cancelled) {
          const first = { entries: next.entries, nextCursor: next.page.nextCursor, total: next.page.total, months: next.months }
          pages.current.set(queryKey(EMPTY_QUERY), first)
          setState(next)
          setList({ key: queryKey(EMPTY_QUERY), ...first, loading: false })
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) setToken(null)
      } finally {
        if (!cancelled) setBooting(false)
      }
    }
    void boot()
    return () => {
      cancelled = true
    }
  }, [dropWithdrawn])

  // first page for whatever the list is currently filtered to
  useEffect(() => {
    if (!signedIn) return
    const cached = pages.current.get(key)
    if (cached) {
      setList({ key, ...cached, loading: false })
      return
    }
    let cancelled = false
    setActiveAccount(accountId)
    setList({ key, entries: [], nextCursor: null, total: 0, months: [], loading: true })
    api
      .entries({ ...query, limit: PAGE_SIZE })
      .then((page) => {
        if (cancelled) return
        const months = page.months ?? []
        pages.current.set(key, { entries: page.entries, nextCursor: page.nextCursor, total: page.total, months })
        setList({ key, entries: page.entries, nextCursor: page.nextCursor, total: page.total, months, loading: false })
      })
      .catch((e) => {
        if (cancelled) return
        if (e instanceof ApiError && e.status === 401) signOut()
        setList((l) => (l.key === key ? { ...l, loading: false } : l))
      })
    return () => {
      cancelled = true
    }
    // query is represented by key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, signedIn, accountId])

  const loadMore = useCallback(async () => {
    if (loadingMore.current) return
    if (!list.nextCursor || list.loading) return
    loadingMore.current = true
    const cursor = list.nextCursor
    setList((l) => ({ ...l, loading: true }))
    try {
      const page = await api.entries({ ...query, limit: PAGE_SIZE, cursor })
      setList((l) => {
        if (l.key !== key) return l
        const entries = [...l.entries, ...page.entries]
        const months = page.months ?? l.months
        pages.current.set(key, { entries, nextCursor: page.nextCursor, total: page.total, months })
        return { ...l, entries, nextCursor: page.nextCursor, total: page.total, months, loading: false }
      })
    } catch {
      setList((l) => ({ ...l, loading: false }))
    } finally {
      loadingMore.current = false
    }
  }, [key, list.nextCursor, list.loading, query])

  useEffect(() => {
    const el = sentinel.current
    if (!el || !list.nextCursor) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadMore()
      },
      { rootMargin: '600px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [loadMore, list.nextCursor, list.entries.length])

  useEffect(() => {
    if (!signedIn) return
    const match = window.location.hash.match(/invite=([\w-]+)/)
    if (!match) return
    setActiveAccount(accountId)
    api
      .invite(match[1])
      .then(setInvite)
      .catch(() => undefined)
  }, [signedIn, accountId])

  const summary = useMemo(() => summaryFromTotals(state?.totals ?? { due: 0, income: 0, allocated: 0, unallocated: 0, given: 0, incomeMaaser: 0, plannedMaaser: 0, count: 0 }), [state])

  const createTag = useCallback(async (name: string): Promise<Tag> => {
    const tag = await api.createTag(name)
    setState((prev) => (prev ? { ...prev, tags: [...prev.tags, tag] } : prev))
    return tag
  }, [])

  const saveEntry = useCallback(
    async (input: EntryInput) => {
      if (sheet?.type === 'entry' && sheet.entry) {
        await api.updateEntry(sheet.entry.id, input)
        await refresh()
        return
      }
      const created = await api.createEntry(input)
      await refresh()
      // a wrong amount is easy to type; offer the same undo the delete path has
      setToast({
        message: 'Added',
        actionLabel: 'Undo',
        onAction: () => {
          void api.deleteEntry(created.id).then(refresh)
        },
      })
    },
    [sheet, refresh],
  )

  const deleteEntry = useCallback(
    async (entry: Entry) => {
      await api.deleteEntry(entry.id)
      await refresh()
      setSheet(null)
      setToast({
        message: 'Deleted',
        actionLabel: 'Undo',
        onAction: () => {
          void api.restoreEntry(entry.id).then(refresh)
        },
      })
    },
    [refresh],
  )

  const confirmEntry = useCallback(
    async (entry: Entry) => {
      await api.updateEntry(entry.id, { status: 'confirmed' })
      await refresh()
      setSheet(null)
      setToast({ message: entry.kind === 'income' ? 'Marked received' : 'Marked given' })
    },
    [refresh],
  )

  const saveSeries = useCallback(
    async (input: SeriesInput) => {
      if (sheet?.type === 'series' && sheet.series) await api.updateSeries(sheet.series.id, input)
      else await api.createSeries(input)
      await refresh()
    },
    [sheet, refresh],
  )

  const deleteSeries = useCallback(
    async (id: string) => {
      await api.deleteSeries(id)
      await refresh()
      setSheet(null)
      setToast({ message: 'Schedule deleted' })
    },
    [refresh],
  )

  const toggleSeries = useCallback(
    async (s: Series) => {
      await api.updateSeries(s.id, { active: !s.active })
      await refresh()
    },
    [refresh],
  )

  const saveRate = useCallback(
    async (bp: number) => {
      await api.updateSettings({ rateBp: bp })
      await refresh()
    },
    [refresh],
  )

  if (booting) {
    return (
      <div className="loading">
        <div className="spinner" />
      </div>
    )
  }

  if (!state) {
    return (
      <SignIn
        onSignedIn={(next) => {
          setState(next)
          setBooting(false)
        }}
      />
    )
  }

  const currency = state.settings.currency
  // month subtotals come from the server for whatever the list is filtered to, so a
  // half-loaded month still shows its real total
  const monthNet = (month: string, loaded: Entry[]) => {
    const found = list.months.find((m) => m.month === month)
    if (found) return found.net
    let net = 0
    for (const e of loaded) net += e.kind === 'income' ? e.amount : -e.amount
    return net
  }

  return (
    <>
      <header className={`topbar${scrolled ? ' scrolled' : ''}`}>
        <div className="topbar-inner">
          {view === 'home' ? (
            <div className="brand">
              <Logo size={28} className="brand-mark" />
              {state.accounts && state.accounts.shared.length ? (
                <button
                  className="brand-name"
                  style={{ background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer' }}
                  onClick={() => setPickerOpen((v) => !v)}
                  aria-label="Choose account"
                >
                  {state.accounts.shared.find((a) => a.id === state.accounts.active)?.name ||
                    state.accounts.shared.find((a) => a.id === state.accounts.active)?.email ||
                    state.accounts.own?.name ||
                    'Maasrot'}{' '}
                  ▾
                </button>
              ) : (
                <span className="brand-name">Maasrot</span>
              )}
            </div>
          ) : (
            <button className="iconbtn" onClick={() => setView('home')} aria-label="Back">
              <ChevronIcon style={{ transform: 'rotate(180deg)' }} />
            </button>
          )}
          <div style={{ display: 'flex', gap: 2 }}>
            {view === 'home' ? (
              <button className="iconbtn" onClick={() => setView('recurring')} aria-label="Recurring">
                <RepeatIcon size={20} />
              </button>
            ) : null}
            {view === 'home' ? (
              <button className="iconbtn" onClick={() => setView('settings')} aria-label="Settings">
                <SettingsIcon />
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <main className="shell">
        {view === 'home' ? (
          <>
            <Hero summary={summary} currency={currency} />
            <Toolbar
              q={q}
              onQ={setQ}
              kind={kind}
              onKind={setKind}
              status={status}
              onStatus={setStatus}
              filterCount={filterCount(filters)}
              onOpenFilters={() => setSheet({ type: 'filters' })}
            />
            {filtered ? (
              <div className="small" style={{ padding: '2px 2px 0' }}>
                {list.loading && !list.entries.length ? 'Loading…' : `${list.total} of ${state.totals.count} records`} ·{' '}
                <button
                  style={{ textDecoration: 'underline', textUnderlineOffset: 2 }}
                  onClick={() => {
                    setQ('')
                    setKind('all')
                    setStatus('all')
                    setFilters(emptyFilters)
                  }}
                >
                  clear
                </button>
              </div>
            ) : null}
            <EntryList
              entries={list.entries}
              tags={state.tags}
              currency={currency}
              monthNet={monthNet}
              onSelect={(entry) => setSheet({ type: 'detail', entry })}
            />
            <div ref={sentinel} style={{ height: 1 }} />
            {list.nextCursor ? (
              <div className="small" style={{ textAlign: 'center', padding: '12px 0' }}>
                {list.loading ? <div className="spinner" /> : (
                  <button style={{ textDecoration: 'underline', textUnderlineOffset: 2 }} onClick={() => void loadMore()}>
                    More
                  </button>
                )}
              </div>
            ) : list.entries.length ? (
              <div className="small" style={{ textAlign: 'center', padding: '12px 0' }}>
                {filtered ? `${list.total} records` : 'That is everything'}
              </div>
            ) : null}
          </>
        ) : view === 'settings' ? (
          <SettingsScreen
            settings={state.settings}
            summary={summary}
            tags={state.tags}
            currencies={state.currencies}
            onCurrencies={(next) => setState((prev) => (prev ? { ...prev, currencies: next } : prev))}
            onSaveRate={saveRate}
            onSignOut={signOut}
          />
        ) : (
          <SeriesScreen
            series={state.series}
            tags={state.tags}
            currency={currency}
            onEdit={(s) => setSheet({ type: 'series', series: s, kind: s.kind })}
            onToggle={(s) => void toggleSeries(s)}
            onCreate={() => setSheet({ type: 'series', series: null, kind: 'income' })}
          />
        )}
      </main>

      {view === 'home' ? (
        <>
          {fabOpen ? (
            <div className="fab-menu">
              <button
                className="fab-item"
                onClick={() => {
                  setSheet({ type: 'entry', entry: null, kind: 'income' })
                  setFabOpen(false)
                }}
              >
                <span>Income</span>
              </button>
              <button
                className="fab-item"
                onClick={() => {
                  setSheet({ type: 'entry', entry: null, kind: 'donation' })
                  setFabOpen(false)
                }}
              >
                <span>Donation</span>
              </button>
              <button
                className="fab-item"
                onClick={() => {
                  setSheet({ type: 'series', series: null, kind: 'income' })
                  setFabOpen(false)
                }}
              >
                <span>Recurring</span>
              </button>
            </div>
          ) : null}
          <button className={`fab${fabOpen ? ' open' : ''}`} onClick={() => setFabOpen((v) => !v)} aria-label="Add">
            <PlusIcon />
          </button>
        </>
      ) : null}

      {sheet?.type === 'entry' ? (
        <EntrySheet
          initial={sheet.entry}
          defaultKind={sheet.kind}
          rateBp={state.settings.rateBp}
          currency={currency}
          currencies={state.currencies}
          tags={state.tags}
          onSave={saveEntry}
          onDelete={sheet.entry ? () => deleteEntry(sheet.entry!) : undefined}
          onCreateTag={createTag}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {sheet?.type === 'detail' ? (
        <DetailSheet
          entry={sheet.entry}
          tags={state.tags}
          currency={currency}
          onEdit={() => setSheet({ type: 'entry', entry: sheet.entry, kind: sheet.entry.kind })}
          onDelete={() => void deleteEntry(sheet.entry)}
          onConfirm={() => void confirmEntry(sheet.entry)}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {sheet?.type === 'filters' ? (
        <FilterSheet filters={filters} tags={state.tags} onApply={setFilters} onClose={() => setSheet(null)} />
      ) : null}

      {sheet?.type === 'series' ? (
        <SeriesSheet
          initial={sheet.series}
          defaultKind={sheet.kind}
          rateBp={state.settings.rateBp}
          currency={currency}
          currencies={state.currencies}
          tags={state.tags}
          onSave={saveSeries}
          onDelete={sheet.series ? () => deleteSeries(sheet.series!.id) : undefined}
          onCreateTag={createTag}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {!invite && view === 'home' && !state.settings.currencyChosen && state.totals.count === 0 ? (
        <FirstRun
          initial={state.settings.currency}
          onDone={async () => {
            await refresh()
          }}
        />
      ) : null}

      {pickerOpen && state.accounts ? (
        <div className="sheet-backdrop" onClick={() => setPickerOpen(false)}>
          <div className="card" style={{ position: 'fixed', top: 64, left: 16, right: 16, maxWidth: 360, margin: '0 auto', zIndex: 60 }} onClick={(e) => e.stopPropagation()}>
            <div className="small" style={{ marginBottom: 8 }}>
              Accounts you can open
            </div>
            {state.accounts.own ? (
              <button
                className="btn ghost"
                style={{ width: '100%', justifyContent: 'space-between', display: 'flex' }}
                onClick={() => void switchAccount(null)}
              >
                <span>{state.accounts.own.name || state.accounts.own.email}</span>
                <span className="small">{state.accounts.active === state.accounts.own.id ? 'current' : ''}</span>
              </button>
            ) : null}
            {state.accounts.shared.map((a) => (
              <button
                key={a.id}
                className="btn ghost"
                style={{ width: '100%', justifyContent: 'space-between', display: 'flex' }}
                onClick={() => void switchAccount(a.id)}
              >
                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                  <span>{a.name || a.email}</span>
                  <span className="small">shared by {a.email}</span>
                </span>
                <span className="small">{state.accounts.active === a.id ? 'current' : ''}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {invite ? (
        <InviteSheet
          invite={invite}
          onClose={() => {
            setInvite(null)
            if (window.location.hash.includes('invite=')) history.replaceState(null, '', window.location.pathname + window.location.search)
          }}
          onAccepted={async (accountId) => {
            setInvite(null)
            history.replaceState(null, '', window.location.pathname + window.location.search)
            await switchAccount(accountId)
          }}
        />
      ) : null}

      {toast ? <Toast toast={toast} onDone={() => setToast(null)} /> : null}

      {summary.due > 0 && view === 'home' && state.totals.count === 0 ? (
        <div className="small" style={{ textAlign: 'center' }}>
          {money(summary.due, currency)}
        </div>
      ) : null}
    </>
  )
}
