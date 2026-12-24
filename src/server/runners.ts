// One runner per job. Each fetches through safeFetch (S3), validates and normalizes with the Step 3
// converters, and returns an outcome value; it never writes and never throws. ingest.ts applies the
// outcomes under the storage rules.
import { DIVISION, TEAM } from '#/config/team'
import { sourceById, type SourceConfig } from '#/config/sources'
import { nextGame } from '#/lib/derive'
import { isGiantsStory, namedPlayers } from '#/lib/stories'
import type { DepthUnit, Game, Injury, RosterPlayer, StoryItem, TeamRates } from '#/lib/types'
import { parseBody, sha256Hex, type SourceRow } from './db/store'
import { liveGame, type JobId } from './jobs'
import * as E from './sources/espn'
import { FETCH_LIMITS, USER_AGENT_NO_URL, safeFetch, type FetchResult } from './sources/fetch'
import { parseFeed, toStoryItem } from './sources/feeds'
import { WEATHER, forecastUrl, gameWeather, geocodeUrl, normalizeGeocode, type GameWeather } from './sources/weather'

// ---------- stored bodies ----------

export type TeamBody = NonNullable<ReturnType<typeof E.normalizeTeam>>
export type ScheduleBody = NonNullable<ReturnType<typeof E.normalizeSchedule>>
export type RosterBody = { roster: RosterPlayer[]; injuries: Injury[]; coach?: string }
export type StandingsBody = NonNullable<ReturnType<typeof E.normalizeStandings>>
export type DepthBody = { units: DepthUnit[] }
export type InjuryNote = { athleteId: string; status: string; notedAt: string; note?: string }
export type InjuriesBody = { notes: Record<string, InjuryNote> }
export type Venue = NonNullable<ReturnType<typeof E.normalizeVenue>>
export type GameBody = Omit<NonNullable<ReturnType<typeof E.normalizeSummary>>, 'venue'> & {
  venue?: Partial<Venue> & { name: string }
  themRates?: TeamRates
}
export type LiveBody = NonNullable<ReturnType<typeof E.normalizeLive>>
export type WeatherBody = { gameId: string; zip?: string; lat?: number; lon?: number; weather?: GameWeather }

// ---------- outcomes ----------

export type Candidate = { id: string; key: string; item: StoryItem; video: boolean; athleteIds: string[] }

export type Outcome =
  | { kind: 'data'; name: string; body: object; lists?: readonly string[] }
  | { kind: 'stories'; name: string; hash: string; etag: string | null; lastModified: string | null; candidates: Candidate[] }
  | { kind: 'same'; name: string }
  | { kind: 'error'; name: string; error: string; retryAfterSec?: number }

export type FetchFn = (input: string, init: RequestInit) => Promise<Response>

export type RunContext = {
  now: Date
  rows: Map<string, SourceRow>
  games: Game[]
  roster: RosterBody | undefined
  fetchFn: FetchFn
}

/** At most this many new injury notes are fetched per run (50-subrequest budget); the rest follow. */
export const NOTE_FETCHES_PER_RUN = 10

const fail = (name: string, r: Extract<FetchResult, { ok: false }>): Outcome => ({
  kind: 'error', name, error: r.detail ? `${r.error}:${r.detail}` : r.error, retryAfterSec: r.retryAfterSec,
})

async function getJson(ctx: RunContext, url: string): Promise<{ ok: true; json: unknown } | Extract<FetchResult, { ok: false }>> {
  const r = await safeFetch({ url, hosts: E.ESPN_HOSTS, maxBytes: FETCH_LIMITS.espnBytes, userAgent: USER_AGENT_NO_URL }, ctx.fetchFn)
  if (!r.ok) return r
  try {
    return { ok: true, json: JSON.parse(r.text) }
  } catch {
    return { ok: false, error: 'status', detail: 'json' }
  }
}

/** Fetch, parse and normalize one ESPN call into a data outcome. */
async function espnData<T extends object>(
  ctx: RunContext, name: string, url: string, normalize: (json: unknown) => T | null, lists: readonly string[] = [],
): Promise<Outcome> {
  const r = await getJson(ctx, url)
  if (!r.ok) return fail(name, r)
  const body = normalize(r.json)
  return body ? { kind: 'data', name, body, lists } : { kind: 'error', name, error: 'schema' }
}

const rosterCtx = (ctx: RunContext) => ({
  roster: (ctx.roster?.roster ?? []).map((p) => ({ id: p.id, name: p.name })),
  coach: ctx.roster?.coach,
})

/** The game the game file is about: the one on now, else the next one. */
export function focusGame(games: Game[], now: Date): Game | undefined {
  return liveGame(games, now) ?? nextGame(games)
}

// ---------- stories: ESPN news and outlet feeds ----------

