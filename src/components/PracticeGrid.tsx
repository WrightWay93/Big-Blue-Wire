import { PlayerStatusLine, PlayerStatusRow } from './PlayerStatusRow'
import { copy } from '#/lib/copy'
import type { Participation, PracticeReport, PracticeRow as Row } from '#/lib/types'

// C5: the practice report. A cell shows DNP, limited or full only when the note says so (v0 rule);
// otherwise a dash. Each row carries a short "Noted Sun" tag instead of a sentence (R7).

// Static classes (no inline styles, so a strict CSP needs no style exceptions later).
const cols = ['grid-cols-1', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4', 'grid-cols-5']
const gridCols = (n: number) => cols[Math.min(Math.max(n, 1), 5)]

function Cell({ day, value, today }: { day: string; value: Participation | null; today: boolean }) {
  return (
    <div className={`px-2 py-2 text-center text-sm ${today ? 'bg-chip' : 'bg-paper'}`}>
      <span className="sr-only">{day}: </span>
      {value ? (
        <span className="font-bold uppercase text-ink">{copy.practice.cell[value]}</span>
      ) : (
        <span className="text-muted">
          <span aria-hidden="true">{copy.practice.noReport}</span>
          <span className="sr-only">{copy.practice.noReportLabel}</span>
        </span>
      )}
    </div>
  )
}

export function PracticeRow({ row, days, today }: { row: Row; days: string[]; today?: string }) {
  return (
    <li className="border border-line bg-card px-4 py-3">
      <PlayerStatusLine {...row} />
      <div className={`mt-2 grid gap-px bg-line ${gridCols(days.length)}`}>
        {days.map((d) => (
          <Cell key={d} day={d} value={row.byDay[d] ?? null} today={d === today} />
        ))}
      </div>
    </li>
  )
}

export function PracticeGrid({
  report,
}: {
  report: Pick<PracticeReport, 'days' | 'today' | 'rows' | 'reserve'>
}) {
  const { days, today, rows, reserve } = report
  if (rows.length === 0 && reserve.length === 0) {
    return <p className="border border-line bg-card px-4 py-3 text-sm text-muted">{copy.practice.empty}</p>
  }
  return (
    <div>
      <p className="mb-2 text-sm text-muted">{copy.practice.caption}</p>
      <div className={`grid gap-px bg-line ${gridCols(days.length)}`} aria-hidden="true">
        {days.map((d) => (
          <div
            key={d}
            className={`px-2 py-1 text-center text-xs font-bold uppercase tracking-wide ${
              d === today ? 'bg-navy text-on-navy' : 'bg-chip text-muted'
            }`}
          >
            {d}
          </div>
        ))}
      </div>
      <ul className="mt-2 space-y-2">
        {rows.map((r) => (
          <PracticeRow key={r.playerId} row={r} days={days} today={today} />
        ))}
      </ul>
      {reserve.length > 0 ? (
        <>
          <p className="mt-4 text-xs font-bold uppercase tracking-widest text-muted">{copy.practice.reserve}</p>
          <ul className="mt-2 space-y-2">
            {reserve.map((r) => (
              <PlayerStatusRow key={r.playerId} name={r.name} pos={r.pos} status={r.status} />
            ))}
          </ul>
        </>
      ) : null}
    </div>
  )
}
