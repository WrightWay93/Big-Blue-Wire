// ESPN: one zod schema and one normalize…() per call (PROJECT_START §3.2, Step 3). Schemas list only
// the fields the desk reads; zod drops everything else. Output is raw values (P6): numbers, ISO UTC.
// Every function returns null when the payload doesn't match, so a bad pull never wipes the board.
import { z } from 'zod'
import { sanitizeTitle } from '../security/sanitize'
import type {
  DepthUnit, FormGame, Game, GameFile, Injury, LiveGame, Record3, RosterPlayer, StandingRow, TeamRates,
} from '#/lib/types'

// ---------- addresses (the only place ESPN URLs live; §6.5) ----------

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl'
const CORE = 'https://sports.core.api.espn.com/v2/sports/football/leagues/nfl'
const seg = (v: string) => encodeURIComponent(v)

/** Hosts ESPN responses may come from (and redirect within). */
export const ESPN_HOSTS = ['site.api.espn.com', 'sports.core.api.espn.com'] as const

export const ESPN_URL = {
  team: (abbr: string) => `${SITE}/teams/${seg(abbr)}`,
  schedule: (teamId: string) => `${SITE}/teams/${seg(teamId)}/schedule`,
  news: (abbr: string) => `${SITE}/news?team=${seg(abbr)}&limit=20`,
  roster: (teamId: string) => `${SITE}/teams/${seg(teamId)}/roster`,
  standings: () => 'https://site.api.espn.com/apis/v2/sports/football/nfl/standings',
  statistics: (teamId: string) => `${SITE}/teams/${seg(teamId)}/statistics`,
  depth: (teamId: string) => `${SITE}/teams/${seg(teamId)}/depthcharts`,
  summary: (eventId: string) => `${SITE}/summary?event=${seg(eventId)}`,
  injuryList: (teamId: string) => `${CORE}/teams/${seg(teamId)}/injuries?limit=100`,
  injury: (athleteId: string, injuryId: string) => `${CORE}/athletes/${seg(athleteId)}/injuries/${seg(injuryId)}`,
  venue: (venueId: string) => `${CORE}/venues/${seg(venueId)}`,
  status: (eventId: string) => `${CORE}/events/${seg(eventId)}/competitions/${seg(eventId)}/status`,
  score: (eventId: string, teamId: string) => `${CORE}/events/${seg(eventId)}/competitions/${seg(eventId)}/competitors/${seg(teamId)}/score`,
}

const id = z.union([z.string(), z.number()]).transform(String)
const num = z.union([z.number(), z.string()]).transform((v) => Number(v)).pipe(z.number().finite())
const iso = z.string().transform((s, ctx) => {
  const t = Date.parse(s)
  if (!Number.isFinite(t)) {
    ctx.addIssue({ code: 'custom', message: 'bad date' })
    return z.NEVER
  }
  return new Date(t).toISOString()
})

const parse = <T extends z.ZodTypeAny>(schema: T, json: unknown): z.output<T> | null => {
  const r = schema.safeParse(json)
  return r.success ? r.data : null
}

/** "7-5-1" or "1-0" → a record. */
export function parseRecord(s: string | undefined): Record3 | undefined {
  const m = s?.match(/^(\d+)-(\d+)(?:-(\d+))?$/)
  return m ? { w: +m[1], l: +m[2], t: m[3] ? +m[3] : 0 } : undefined
}

// ---------- team: teams/nyg ----------

const TeamSchema = z.object({
  team: z.object({
    id,
    abbreviation: z.string(),
    displayName: z.string(),
    record: z.object({ items: z.array(z.object({ stats: z.array(z.object({ name: z.string(), value: z.number() })) })).min(1) }),
    nextEvent: z.array(z.object({ id })).optional(),
  }),
})

export function normalizeTeam(json: unknown) {
  const d = parse(TeamSchema, json)
  if (!d) return null
  const s = Object.fromEntries(d.team.record.items[0].stats.map((x) => [x.name, x.value]))
  return {
    id: d.team.id,
    abbr: d.team.abbreviation,
    name: d.team.displayName,
    record: { w: s.wins ?? 0, l: s.losses ?? 0, t: s.ties ?? 0 },
    nextEventId: d.team.nextEvent?.[0]?.id,
  }
}

