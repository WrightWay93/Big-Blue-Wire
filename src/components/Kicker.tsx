import type { ReactNode } from 'react'

// C2: small uppercase label. "red-on-navy" is the B9 token for red labels on navy.
export type KickerTone = 'red' | 'muted' | 'on-navy' | 'red-on-navy'

const tones: Record<KickerTone, string> = {
  red: 'text-red',
  muted: 'text-muted',
  'on-navy': 'text-on-navy/80',
  'red-on-navy': 'text-red-on-navy',
}

export function Kicker({ tone = 'red', children }: { tone?: KickerTone; children: ReactNode }) {
  return <p className={`text-xs font-bold uppercase tracking-widest ${tones[tone]}`}>{children}</p>
}
