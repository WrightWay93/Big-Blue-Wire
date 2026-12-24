// DeskSnapshot: assembled from the source rows and the story tables when something changed, written
// as one row with its ETag (PROJECT_START §5.2, §6.1). The read path memoizes the row per isolate.
import { sourceById, tierOfOutlet } from '#/config/sources'
import { TEAM } from '#/config/team'
import { currentPracticeDay, lastGame, practiceCell, practiceDays, sortInjuries } from '#/lib/derive'
import { rankStories } from '#/lib/stories'
import type { DeskSnapshot, Injury, PracticeReport, PracticeRow, RosterMove, Story, StoryItem, TeamRates, Topic } from '#/lib/types'
import { ensureSchema } from './db/migrate'
import { Budget, HEARTBEAT, parseBody, sha256Hex, type SourceRow } from './db/store'
import { liveGame, modeAt } from './jobs'
import type {
  DepthBody, GameBody, InjuriesBody, LiveBody, RosterBody, ScheduleBody, StandingsBody, TeamBody, WeatherBody,
} from './runners'

/** Core sources: any of them failing marks the desk "delayed" (P2). */
export const CORE_SOURCES = ['espn-team', 'espn-schedule', 'espn-news'] as const
/** Production: no heartbeat for this long also marks it "delayed" (the cron stopped). */
export const STALE_MS = 10 * 60_000
const STORY_DAYS = 7
const STORY_LIMIT = 60
const MOVE_DAYS = 30

export const emptySnapshot = (now: Date): DeskSnapshot => ({
  version: 1, source: 'empty', generatedAt: now.toISOString(), sources: {}, games: [], injuries: [], practice: null,
  lastGameInactives: [], roster: [], depth: [], moves: [], stories: [],
})

// ---------- assembly ----------

type StoryRow = {
  id: string; url: string; title: string; outlet: string; published_at: string; cluster_id: string
  player_ids: string; video: number; search_for: string | null
}
type ClusterRow = { id: string; lead_story_id: string; topic: Topic; heat: string | null; first_published_at: string; updated_at: string }

function item(s: StoryRow): StoryItem {
  const src = sourceById(s.outlet)
  return {
    outlet: src?.name ?? s.outlet, title: s.title,
    url: s.search_for ? src?.homeUrl ?? s.url : s.url,
    ...(s.search_for ? { searchFor: s.search_for } : {}),
    publishedAt: s.published_at,
  }
}

export function storiesFrom(clusters: ClusterRow[], members: StoryRow[]): Story[] {
  const byCluster = new Map<string, StoryRow[]>()
  for (const m of members) byCluster.set(m.cluster_id, [...(byCluster.get(m.cluster_id) ?? []), m])
  const out: Story[] = []
  for (const c of clusters) {
    const ms = byCluster.get(c.id) ?? []
    const lead = ms.find((m) => m.id === c.lead_story_id)
    if (!lead) continue
    const coverage = ms.filter((m) => m !== lead).sort((a, b) => b.published_at.localeCompare(a.published_at)).map(item)
    out.push({
      id: c.id, lead: item(lead), coverage, topic: c.topic,
      ...(c.heat ? { heat: c.heat as Story['heat'] } : {}),
      playerIds: [...new Set(ms.flatMap((m) => JSON.parse(m.player_ids) as string[]))],
      publishedAt: c.first_published_at, updatedAt: c.updated_at,
      video: lead.video === 1, paywall: !!sourceById(lead.outlet)?.paywall,
    })
  }
  return out
}

/** Giants injuries from the roster, with body part and both teams' game designations from the summary.
 *  Comment text stays server-side (§6.5 injury comments): only status, body part and date are kept. */
export function injuriesFrom(roster?: RosterBody, game?: GameBody): Injury[] {
  const byPlayer = new Map<string, Injury>()
  for (const i of roster?.injuries ?? []) byPlayer.set(`${i.teamId}:${i.playerId}`, i)
  for (const i of game?.injuries ?? []) {
    const k = `${i.teamId}:${i.playerId}`
    byPlayer.set(k, { ...byPlayer.get(k), ...i })
  }
  return [...byPlayer.values()]
    .map((i) => {
      const out = { ...i }
      delete out.note // note text stays server-side
      return out
    })
    .sort(sortInjuries)
}

/** This week's report for the next game: rows only for players with a note since the last game (B3). */
export function practiceFrom(
  games: DeskSnapshot['games'], notes: InjuriesBody | undefined, roster: RosterBody | undefined, injuries: Injury[], now: Date,
): PracticeReport | null {
  const next = games.find((g) => g.kind === 'game' && g.kickoff && Date.parse(g.kickoff) > now.getTime() && g.status !== 'post')
  if (!next?.kickoff || !notes) return null
  const since = Date.parse(next.kickoff) - 7 * 86_400_000
  const days = practiceDays(next.kickoff)
  const players = new Map((roster?.roster ?? []).map((p) => [p.id, p]))
  const rows: PracticeRow[] = []
  const reserve: PracticeRow[] = []
  for (const n of Object.values(notes.notes)) {
    const p = players.get(n.athleteId)
    if (!p || Date.parse(n.notedAt) < since) continue
    const inj = injuries.find((i) => i.teamId === TEAM.espnId && i.playerId === n.athleteId)
    const row: PracticeRow = {
      playerId: p.id, name: p.name, pos: p.pos, status: inj?.status ?? n.status, body: inj?.body, notedAt: n.notedAt,
      byDay: Object.fromEntries(days.map((d) => [d, practiceCell(n.note, d)])),
    }
    ;(p.unit === 'Reserve' ? reserve : rows).push(row)
  }
  if (!rows.length && !reserve.length) return null
  const today = currentPracticeDay(next.kickoff, now)
  return { gameId: next.id, days, ...(today ? { today } : {}), rows, reserve }
}

