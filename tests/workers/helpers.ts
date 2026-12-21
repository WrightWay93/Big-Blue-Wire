// Shared helpers for the Workers-runtime tests: a fake upstream that serves the captured fixtures by
// URL (no network), and a database reset between tests.
import team from '../../fixtures/espn/team.json?raw'
import schedule from '../../fixtures/espn/schedule.json?raw'
import roster from '../../fixtures/espn/roster.json?raw'
import standings from '../../fixtures/espn/standings.json?raw'
import statistics from '../../fixtures/espn/statistics.json?raw'
import depth from '../../fixtures/espn/depthcharts.json?raw'
import news from '../../fixtures/espn/news.json?raw'
import injuryList from '../../fixtures/espn/core-team-injuries.json?raw'
import injuryDetail from '../../fixtures/espn/core-injury-detail.json?raw'
import summary from '../../fixtures/espn/summary-401873130.json?raw'
import venue from '../../fixtures/espn/core-venue-3839.json?raw'
import giantsFeed from '../../fixtures/feeds/giants-com.xml?raw'
import geocode from '../../fixtures/weather/geocode-07073.json?raw'
import forecast from '../../fixtures/weather/forecast-metlife.json?raw'
import { ensureSchema } from '#/server/db/migrate'
import { resetMemo } from '#/server/snapshot'

/** The fixtures were captured 2026-12-19; the next game (CLE at MetLife) kicks off 2026-12-20 18:00 UTC. */
export const NOW = new Date('2026-12-19T15:00:00.000Z')

export type Reply = { status?: number; body?: string; headers?: Record<string, string> }
export type Route = (url: URL, init: RequestInit) => Reply | undefined

const FIXTURES: [RegExp, string][] = [
  [/\/teams\/nyg$/, team],
  [/\/teams\/19\/schedule$/, schedule],
  [/\/teams\/19\/roster$/, roster],
  [/\/apis\/v2\/sports\/football\/nfl\/standings$/, standings],
  [/\/teams\/\d+\/statistics$/, statistics],
  [/\/teams\/19\/depthcharts$/, depth],
  [/\/nfl\/news$/, news],
  [/\/teams\/19\/injuries$/, injuryList],
  [/\/athletes\/\d+\/injuries\/\d+$/, injuryDetail],
  [/\/summary$/, summary],
  [/\/venues\/\d+$/, venue],
  [/\/rss\/news$/, giantsFeed],
  [/\/v1\/search$/, geocode],
  [/\/v1\/forecast$/, forecast],
]

export type FakeUpstream = {
  fetchFn: (input: string, init: RequestInit) => Promise<Response>
  calls: { url: string; headers: Record<string, string> }[]
}

/** Serves fixtures by path; `overrides` run first and can answer anything (errors, 304s, empty lists). */
export function fakeUpstream(...overrides: Route[]): FakeUpstream {
  const calls: FakeUpstream['calls'] = []
  const fetchFn = async (input: string, init: RequestInit) => {
    const url = new URL(input)
    calls.push({ url: input, headers: Object.fromEntries(new Headers(init.headers).entries()) })
    for (const o of overrides) {
      const r = o(url, init)
      if (r) return new Response(r.status === 304 ? null : r.body ?? '', { status: r.status ?? 200, headers: r.headers })
    }
    const hit = FIXTURES.find(([re]) => re.test(url.pathname))
    if (!hit) return new Response('not found', { status: 404 })
    return new Response(hit[1], { status: 200, headers: url.pathname.endsWith('/rss/news') ? { etag: '"giants-1"' } : {} })
  }
  return { fetchFn, calls }
}

export async function resetDb(db: D1Database) {
  await ensureSchema(db)
  await db.batch(
    ['sources', 'stories', 'stories_fts', 'clusters', 'roster_moves', 'snapshot'].map((t) => db.prepare(`DELETE FROM ${t}`)),
  )
  resetMemo()
}

export const count = async (db: D1Database, table: string) =>
  (await db.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())!.n
