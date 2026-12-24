// Step 4 "Done when", run inside the Workers runtime against a real local D1 (no network: fixtures).
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import nov20 from '../../fixtures/v0/espn-news-2026-11-20.json'
import board from '../../fixtures/v0/board-2026-11-09.json'
import { runIngest } from '#/server/ingest'
import { readDesk } from '#/server/snapshot'
import { deskHandler } from '#/server/api'
import { NOW, count, fakeUpstream, resetDb } from './helpers'

const db = env.DB

/** Runs full passes until the story backlog is in (8 new stories per run), like a few cron minutes. */
async function fill(fetchFn = fakeUpstream().fetchFn) {
  let last
  for (let i = 0; i < 20; i++) {
    last = await runIngest(env, NOW, { all: true, fetchFn })
    if (last.written === 0) break
  }
  return last!
}

beforeEach(() => resetDb(db))

describe('firing the cron fills the database and /api/desk returns a valid snapshot', () => {
  it('fills every source and assembles the desk', async () => {
    const first = await runIngest(env, NOW, { all: true, fetchFn: fakeUpstream().fetchFn })
    expect(first.errors).toEqual([])
    expect(first.queries).toBeLessThanOrEqual(45)          // D1 Free: 50 queries per invocation
    await fill()
    const res = await deskHandler(new Request('https://desk.test/api/desk'), env, 'req-1', { now: () => NOW })
    expect(res.status).toBe(200)
    const snap = await res.json<import('#/lib/types').DeskSnapshot>()
    expect(snap.source).toBe('live')
    expect(snap.team).toMatchObject({ id: '19', record: { w: 7, l: 5, t: 1 }, divisionRank: 1, coach: 'John Harbaugh' })
    expect(snap.games.length).toBe(18)
    expect(snap.roster.length).toBeGreaterThan(50)
    expect(snap.standings?.rows.map((r) => r.teamId)).toEqual(['19', '28', '6', '21'])
    expect(snap.gameFile).toMatchObject({ gameId: '401873130', surface: 'turf', weather: { tempF: 40.8, gustMph: 18.3 } })
    expect(snap.stories.length).toBeGreaterThan(5)
    expect(snap.stories.some((s) => s.lead.outlet === 'ESPN')).toBe(true)
    const giants = snap.stories.find((s) => s.lead.outlet === 'Giants.com')!
    expect(giants.lead).toMatchObject({ url: 'https://www.giants.com/', searchFor: giants.lead.title })
    // Comment text stays server-side (§6.5 injury comments).
    expect(snap.injuries.every((i) => i.note === undefined)).toBe(true)
    expect(res.headers.get('etag')).toMatch(/^"[0-9a-f]{32}-live"$/)
    const again = await deskHandler(new Request('https://desk.test/api/desk', { headers: { 'if-none-match': res.headers.get('etag')! } }), env, 'req-2', { now: () => NOW })
    expect(again.status).toBe(304)
  })
})

describe('write only on change (storage rule 2)', () => {
  it('a second identical run writes nothing', async () => {
    await fill()
    const before = await db.prepare('SELECT etag, generated_at FROM snapshot').first()
    const second = await runIngest(env, NOW, { all: true, fetchFn: fakeUpstream().fetchFn })
    expect(second.written).toBe(0)
    expect(second.changed).toEqual([])
    expect(await db.prepare('SELECT etag, generated_at FROM snapshot').first()).toEqual(before)
  })

  it('a feed answering 304 writes nothing, and the request carried its validators (rule 7)', async () => {
    await fill()
    const up = fakeUpstream((u) => (u.pathname.endsWith('/rss/news') ? { status: 304 } : undefined))
    const r = await runIngest(env, NOW, { only: 'giants-com', fetchFn: up.fetchFn })
    expect(r.written).toBe(0)
    const call = up.calls.find((c) => c.url.includes('giants.com'))!
    expect(call.headers['if-none-match']).toBe('"giants-1"')
    expect(call.headers['user-agent']).toMatch(/^BigBlueWire\/1\.0 .*\/about\)$/)
  })
})

describe('never overwrite good data with nothing (storage rule 3)', () => {
  it('an empty list from upstream leaves the stored list alone', async () => {
    await fill()
    const empty = fakeUpstream((u) => {
      if (u.pathname.endsWith('/teams/19/schedule')) return { body: JSON.stringify({ season: { year: 2026, type: 2 }, byeWeek: 8, events: [] }) }
      if (u.pathname.endsWith('/teams/19/roster')) return { body: JSON.stringify({ athletes: [], coach: [] }) }
    })
    const r = await runIngest(env, NOW, { all: true, fetchFn: empty.fetchFn })
    expect(r.changed).not.toContain('espn-schedule')
    expect(r.changed).not.toContain('espn-roster')
    const { snap } = await readDesk(env, new Date(NOW.getTime() + 60_000))
    expect(snap.games.length).toBe(18)
    expect(snap.roster.length).toBeGreaterThan(50)
  })
})