/** v0 read inactives from injury notes: notes saying "inactive" dated around the last game. */
export function inactivesFrom(
  games: DeskSnapshot['games'], notes: InjuriesBody | undefined, roster: RosterBody | undefined, injuries: Injury[],
): DeskSnapshot['lastGameInactives'] {
  const last = lastGame(games)
  if (!last?.kickoff || !notes) return []
  const k = Date.parse(last.kickoff)
  const players = new Map((roster?.roster ?? []).map((p) => [p.id, p]))
  return Object.values(notes.notes)
    .filter((n) => /\binactive\b/i.test(n.note ?? '') && Math.abs(Date.parse(n.notedAt) - k) <= 2 * 86_400_000)
    .flatMap((n) => {
      const p = players.get(n.athleteId)
      const body = injuries.find((i) => i.playerId === n.athleteId)?.body
      return p ? [{ playerId: p.id, name: p.name, pos: p.pos, ...(body ? { body } : {}) }] : []
    })
}

export function sourceLabel(
  rows: Map<string, SourceRow>, filled: boolean, now: Date, production: boolean,
): DeskSnapshot['source'] {
  if (!filled) return 'empty'
  if (CORE_SOURCES.some((c) => rows.get(c)?.ok === 0)) return 'delayed'
  const beat = rows.get(HEARTBEAT)?.changed_at
  if (production && (!beat || now.getTime() - Date.parse(beat) > STALE_MS)) return 'delayed'
  return 'live'
}

export async function assemble(db: D1Database, rows: Map<string, SourceRow>, now: Date, budget?: Budget): Promise<DeskSnapshot> {
  const team = parseBody<TeamBody>(rows.get('espn-team'))
  const schedule = parseBody<ScheduleBody>(rows.get('espn-schedule'))
  const roster = parseBody<RosterBody>(rows.get('espn-roster'))
  const standings = parseBody<StandingsBody>(rows.get('espn-standings'))
  const stats = parseBody<TeamRates>(rows.get('espn-stats'))
  const depth = parseBody<DepthBody>(rows.get('espn-depth'))
  const notes = parseBody<InjuriesBody>(rows.get('espn-injuries'))
  const game = parseBody<GameBody>(rows.get('espn-game'))
  const live = parseBody<LiveBody>(rows.get('espn-live'))
  const weather = parseBody<WeatherBody>(rows.get('weather'))
  const games = schedule?.games ?? []

  const since = new Date(now.getTime() - STORY_DAYS * 86_400_000).toISOString()
  budget?.spend(3)
  const clusters = (
    await db.prepare('SELECT id, lead_story_id, topic, heat, first_published_at, updated_at FROM clusters WHERE updated_at >= ?1 ORDER BY updated_at DESC LIMIT ?2')
      .bind(since, STORY_LIMIT).all<ClusterRow>()
  ).results
  const members = clusters.length
    ? (
        await db.prepare(
          `SELECT id, url, title, outlet, published_at, cluster_id, player_ids, video, search_for FROM stories
           WHERE cluster_id IN (SELECT id FROM clusters WHERE updated_at >= ?1 ORDER BY updated_at DESC LIMIT ?2)`,
        ).bind(since, STORY_LIMIT).all<StoryRow>()
      ).results
    : []
  const moveSince = new Date(now.getTime() - MOVE_DAYS * 86_400_000).toISOString()
  const moves = (
    await db.prepare('SELECT player_id, name, kind, detail, seen_at FROM roster_moves WHERE seen_at >= ?1 ORDER BY seen_at DESC LIMIT 50')
      .bind(moveSince).all<{ player_id: string; name: string; kind: RosterMove['kind']; detail: string | null; seen_at: string }>()
  ).results.map((m): RosterMove => ({ playerId: m.player_id, name: m.name, kind: m.kind, ...(m.detail ? { detail: m.detail } : {}), seenAt: m.seen_at }))

  const gameDay = modeAt(games, now) !== 'normal'
  const stories = rankStories(storiesFrom(clusters, members), now, gameDay, tierOfOutlet).slice(0, STORY_LIMIT)
  const injuries = injuriesFrom(roster, game)
  const onNow = liveGame(games, now)

  const sources: DeskSnapshot['sources'] = {}
  for (const [name, r] of rows) {
    if (name === HEARTBEAT) continue
    sources[name] = { ok: r.ok === 1, ...(r.changed_at ? { changedAt: r.changed_at } : {}), ...(r.error ? { error: r.error.split(':')[0] } : {}) }
  }

  const filled = !!(team || games.length || stories.length)
  const snap: DeskSnapshot = {
    version: 1,
    source: 'empty',
    generatedAt: now.toISOString(),
    sources,
    ...(team ? { team: { ...team, divisionRank: standings?.divisionRank ?? 0, ...(roster?.coach ? { coach: roster.coach } : {}) } } : {}),
    ...(schedule ? { season: schedule.season } : {}),
    games,
    ...(onNow && live && live.gameId === onNow.id && live.state === 'in'
      ? { live: { gameId: live.gameId, us: live.us, them: live.them, period: live.period, clock: live.clock, updatedAt: live.updatedAt } }
      : {}),
    ...(standings ? { standings: standings.standings } : {}),
    ...(stats ? { teamStats: stats } : {}),
    injuries,
    practice: practiceFrom(games, notes, roster, injuries, now),
    lastGameInactives: inactivesFrom(games, notes, roster, injuries),
    roster: roster?.roster ?? [],
    depth: depth?.units ?? [],
    moves,
    stories,
    ...(game && stats && game.themRates
      ? {
          gameFile: {
            ...game.gameFile,
            rates: { us: stats, them: game.themRates },
            ...(weather?.gameId === game.gameId && weather.weather ? { weather: weather.weather } : {}),
          },
        }
      : {}),
  }
  snap.source = sourceLabel(rows, filled, now, false)   // the read path re-checks the heartbeat in production
  return snap
}

