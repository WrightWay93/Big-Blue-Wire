// Step 4 pure helpers: the cron's due-job math (§5.2), rule 3's merge, rule 7's polite fetching,
// and the archive query parser (S4). The D1-backed paths are tested in tests/workers/.
import { describe, expect, it } from 'vitest'
import type { Game } from '#/lib/types'
import { ESPN_JOBS, allJobs, dueJobs, feedJobs, isDue, liveGame, modeAt } from '#/server/jobs'
import { Budget, mergeKeep } from '#/server/db/store'
import { USER_AGENT, USER_AGENT_NO_URL, retryAfterSeconds, safeFetch } from '#/server/sources/fetch'
import { ftsQuery, parseStoriesQuery } from '#/server/api'

const KICK = '2026-12-20T18:00:00.000Z'
const game = (over: Partial<Game> = {}): Game =>
  ({ kind: 'game', id: 'g1', week: 16, kickoff: KICK, status: 'pre', home: true, opponent: { id: '5', abbr: 'CLE', name: 'Cleveland Browns' }, ...over }) as Game
const at = (iso: string) => new Date(iso)
const job = (id: string) => ESPN_JOBS.find((j) => j.id === id)!

describe('modes and cadences (§5.2)', () => {
  it('is normal far from a game, game-day within 12 h before to 6 h after, live while a game is on', () => {
    expect(modeAt([game()], at('2026-12-19T15:00:00Z'))).toBe('normal')
    expect(modeAt([game()], at('2026-12-20T06:30:00Z'))).toBe('game-day')
    expect(modeAt([game()], at('2026-12-20T17:55:00Z'))).toBe('live')            // 10 min before kickoff
    expect(modeAt([game({ status: 'in' })], at('2026-12-21T03:00:00Z'))).toBe('live') // overtime runs long
    expect(modeAt([game({ status: 'post' })], at('2026-12-20T20:00:00Z'))).toBe('game-day')
    expect(liveGame([game({ status: 'postponed' })], at(KICK))).toBeUndefined()
  })

  it('runs each job on its own minute', () => {
    const minute = (m: number) => Date.parse('2026-12-19T15:00:00Z') + m * 60_000
    expect(isDue(job('espn-news'), 'normal', minute(0))).toBe(true)
    expect(isDue(job('espn-news'), 'normal', minute(1))).toBe(false)
    expect(isDue(job('espn-team'), 'normal', minute(1))).toBe(true)
    expect(isDue(job('espn-team'), 'normal', minute(31))).toBe(false)
    expect(isDue(job('espn-team'), 'game-day', minute(31))).toBe(true)
    expect(isDue(job('espn-live'), 'normal', minute(0))).toBe(false)              // off outside game day
    expect(isDue(job('espn-live'), 'live', minute(7))).toBe(true)                 // every minute live
  })

  it('keeps the hourly jobs spread so a normal minute runs few jobs (CPU and subrequest budget)', () => {
    const start = Date.parse('2026-12-19T15:00:00Z')
    for (let m = 0; m < 60; m++) {
      const due = dueJobs([game()], new Date(start + m * 60_000))
      expect(due.length).toBeLessThanOrEqual(4)
    }
  })

  it('every enabled feed runs once every 10 minutes', () => {
    for (const f of feedJobs()) expect(f.cadence).toEqual({ normal: 10, 'game-day': 10, live: 10 })
    const start = Date.parse('2026-12-19T15:00:00Z')
    const runs = new Map<string, number>()
    for (let m = 0; m < 60; m++)
      for (const j of dueJobs([], new Date(start + m * 60_000))) if (j.id.startsWith('feed:')) runs.set(j.id, (runs.get(j.id) ?? 0) + 1)
    for (const f of feedJobs()) expect(runs.get(f.id)).toBe(6)
  })

  it('an admin refresh runs all jobs, one source, or the core three', () => {
    expect(dueJobs([], at(KICK), { all: true })).toHaveLength(allJobs().length)
    expect(dueJobs([], at(KICK), { only: 'giants-com' }).map((j) => j.id)).toEqual(['feed:giants-com'])
    expect(dueJobs([], at(KICK), { core: true }).map((j) => j.id)).toEqual(['espn-news', 'espn-team', 'espn-schedule'])
  })
})

