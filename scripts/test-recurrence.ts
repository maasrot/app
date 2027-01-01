import { occurrences } from '../api/src/index'

let failures = 0
function check(name: string, got: unknown, want: unknown) {
  const g = JSON.stringify(got)
  const w = JSON.stringify(want)
  if (g !== w) {
    failures++
    console.log(`FAIL ${name}\n  got  ${g}\n  want ${w}`)
  } else {
    console.log(`ok   ${name}`)
  }
}

const base = {
  id: 'x', kind: 'income' as const, amount: 1000, title: '', note: '',
  interval_n: 1, weekday: null, day_of_month: null, end_date: null,
  active: 1, rate_mode: 'current' as const, rate_bp: null, last_generated: null,
}

// monthly on the 31st clamps to the last day of shorter months
check('monthly 31 clamps', occurrences({ ...base, freq: 'monthly', day_of_month: 31, start_date: '2027-01-31' }, '2027-01-01', '2027-05-31'),
  ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31'])

// monthly every 3 months keeps its own months
check('monthly every 3', occurrences({ ...base, freq: 'monthly', interval_n: 3, day_of_month: 15, start_date: '2027-01-15' }, '2027-01-01', '2027-08-01'),
  ['2027-01-15', '2027-04-15', '2027-07-15'])

// monthly on the 5th never drifts, across a year boundary
check('monthly 5 across new year', occurrences({ ...base, freq: 'monthly', day_of_month: 5, start_date: '2026-11-05' }, '2026-11-01', '2027-02-10'),
  ['2026-11-05', '2026-12-05', '2027-01-05', '2027-02-05'])

// weekly anchors on the weekday, then steps by the interval
check('weekly friday', occurrences({ ...base, freq: 'weekly', weekday: 5, start_date: '2027-01-05' }, '2027-01-05', '2027-01-29'),
  ['2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29'])

check('weekly every 2', occurrences({ ...base, freq: 'weekly', interval_n: 2, weekday: 2, start_date: '2027-01-04' }, '2027-01-01', '2027-02-02'),
  ['2027-01-05', '2027-01-19', '2027-02-02'])

// every 10 days
check('every 10 days', occurrences({ ...base, freq: 'daily', interval_n: 10, start_date: '2027-01-01' }, '2027-01-01', '2027-02-05'),
  ['2027-01-01', '2027-01-11', '2027-01-21', '2027-01-31'])

// an end date stops it
check('end date stops', occurrences({ ...base, freq: 'monthly', day_of_month: 5, start_date: '2027-01-05', end_date: '2027-02-28' }, '2027-01-01', '2027-12-31'),
  ['2027-01-05', '2027-02-05'])

// only dates at or after the window start come back
check('window start', occurrences({ ...base, freq: 'monthly', day_of_month: 5, start_date: '2026-11-05' }, '2027-01-01', '2027-02-10'),
  ['2027-01-05', '2027-02-05'])

// nothing before the schedule starts
check('not before start', occurrences({ ...base, freq: 'monthly', day_of_month: 1, start_date: '2027-03-01' }, '2027-01-01', '2027-04-01'),
  ['2027-03-01', '2027-04-01'])

// leap year
check('leap day clamps', occurrences({ ...base, freq: 'monthly', day_of_month: 30, start_date: '2028-01-30' }, '2028-01-01', '2028-03-01'),
  ['2028-01-30', '2028-02-29'])

console.log(failures ? `\n${failures} failing` : '\nall recurrence checks pass')
process.exit(failures ? 1 : 0)
