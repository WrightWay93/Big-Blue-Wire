import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  canonicalUrl, clusterOf, isGiantsStory, namedPlayers, pickLead, rankStories, rosterNameWords,
  selectFront, storyHeat, storyTopic, type ClusterItem,
} from '#/lib/stories'
import type { Story, StoryItem, Tier } from '#/lib/types'

const board = JSON.parse(readFileSync(new URL('../fixtures/v0/board-2026-11-09.json', import.meta.url), 'utf8'))
const news = JSON.parse(readFileSync(new URL('../fixtures/v0/espn-news-2026-11-20.json', import.meta.url), 'utf8'))
const roster: { id: string; name: string }[] = board.roster.map((p: { id: string; name: string }) => ({ id: p.id, name: p.name }))
const ctx = { roster, coach: board.coach as string }
const nameWords = rosterNameWords(roster, ctx.coach)

type NewsItem = { espnId: string; title: string; url: string; published: string; expected: { keep: boolean; url?: string; cluster?: string } }
const items: NewsItem[] = news.items

describe('Nov 20 ESPN pull (B14, B15, R3)', () => {
  it('keeps exactly the expected 7 of 20', () => {
    const decisions = items.map((i) => isGiantsStory(i.title, ctx))
    items.forEach((i, n) => expect([i.title, decisions[n]]).toEqual([i.title, i.expected.keep]))
    expect(decisions.filter(Boolean)).toHaveLength(news.checks.rebuildKeeps)
  })

  it('upgrades the http preview link instead of dropping it', () => {
    const upgraded = items.filter((i) => i.expected.url)
    expect(upgraded).toHaveLength(1)
    for (const i of upgraded) expect(canonicalUrl(i.url)).toBe(i.expected.url)
  })

  it('groups the Skattebo backflip items and keeps the McCarthy items apart', () => {
    const kept = items.filter((i) => i.expected.keep)
    const stories: { id: string; items: ClusterItem[] }[] = []
    const storyOf = new Map<string, string>()
    for (const i of [...kept].sort((a, b) => a.published.localeCompare(b.published))) {
      const ci: ClusterItem = { url: canonicalUrl(i.url)!, title: i.title, publishedAt: i.published, playerIds: namedPlayers(i.title, roster) }
      const id = clusterOf(ci, stories, nameWords)
      if (id) {
        stories.find((s) => s.id === id)!.items.push(ci)
        storyOf.set(i.espnId, id)
      } else {
        stories.push({ id: i.espnId, items: [ci] })
        storyOf.set(i.espnId, i.espnId)
      }
    }
    const [a, b] = news.checks.clusters['skattebo-backflips']
    expect(storyOf.get(a)).toBe(storyOf.get(b))
    for (const [x, y] of news.checks.mustStaySeparate) expect(storyOf.get(x)).not.toBe(storyOf.get(y))
    expect(stories).toHaveLength(6)
  })
})

describe('isGiantsStory edge cases (B14)', () => {
  it('drops the San Francisco Giants in a mixed feed', () => {
    expect(isGiantsStory('San Francisco Giants sign veteran reliever', ctx)).toBe(false)
    expect(isGiantsStory('Yomiuri Giants win Japan Series', ctx)).toBe(false)
  })
  it('keeps a title naming both clubs when the NFL Giants are there too', () => {
    expect(isGiantsStory('San Francisco Giants and New York Giants share a stadium name joke', ctx)).toBe(true)
  })
  it('drops a roundup tagged with every team, keeps a two-team item tagged Giants', () => {
    const all = Array.from({ length: 32 }, (_, i) => String(i + 1))
    expect(isGiantsStory('Week 15 power rankings', ctx, { teamIds: all, athleteIds: [] })).toBe(false)
    expect(isGiantsStory('Jaguars-visitor preview', ctx, { teamIds: ['30', '19'], athleteIds: [] })).toBe(true)
  })
  it('matches the head coach', () => {
    expect(isGiantsStory('Harbaugh on the short week', ctx)).toBe(false) // surname alone: coach needs full name
    expect(isGiantsStory('John Harbaugh on the short week', ctx)).toBe(true)
  })
  it('blocks a surname preceded by a different first name', () => {
    expect(isGiantsStory("Tom Skattebo wins the county fair", ctx)).toBe(false)
    expect(isGiantsStory('Skattebo cleared for Sunday', ctx)).toBe(true)
  })
})