// ---------- schedule: teams/19/schedule ----------

const Competitor = z.object({
  id,
  homeAway: z.enum(['home', 'away']),
  team: z.object({ id, abbreviation: z.string(), displayName: z.string() }),
  score: z.object({ value: z.number() }).optional(),
  record: z.array(z.object({ type: z.string(), displayValue: z.string() })).optional(),
})

const Status = z.object({
  period: z.number().optional(),
  type: z.object({ state: z.enum(['pre', 'in', 'post']), name: z.string(), detail: z.string().optional() }),
})

const ScheduleSchema = z.object({
  season: z.object({ year: z.number(), type: z.number() }),
  byeWeek: z.number().optional(),
  events: z.array(
    z.object({
      id,
      date: iso,
      timeValid: z.boolean().optional(),
      seasonType: z.object({ type: z.number() }).optional(),
      week: z.object({ number: z.number() }),
      competitions: z
        .array(
          z.object({
            venue: z.object({ fullName: z.string(), address: z.object({ city: z.string().optional() }).optional() }).optional(),
            competitors: z.array(Competitor).length(2),
            broadcasts: z.array(z.object({ media: z.object({ shortName: z.string() }) })).optional(),
            status: Status,
          }),
        )
        .min(1),
    }),
  ),
})

const SEASON_TYPE: Record<number, 'pre' | 'regular' | 'post' | 'off'> = { 1: 'pre', 2: 'regular', 3: 'post', 4: 'off' }

export function normalizeSchedule(json: unknown, teamId: string) {
  const d = parse(ScheduleSchema, json)
  if (!d) return null
  const games: Game[] = d.events.map((e) => {
    const c = e.competitions[0]
    const us = c.competitors.find((x) => x.team.id === teamId)
    const them = c.competitors.find((x) => x.team.id !== teamId)
    const state = c.status.type.state
    const st = SEASON_TYPE[e.seasonType?.type ?? d.season.type]
    const locked = e.timeValid !== false
    const done = state === 'post' && us?.score && them?.score
    return {
      id: e.id,
      week: e.week.number,
      kind: 'game',
      seasonType: st === 'off' ? undefined : st,
      kickoff: locked ? e.date : undefined,
      dateLocked: locked,
      home: us?.homeAway === 'home',
      opponent: them
        ? {
            id: them.team.id, abbr: them.team.abbreviation, name: them.team.displayName,
            record: parseRecord(them.record?.find((r) => r.type === 'total')?.displayValue),
          }
        : undefined,
      venue: c.venue ? { name: c.venue.fullName, city: c.venue.address?.city } : undefined,
      networks: (c.broadcasts ?? []).map((b) => b.media.shortName),
      status: c.status.type.name === 'STATUS_POSTPONED' ? 'postponed' : state,
      result: done
        ? {
            us: us!.score!.value, them: them!.score!.value,
            overtime: (c.status.period ?? 0) > 4 || /OT/.test(c.status.type.detail ?? ''),
          }
        : undefined,
    }
  })
  // The bye joins only a real schedule: an empty events list must stay empty (storage rule 3 keeps the stored one).
  if (games.length && d.byeWeek && d.byeWeek > 0 && !games.some((g) => g.week === d.byeWeek)) {
    games.push({ id: `bye-${d.season.year}-${d.byeWeek}`, week: d.byeWeek, kind: 'bye', seasonType: 'regular', dateLocked: true, networks: [] })
  }
  games.sort((a, b) => a.week - b.week)
  return { season: { year: d.season.year, type: SEASON_TYPE[d.season.type] ?? 'regular' }, games }
}

// ---------- news: news?team=nyg ----------

const NewsSchema = z.object({
  articles: z.array(
    z.object({
      headline: z.string(),
      type: z.string().optional(),
      published: iso,
      links: z.object({ web: z.object({ href: z.string() }) }),
      categories: z
        .array(z.object({ type: z.string().optional(), sportId: z.number().optional(), teamId: id.optional(), athleteId: id.optional() }))
        .optional(),
    }),
  ),
})

