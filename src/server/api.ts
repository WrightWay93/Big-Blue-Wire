// The API handlers (PROJECT_START §7 Step 4, item 6). Route files in src/routes/api/ stay thin and
// call these, so tests can drive them with a real local D1.
import { SOURCES } from '#/config/sources'
import type { DeskSnapshot, LiveGame, Topic } from '#/lib/types'
import { ensureSchema } from './db/migrate'
import { HEARTBEAT, loadSources } from './db/store'
import { errorResponse, json, logError, overLimit, tokenMatches, tooMany, type ApiEnv } from './http'
import { allJobs, liveGame, rowName } from './jobs'
import { runIngest, type IngestOptions } from './ingest'
import { fetchLive, type FetchFn } from './runners'
import { CORE_SOURCES, readDesk, resetMemo } from './snapshot'

type Deps = { now?: () => Date; waitUntil?: (p: Promise<unknown>) => void; fetchFn?: FetchFn }

// ---------- GET /api/desk ----------

let kicked = 0
const KICK_EVERY_MS = 2 * 60_000

/** Step 4 item 7: an empty database (a fresh Preview) starts one core ingest; pages show the empty state. */
function kickEmpty(env: ApiEnv, now: Date, deps: Deps) {
  if (now.getTime() - kicked < KICK_EVERY_MS || !deps.waitUntil) return
  kicked = now.getTime()
  deps.waitUntil(runIngest(env, now, { core: true, fetchFn: deps.fetchFn }).then(() => resetMemo(), () => undefined))
}

export async function deskHandler(request: Request, env: ApiEnv, id: string, deps: Deps = {}): Promise<Response> {
  const now = deps.now?.() ?? new Date()
  let read
  try {
    read = await readDesk(env, now)
  } catch (e) {
    logError(id, '/api/desk', e)
    return errorResponse(503, 'unavailable', id, { 'retry-after': '30' })
  }
  if (read.empty) kickEmpty(env, now, deps)
  const etag = `"${read.etag}"`
  const headers = { etag, 'cache-control': 'public, max-age=10, must-revalidate' }
  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers })
  return json(read.snap, { headers })
}

// ---------- GET /api/live ----------

const LIVE_MEMO_MS = 20_000
let liveMemo: { at: number; gameId: string; live: LiveGame } | null = null

export async function liveHandler(_request: Request, env: ApiEnv, id: string, deps: Deps = {}): Promise<Response> {
  const now = deps.now?.() ?? new Date()
  let snap: DeskSnapshot
  try {
    snap = (await readDesk(env, now)).snap
  } catch (e) {
    logError(id, '/api/live', e)
    return errorResponse(503, 'unavailable', id)
  }
  const game = liveGame(snap.games, now)
  if (!game?.opponent) return json({ live: null }, { headers: { 'cache-control': 'public, max-age=60' } })
  // Storage rule 6: the line refreshes in memory, at most every 20 s, never written from here.
  if (!liveMemo || liveMemo.gameId !== game.id || now.getTime() - liveMemo.at >= LIVE_MEMO_MS) {
    const got = await fetchLive(deps.fetchFn ?? fetch, game.id, game.opponent.id, now)
    if (got) {
      const line: Partial<typeof got> = { ...got }
      delete line.state // the live job's change-check field, not part of the public line
      liveMemo = { at: now.getTime(), gameId: game.id, live: line as Omit<typeof got, 'state'> }
    }
  }
  const line = liveMemo?.gameId === game.id ? liveMemo.live : snap.live
  return json({ live: line ?? null }, { headers: { 'cache-control': 'public, max-age=20' } })
}

// ---------- GET /api/stories (S4) ----------

export const TOPICS: readonly Topic[] = ['game', 'injury', 'roster', 'contract', 'trade', 'coaching', 'draft', 'analysis', 'other']
export const PAGE_SIZE = 50

const stripControls = (t: string) => [...t].filter((c) => c.charCodeAt(0) > 0x1f).join('')

