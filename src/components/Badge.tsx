import type { ReactNode } from 'react'

// C10: TV badges, record badge and East chips.
export type BadgeTone = 'navy' | 'chip' | 'red' | 'card'

const tones: Record<BadgeTone, string> = {
  navy: 'border-navy bg-navy text-on-navy',
  chip: 'border-line bg-chip text-ink',
  red: 'border-red bg-red text-on-red',
  card: 'border-line bg-card text-ink',
}

export function Badge({ tone = 'chip', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center border px-2 py-1 text-xs font-bold uppercase tracking-wide tabular-nums ${tones[tone]}`}
    >
      {children}
    </span>
  )
}
