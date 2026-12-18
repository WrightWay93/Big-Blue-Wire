// Derived helpers (PROJECT_START §6.2). Pure functions over raw snapshot values; components never do this math.
import type {
  DepthUnit, Game, Injury, Outcome, Participation, Record3, RosterMove, RosterPlayer,
} from './types'

// ---------- records and outcomes ----------

/** W, L or T. The only source of outcomes (B12). */
export function outcome(us: number, them: number): Outcome {
  return us > them ? 'W' : us < them ? 'L' : 'T'
}

/** A record from the feed's counts; ties are games played minus wins and losses when not given. */
export function recordFrom(w: number, l: number, gp?: number, t?: number): Record3 {
  const ties = t ?? (gp !== undefined ? Math.max(0, gp - w - l) : 0)
  return { w, l, t: ties }
}

// ---------- schedule (B4, R2) ----------

const isDone = (g: Game) => g.kind === 'game' && (g.status === 'post' || g.result !== undefined)
const byWeek = (games: Game[]) =>
  [...games].sort((a, b) => (a.seasonType === b.seasonType ? 0 : order(a) - order(b)) || a.week - b.week)
const order = (g: Game) => (g.seasonType === 'pre' ? 0 : g.seasonType === 'post' ? 2 : 1)

/** The last completed game. */
export function lastGame(games: Game[]): Game | undefined {
  return byWeek(games).filter(isDone).at(-1)
}

/** Games and byes after the last completed game, in week order. Past byes drop out (B4). */
export function upcoming(games: Game[], limit = Infinity): Game[] {
  const sorted = byWeek(games)
  const last = lastGame(sorted)
  const start = last ? sorted.indexOf(last) + 1 : 0
  return sorted.slice(start).filter((g) => !isDone(g)).slice(0, limit)
}

/** The next game that isn't a bye. */
export function nextGame(games: Game[]): Game | undefined {
  return upcoming(games).find((g) => g.kind === 'game')
}

/** Division games still to play (H2). */
export function divisionPath(games: Game[], divisionIds: readonly string[]): Game[] {
  return upcoming(games).filter((g) => g.kind === 'game' && g.opponent && divisionIds.includes(g.opponent.id))
}

// ---------- kickoff window and rest (H4) ----------

export type KickoffWindow = 'early' | 'late' | 'sunday-night' | 'monday-night' | 'thursday-night' | 'saturday' | 'friday' | 'international'

const etParts = (iso: string) => {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  }).formatToParts(new Date(iso))
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? ''
  return { weekday: get('weekday'), minutes: Number(get('hour')) * 60 + Number(get('minute')) }
}

export function kickoffWindow(iso: string): KickoffWindow {
  const { weekday, minutes } = etParts(iso)
  if (weekday === 'Thu') return 'thursday-night'
  if (weekday === 'Mon') return 'monday-night'
  if (weekday === 'Sat') return 'saturday'
  if (weekday === 'Fri') return 'friday'
  if (minutes < 12 * 60) return 'international' // morning ET on Sunday: London, Germany and the like
  if (minutes < 16 * 60) return 'early'
  if (minutes < 19 * 60) return 'late'
  return 'sunday-night'
}

export type RestLabel = 'short-week' | 'off-the-bye' | 'long-week'
const DAY = 86_400_000

/** Short week (5 days or fewer), off the bye, long week (9 days or more), or nothing. */
export function restLabel(games: Game[], game: Game): RestLabel | undefined {
  if (game.kind !== 'game' || !game.kickoff || !game.dateLocked) return undefined
  const sorted = byWeek(games)
  const i = sorted.indexOf(game)
  if (i <= 0) return undefined
  const before = sorted.slice(0, i)
  if (before.at(-1)?.kind === 'bye') return 'off-the-bye'
  const prev = before.filter((g) => g.kind === 'game' && g.kickoff).at(-1)
  if (!prev?.kickoff) return undefined
  const days = Math.round((Date.parse(game.kickoff) - Date.parse(prev.kickoff)) / DAY)
  if (days <= 5) return 'short-week'
  if (days >= 9) return 'long-week'
  return undefined
}