async function newsJob(ctx: RunContext): Promise<Outcome> {
  const name = 'espn-news'
  const r = await getJson(ctx, E.ESPN_URL.news(TEAM.abbr))
  if (!r.ok) return fail(name, r)
  const items = E.normalizeNews(r.json)
  if (!items) return { kind: 'error', name, error: 'schema' }
  const src = sourceById(name)!
  const rc = rosterCtx(ctx)
  const candidates: Candidate[] = []
  for (const a of items) {
    if (!a.title || !isGiantsStory(a.title, rc, a.tags, TEAM.espnId)) continue
    const raw = { title: a.title, link: a.url, publishedAt: a.publishedAt, categories: [] }
    const got = toStoryItem(src, raw)
    if (got) candidates.push({ id: await sha256Hex(got.key), key: got.key, item: got.item, video: a.video, athleteIds: a.tags.athleteIds })
  }
  return { kind: 'stories', name, hash: await sha256Hex(JSON.stringify(items)), etag: null, lastModified: null, candidates }
}

async function feedJob(ctx: RunContext, src: SourceConfig): Promise<Outcome> {
  const name = src.id
  const row = ctx.rows.get(name)
  const r = await safeFetch(
    { url: src.url, hosts: src.allowedHosts, maxBytes: FETCH_LIMITS.feedBytes, etag: row?.etag, lastModified: row?.last_modified },
    ctx.fetchFn,
  )
  if (!r.ok) return fail(name, r)
  if (r.notModified) return { kind: 'same', name }
  const hash = await sha256Hex(r.text)
  if (row?.hash === hash) return { kind: 'same', name }
  const parsed = parseFeed(r.text)
  if (!parsed.ok) return { kind: 'error', name, error: `feed:${parsed.error}` }
  const rc = rosterCtx(ctx)
  const candidates: Candidate[] = []
  for (const raw of parsed.items) {
    const got = toStoryItem(src, raw)
    if (!got) continue
    if (src.scope === 'mixed' && !isGiantsStory(got.item.title, rc, undefined, TEAM.espnId)) continue
    candidates.push({ id: await sha256Hex(got.key), key: got.key, item: got.item, video: false, athleteIds: [] })
  }
  return { kind: 'stories', name, hash, etag: r.etag, lastModified: r.lastModified, candidates }
}

// ---------- injuries: core list, notes for new ids only ----------

async function injuriesJob(ctx: RunContext): Promise<Outcome> {
  const name = 'espn-injuries'
  const list = await getJson(ctx, E.ESPN_URL.injuryList(TEAM.espnId))
  if (!list.ok) return fail(name, list)
  const refs = E.normalizeInjuryList(list.json)
  if (!refs) return { kind: 'error', name, error: 'schema' }
  const prev = parseBody<InjuriesBody>(ctx.rows.get(name))?.notes ?? {}
  const notes: Record<string, InjuryNote> = {}
  for (const r of refs) if (prev[r.injuryId]) notes[r.injuryId] = prev[r.injuryId]   // gone from the list → dropped
  const fresh = refs.filter((r) => !prev[r.injuryId]).slice(0, NOTE_FETCHES_PER_RUN)
  const got = await Promise.all(fresh.map((r) => getJson(ctx, E.ESPN_URL.injury(r.athleteId, r.injuryId))))
  got.forEach((g, i) => {
    const n = g.ok ? E.normalizeInjuryNote(g.json) : null
    if (n) notes[fresh[i].injuryId] = { athleteId: fresh[i].athleteId, status: n.status, notedAt: n.notedAt, note: n.note }
  })
  return { kind: 'data', name, body: { notes } satisfies InjuriesBody }
}

// ---------- game file: summary, opponent rates, venue ----------

async function gameJob(ctx: RunContext): Promise<Outcome> {
  const name = 'espn-game'
  const game = focusGame(ctx.games, ctx.now)
  if (!game) return { kind: 'same', name }
  const s = await getJson(ctx, E.ESPN_URL.summary(game.id))
  if (!s.ok) return fail(name, s)
  const sum = E.normalizeSummary(s.json, TEAM.espnId)
  if (!sum) return { kind: 'error', name, error: 'schema' }
  const prev = parseBody<GameBody>(ctx.rows.get(name))
  const [rates, venueRes] = await Promise.all([
    sum.opponentId ? getJson(ctx, E.ESPN_URL.statistics(sum.opponentId)) : Promise.resolve(null),
    // The indoor flag is only on ESPN's venue record; reuse it while the venue is the same.
    sum.venue?.id && prev?.venue?.id !== sum.venue.id ? getJson(ctx, E.ESPN_URL.venue(sum.venue.id)) : Promise.resolve(null),
  ])
  const themRates = rates?.ok ? E.normalizeStatistics(rates.json) ?? prev?.themRates : prev?.themRates
  const fetched = venueRes?.ok ? E.normalizeVenue(venueRes.json) : null
  const indoor = fetched?.indoor ?? (prev?.venue?.id === sum.venue?.id ? prev?.venue?.indoor : undefined)
  const body: GameBody = { ...sum, venue: sum.venue ? { ...sum.venue, indoor } : prev?.venue, themRates }
  return { kind: 'data', name, body, lists: ['injuries'] }
}

// ---------- live line: two small core reads (P9) ----------

async function liveJob(ctx: RunContext): Promise<Outcome> {
  const name = 'espn-live'
  const game = liveGame(ctx.games, ctx.now)
  if (!game?.opponent) return { kind: 'same', name }
  const live = await fetchLive(ctx.fetchFn, game.id, game.opponent.id, ctx.now)
  return live ? { kind: 'data', name, body: live } : { kind: 'error', name, error: 'live' }
}