/** Content hash without generatedAt, so a rebuild that changes nothing writes nothing. */
async function contentTag(snap: DeskSnapshot): Promise<string> {
  return (await sha256Hex(JSON.stringify({ ...snap, generatedAt: null }))).slice(0, 32)
}

/** Writes the snapshot row when its content changed. Returns rows written (0 or 1). */
export async function writeSnapshot(db: D1Database, rows: Map<string, SourceRow>, now: Date, budget?: Budget): Promise<number> {
  const snap = await assemble(db, rows, now, budget)
  const etag = await contentTag(snap)
  const cur = await db.prepare('SELECT etag FROM snapshot WHERE id = 1').first<{ etag: string }>()
  budget?.spend(2)
  if (cur?.etag === etag) return 0
  await db.prepare(
    `INSERT INTO snapshot (id, body, etag, generated_at) VALUES (1, ?1, ?2, ?3)
     ON CONFLICT (id) DO UPDATE SET body = ?1, etag = ?2, generated_at = ?3`,
  ).bind(JSON.stringify(snap), etag, snap.generatedAt).run()
  return 1
}

// ---------- read path (memo ~15 s per isolate; S13) ----------

export const MEMO_MS = 15_000

export type DeskRead = { snap: DeskSnapshot; etag: string; fromDb: boolean; empty: boolean }

let memo: { at: number; read: DeskRead } | null = null

/** Test hook: forget the per-isolate memo. */
export function resetMemo() {
  memo = null
}

/**
 * The snapshot for pages and /api/desk. A D1 failure serves the last snapshot this isolate saw,
 * labeled "delayed" (S13); with none, it throws and the caller answers with a generic error.
 */
export async function readDesk(env: { DB: D1Database; ENVIRONMENT?: string }, now = new Date()): Promise<DeskRead> {
  if (memo && now.getTime() - memo.at < MEMO_MS) return memo.read
  try {
    await ensureSchema(env.DB)
    const row = await env.DB.prepare(
      `SELECT body, etag, (SELECT changed_at FROM sources WHERE name = ?1) AS beat,
              (SELECT group_concat(name) FROM sources WHERE ok = 0) AS failing
       FROM snapshot WHERE id = 1`,
    ).bind(HEARTBEAT).first<{ body: string; etag: string; beat: string | null; failing: string | null }>()
    if (!row) {
      const read: DeskRead = { snap: emptySnapshot(now), etag: 'empty', fromDb: true, empty: true }
      memo = { at: now.getTime(), read }
      return read
    }
    const snap = JSON.parse(row.body) as DeskSnapshot
    if (snap.source !== 'empty') {
      const failing = (row.failing ?? '').split(',')
      const stale = env.ENVIRONMENT === 'production' && (!row.beat || now.getTime() - Date.parse(row.beat) > STALE_MS)
      snap.source = stale || CORE_SOURCES.some((c) => failing.includes(c)) ? 'delayed' : 'live'
    }
    const read: DeskRead = { snap, etag: `${row.etag}-${snap.source}`, fromDb: true, empty: false }
    memo = { at: now.getTime(), read }
    return read
  } catch (e) {
    if (memo) {
      const snap = { ...memo.read.snap, source: memo.read.snap.source === 'empty' ? 'empty' : 'delayed' } as DeskSnapshot
      return { ...memo.read, snap, etag: `${memo.read.etag.split('-')[0]}-${snap.source}`, fromDb: false }
    }
    throw e
  }
}
