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