const NFL_SPORT_ID = 28

export type EspnNewsItem = {
  title: string
  url: string            // raw; canonicalUrl() and allowedLink() run in the pipeline
  publishedAt: string
  video: boolean
  tags: { teamIds: string[]; athleteIds: string[] }  // NFL team tags only, distinct
}

/** Titles and links only: no description, no images (legal pass). */
export function normalizeNews(json: unknown): EspnNewsItem[] | null {
  const d = parse(NewsSchema, json)
  if (!d) return null
  return d.articles.map((a) => {
    const cats = a.categories ?? []
    return {
      title: sanitizeTitle(a.headline),
      url: a.links.web.href,
      publishedAt: a.published,
      video: a.type === 'Media',
      tags: {
        teamIds: [...new Set(cats.filter((c) => c.type === 'team' && c.sportId === NFL_SPORT_ID && c.teamId).map((c) => c.teamId!))],
        athleteIds: [...new Set(cats.filter((c) => c.type === 'athlete' && c.athleteId).map((c) => c.athleteId!))],
      },
    }
  })
}

// ---------- roster: teams/19/roster ----------

const Athlete = z.object({
  id,
  fullName: z.string(),
  jersey: z.string().optional(),
  position: z.object({ abbreviation: z.string() }).optional(),
  status: z.object({ name: z.string() }).optional(),
  injuries: z.array(z.object({ status: z.string(), date: iso.optional() })).optional(),
  displayHeight: z.string().optional(),
  weight: z.number().optional(),
  age: z.number().optional(),
  experience: z.object({ years: z.number() }).optional(),
  college: z.object({ name: z.string() }).optional(),
})

const RosterSchema = z.object({
  athletes: z.array(z.object({ position: z.string(), items: z.array(Athlete) })),
  coach: z.array(z.object({ firstName: z.string(), lastName: z.string() })).optional(),
})

const UNIT: Record<string, RosterPlayer['unit']> = {
  offense: 'Offense', defense: 'Defense', specialTeam: 'Special',
  injuredReserveOrOut: 'Reserve', suspended: 'Reserve', practiceSquad: 'Practice',
}

export function normalizeRoster(json: unknown, teamId: string) {
  const d = parse(RosterSchema, json)
  if (!d) return null
  const roster: RosterPlayer[] = []
  const injuries: Injury[] = []
  for (const group of d.athletes) {
    const unit = UNIT[group.position]
    if (!unit) continue
    for (const a of group.items) {
      const inj = a.injuries?.[0]
      roster.push({
        id: a.id, name: sanitizeTitle(a.fullName), jersey: a.jersey ?? '', pos: a.position?.abbreviation ?? '', unit,
        // Reserve players carry the list they're on ("Injured Reserve"); everyone else their roster status.
        status: unit === 'Reserve' && inj ? inj.status : a.status?.name ?? '',
        height: a.displayHeight, weight: a.weight, age: a.age, experience: a.experience?.years, college: a.college?.name,
      })
      if (inj?.date)
        injuries.push({ playerId: a.id, teamId, name: sanitizeTitle(a.fullName), pos: a.position?.abbreviation ?? '', status: inj.status, notedAt: inj.date })
    }
  }
  const c = d.coach?.[0]
  return { roster, injuries, coach: c ? `${c.firstName} ${c.lastName}` : undefined }
}

// ---------- standings: v2 standings (by conference) ----------

const Entry = z.object({
  team: z.object({ id, displayName: z.string() }),
  stats: z.array(z.object({ name: z.string(), value: z.number().optional(), displayValue: z.string().optional() })),
})
type Group = { name?: string; standings?: { entries: z.infer<typeof Entry>[] }; children?: Group[] }
const GroupSchema: z.ZodType<Group> = z.lazy(() =>
  z.object({ name: z.string().optional(), standings: z.object({ entries: z.array(Entry) }).optional(), children: z.array(GroupSchema).optional() }),
)

