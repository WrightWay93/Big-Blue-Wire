import type { ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Kicker } from './Kicker'
import { copy } from '#/lib/copy'
import type { Story, StoryItem } from '#/lib/types'

// C3: one story, linked to its lead outlet, with the outlet name, a paywall tag where set and
// "+N more" coverage. Titles are rendered as text, never markup (S1). Links open on the source.
export type StorySize = 'lead' | 'card' | 'row'

const titleSize: Record<StorySize, string> = {
  lead: 'text-4xl sm:text-5xl',
  card: 'text-2xl',
  row: 'text-xl',
}

/** Only https links are rendered as links; anything else shows as plain text.
 *  Step 3's allowedLink() adds the per-source host check (S2). */
export function httpsHref(url: string): string | null {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}

function OutletLink({
  item,
  className,
  arrow = false,
  children,
}: {
  item: StoryItem
  className: string
  arrow?: boolean
  children: ReactNode
}) {
  const href = httpsHref(item.url)
  if (!href) return <span className={className}>{children}</span>
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {children}
      {arrow ? <ArrowUpRight aria-hidden="true" className="ml-1 inline size-[0.6em] align-baseline" /> : null}
      <span className="sr-only">
        {' '}({item.searchFor ? copy.stories.opensHome(item.outlet) : copy.stories.opensOn(item.outlet)})
      </span>
    </a>
  )
}

/** For outlets that allow home-page links only (Giants.com): what to search for once there. */
function SearchHint({ item }: { item: StoryItem }) {
  return (
    <p className="mt-1 text-sm text-muted">
      {copy.stories.searchFor(item.outlet)} <q className="font-semibold text-ink">{item.searchFor}</q>
    </p>
  )
}

export function StoryLink({
  story,
  size,
  kicker,
  level = 3,
}: {
  story: Story
  size: StorySize
  kicker?: string
  level?: 2 | 3
}) {
  const H = level === 2 ? 'h2' : 'h3'
  const more = story.coverage.length
  return (
    <article>
      {kicker ? <Kicker>{kicker}</Kicker> : null}
      <H className="mt-2">
        <OutletLink
          item={story.lead}
          arrow
          className={`block font-display uppercase leading-none tracking-tight text-navy outline-red outline-offset-4 hover:text-red focus-visible:outline-2 ${titleSize[size]}`}
        >
          {story.lead.title}
        </OutletLink>
      </H>
      {story.lead.searchFor ? <SearchHint item={story.lead} /> : null}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        <span className="font-semibold text-ink">{story.lead.outlet}</span>
        {story.video ? (
          <span className="text-xs font-bold uppercase tracking-wide">{copy.stories.video}</span>
        ) : null}
        {story.paywall ? (
          <span className="border border-line bg-chip px-1.5 text-xs font-bold uppercase tracking-wide text-ink">
            {copy.stories.paywall}
          </span>
        ) : null}
        {more > 0 ? (
          <details>
            <summary className="inline-flex min-h-11 items-center font-semibold text-red outline-red outline-offset-2 focus-visible:outline-2">
              {copy.stories.moreCoverage(more)}
            </summary>
            <ul aria-label={copy.stories.coverageLabel} className="mb-2 space-y-1">
              {story.coverage.map((item) => (
                <li key={`${item.url} ${item.title}`}>
                  <OutletLink
                    item={item}
                    className="inline-flex min-h-11 items-center gap-1 text-ink underline-offset-2 outline-red outline-offset-2 hover:text-red hover:underline focus-visible:outline-2"
                  >
                    <span className="font-semibold">{item.outlet}</span>
                    <span>· {item.title}</span>
                  </OutletLink>
                  {item.searchFor ? <SearchHint item={item} /> : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </article>
  )
}
