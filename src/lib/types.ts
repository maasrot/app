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
  profile: Profile
}

export interface State {
  settings: Settings
  tags: Tag[]
  entries: Entry[]
  series: Series[]
}

export interface EntryInput {
  kind: Kind
  amount: number
  date: string
  status: Status
  title: string
  note: string
  tagIds: string[]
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
}