// ---------- practice report (H8) ----------

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const FULL: Record<string, string> = {
  Sun: 'sunday', Mon: 'monday', Tue: 'tuesday', Wed: 'wednesday', Thu: 'thursday', Fri: 'friday', Sat: 'saturday',
}

/** Three report days: they end the day before a Thursday game and two days before any other (v0 rule).
 *  Sunday → Wed–Fri, Thursday → Mon–Wed, Monday → Thu–Sat. Saturday and Monday are to confirm against a real report. */
export function practiceDays(kickoff: string): string[] {
  const k = WEEK.indexOf(etParts(kickoff).weekday as (typeof WEEK)[number])
  const end = k - (k === 4 ? 1 : 2)
  return [end - 2, end - 1, end].map((d) => WEEK[(d + 7) % 7])
}

/** Today's report day, when today is one of them and kickoff is within the week. */
export function currentPracticeDay(kickoff: string, now: Date): string | undefined {
  const gap = Date.parse(kickoff) - now.getTime()
  if (gap <= 0 || gap > 7 * DAY) return undefined
  const today = etParts(now.toISOString()).weekday
  return practiceDays(kickoff).includes(today) ? today : undefined
}

const DNP = /\b(did not practice|didn't practice|did not participate|didn't participate|not practicing|sat out|held out|dnp)\b/
const LP = /\b(limited|was limited|limited participant|in a limited capacity)\b/
const FP = /\b(full participant|practiced in full|full practice|fully participated|was a full|participated fully|full participation)\b/

/** DNP, LP or FP only when the note says so for that day; otherwise null (v0 rule). */
export function practiceCell(note: string | undefined, day: string): Participation | null {
  if (!note) return null
  const name = FULL[day]
  if (!name) return null
  for (const sentence of note.toLowerCase().split(/(?<=[.!?])\s+/)) {
    if (!new RegExp(`\\b(${name}|${day.toLowerCase()}\\.?)\\b`).test(sentence)) continue
    if (DNP.test(sentence)) return 'DNP'
    if (FP.test(sentence)) return 'FP'
    if (LP.test(sentence)) return 'LP'
  }
  return null
}

/** Drops empty or repeated-word notes such as "inactive inactive" (B2). */
export function cleanNote(text: string | undefined): string | undefined {
  const t = text?.replace(/\s+/g, ' ').trim()
  if (!t || t.length < 4) return undefined
  const ws = t.toLowerCase().split(' ')
  if (new Set(ws).size === 1) return undefined
  return t
}

// ---------- injuries (B5, B10) ----------

export function severity(status: string): number {
  const s = status.toLowerCase()
  if (/\bout\b|inactive/.test(s)) return 0
  if (/doubtful/.test(s)) return 1
  if (/questionable/.test(s)) return 2
  if (/injured reserve|\bir\b|physically unable|\bpup\b|non-football/.test(s)) return 3
  if (/day[- ]to[- ]day/.test(s)) return 4
  return 5
}

/** Severity, then the latest note, then name (B5). */
export function sortInjuries(a: Injury, b: Injury): number {
  return severity(a.status) - severity(b.status) || b.notedAt.localeCompare(a.notedAt) || a.name.localeCompare(b.name)
}

export type StatusCounts = { out: number; doubtful: number; questionable: number; reserve: number; dayToDay: number }

/** Full-list counts by status for both teams in a game (B10). */
export function outCounts(injuries: Injury[], usId: string, themId?: string): { us: StatusCounts; them: StatusCounts } {
  const count = (teamId?: string): StatusCounts => {
    const c = { out: 0, doubtful: 0, questionable: 0, reserve: 0, dayToDay: 0 }
    if (!teamId) return c
    for (const i of injuries) {
      if (i.teamId !== teamId) continue
      const k = (['out', 'doubtful', 'questionable', 'reserve', 'dayToDay'] as const)[severity(i.status)]
      if (k) c[k]++
    }
    return c
  }
  return { us: count(usId), them: count(themId) }
}

