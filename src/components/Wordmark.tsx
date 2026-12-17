import { copy } from '#/lib/copy'

// C8: v0's own wire "W" (not a team mark) beside BIG BLUE / WIRE.
// dark: navy tile for the light header. light: light tile for the navy footer.
export function Wordmark({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  const dark = tone === 'dark'
  const text = dark ? 'text-navy' : 'text-on-navy'
  return (
    <span className="inline-flex items-center gap-3">
      <svg viewBox="0 0 64 64" aria-hidden="true" className="size-11 shrink-0">
        <rect width="64" height="64" rx="10" className={dark ? 'fill-navy' : 'fill-on-navy'} />
        <polyline
          points="14,18 25,44 32,26 39,44 50,18"
          className={`fill-none ${dark ? 'stroke-on-navy' : 'stroke-navy'}`}
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="14" y="50" width="36" height="5" className="fill-red" />
      </svg>
      <span className="leading-none">
        <span className={`block font-display text-2xl uppercase tracking-wide sm:text-3xl ${text}`}>
          {copy.site.wordmarkTop}
        </span>
        <span
          className={`mt-0.5 inline-block border-b-4 border-red font-display text-lg uppercase tracking-widest sm:text-xl ${text}`}
        >
          {copy.site.wordmarkBottom}
        </span>
      </span>
    </span>
  )
}
