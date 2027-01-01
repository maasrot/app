import type { Totals } from './types'

export interface Summary {
  due: number
  allocated: number
  unallocated: number
  given: number
  incomeMaaser: number
  expectedMaaser: number
}

/** The server keeps these; the page just shows them. */
export function summaryFromTotals(t: Totals): Summary {
  return {
    due: t.due,
    allocated: t.allocated,
    unallocated: t.unallocated,
    given: t.given,
    incomeMaaser: t.incomeMaaser,
    expectedMaaser: t.plannedMaaser,
  }
}
