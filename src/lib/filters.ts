import type { Entry, Tag } from './types'

export interface Filters {
  tags: string[]
  min: string
  max: string
  from: string
  to: string
}

export const emptyFilters: Filters = { tags: [], min: '', max: '', from: '', to: '' }

export function filterCount(f: Filters): number {
  let n = 0
  if (f.tags.length) n += 1
  if (f.min || f.max) n += 1
  if (f.from || f.to) n += 1
  return n
}

export function filterEntries(
  entries: Entry[],
  opts: { q: string; kind: 'all' | 'income' | 'donation'; status: 'all' | 'confirmed' | 'planned'; filters: Filters; tags: Tag[] },
): Entry[] {
  const q = opts.q.trim().toLowerCase()
  const tagName = new Map(opts.tags.map((t) => [t.id, t.name.toLowerCase()]))
  const min = opts.filters.min ? Math.round(Number(opts.filters.min) * 100) : null
  const max = opts.filters.max ? Math.round(Number(opts.filters.max) * 100) : null

  return entries.filter((e) => {
    if (opts.kind !== 'all' && e.kind !== opts.kind) return false
    if (opts.status !== 'all' && e.status !== opts.status) return false
    if (min != null && Number.isFinite(min) && e.amount < min) return false
    if (max != null && Number.isFinite(max) && e.amount > max) return false
    if (opts.filters.from && e.date < opts.filters.from) return false
    if (opts.filters.to && e.date > opts.filters.to) return false
    if (opts.filters.tags.length && !opts.filters.tags.some((t) => e.tagIds.includes(t))) return false
    if (q) {
      const hay = [e.title, e.note, ...e.tagIds.map((id) => tagName.get(id) ?? '')].join(' ').toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}
