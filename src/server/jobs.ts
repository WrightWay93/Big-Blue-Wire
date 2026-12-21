// Which jobs are due this minute (PROJECT_START §5.2). Stateless: it reads only the cron's scheduled
// minute and the stored schedule, never timestamps kept in D1 (storage rule 4).
import { SOURCES } from '#/config/sources'
import type { Game } from '#/lib/types'

export type Mode = 'normal' | 'game-day' | 'live'

/** Minutes between runs in each mode; 0 = off. */
export type Cadence = Record<Mode, number>

export type JobId =
  | 'espn-news' | 'espn-team' | 'espn-schedule' | 'espn-roster' | 'espn-standings' | 'espn-stats'
  | 'espn-depth' | 'espn-injuries' | 'espn-game' | 'espn-live' | 'weather' | `feed:${string}`

export type JobSpec = { id: JobId; cadence: Cadence; offset: number; core?: boolean }

const HOURLY: Cadence = { normal: 60, 'game-day': 30, live: 15 }

// Offsets spread the hourly jobs across the hour so few run in the same minute (§5.3 CPU budget).
export const ESPN_JOBS: JobSpec[] = [
  { id: 'espn-news', cadence: { normal: 2, 'game-day': 2, live: 2 }, offset: 0, core: true },
  { id: 'espn-team', cadence: HOURLY, offset: 1, core: true },
  { id: 'espn-schedule', cadence: HOURLY, offset: 3, core: true },
  { id: 'espn-roster', cadence: HOURLY, offset: 5 },
  { id: 'espn-standings', cadence: HOURLY, offset: 7 },
  { id: 'espn-stats', cadence: HOURLY, offset: 9 },
  { id: 'espn-depth', cadence: HOURLY, offset: 11 },
  { id: 'espn-injuries', cadence: { normal: 30, 'game-day': 15, live: 30 }, offset: 13 },
  { id: 'espn-game', cadence: { normal: 60, 'game-day': 30, live: 5 }, offset: 4 },
  { id: 'espn-live', cadence: { normal: 0, 'game-day': 5, live: 1 }, offset: 0 },
  { id: 'weather', cadence: { normal: 60, 'game-day': 60, live: 0 }, offset: 17 },
]

/** Enabled outlet feeds, every 10 minutes, staggered so about one is due in any minute (rule 7). */
export function feedJobs(): JobSpec[] {
  return SOURCES.filter((s) => s.enabled && s.kind === 'feed').map((s, i) => ({
    id: `feed:${s.id}` as JobId,
    cadence: { normal: s.everyMinutes, 'game-day': s.everyMinutes, live: s.everyMinutes },
    offset: (1 + i * 3) % s.everyMinutes,
  }))
}

export const allJobs = (): JobSpec[] => [...ESPN_JOBS, ...feedJobs()]

/** The source-row name each job writes (one writer per source, storage rule 1). */
export const rowName = (id: JobId): string => (id.startsWith('feed:') ? id.slice(5) : id)

const LIVE_BEFORE_MS = 10 * 60_000
const LIVE_AFTER_MS = 4.5 * 3600_000
const DAY_BEFORE_MS = 12 * 3600_000
const DAY_AFTER_MS = 6 * 3600_000

/** The game that's on now: ESPN says in progress, or kickoff was within the last 4.5 h and it isn't final. */
export function liveGame(games: Game[], now: Date): Game | undefined {
  const t = now.getTime()
  return games.find((g) => {
    if (g.kind !== 'game' || g.status === 'post' || g.status === 'postponed') return false
    if (g.status === 'in') return true
    const k = g.kickoff ? Date.parse(g.kickoff) : NaN
    return Number.isFinite(k) && t >= k - LIVE_BEFORE_MS && t <= k + LIVE_AFTER_MS
  })
}

/** live: a game is on; game-day: kickoff from 12 h before to 6 h after; otherwise normal. */
export function modeAt(games: Game[], now: Date): Mode {
  if (liveGame(games, now)) return 'live'
  const t = now.getTime()
  const near = games.some((g) => {
    const k = g.kickoff ? Date.parse(g.kickoff) : NaN
    return g.kind === 'game' && Number.isFinite(k) && t >= k - DAY_BEFORE_MS && t <= k + DAY_AFTER_MS
  })
  return near ? 'game-day' : 'normal'
}

export function isDue(job: JobSpec, mode: Mode, scheduledMs: number): boolean {
  const every = job.cadence[mode]
  if (!every) return false
  const minute = Math.floor(scheduledMs / 60_000)
  return (((minute - job.offset) % every) + every) % every === 0
}

/** Jobs due at this minute, or every job (an admin refresh), or one source's job. */
export function dueJobs(
  games: Game[],
  scheduled: Date,
  opts: { all?: boolean; only?: string; core?: boolean } = {},
): JobSpec[] {
  const jobs = allJobs()
  if (opts.only) return jobs.filter((j) => j.id === opts.only || rowName(j.id) === opts.only)
  if (opts.core) return jobs.filter((j) => j.core)
  if (opts.all) return jobs
  const mode = modeAt(games, scheduled)
  return jobs.filter((j) => isDue(j, mode, scheduled.getTime()))
}
