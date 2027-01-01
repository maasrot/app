import { useCallback, useEffect, useMemo, useState } from 'react'
import { ApiError, api, getToken, setToken } from './lib/api'
import type { Entry, EntryInput, Kind, Series, SeriesInput, State, Tag } from './lib/types'
import { summarise } from './lib/summary'
import { emptyFilters, filterCount, filterEntries, type Filters } from './lib/filters'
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
import Toast, { type ToastState } from './components/Toast'
import { ChevronIcon, Logo, PlusIcon, RepeatIcon, SettingsIcon } from './components/Icons'

type View = 'home' | 'settings' | 'recurring'
type SheetState =
  | { type: 'entry'; entry: Entry | null; kind: Kind }
  | { type: 'detail'; id: string }
  | { type: 'filters' }
  | { type: 'series'; series: Series | null; kind: Kind }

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

  const refresh = useCallback(async () => {
    const next = await api.state()
    setState(next)
    return next
  }, [])

  const signOut = useCallback(() => {
    setToken(null)
    setState(null)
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
        const next = await api.state()
        if (!cancelled) setState(next)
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
  }, [])

  const summary = useMemo(() => summarise(state?.entries ?? []), [state])
  const visible = useMemo(
    () =>
      filterEntries(state?.entries ?? [], {
        q,
        kind,
        status,
        filters,
        tags: state?.tags ?? [],
      }),
    [state, q, kind, status, filters],
  )

  const createTag = useCallback(async (name: string): Promise<Tag> => {
    const tag = await api.createTag(name)
    setState((prev) => (prev ? { ...prev, tags: [...prev.tags, tag] } : prev))
    return tag
  }, [])

  const saveEntry = useCallback(
    async (input: EntryInput) => {
      if (sheet?.type === 'entry' && sheet.entry) await api.updateEntry(sheet.entry.id, input)
      else await api.createEntry(input)
      await refresh()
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

  const detailEntry = sheet?.type === 'detail' ? state.entries.find((e) => e.id === sheet.id) ?? null : null
  const currency = state.settings.currency

  return (
    <>
      <header className={`topbar${scrolled ? ' scrolled' : ''}`}>
        <div className="topbar-inner">
          {view === 'home' ? (
            <div className="brand">
              <Logo size={28} className="brand-mark" />
              <span className="brand-name">Maasrot</span>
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
            {visible.length !== state.entries.length ? (
              <div className="small" style={{ padding: '2px 2px 0' }}>
                {visible.length} of {state.entries.length} records ·{' '}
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
              entries={visible}
              tags={state.tags}
              currency={currency}
              onSelect={(entry) => setSheet({ type: 'detail', id: entry.id })}
            />
          </>
        ) : view === 'settings' ? (
          <SettingsScreen
            settings={state.settings}
            summary={summary}
            tags={state.tags}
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
          tags={state.tags}
          onSave={saveEntry}
          onDelete={sheet.entry ? () => deleteEntry(sheet.entry!) : undefined}
          onCreateTag={createTag}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {detailEntry ? (
        <DetailSheet
          entry={detailEntry}
          tags={state.tags}
          currency={currency}
          onEdit={() => setSheet({ type: 'entry', entry: detailEntry, kind: detailEntry.kind })}
          onDelete={() => void deleteEntry(detailEntry)}
          onConfirm={() => void confirmEntry(detailEntry)}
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
          tags={state.tags}
          onSave={saveSeries}
          onDelete={sheet.series ? () => deleteSeries(sheet.series!.id) : undefined}
          onCreateTag={createTag}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {toast ? <Toast toast={toast} onDone={() => setToast(null)} /> : null}

      {summary.due > 0 && view === 'home' && state.entries.length === 0 ? (
        <div className="small" style={{ textAlign: 'center' }}>
          {money(summary.due, currency)}
        </div>
      ) : null}
    </>
  )
}