// ---------- depth chart (B13) ----------

export type DepthFlag = { unit: string; pos: string; playerId: string; name: string; status: string }

/** Depth entries for players on a reserve list (IR, PUP...) or listed Out. */
export function depthFlags(depth: DepthUnit[], roster: RosterPlayer[], injuries: Injury[] = []): DepthFlag[] {
  const reserve = new Map(roster.filter((p) => p.unit === 'Reserve').map((p) => [p.id, p.status]))
  const out = new Map(injuries.filter((i) => severity(i.status) === 0).map((i) => [i.playerId, i.status]))
  const flags: DepthFlag[] = []
  for (const unit of depth)
    for (const row of unit.rows)
      for (const pl of row.players) {
        const status = reserve.get(pl.id) ?? out.get(pl.id)
        if (status) flags.push({ unit: unit.name, pos: row.pos, playerId: pl.id, name: pl.name, status })
      }
  return flags
}

// ---------- odds (B7) ----------

/** The implied win chance of an American moneyline, in percent to one decimal: −125 → 55.6. */
export function impliedPct(moneyline: number): number {
  const p = moneyline < 0 ? -moneyline / (-moneyline + 100) : 100 / (moneyline + 100)
  return Math.round(p * 1000) / 10
}

// ---------- season phase (M1) ----------

export type SeasonPhase = 'preseason' | 'regular' | 'playoffs' | 'offseason'

/** From the feed's season type and the Giants' own schedule, never the calendar.
 *  The year is the feed's too: a January playoff game belongs to the previous year's season. */
export function seasonPhase(
  season: { year: number; type: 'pre' | 'regular' | 'post' | 'off' } | undefined,
  games: Game[],
): { phase: SeasonPhase; year?: number } {
  if (!season) return { phase: 'offseason' }
  const { year, type } = season
  if (type === 'pre') return { phase: 'preseason', year }
  if (type === 'regular') {
    const regular = games.filter((g) => g.kind === 'game' && g.seasonType !== 'pre' && g.seasonType !== 'post')
    const finished = regular.length > 0 && regular.every(isDone)
    return { phase: finished ? 'offseason' : 'regular', year }
  }
  if (type === 'post') {
    const post = games.filter((g) => g.seasonType === 'post')
    const alive = post.some((g) => !isDone(g)) || (post.length > 0 && lastPostWon(post))
    return { phase: alive ? 'playoffs' : 'offseason', year }
  }
  return { phase: 'offseason', year }
}

function lastPostWon(post: Game[]): boolean {
  const last = byWeek(post).filter(isDone).at(-1)
  return !!last?.result && outcome(last.result.us, last.result.them) === 'W' && last.week < 5 // the Super Bowl is week 5
}

// ---------- roster moves (M2) ----------

type Pull = Pick<RosterPlayer, 'id' | 'name' | 'unit' | 'status'>

/** What moved between two roster pulls (§5.7). */
export function rosterMoves(prev: Pull[], next: Pull[], seenAt: string): RosterMove[] {
  const before = new Map(prev.map((p) => [p.id, p]))
  const after = new Map(next.map((p) => [p.id, p]))
  const moves: RosterMove[] = []
  for (const p of next) {
    const was = before.get(p.id)
    const base = { playerId: p.id, name: p.name, detail: p.status, seenAt }
    if (!was) moves.push({ ...base, kind: 'added' })
    else if (was.unit !== p.unit) {
      if (p.unit === 'Reserve') moves.push({ ...base, kind: 'to-reserve' })
      else if (was.unit === 'Reserve') moves.push({ ...base, kind: 'from-reserve' })
      else if (p.unit === 'Practice') moves.push({ ...base, kind: 'to-practice' })
      else if (was.unit === 'Practice') moves.push({ ...base, kind: 'from-practice' })
    }
  }
  for (const p of prev) if (!after.has(p.id)) moves.push({ playerId: p.id, name: p.name, kind: 'removed', seenAt })
  return moves
}
