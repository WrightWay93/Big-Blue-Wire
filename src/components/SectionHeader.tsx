// C1: section title over a navy rule, with an optional right-hand kicker.
export function SectionHeader({
  title,
  kicker,
  id,
  level = 2,
}: {
  title: string
  kicker?: string
  id?: string
  level?: 2 | 3
}) {
  const H = level === 2 ? 'h2' : 'h3'
  return (
    <div className="mb-4 flex items-end justify-between gap-4 border-b border-navy pb-2">
      <H id={id} className="font-display text-2xl uppercase tracking-wide text-navy">
        {title}
      </H>
      {kicker ? (
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{kicker}</p>
      ) : null}
    </div>
  )
}