/** Shared with /api/live, which refreshes the same line in memory between cron runs. */
export async function fetchLive(fetchFn: FetchFn, gameId: string, opponentId: string, now: Date): Promise<LiveBody | null> {
  const ctx = { fetchFn } as RunContext
  const [st, us, them] = await Promise.all([
    getJson(ctx, E.ESPN_URL.status(gameId)),
    getJson(ctx, E.ESPN_URL.score(gameId, TEAM.espnId)),
    getJson(ctx, E.ESPN_URL.score(gameId, opponentId)),
  ])
  if (!st.ok || !us.ok || !them.ok) return null
  return E.normalizeLive(gameId, st.json, us.json, them.json, now)
}

// ---------- weather: outdoor venues inside the forecast window ----------

async function weatherJob(ctx: RunContext): Promise<Outcome> {
  const name = 'weather'
  const game = parseBody<GameBody>(ctx.rows.get('espn-game'))
  const fixture = ctx.games.find((g) => g.id === game?.gameId)
  if (!game || !fixture) return { kind: 'same', name }
  if (game.venue?.indoor) return { kind: 'data', name, body: { gameId: game.gameId, weather: { indoor: true } } satisfies WeatherBody }
  const zip = game.venue?.zip
  const ko = fixture.kickoff ? Date.parse(fixture.kickoff) : NaN
  const inWindow = Number.isFinite(ko) && ko > ctx.now.getTime() && ko - ctx.now.getTime() <= WEATHER.windowMs
  if (!zip || game.venue?.indoor === undefined || !inWindow) return { kind: 'same', name }
  const prev = parseBody<WeatherBody>(ctx.rows.get(name))
  let at = prev?.zip === zip && prev.lat !== undefined && prev.lon !== undefined ? { lat: prev.lat, lon: prev.lon } : null
  if (!at) {
    const url = geocodeUrl(zip)
    const g = url ? await safeFetch({ url, hosts: [WEATHER.geocodeHost], maxBytes: 64 * 1024 }, ctx.fetchFn) : null
    if (!g?.ok) return g ? fail(name, g) : { kind: 'error', name, error: 'zip' }
    at = normalizeGeocode(safeJson(g.text), zip)
    if (!at) return { kind: 'error', name, error: 'geocode' }
  }
  const f = await safeFetch({ url: forecastUrl(at.lat, at.lon), hosts: [WEATHER.forecastHost], maxBytes: 256 * 1024 }, ctx.fetchFn)
  if (!f.ok) return fail(name, f)
  const weather = gameWeather(safeJson(f.text), fixture.kickoff, game.venue.indoor, ctx.now)
  return { kind: 'data', name, body: { gameId: game.gameId, zip, ...at, weather } satisfies WeatherBody }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

// ---------- dispatch ----------

export async function runJob(id: JobId, ctx: RunContext): Promise<Outcome> {
  try {
    switch (id) {
      case 'espn-news': return await newsJob(ctx)
      case 'espn-team': return await espnData(ctx, id, E.ESPN_URL.team(TEAM.abbr), E.normalizeTeam)
      case 'espn-schedule': return await espnData(ctx, id, E.ESPN_URL.schedule(TEAM.espnId), (j) => E.normalizeSchedule(j, TEAM.espnId), ['games'])
      case 'espn-roster': return await espnData(ctx, id, E.ESPN_URL.roster(TEAM.espnId), (j) => {
        const r = E.normalizeRoster(j, TEAM.espnId)
        // No players means a blank answer, not a squad with no injuries: keep everything (rule 3).
        return r && r.roster.length === 0 ? { roster: [], injuries: undefined, coach: undefined } : r
      }, ['roster'])
      case 'espn-standings': return await espnData(ctx, id, E.ESPN_URL.standings(), (j) => E.normalizeStandings(j, DIVISION, TEAM.espnId))
      case 'espn-stats': return await espnData(ctx, id, E.ESPN_URL.statistics(TEAM.espnId), E.normalizeStatistics)
      case 'espn-depth': return await espnData(ctx, id, E.ESPN_URL.depth(TEAM.espnId), (j) => {
        const units = E.normalizeDepth(j)
        return units ? { units } : null
      }, ['units'])
      case 'espn-injuries': return await injuriesJob(ctx)
      case 'espn-game': return await gameJob(ctx)
      case 'espn-live': return await liveJob(ctx)
      case 'weather': return await weatherJob(ctx)
      default: {
        const src = sourceById(id.slice(5))
        return src?.enabled ? await feedJob(ctx, src) : { kind: 'same', name: id.slice(5) }
      }
    }
  } catch (e) {
    return { kind: 'error', name: id.startsWith('feed:') ? id.slice(5) : id, error: `internal:${(e as Error).name}` }
  }
}

export const namesIn = (title: string, roster: RosterBody | undefined) =>
  namedPlayers(title, (roster?.roster ?? []).map((p) => ({ id: p.id, name: p.name })))
