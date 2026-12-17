// C6: one number with its label. The caller formats the value through format.ts.
export function StatTile({
  label,
  value,
  sub,
  tone = 'card',
}: {
  label: string
  value: string
  sub?: string
  tone?: 'card' | 'navy'
}) {
  const navy = tone === 'navy'
  return (
    <div className={navy ? 'bg-navy px-3 py-3 text-on-navy' : 'bg-card px-3 py-3'}>
      <p
        className={`text-xs font-semibold uppercase tracking-wide ${navy ? 'text-on-navy/80' : 'text-muted'}`}
      >
        {label}
      </p>
      <p
        className={`font-display tabular-nums ${navy ? 'text-4xl tracking-wide' : 'text-3xl text-navy'}`}
      >
        {value}
      </p>
      {sub ? (
        <p className={`text-sm ${navy ? 'text-on-navy/80' : 'text-muted'}`}>{sub}</p>
      ) : null}
    </div>
  )
}