/** FTS5 query with every term quoted, so operators (OR, NEAR, *, ^, :) are plain words (S4). */
export function ftsQuery(q: string): string | null {
  const terms = q
    .normalize('NFKC')
    .split(/\s+/)
    .map((t) => stripControls(t).replace(/"/g, '').trim())
    .filter(Boolean)
    .slice(0, 8)
  return terms.length ? terms.map((t) => `"${t}"`).join(' ') : null
}

const QUERY_KEYS = ['q', 'topic', 'outlet', 'before', 'limit']

type Parsed = { q?: string; topic?: Topic; outlet?: string; before?: string; limit: number }

/** Validates the query string; null → 400. */
export function parseStoriesQuery(url: URL): Parsed | null {
  const p = url.searchParams
  // Only the known parameters, each at most once.
  const keys = [...p.keys()]
  if (keys.some((k) => !QUERY_KEYS.includes(k)) || new Set(keys).size !== keys.length) return null
  const out: Parsed = { limit: PAGE_SIZE }
  const q = p.get('q')
  if (q !== null && q !== '') {
    const t = q.trim()
    if (t.length < 2 || t.length > 60) return null
    out.q = t
  }
  const topic = p.get('topic')
  if (topic) {
    if (!TOPICS.includes(topic as Topic)) return null
    out.topic = topic as Topic
  }
  const outlet = p.get('outlet')
  if (outlet) {
    if (!SOURCES.some((s) => s.id === outlet)) return null
    out.outlet = outlet
  }
  const before = p.get('before')
  if (before) {
    const t = Date.parse(before)
    if (!Number.isFinite(t) || before.length > 40) return null
    out.before = new Date(t).toISOString()
  }
  const limit = p.get('limit')
  if (limit) {
    const n = Number(limit)
    if (!Number.isInteger(n) || n < 1 || n > PAGE_SIZE) return null
    out.limit = n
  }
  return out
}

type ArchiveRow = {
  id: string; url: string; title: string; outlet: string; published_at: string; video: number; search_for: string | null; topic: Topic
}

export async function storiesHandler(request: Request, env: ApiEnv, id: string, deps: Deps = {}): Promise<Response> {
  if (await overLimit('stories', request, env.SEARCH_LIMIT, env.SEARCH_ALL)) return tooMany(id)
  const parsed = parseStoriesQuery(new URL(request.url))
  if (!parsed) return errorResponse(400, 'bad-query', id)
  const match = parsed.q ? ftsQuery(parsed.q) : null
  if (parsed.q && !match) return errorResponse(400, 'bad-query', id)
  await ensureSchema(env.DB)
  const before = parsed.before ?? '9999-12-31T00:00:00.000Z'
  const since = new Date((deps.now?.() ?? new Date()).getTime() - 30 * 86_400_000).toISOString()
  // SQL only through bound parameters (S4).
  const cols = 'SELECT s.id, s.url, s.title, s.outlet, s.published_at, s.video, s.search_for, c.topic'
  const where = `s.published_at < ?1 AND s.published_at >= ?2 AND (?3 IS NULL OR c.topic = ?3) AND (?4 IS NULL OR s.outlet = ?4)`
  const binds = [before, since, parsed.topic ?? null, parsed.outlet ?? null, parsed.limit + 1]
  const stmt = match
    ? env.DB.prepare(
        `${cols} FROM stories_fts f JOIN stories s ON s.id = f.story_id JOIN clusters c ON c.id = s.cluster_id
         WHERE ${where} AND stories_fts MATCH ?6 ORDER BY s.published_at DESC LIMIT ?5`,
      ).bind(...binds, match)
    : env.DB.prepare(
        `${cols} FROM stories s JOIN clusters c ON c.id = s.cluster_id
         WHERE ${where} ORDER BY s.published_at DESC LIMIT ?5`,
      ).bind(...binds)
  const rows = (await stmt.all<ArchiveRow>()).results
  const page = rows.slice(0, parsed.limit)
  const items = page.map((r) => {
    const src = SOURCES.find((s) => s.id === r.outlet)
    return {
      id: r.id, title: r.title, outlet: src?.name ?? r.outlet,
      url: r.search_for ? src?.homeUrl ?? r.url : r.url,
      ...(r.search_for ? { searchFor: r.search_for } : {}),
      publishedAt: r.published_at, topic: r.topic, video: r.video === 1,
    }
  })
  return json(
    { items, nextBefore: rows.length > parsed.limit ? page.at(-1)!.published_at : null },
    { headers: { 'cache-control': 'public, max-age=30' } },
  )
}

// ---------- GET /api/health (§5.8) ----------

const CORE_FAIL_MS = 2 * 3600_000
const NO_INGEST_MS = 30 * 60_000

export async function healthHandler(_request: Request, env: ApiEnv, id: string, deps: Deps = {}): Promise<Response> {
  const now = deps.now?.() ?? new Date()
  try {
    await ensureSchema(env.DB)
    const rows = await loadSources(env.DB)
    const lastIngest = rows.get(HEARTBEAT)?.changed_at ?? null
    const sources = Object.fromEntries(
      [...rows.values()].filter((r) => r.name !== HEARTBEAT).map((r) => [
        r.name, { ok: r.ok === 1, changedAt: r.changed_at, ...(r.ok ? {} : { failingSince: r.failed_at, error: r.error?.split(':')[0] }) },
      ]),
    )
    const coreDown = CORE_SOURCES.some((c) => {
      const r = rows.get(c)
      return r?.ok === 0 && r.failed_at && now.getTime() - Date.parse(r.failed_at) > CORE_FAIL_MS
    })
    const quiet = env.ENVIRONMENT === 'production' && (!lastIngest || now.getTime() - Date.parse(lastIngest) > NO_INGEST_MS)
    const healthy = !coreDown && !quiet
    return json({ ok: healthy, d1: true, lastIngest, sources }, { status: healthy ? 200 : 503, headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    logError(id, '/api/health', e)
    return json({ ok: false, d1: false, requestId: id }, { status: 503, headers: { 'cache-control': 'no-store' } })
  }
}

// ---------- POST /api/admin/refresh (S6) ----------

export async function adminRefreshHandler(request: Request, env: ApiEnv & { REFRESH_TOKEN?: string }, id: string, deps: Deps = {}): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } })
  if (!(await env.ADMIN_LIMIT.limit({ key: 'admin' })).success) return tooMany(id)
  if (!(await tokenMatches(request, env.REFRESH_TOKEN))) return new Response(null, { status: 401 })
  const only = new URL(request.url).searchParams.get('source')
  if (only && !allJobs().some((j) => j.id === only || rowName(j.id) === only)) return errorResponse(400, 'unknown-source', id)
  const opts: IngestOptions = only ? { only, fetchFn: deps.fetchFn } : { all: true, fetchFn: deps.fetchFn }
  const report = await runIngest(env, deps.now?.() ?? new Date(), opts)
  resetMemo()
  return json({ ok: true, ...report }, { headers: { 'cache-control': 'no-store' } })
}
