// C9: decorative and aria-hidden (§6.4). Items render once, plus a clone for the seamless loop;
// the clone is hidden when motion is reduced (styles.css). Never carries a headline title (R10).
export function Ticker({ items }: { items: string[] }) {
  if (items.length === 0) return null
  const run = (clone: boolean) => (
    <ul className="flex shrink-0 motion-reduce:shrink motion-reduce:flex-wrap" {...(clone ? { 'data-clone': '' } : {})}>
      {items.map((item, i) => (
        <li key={i} className="flex items-center px-4 py-2 text-sm font-semibold tracking-wide">
          <span>{item}</span>
          <span aria-hidden="true" className="pl-8 text-red-on-navy">
            /
          </span>
        </li>
      ))}
    </ul>
  )
  return (
    <div className="ticker" aria-hidden="true">
      <div className="ticker-track">
        {run(false)}
        {run(true)}
      </div>
    </div>
  )
}
