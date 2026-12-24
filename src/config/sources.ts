// Every upstream the desk reads (PROJECT_START §5.5). Fetch only these addresses (S3).
// An outlet is enabled only after its feed, terms and robots.txt were checked (docs/data-sources.md).
import type { Tier } from '#/lib/types'

export type SourceConfig = {
  id: string
  name: string                   // shown next to each title
  kind: 'espn-news' | 'feed'     // feed = RSS 2.0 or Atom
  url: string
  allowedHosts: string[]         // hosts its links may point to; subdomains included (S2)
  tier: Tier
  scope: 'team' | 'mixed'        // team: every item is Giants coverage; mixed: run isGiantsStory()
  everyMinutes: number
  paywall?: boolean
  // 'home': the outlet's terms allow only home-page links. The reader goes to homeUrl and is told
  // to search there for the headline; titles must also be shown unedited (verbatimTitle()).
  link: 'article' | 'home'
  homeUrl?: string
  enabled: boolean
}

export const SOURCES: SourceConfig[] = [
  {
    id: 'espn-news', name: 'ESPN', kind: 'espn-news',
    url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/news?team=nyg&limit=20',
    allowedHosts: ['espn.com'], tier: 'newsroom', scope: 'mixed', everyMinutes: 2, link: 'article', enabled: true,
  },
  {
    // Found on giants.com (RSS 2.0, 100 items). Its terms allow home-page links only and forbid editing
    // the content: links go to the home page with the headline to search for, titles shown verbatim (Wayne, 2026-12-19).
    id: 'giants-com', name: 'Giants.com', kind: 'feed', url: 'https://www.giants.com/rss/news',
    allowedHosts: ['giants.com'], tier: 'official', scope: 'team', everyMinutes: 10,
    link: 'home', homeUrl: 'https://www.giants.com/', enabled: true,
  },
  {
    // Mixed feed (other NFL items appear). Disabled (Wayne, 2026-12-19): its terms bar display on third-party sites without consent.
    id: 'nypost', name: 'New York Post', kind: 'feed', url: 'https://nypost.com/new-york-giants/feed/',
    allowedHosts: ['nypost.com'], tier: 'newsroom', scope: 'mixed', everyMinutes: 10, link: 'article', enabled: false,
  },
  {
    // Mixed (an Eagles item in the Giants category). Disabled until its terms are read: nj.com returns 403 to them.
    id: 'njcom', name: 'NJ.com', kind: 'feed',
    url: 'https://www.nj.com/arc/outboundfeeds/rss/category/giants/?outputType=xml',
    allowedHosts: ['nj.com'], tier: 'newsroom', scope: 'mixed', everyMinutes: 10, link: 'article', enabled: false,
  },
  {
    // Disabled: robots.txt disallows /svc (the feed path) for every agent, and the feed is months stale.
    id: 'nyt', name: 'The New York Times', kind: 'feed',
    url: 'https://www.nytimes.com/svc/collections/v1/publish/https://www.nytimes.com/topic/organization/new-york-giants/rss.xml',
    allowedHosts: ['nytimes.com'], tier: 'newsroom', scope: 'mixed', everyMinutes: 10, paywall: true, link: 'article', enabled: false,
  },
  {
    // All Giants. Disabled until its terms (on pmc.com, not reachable here) are read; robots.txt blocks AI bots by name.
    id: 'bigblueview', name: 'Big Blue View', kind: 'feed', url: 'https://www.bigblueview.com/rss/index.xml',
    allowedHosts: ['bigblueview.com'], tier: 'blog', scope: 'team', everyMinutes: 10, link: 'article', enabled: false,
  },
  {
    // Disabled: HTTP 402 to automated reads, and robots.txt blocks AI bots by name. Not worked around.
    id: 'giantswire', name: 'Giants Wire', kind: 'feed', url: 'https://giantswire.usatoday.com/feed/',
    allowedHosts: ['giantswire.usatoday.com'], tier: 'blog', scope: 'team', everyMinutes: 10, link: 'article', enabled: false,
  },
  {
    // Disabled: this address is 404 and si.com advertises only a site-wide feed, no Giants feed.
    id: 'si-giants', name: 'Sports Illustrated', kind: 'feed', url: 'https://www.si.com/nfl/giants/.rss/full/',
    allowedHosts: ['si.com'], tier: 'blog', scope: 'team', everyMinutes: 10, link: 'article', enabled: false,
  },
  {
    // Mixed (league-wide transaction posts). Disabled until its terms are read: the site links none.
    id: 'pfr', name: 'Pro Football Rumors', kind: 'feed',
    url: 'https://www.profootballrumors.com/new-york-giants-rumors-news/feed',
    allowedHosts: ['profootballrumors.com'], tier: 'blog', scope: 'mixed', everyMinutes: 10, link: 'article', enabled: false,
  },
]

export const sourceById = (id: string): SourceConfig | undefined => SOURCES.find((s) => s.id === id)

/** A story item's tier, by source id or display name (story items carry the display name). */
export const tierOfOutlet = (outlet: string): Tier => SOURCES.find((s) => s.id === outlet || s.name === outlet)?.tier ?? 'blog'
