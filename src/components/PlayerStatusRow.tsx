import { copy } from '#/lib/copy'
import { formatWeekday } from '#/lib/format'

// C7: name, position, status. Body part and note date only; the feed's comment is not shown (§3.4).
export type PlayerStatus = {
  name: string
  pos: string
  status: string
  body?: string
  notedAt?: string
}

/** The name/status line, shared by the status row and the practice row (C5). */
export function PlayerStatusLine({ name, pos, status, body, notedAt }: PlayerStatus) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <p>
        <span className="font-semibold">{name}</span> <span className="text-sm text-muted">{pos}</span>
        {body ? <span className="text-sm text-muted"> · {body}</span> : null}
      </p>
      <p className="shrink-0 text-right">
        <span className="text-xs font-bold uppercase text-red">{status}</span>
        {notedAt ? (
          <span className="block text-xs text-muted">{copy.practice.noted(formatWeekday(notedAt))}</span>
        ) : null}
      </p>
    </div>
  )
}

export function PlayerStatusRow(props: PlayerStatus) {
  return (
    <li className="border-b border-line pb-2">
      <PlayerStatusLine {...props} />
    </li>
  )
}