describe('canonicalUrl (B15)', () => {
  it('strips tracking, fragments and AMP', () => {
    expect(canonicalUrl('http://nypost.com/2026/12/01/a/?utm_source=rss&utm_medium=feed#comments')).toBe('https://nypost.com/2026/12/01/a/')
    expect(canonicalUrl('https://nypost.com/2026/12/01/a/amp/')).toBe('https://nypost.com/2026/12/01/a/')
    expect(canonicalUrl('https://www.nj.com/giants/2026/12/x.html?outputType=amp')).toBe('https://www.nj.com/giants/2026/12/x.html')
    expect(canonicalUrl('https://www.espn.com/nfl/preview?gameId=401873069')).toBe('https://www.espn.com/nfl/preview?gameId=401873069')
    expect(canonicalUrl('javascript:alert(1)')).toBeNull()
  })
})

const tiers: Record<string, Tier> = { 'Giants.com': 'official', ESPN: 'newsroom', 'New York Post': 'newsroom', 'Big Blue View': 'blog', 'Pro Football Rumors': 'blog' }
const tierOf = (o: string) => tiers[o] ?? 'blog'
const item = (outlet: string, title: string, at: string, url = `https://x.example/${outlet}/${at}`): StoryItem => ({ outlet, title, url, publishedAt: at })

const story = (id: string, items: StoryItem[], extra: Partial<Story> = {}): Story => {
  const { lead, coverage } = pickLead(items, tierOf)
  const playerIds = namedPlayers(lead.title, roster)
  return {
    id, lead, coverage, topic: storyTopic(lead.title, playerIds), playerIds,
    publishedAt: items.map((i) => i.publishedAt).sort()[0],
    updatedAt: items.map((i) => i.publishedAt).sort().at(-1)!,
    video: false, paywall: false, ...extra,
  }
}

describe('storyTopic (B17)', () => {
  it('needs a status word and a Giants name for injury', () => {
    expect(storyTopic("Giants RB Cam Skattebo to nix backflips in wake of Aidan Hutchinson's injury", namedPlayers("Giants RB Cam Skattebo to nix backflips in wake of Aidan Hutchinson's injury", roster))).not.toBe('injury')
    expect(storyTopic('Cam Skattebo (hamstring) ruled out vs. Commanders', namedPlayers('Cam Skattebo (hamstring) ruled out vs. Commanders', roster))).toBe('injury')
  })
  it('follows the precedence', () => {
    expect(storyTopic('Giants trade for a pass rusher', [])).toBe('trade')
    expect(storyTopic('Giants agree to contract extension with kicker', [])).toBe('contract')
    expect(storyTopic('Giants sign WR to practice squad', [])).toBe('roster')
    expect(storyTopic('Giants interview defensive coordinator candidate', [])).toBe('coaching')
    expect(storyTopic('Mock draft: Giants pick a tackle', [])).toBe('draft')
    expect(storyTopic('Jaguars visit the Giants in a matchup of two unexpected division leaders', [])).toBe('game')
    expect(storyTopic('Giants schedule turns tough', [])).toBe('other')
  })
})

