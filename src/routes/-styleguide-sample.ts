// Sample data for /styleguide only (Step 2). Shaped from v0's board (fixtures/v0/board-2026-11-09.json):
// real ESPN titles and links from that board; the extra coverage outlets are clearly marked samples
// on example.com. Pages never read this file; they read DeskSnapshot. See docs/decisions.md.
import type { PracticeReport, Record3, Story } from '#/lib/types'
import type { PlayerStatus } from '#/components/PlayerStatusRow'

export const record: Record3 = { w: 5, l: 2, t: 1 }
export const nextKickoff = '2026-11-13T01:15:00Z' // Wk 10, Thu vs Commanders
export const septemberKickoff = '2026-09-14T00:20:00Z' // Wk 1, Sun night vs Cowboys (EDT)

export const leadStory: Story = {
  id: 'sample-lead',
  lead: {
    outlet: 'ESPN',
    title: 'Winston, McCarthy lead Giants past Eagles in Week 9',
    url: 'https://www.espn.com/video/clip/_/id/50428599/winston-mccarthy-lead-giants-eagles-week-9',
    publishedAt: '2026-11-09T02:26:00Z',
  },
  coverage: [
    {
      outlet: 'Sample outlet B',
      title: 'Sample coverage of the same game from a second outlet',
      url: 'https://example.com/b/week-9',
      publishedAt: '2026-11-09T03:10:00Z',
    },
    {
      outlet: 'Sample outlet C',
      title: 'Sample coverage of the same game from a third outlet',
      url: 'https://example.com/c/week-9',
      publishedAt: '2026-11-09T02:50:00Z',
    },
  ],
  topic: 'game',
  playerIds: [],
  publishedAt: '2026-11-09T02:26:00Z',
  updatedAt: '2026-11-09T03:10:00Z',
  video: true,
  paywall: false,
}

const single = (id: string, title: string, url: string, extra: Partial<Story> = {}): Story => ({
  id,
  lead: { outlet: 'ESPN', title, url, publishedAt: '2026-11-09T00:44:00Z' },
  coverage: [],
  topic: 'other',
  playerIds: [],
  publishedAt: '2026-11-09T00:44:00Z',
  updatedAt: '2026-11-09T00:44:00Z',
  video: false,
  paywall: false,
  ...extra,
})

export const cardStory = single(
  'sample-card',
  "Giants QB J.J. McCarthy says he'll be fine after big hit injures hip",
  'https://www.espn.com/nfl/story/_/id/50427263/giants-qb-jj-mccarthy-says-fine-big-hit-injures-hip',
  { topic: 'injury', paywall: true },
)

export const rowStory = single(
  'sample-row',
  "John Harbaugh: Giants did pull offer for Jonathan Taylor but 'things do change'",
  'https://www.espn.com/nfl/story/_/id/50426855/john-harbaugh-says-giants-did-pull-offer-jonathan-taylor-things-do-change',
  { topic: 'trade', heat: 'reported' },
)

/** S1: a title carrying markup must show as text, never run. */
export const hostileStory = single(
  'sample-hostile',
  '<script>alert("x")</script><img src=x onerror=alert(1)> Giants & "quotes"',
  'https://www.espn.com/nfl/story/_/id/0/sample',
)

/** A javascript: link must not become a link. */
export const badLinkStory = single('sample-bad-link', 'A story whose link is not https', 'javascript:alert(1)')

const noted = '2026-11-08T17:00:00Z' // Sun, Nov 8
export const practice: PracticeReport = {
  gameId: '401873052',
  days: ['Mon', 'Tue', 'Wed'],
  today: 'Tue',
  rows: [
    {
      playerId: '4696981', name: 'Cam Skattebo', pos: 'RB', status: 'Out', body: 'Hamstring',
      notedAt: noted, byDay: { Mon: 'DNP', Tue: 'LP', Wed: null },
    },
    {
      playerId: '4590292', name: 'Thomas Fidone II', pos: 'TE', status: 'Out', body: "Coach's Decision",
      notedAt: noted, byDay: { Mon: 'FP', Tue: null, Wed: null },
    },
  ],
  reserve: [
    {
      playerId: '4243389', name: 'Calvin Austin III', pos: 'WR', status: 'Injured Reserve',
      notedAt: noted, byDay: {},
    },
  ],
}

export const teams = { wsh: 'Commanders', wshAbbr: 'WSH', dal: 'Cowboys', phi: 'Eagles' }
export const networks = { prime: 'Prime Video', cbs: 'CBS', nbc: 'NBC' }
export const lastScore = '19–11'
export const stamp = '2026-11-20T20:42:00Z'
export const rates = { pointsPerGame: 23.3, passYards: 1702, rushYards: 817, takeaways: 9, sacks: 9, turnoverMargin: -2 }
export const statusRows: PlayerStatus[] = [
  { name: 'Paulson Adebo', pos: 'CB', status: 'Day To Day', notedAt: noted },
  { name: 'Calvin Austin III', pos: 'WR', status: 'Injured Reserve' },
]
