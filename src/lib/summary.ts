import type { Entry } from './types'

export interface Summary {
  due: number
  allocated: number
  unallocated: number
  given: number
  incomeMaaser: number
  expectedMaaser: number
}

export function summarise(entries: Entry[]): Summary {
  let incomeMaaser = 0
  let expectedMaaser = 0
  let given = 0
  let allocated = 0
  for (const e of entries) {
    if (e.kind === 'income') {
      const m = e.maaser ?? 0
      if (e.status === 'confirmed') incomeMaaser += m
      else expectedMaaser += m
    } else {
      if (e.status === 'confirmed') given += e.amount
      else allocated += e.amount
    }
  }
  const due = incomeMaaser - given
  return { due, allocated, unallocated: due - allocated, given, incomeMaaser, expectedMaaser }
}
