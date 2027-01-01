export type Kind = 'income' | 'donation'
export type Status = 'confirmed' | 'planned'
export type Freq = 'daily' | 'weekly' | 'monthly'

export interface Entry {
  id: string
  kind: Kind
  amount: number
  date: string
  status: Status
  title: string
  note: string
  rateBp: number | null
  maaser: number | null
  currency: string
  rate: number
  amountPrimary: number
  seriesId: string | null
  tagIds: string[]
  createdAt: string
  updatedAt: string
}

export interface Series {
  id: string
  kind: Kind
  amount: number
  title: string
  note: string
  freq: Freq
  interval: number
  weekday: number | null
  dayOfMonth: number | null
  startDate: string
  endDate: string | null
  active: boolean
  status: Status
  currency: string
  rateMode: 'current' | 'fixed'
  rateBp: number | null
  nextDate: string | null
  tagIds: string[]
}

export interface Tag {
  id: string
  name: string
  color: string
}

export interface Profile {
  email: string
  name: string
  picture: string
}

export interface Settings {
  rateBp: number
  currency: string
  currencyChosen: boolean
  profile: Profile
}

export interface Totals {
  due: number
  income: number
  allocated: number
  unallocated: number
  given: number
  incomeMaaser: number
  plannedMaaser: number
  count: number
}

export interface MonthSummary {
  month: string
  income: number
  donation: number
  net: number
  count: number
}

export interface PageInfo {
  nextCursor: string | null
  total: number
}

export interface AccountRef {
  id: string
  email: string
  name: string
  shareId?: string
}

export interface Accounts {
  active: string
  own: AccountRef | null
  shared: AccountRef[]
}

export interface ShareRow {
  id: string
  email: string
  status: string
  createdAt: string
  acceptedAt: string | null
  link: string
}

export interface SharedAccount {
  id: string
  owner_email: string
  owner_name: string
  status: string
  accepted_at: string | null
}

export interface Invite {
  id: string
  ownerEmail: string
  ownerName: string
  targetEmail: string
  status: string
  forMe: boolean
  alreadyMine: boolean
}

export interface CurrencyList {
  primary: string
  codes: string[]
}

export interface State {
  settings: Settings
  tags: Tag[]
  accounts: Accounts
  currencies: CurrencyList
  entries: Entry[]
  series: Series[]
  totals: Totals
  months: MonthSummary[]
  page: PageInfo
}

export interface QueryFilters {
  q?: string
  kind?: 'all' | Kind
  status?: 'all' | Status
  tags?: string[]
  from?: string
  to?: string
  min?: string
  max?: string
}

export interface EntryInput {
  kind: Kind
  amount: number
  date: string
  status: Status
  title: string
  note: string
  tagIds: string[]
  currency: string
  rate: number
}

export interface SeriesInput {
  kind: Kind
  amount: number
  title: string
  note: string
  freq: Freq
  interval: number
  weekday: number | null
  dayOfMonth: number | null
  startDate: string
  endDate: string | null
  active: boolean
  status: Status
  tagIds: string[]
  currency: string
}
