import type { CSSProperties } from 'react'

type Props = { size?: number; className?: string; style?: CSSProperties }

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
})

export const PlusIcon = ({ size = 24, className, style }: Props) => (
  <svg {...base(size)} className={className} style={style}><path d="M12 5v14M5 12h14" /></svg>
)
export const SearchIcon = ({ size = 20, className, style }: Props) => (
  <svg {...base(size)} className={className} style={style}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.2-3.2" /></svg>
)
export const SettingsIcon = ({ size = 22, className, style }: Props) => (
  <svg {...base(size)} className={className} style={style}><circle cx="12" cy="12" r="3.2" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.7 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.7a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.1 4.7a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.3 9v.01a1.7 1.7 0 0 0 1.56 1.02H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z" /></svg>
)
export const XIcon = ({ size = 20, className, style }: Props) => (
  <svg {...base(size)} className={className} style={style}><path d="M18 6 6 18M6 6l12 12" /></svg>
)
export const CheckIcon = ({ size = 20, className, style }: Props) => (
  <svg {...base(size)} className={className} style={style}><path d="m20 6-11 11-5-5" /></svg>
)
export const RepeatIcon = ({ size = 14, className, style }: Props) => (
  <svg {...base(size)} className={className} style={style}><path d="M17 2l4 4-4 4" /><path d="M3 11V9a4 4 0 0 1 4-4h14" /><path d="M7 22l-4-4 4-4" /><path d="M21 13v2a4 4 0 0 1-4 4H3" /></svg>
)
export const TrashIcon = ({ size = 20, className, style }: Props) => (
  <svg {...base(size)} className={className} style={style}><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>
)
export const ChevronIcon = ({ size = 20, className, style }: Props) => (
  <svg {...base(size)} className={className} style={style}><path d="m9 6 6 6-6 6" /></svg>
)
export const FilterIcon = ({ size = 18, className, style }: Props) => (
  <svg {...base(size)} className={className} style={style}><path d="M4 6h16M7 12h10M10 18h4" /></svg>
)
export const ArrowDownIcon = ({ size = 18, className, style }: Props) => (
  <svg {...base(size)} className={className} style={style}><path d="M12 4v16M6 14l6 6 6-6" /></svg>
)
export const ArrowUpIcon = ({ size = 18, className, style }: Props) => (
  <svg {...base(size)} className={className} style={style}><path d="M12 20V4M6 10l6-6 6 6" /></svg>
)
// paths from scripts/icons.py so the mark matches the app icon exactly
export const Logo = ({ size = 26, className, style }: Props) => (
  <svg width={size} height={size} viewBox="0 0 48 48" className={className} style={style} aria-hidden="true">
    {/* the pie, missing a tenth */}
    <path d="M24.00 25.84 L30.68 9.31 A17.84 17.84 0 1 1 17.32 9.31 Z" fill="var(--accent, #2C6B57)" />
    {/* the tenth, just clear of the gap */}
    <path d="M24.00 22.16 L17.32 5.62 A17.84 17.84 0 0 1 30.68 5.62 Z" fill="var(--warn, #9C5528)" />
  </svg>
)