/** The division's rows, ordered by win percentage then division record (ESPN's table has no division rank). */
export function normalizeStandings(json: unknown, division: { name: string; teamIds: readonly string[] }, teamId: string) {
  const d = parse(GroupSchema, json)
  if (!d) return null
  const entries: z.infer<typeof Entry>[] = []
  const walk = (g: Group) => {
    g.standings?.entries.forEach((e) => entries.push(e))
    g.children?.forEach(walk)
  }
  walk(d)
  const rows = entries
    .filter((e) => division.teamIds.includes(e.team.id))
    .map((e) => {
      const s = Object.fromEntries(e.stats.map((x) => [x.name, x]))
      const v = (k: string) => s[k]?.value ?? 0
      return {
        row: {
          teamId: e.team.id, name: e.team.displayName,
          record: { w: v('wins'), l: v('losses'), t: v('ties') },
          pointsFor: v('pointsFor'), pointsAgainst: v('pointsAgainst'),
          streak: s.streak?.displayValue,
        } satisfies StandingRow,
        pct: v('winPercent'),
        div: v('divisionWinPercent') || (v('divisionWins') + v('divisionTies') / 2) / Math.max(1, v('divisionWins') + v('divisionLosses') + v('divisionTies')),
      }
    })
    .sort((a, b) => b.pct - a.pct || b.div - a.div || a.row.name.localeCompare(b.row.name))
  if (rows.length !== division.teamIds.length) return null
  const rank = rows.findIndex((r) => r.row.teamId === teamId) + 1
  return { standings: { division: division.name, rows: rows.map((r) => r.row) }, divisionRank: rank || undefined }
}

// ---------- statistics: teams/19/statistics ----------

const StatCats = z.array(z.object({ name: z.string(), stats: z.array(z.object({ name: z.string(), value: z.number().nullable().optional() })) }))
const StatsSchema = z.object({
  results: z.object({ stats: z.object({ categories: StatCats }), opponent: StatCats.optional() }),
})

export function normalizeStatistics(json: unknown): TeamRates | null {
  const d = parse(StatsSchema, json)
  if (!d) return null
  const pick = (cats: z.infer<typeof StatCats>, cat: string, name: string) =>
    cats.find((c) => c.name === cat)?.stats.find((s) => s.name === name)?.value ?? undefined
  const us = d.results.stats.categories
  const them = d.results.opponent ?? []
  const n = (v: number | undefined) => v ?? 0
  return {
    pointsPerGame: n(pick(us, 'scoring', 'totalPointsPerGame')),
    yardsPerGame: n(pick(us, 'passing', 'yardsPerGame')),
    passYardsPerGame: n(pick(us, 'passing', 'netPassingYardsPerGame')),
    rushYardsPerGame: n(pick(us, 'rushing', 'rushingYardsPerGame')),
    pointsAllowedPerGame: n(pick(them, 'passing', 'totalPointsPerGame')),
    yardsAllowedPerGame: n(pick(them, 'passing', 'yardsPerGame')),
    passYards: n(pick(us, 'passing', 'netPassingYards')),
    rushYards: n(pick(us, 'rushing', 'rushingYards')),
    takeaways: n(pick(us, 'miscellaneous', 'totalTakeaways')),
    sacks: n(pick(us, 'defensive', 'sacks')),
    turnoverMargin: n(pick(us, 'miscellaneous', 'turnOverDifferential')),
  }
}

// ---------- depth chart: teams/19/depthcharts ----------

const DepthSchema = z.object({
  depthchart: z.array(
    z.object({
      name: z.string(),
      positions: z.record(
        z.string(),
        z.object({
          position: z.object({ abbreviation: z.string() }).optional(),
          athletes: z.array(z.object({ id, displayName: z.string() })),
        }),
      ),
    }),
  ),
})

export function normalizeDepth(json: unknown): DepthUnit[] | null {
  const d = parse(DepthSchema, json)
  if (!d) return null
  return d.depthchart.map((u) => ({
    name: u.name,
    rows: Object.entries(u.positions).map(([key, p]) => ({
      pos: p.position?.abbreviation ?? key.toUpperCase(),
      players: p.athletes.map((a) => ({ id: a.id, name: sanitizeTitle(a.displayName) })),
    })),
  }))
}

