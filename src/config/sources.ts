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
  enabled: boolean
}

export const SOURCES: SourceConfig[] = [
  {
    id: 'espn-news', name: 'ESPN', kind: 'espn-news',
    url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/news?team=nyg&limit=20',
    allowedHosts: ['espn.com'], tier: 'newsroom', scope: 'mixed', everyMinutes: 2, enabled: true,
  },
  {
    // No feed is listed in the directories; this address is a guess until checked on giants.com.
    id: 'giants-com', name: 'Giants.com', kind: 'feed', url: 'https://www.giants.com/rss/news',
    allowedHosts: ['giants.com'], tier: 'official', scope: 'team', everyMinutes: 10, enabled: false,
  },
  {
    id: 'nypost', name: 'New York Post', kind: 'feed', url: 'https://nypost.com/new-york-giants/feed/',
    allowedHosts: ['nypost.com'], tier: 'newsroom', scope: 'team', everyMinutes: 10, enabled: false,
  },
  {
    id: 'njcom', name: 'NJ.com', kind: 'feed',
    url: 'https://www.nj.com/arc/outboundfeeds/rss/category/giants/?outputType=xml',
    allowedHosts: ['nj.com'], tier: 'newsroom', scope: 'team', everyMinutes: 10, enabled: false,
  },
  {
    id: 'nyt', name: 'The New York Times', kind: 'feed',
    url: 'https://www.nytimes.com/svc/collections/v1/publish/https://www.nytimes.com/topic/organization/new-york-giants/rss.xml',
    allowedHosts: ['nytimes.com'], tier: 'newsroom', scope: 'team', everyMinutes: 10, paywall: true, enabled: false,
  },
  {
    id: 'bigblueview', name: 'Big Blue View', kind: 'feed', url: 'https://www.bigblueview.com/rss/index.xml',
    allowedHosts: ['bigblueview.com'], tier: 'blog', scope: 'team', everyMinutes: 10, enabled: false,
  },
  {
    id: 'giantswire', name: 'Giants Wire', kind: 'feed', url: 'https://giantswire.usatoday.com/feed/',
    allowedHosts: ['giantswire.usatoday.com'], tier: 'blog', scope: 'team', everyMinutes: 10, enabled: false,
  },
  {
    id: 'si-giants', name: 'Sports Illustrated', kind: 'feed', url: 'https://www.si.com/nfl/giants/.rss/full/',
    allowedHosts: ['si.com'], tier: 'blog', scope: 'team', everyMinutes: 10, enabled: false,
  },
  {
    id: 'pfr', name: 'Pro Football Rumors', kind: 'feed',
    url: 'https://www.profootballrumors.com/new-york-giants-rumors-news/feed',
    allowedHosts: ['profootballrumors.com'], tier: 'blog', scope: 'mixed', everyMinutes: 10, enabled: false,
  },
]

export const sourceById = (id: string): SourceConfig | undefined => SOURCES.find((s) => s.id === id)
