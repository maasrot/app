import { FilterIcon, SearchIcon, XIcon } from './Icons'

export type KindFilter = 'all' | 'income' | 'donation'
export type StatusFilter = 'all' | 'confirmed' | 'planned'

interface Props {
  q: string
  onQ: (v: string) => void
  kind: KindFilter
  onKind: (v: KindFilter) => void
  status: StatusFilter
  onStatus: (v: StatusFilter) => void
  filterCount: number
  onOpenFilters: () => void
}

export default function Toolbar(p: Props) {
  return (
    <div className="toolbar">
      <div className="search">
        <SearchIcon />
        <input
          value={p.q}
          onChange={(e) => p.onQ(e.target.value)}
          placeholder="Search names, notes, tags"
          inputMode="search"
          aria-label="Search transactions"
        />
        {p.q ? (
          <button className="clear" onClick={() => p.onQ('')} aria-label="Clear search">
            <XIcon size={16} />
          </button>
        ) : null}
      </div>
      <div className="chips">
        <button className={`chip${p.kind === 'all' && p.status === 'all' ? ' on' : ''}`} onClick={() => { p.onKind('all'); p.onStatus('all') }}>
          All
        </button>
        <button className={`chip${p.kind === 'income' ? ' on' : ''}`} onClick={() => p.onKind(p.kind === 'income' ? 'all' : 'income')}>
          Income
        </button>
        <button className={`chip${p.kind === 'donation' ? ' on' : ''}`} onClick={() => p.onKind(p.kind === 'donation' ? 'all' : 'donation')}>
          Donations
        </button>
        <button className={`chip${p.status === 'planned' ? ' on' : ''}`} onClick={() => p.onStatus(p.status === 'planned' ? 'all' : 'planned')}>
          Planned
        </button>
        <button className={`chip filter${p.filterCount ? ' on' : ''}`} onClick={p.onOpenFilters}>
          <FilterIcon />
          Filters
          {p.filterCount ? <span className="badge">{p.filterCount}</span> : null}
        </button>
      </div>
    </div>
  )
}