// ---------- game summary: summary?event= (next game; injuries, odds, venue, form, leaders) ----------

const SummarySchema = z.object({
  header: z.object({
    id,
    competitions: z.array(z.object({ competitors: z.array(z.object({ id, homeAway: z.enum(['home', 'away']) })) })).min(1),
  }),
  gameInfo: z.object({
    venue: z.object({ id: id.optional(), fullName: z.string(), grass: z.boolean().optional(), address: z.object({ city: z.string().optional(), zipCode: z.string().optional() }).optional() }).optional(),
  }).optional(),
  injuries: z
    .array(
      z.object({
        team: z.object({ id }),
        injuries: z.array(
          z.object({
            status: z.string(),
            date: iso,
            athlete: z.object({ id, displayName: z.string(), position: z.object({ abbreviation: z.string() }).optional() }),
            details: z.object({ type: z.string().optional() }).optional(),
          }),
        ),
      }),
    )
    .optional(),
  pickcenter: z
    .array(
      z.object({
        provider: z.object({ name: z.string() }).optional(),
        spread: z.number().optional(),
        overUnder: z.number().optional(),
        homeTeamOdds: z.object({ moneyLine: z.number().optional() }).optional(),
        awayTeamOdds: z.object({ moneyLine: z.number().optional() }).optional(),
      }),
    )
    .optional(),
  predictor: z.object({ homeTeam: z.object({ gameProjection: num.optional() }), awayTeam: z.object({ gameProjection: num.optional() }) }).optional(),
  lastFiveGames: z
    .array(
      z.object({
        team: z.object({ id }),
        events: z.array(
          z.object({
            week: z.number(), atVs: z.string(), homeTeamId: id, homeTeamScore: num, awayTeamScore: num,
            opponent: z.object({ abbreviation: z.string() }),
          }),
        ),
      }),
    )
    .optional(),
  leaders: z
    .array(
      z.object({
        team: z.object({ id }),
        leaders: z.array(
          z.object({
            name: z.string(),
            leaders: z.array(z.object({ displayValue: z.string(), athlete: z.object({ id, displayName: z.string() }) })),
          }),
        ),
      }),
    )
    .optional(),
})

const LEADER_CATEGORY: Record<string, 'passing' | 'rushing' | 'receiving'> = {
  passingYards: 'passing', rushingYards: 'rushing', receivingYards: 'receiving',
}

export function normalizeSummary(json: unknown, teamId: string) {
  const d = parse(SummarySchema, json)
  if (!d) return null
  const comps = d.header.competitions[0].competitors
  const weHome = comps.find((c) => c.id === teamId)?.homeAway === 'home'
  const themId = comps.find((c) => c.id !== teamId)?.id
  const injuries: Injury[] = (d.injuries ?? []).flatMap((t) =>
    t.injuries.map((i) => ({
      playerId: i.athlete.id, teamId: t.team.id, name: sanitizeTitle(i.athlete.displayName),
      pos: i.athlete.position?.abbreviation ?? '', status: i.status, body: i.details?.type, notedAt: i.date,
    })),
  )
  const pc = d.pickcenter?.[0]
  const usOdds = weHome ? pc?.homeTeamOdds : pc?.awayTeamOdds
  const themOdds = weHome ? pc?.awayTeamOdds : pc?.homeTeamOdds
  const usPct = (weHome ? d.predictor?.homeTeam : d.predictor?.awayTeam)?.gameProjection
  const form = (who: string | undefined): FormGame[] =>
    (d.lastFiveGames?.find((t) => t.team.id === who)?.events ?? []).map((e) => {
      const home = e.homeTeamId === who
      return { week: e.week, opponentAbbr: e.opponent.abbreviation, home, us: home ? e.homeTeamScore : e.awayTeamScore, them: home ? e.awayTeamScore : e.homeTeamScore, overtime: false }
    })
  const leaders: GameFile['leaders'] = (d.leaders ?? []).flatMap((t) =>
    t.leaders.flatMap((c) => {
      const category = LEADER_CATEGORY[c.name]
      const top = c.leaders[0]
      return category && top
        ? [{ team: t.team.id === teamId ? 'us' as const : 'them' as const, category, playerId: top.athlete.id, name: sanitizeTitle(top.athlete.displayName), line: sanitizeTitle(top.displayValue) }]
        : []
    }),
  )
  const v = d.gameInfo?.venue
  // ESPN's spread is the home side's; flip it for an away game so it reads from the Giants' side.
  const spread = pc?.spread === undefined ? undefined : weHome ? pc.spread : -pc.spread
  return {
    gameId: d.header.id,
    opponentId: themId,
    injuries,
    venue: v ? { id: v.id, name: v.fullName, city: v.address?.city, zip: v.address?.zipCode, grass: v.grass } : undefined,
    gameFile: {
      gameId: d.header.id,
      projection: usPct !== undefined ? { usPct, source: 'ESPN' } : undefined,
      odds: pc
        ? { usMoneyline: usOdds?.moneyLine, themMoneyline: themOdds?.moneyLine, spread, total: pc.overUnder, provider: pc.provider?.name }
        : undefined,
      surface: v?.grass === undefined ? undefined : v.grass ? 'grass' : 'turf',
      form: { us: form(teamId), them: form(themId) },
      leaders,
    } satisfies Omit<GameFile, 'rates' | 'weather'>,
  }
}