describe('storyHeat (B17)', () => {
  it('is buzz for a hedged rumor from a blog only', () => {
    const s = story('r', [item('Big Blue View', 'Giants could trade for a cornerback', '2026-12-01T10:00:00Z')])
    expect(storyHeat(s, { tierOf })).toBe('buzz')
  })
  it('is reported for an unhedged newsroom title', () => {
    const s = story('r', [item('New York Post', 'Giants trade for veteran cornerback', '2026-12-01T10:00:00Z')])
    expect(storyHeat(s, { tierOf })).toBe('reported')
  })
  it('is confirmed with an official item or a roster move', () => {
    const s = story('r', [item('Giants.com', 'Giants sign kicker', '2026-12-01T10:00:00Z')])
    expect(storyHeat(s, { tierOf })).toBe('confirmed')
    const t = story('t', [item('Big Blue View', 'Giants might sign Cam Skattebo to an extension', '2026-12-01T10:00:00Z')])
    expect(storyHeat(t, { tierOf, confirmedPlayerIds: new Set(t.playerIds) })).toBe('confirmed')
  })
  it('is undefined outside rumor topics', () => {
    expect(storyHeat(story('g', [item('ESPN', 'Giants beat Eagles', '2026-12-01T10:00:00Z')]), { tierOf })).toBeUndefined()
  })
})

describe('the same story from two outlets', () => {
  it('becomes one story with two items, led by the higher tier', () => {
    const a: ClusterItem = { url: 'https://www.bigblueview.com/a', title: 'Giants claim linebacker off waivers from Bears', publishedAt: '2026-12-01T10:00:00Z', playerIds: [] }
    const b: ClusterItem = { url: 'https://nypost.com/b', title: 'Giants claim Bears linebacker off waivers', publishedAt: '2026-12-01T12:00:00Z', playerIds: [] }
    expect(clusterOf(b, [{ id: 's1', items: [a] }], nameWords)).toBe('s1')
    const s = story('s1', [item('Big Blue View', a.title, a.publishedAt), item('New York Post', b.title, b.publishedAt)])
    expect(s.lead.outlet).toBe('New York Post')
    expect(s.coverage).toHaveLength(1)
  })
  it('stays separate past 48 hours', () => {
    const a: ClusterItem = { url: 'https://a/1', title: 'Giants claim linebacker off waivers', publishedAt: '2026-12-01T10:00:00Z', playerIds: [] }
    const b: ClusterItem = { url: 'https://b/2', title: 'Giants claim linebacker off waivers', publishedAt: '2026-12-04T10:00:00Z', playerIds: [] }
    expect(clusterOf(b, [{ id: 's1', items: [a] }], nameWords)).toBeNull()
  })
})

describe('rankStories and selectFront (R3)', () => {
  const now = new Date('2026-12-01T12:00:00Z')
  const s1 = story('old', [item('ESPN', 'Giants schedule turns tough', '2026-11-30T00:00:00Z')])
  const s2 = story('fresh', [item('Big Blue View', 'Giants film room', '2026-12-01T11:00:00Z')])
  const s3 = story('wide', [item('ESPN', 'Giants beat Eagles', '2026-12-01T06:00:00Z'), item('New York Post', 'Giants top Eagles', '2026-12-01T07:00:00Z'), item('Big Blue View', 'Giants down Eagles', '2026-12-01T08:00:00Z')])
  const s4 = story('rumor', [item('Pro Football Rumors', 'Giants could trade for a corner', '2026-12-01T09:00:00Z')])
  it('is deterministic and weighs recency, tier and spread', () => {
    const r = rankStories([s1, s2, s3, s4], now, false, tierOf).map((s) => s.id)
    expect(r).toEqual(['wide', 'fresh', 'rumor', 'old'])
    expect(rankStories([s4, s3, s2, s1], now, false, tierOf).map((s) => s.id)).toEqual(r)
  })
  it('boosts game and injury stories on game day', () => {
    const r = rankStories([s2, s3], new Date('2026-12-01T20:00:00Z'), true, tierOf).map((s) => s.id)
    expect(r[0]).toBe('wide')
  })
  it('never repeats a story on the front, and rumors only take rumor topics', () => {
    const f = selectFront(rankStories([s1, s2, s3, s4], now, false, tierOf), { cards: 3, rumors: 4, wire: 10 })
    const ids = [f.lead!.id, ...f.cards.map((s) => s.id), ...f.rumors.map((s) => s.id), ...f.wire.map((s) => s.id)]
    expect(new Set(ids).size).toBe(ids.length)
    expect(f.rumors.map((s) => s.id)).toEqual(['rumor'])
    expect(ids).toHaveLength(4)
  })
})
