import { Tv } from 'lucide-react'
import { Kicker } from './Kicker'
import { copy } from '#/lib/copy'
import { formatDate, formatKickoffZones } from '#/lib/format'

// C4: one week of the slate. The window, channel and rest labels come from the §6.2 helpers;
// the kickoff is raw ISO and is formatted here.
export type WatchCardProps =
  | { variant: 'bye'; week: number }
  | {
      variant: 'next' | 'upcoming'
      week: number
      opponent: string
      home: boolean
      kickoff?: string
      dateLocked: boolean
      window?: string
      channel?: string
      regional?: boolean
      rest?: string
    }

export function WatchCard(props: WatchCardProps) {
  if (props.variant === 'bye') {
    return (
      <article className="border border-line bg-card px-4 py-3">
        <Kicker tone="muted">{copy.watch.week(props.week)}</Kicker>
        <h3 className="mt-1 font-display text-3xl uppercase leading-none text-navy">{copy.watch.bye}</h3>
        <p className="mt-2 text-sm text-muted">{copy.watch.nothingToWatch}</p>
      </article>
    )
  }
  const next = props.variant === 'next'
  const kicker = [copy.watch.week(props.week), props.window].filter(Boolean).join(' · ')
  const locked = props.dateLocked && props.kickoff
  return (
    <article
      className={`border px-4 py-3 ${next ? 'border-navy bg-navy text-on-navy' : 'border-line bg-card'}`}
    >
      <Kicker tone={next ? 'red-on-navy' : 'red'}>{kicker}</Kicker>
      <h3 className={`mt-1 font-display text-3xl uppercase leading-none ${next ? '' : 'text-navy'}`}>
        {props.home ? copy.watch.vs(props.opponent) : copy.watch.at(props.opponent)}
      </h3>
      {locked ? (
        <>
          <p className="mt-2 font-semibold">{formatDate(props.kickoff!)}</p>
          <p className="font-semibold tabular-nums">{formatKickoffZones(props.kickoff!)}</p>
        </>
      ) : (
        <p className="mt-2 font-semibold">{copy.watch.dateNotLocked}</p>
      )}
      <p className="mt-2 flex items-center gap-2 text-sm">
        <Tv aria-hidden="true" className="size-4 shrink-0" />
        {props.channel ? copy.watch.watchOn(props.channel) : copy.watch.channelNotPosted}
      </p>
      {props.rest ? (
        <p
          className={`mt-1 text-xs font-bold uppercase tracking-wide ${next ? 'text-on-navy/80' : 'text-muted'}`}
        >
          {props.rest}
        </p>
      ) : null}
    </article>
  )
}