// ---------- core API: live status and score (P9: small reads for live ticks) ----------

const CoreStatusSchema = z.object({
  displayClock: z.string(),
  period: z.number(),
  type: z.object({ state: z.enum(['pre', 'in', 'post']), completed: z.boolean(), detail: z.string().optional() }),
})
const CoreScoreSchema = z.object({ value: z.number() })

export function normalizeLive(
  gameId: string,
  statusJson: unknown,
  usScoreJson: unknown,
  themScoreJson: unknown,
  now: Date,
): (LiveGame & { state: 'pre' | 'in' | 'post' }) | null {
  const st = parse(CoreStatusSchema, statusJson)
  const us = parse(CoreScoreSchema, usScoreJson)
  const them = parse(CoreScoreSchema, themScoreJson)
  if (!st || !us || !them) return null
  return { gameId, us: us.value, them: them.value, period: st.period, clock: st.displayClock, updatedAt: now.toISOString(), state: st.type.state }
}

// ---------- core API: one injury's note (feeds the practice grid; the comment itself isn't shown) ----------

const CoreInjurySchema = z.object({
  id,
  shortComment: z.string().optional(),
  longComment: z.string().optional(),
  status: z.string(),
  date: iso,
})

export function normalizeInjuryNote(json: unknown) {
  const d = parse(CoreInjurySchema, json)
  if (!d) return null
  const note = [d.shortComment, d.longComment].filter(Boolean).map((s) => sanitizeTitle(s)).join(' ')
  return { injuryId: d.id, status: d.status, notedAt: d.date, note: note || undefined }
}

const CoreListSchema = z.object({ items: z.array(z.object({ $ref: z.string() })) })

/** The injury ids on a team's core list; each detail is fetched only when its id is new (subrequest budget). */
export function normalizeInjuryList(json: unknown): { injuryId: string; athleteId: string }[] | null {
  const d = parse(CoreListSchema, json)
  if (!d) return null
  return d.items.flatMap((i) => {
    const m = i.$ref.match(/\/athletes\/(\d+)\/injuries\/(\d+)/)
    return m ? [{ athleteId: m[1], injuryId: m[2] }] : []
  })
}

// ---------- core API: venue (the one place ESPN says indoor; cached by venue id) ----------

const CoreVenueSchema = z.object({
  id,
  fullName: z.string(),
  indoor: z.boolean().optional(),
  grass: z.boolean().optional(),
  address: z.object({ city: z.string().optional(), zipCode: z.string().optional() }).optional(),
})

export function normalizeVenue(json: unknown) {
  const d = parse(CoreVenueSchema, json)
  if (!d) return null
  return { id: d.id, name: d.fullName, city: d.address?.city, zip: d.address?.zipCode, indoor: d.indoor, grass: d.grass }
}