describe('failures (P2, S13)', () => {
  it('a forced upstream error keeps the last good data, labeled delayed, and records the error once', async () => {
    await fill()
    const down = fakeUpstream((u) => (u.pathname.endsWith('/teams/nyg') ? { status: 500 } : undefined))
    const r1 = await runIngest(env, NOW, { only: 'espn-team', fetchFn: down.fetchFn })
    expect(r1.errors).toEqual(['espn-team:status:500'])
    const r2 = await runIngest(env, NOW, { only: 'espn-team', fetchFn: down.fetchFn })
    expect(r2.written).toBe(0)                                  // rule 5: recorded once
    const { snap } = await readDesk(env, new Date(NOW.getTime() + 60_000))
    expect(snap.source).toBe('delayed')
    expect(snap.team?.name).toBe('New York Giants')
  })

  it('a 429 backs off until Retry-After, and the source sits out meanwhile (rule 7)', async () => {
    await fill()
    const slow = fakeUpstream((u) => (u.pathname.endsWith('/rss/news') ? { status: 429, headers: { 'retry-after': '1200' } } : undefined))
    await runIngest(env, NOW, { only: 'giants-com', fetchFn: slow.fetchFn })
    const row = await db.prepare("SELECT retry_until FROM sources WHERE name = 'giants-com'").first<{ retry_until: string }>()
    expect(row!.retry_until).toBe(new Date(NOW.getTime() + 1_200_000).toISOString())
    const next = fakeUpstream()
    const r = await runIngest(env, new Date(NOW.getTime() + 600_000), { only: 'giants-com', fetchFn: next.fetchFn })
    expect(r.jobs).toEqual([])
    expect(next.calls).toHaveLength(0)
  })

  it('an empty database gives source "empty" and starts one core ingest', async () => {
    const started: Promise<unknown>[] = []
    const res = await deskHandler(new Request('https://desk.test/api/desk'), env, 'req-3', {
      now: () => NOW, waitUntil: (p) => started.push(p), fetchFn: fakeUpstream().fetchFn,
    })
    expect((await res.json<{ source: string }>()).source).toBe('empty')
    expect(started).toHaveLength(1)
    await Promise.all(started)
    expect(await count(db, 'sources')).toBeGreaterThanOrEqual(3)
  })
})

describe('Nov 20 replay through ingest (B14, B15, R3)', () => {
  it('stores 7 stories in 6 clusters', async () => {
    const rosterBody = { roster: board.roster, injuries: [], coach: board.coach }
    await db.prepare("INSERT INTO sources (name, body, hash, ok) VALUES ('espn-roster', ?1, 'seed', 1)").bind(JSON.stringify(rosterBody)).run()
    const articles = nov20.items.map((i) => ({ headline: i.title, type: i.type, published: i.published, links: { web: { href: i.url } }, categories: [] }))
    const up = fakeUpstream((u) => (u.pathname.endsWith('/nfl/news') ? { body: JSON.stringify({ articles }) } : undefined))
    const r = await runIngest(env, new Date('2026-11-20T18:00:00Z'), { only: 'espn-news', fetchFn: up.fetchFn })
    expect(r.errors).toEqual([])
    expect(await count(db, 'stories')).toBe(nov20.checks.rebuildKeeps)
    expect(await count(db, 'clusters')).toBe(6)
    // The http preview link was upgraded, the Skattebo pair grouped, the McCarthy items kept apart.
    const urls = (await db.prepare('SELECT url FROM stories').all<{ url: string }>()).results.map((x) => x.url)
    expect(urls.every((u) => u.startsWith('https://'))).toBe(true)
    const clusterOfEspn = async (espnId: string) =>
      (await db.prepare("SELECT cluster_id FROM stories WHERE url LIKE ?1").bind(`%/id/${espnId}/%`).first<{ cluster_id: string }>())?.cluster_id
    const [a, b] = nov20.checks.clusters['skattebo-backflips']
    expect(await clusterOfEspn(a)).toBe(await clusterOfEspn(b))
    const [m1, m2] = nov20.checks.mustStaySeparate[0]
    expect(await clusterOfEspn(m1)).not.toBe(await clusterOfEspn(m2))
  })
})