describe('rule 3: never overwrite good data with nothing', () => {
  it('keeps previous values for missing fields and for emptied protected lists', () => {
    const prev = { team: 'NYG', games: [1, 2], notes: ['a'], coach: 'Harbaugh' }
    const next = { team: 'NYG', games: [], notes: [], coach: undefined as unknown as string }
    expect(mergeKeep(prev, next, ['games'])).toEqual({ team: 'NYG', games: [1, 2], notes: [], coach: 'Harbaugh' })
    expect(mergeKeep(undefined, next)).toBe(next)
    expect(mergeKeep({ a: 1 }, { a: 2, b: null })).toEqual({ a: 2, b: null })      // new keys pass through
  })

  it('the D1 budget refuses work past 45 queries', () => {
    const b = new Budget()
    expect(b.spend(40)).toBe(true)
    expect(b.left).toBe(5)
    expect(b.spend(6)).toBe(false)
    expect(b.left).toBe(5)
  })
})

describe('rule 7: polite fetching', () => {
  const target = (over = {}) => ({ url: 'https://www.giants.com/rss/news', hosts: ['giants.com'], maxBytes: 1_000_000, ...over })

  it('sends validators and the User-Agent; a 304 is a success with no body', async () => {
    let sent: Headers | undefined
    const r = await safeFetch(target({ etag: '"e1"', lastModified: 'Sat, 19 Dec 2026 10:00:00 GMT' }), async (_u, init) => {
      sent = new Headers(init.headers)
      return new Response(null, { status: 304 })
    })
    expect(r).toMatchObject({ ok: true, notModified: true, status: 304, text: '' })
    expect(sent!.get('if-none-match')).toBe('"e1"')
    expect(sent!.get('if-modified-since')).toBe('Sat, 19 Dec 2026 10:00:00 GMT')
    expect(sent!.get('user-agent')).toBe(USER_AGENT)
  })

  it('returns the new validators on a 200, and ESPN gets the name-only User-Agent', async () => {
    let ua = ''
    const r = await safeFetch(target({ userAgent: USER_AGENT_NO_URL }), async (_u, init) => {
      ua = new Headers(init.headers).get('user-agent') ?? ''
      return new Response('<rss/>', { headers: { etag: '"e2"', 'last-modified': 'Sun, 20 Dec 2026 10:00:00 GMT' } })
    })
    expect(r).toMatchObject({ ok: true, notModified: false, etag: '"e2"', lastModified: 'Sun, 20 Dec 2026 10:00:00 GMT' })
    expect(ua).toBe('BigBlueWire/1.0 (unofficial Giants news desk)')
    expect(ua).not.toMatch(/https?:/)
  })

  it('a 429 or 503 reports how long to back off', async () => {
    const r = await safeFetch(target(), async () => new Response('', { status: 429, headers: { 'retry-after': '120' } }))
    expect(r).toMatchObject({ ok: false, error: 'status', detail: '429', retryAfterSec: 120 })
    const plain = await safeFetch(target(), async () => new Response('', { status: 500 }))
    expect(plain).not.toHaveProperty('retryAfterSec')
  })

  it('reads Retry-After as seconds or a date, clamped to 1 min – 6 h', () => {
    const now = Date.parse('2026-12-19T15:00:00Z')
    expect(retryAfterSeconds(null)).toBe(600)
    expect(retryAfterSeconds('5')).toBe(60)
    expect(retryAfterSeconds('999999')).toBe(6 * 3600)
    expect(retryAfterSeconds('Sat, 19 Dec 2026 15:30:00 GMT', now)).toBe(1800)
    expect(retryAfterSeconds('soon')).toBe(600)
  })
})

describe('S4: archive query input', () => {
  const parse = (qs: string) => parseStoriesQuery(new URL(`https://desk.test/api/stories${qs}`))

  it('quotes every search term so FTS operators are plain words', () => {
    expect(ftsQuery('giants OR jets')).toBe('"giants" "OR" "jets"')
    expect(ftsQuery('NEAR( * ^title:x')).toBe('"NEAR(" "*" "^title:x"')
    expect(ftsQuery('say "hi"')).toBe('"say" "hi"')
    expect(ftsQuery('"')).toBeNull()
    expect(ftsQuery('a b c d e f g h i j')?.split(' ')).toHaveLength(8)
    expect(ftsQuery('ｇｉａｎｔｓ')).toBe('"giants"')                                  // NFKC folds full-width
  })

  it('accepts only known parameters with valid values', () => {
    expect(parse('')).toEqual({ limit: 50 })
    expect(parse('?q=dart&topic=injury&outlet=espn-news&limit=10&before=2026-12-01')).toEqual({
      q: 'dart', topic: 'injury', outlet: 'espn-news', limit: 10, before: '2026-12-01T00:00:00.000Z',
    })
    for (const bad of ['?q=a', `?q=${'x'.repeat(61)}`, '?topic=x', '?outlet=x', '?limit=0', '?limit=1.5', '?before=nope', '?x=1', '?limit=1&limit=2'])
      expect(parse(bad), bad).toBeNull()
  })
})
