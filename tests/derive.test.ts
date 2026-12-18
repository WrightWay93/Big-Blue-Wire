import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  cleanNote, currentPracticeDay, depthFlags, divisionPath, impliedPct, kickoffWindow, lastGame, nextGame,
  outCounts, outcome, practiceCell, practiceDays, recordFrom, restLabel, rosterMoves, seasonPhase, sortInjuries, upcoming,
} from '#/lib/derive'
import { broadcastKind } from '#/lib/broadcast'
import { formatRecord } from '#/lib/format'
import { DIVISION } from '#/config/team'
import type { Game, Injury, RosterPlayer } from '#/lib/types'

// v0's Nov 9 board, turned into raw values here (the board itself stores display strings, P6).
const board = JSON.parse(readFileSync(new URL('../fixtures/v0/board-2026-11-09.json', import.meta.url), 'utf8'))
const OPP: Record<string, string> = { Cowboys: '6', Eagles: '21', Commanders: '28' }
type V0Game = { id: string; week: string; opponent: string; where: string; state: string; result?: string | null; network?: string; kickoff?: string }
const games: Game[] = board.schedule.map((g: V0Game): Game => {
  if (g.state === 'bye') return { id: g.id, week: Number(g.week), kind: 'bye', dateLocked: true, networks: [] }
  const [us, them] = (g.result ?? '').split('–').map(Number)
  return {
    id: g.id, week: Number(g.week), kind: 'game', seasonType: 'regular',
    kickoff: g.kickoff ? new Date(g.kickoff).toISOString() : undefined, dateLocked: !!g.kickoff,
    home: g.where === 'Home', opponent: { id: OPP[g.opponent] ?? g.opponent, abbr: g.opponent.slice(0, 3).toUpperCase(), name: g.opponent },
    networks: g.network ? [g.network] : [], status: g.state === 'post' ? 'post' : 'pre',
    result: g.result ? { us, them, overtime: false } : undefined,
  }
})

describe('records and outcomes (B1, B12)', () => {
  it('derives the tie from the standings row (gp 8, w 5, l 2)', () => {
    const row = board.east[0]
    expect(formatRecord(recordFrom(row.w, row.l, row.gp))).toBe('5-2-1')
  })
  it('reads the 27–27 Week 5 game as a tie, not the board stored "L"', () => {
    const wk5 = games.find((g) => g.week === 5)!
    expect(board.schedule[4].outcome).toBe('L')
    expect(outcome(wk5.result!.us, wk5.result!.them)).toBe('T')
  })
})

describe('schedule (B4, R2, H2)', () => {
  it('drops the Week 8 bye once Week 9 is played', () => {
    expect(lastGame(games)!.week).toBe(9)
    const next = upcoming(games, 5)
    expect(next.map((g) => g.week)).toEqual([10, 11, 12, 13, 14])
    expect(next.some((g) => g.kind === 'bye')).toBe(false)
    expect(nextGame(games)!.opponent!.name).toBe('Commanders')
  })
  it('keeps a bye that is still ahead', () => {
    const early = games.map((g) => (g.week >= 7 && g.kind === 'game' ? { ...g, status: 'pre' as const, result: undefined } : g))
    expect(upcoming(early, 3).map((g) => g.kind)).toEqual(['game', 'bye', 'game'])
  })
  it('lists the division games left (three, as v0 said)', () => {
    expect(divisionPath(games, DIVISION.teamIds).map((g) => `${g.week}:${g.opponent!.name}`)).toEqual(['10:Commanders', '17:Cowboys', '18:Eagles'])
  })
})

describe('kickoff window and rest (H4, H5)', () => {
  it('labels windows from Eastern time, September (EDT) and December (EST) alike', () => {
    expect(kickoffWindow('2026-09-14T00:20:00Z')).toBe('sunday-night') // Sun Sep 13, 8:20 PM EDT
    expect(kickoffWindow('2026-09-13T17:00:00Z')).toBe('early')        // 1:00 PM EDT
    expect(kickoffWindow('2026-12-20T18:00:00Z')).toBe('early')        // 1:00 PM EST
    expect(kickoffWindow('2026-12-20T21:25:00Z')).toBe('late')         // 4:25 PM EST
    expect(kickoffWindow('2026-11-13T01:15:00Z')).toBe('thursday-night')
    expect(kickoffWindow('2026-12-29T01:15:00Z')).toBe('monday-night')
    expect(kickoffWindow('2026-10-11T13:30:00Z')).toBe('international') // 9:30 AM EDT
  })
  it('gives short week, off the bye and long week', () => {
    const wk10 = games.find((g) => g.week === 10)!
    expect(restLabel(games, wk10)).toBe('short-week') // Sun Nov 8 → Thu Nov 12
    expect(restLabel(games, games.find((g) => g.week === 9)!)).toBe('off-the-bye')
    expect(restLabel(games, games.find((g) => g.week === 11)!)).toBe('long-week') // Thu → Sun 10 days
    expect(restLabel(games, games.find((g) => g.week === 12)!)).toBeUndefined()
  })
})

describe('practice report (H8, B2)', () => {
  it('picks report days by game day', () => {
    expect(practiceDays('2026-12-20T18:00:00Z')).toEqual(['Wed', 'Thu', 'Fri']) // Sunday
    expect(practiceDays('2026-11-13T01:15:00Z')).toEqual(['Mon', 'Tue', 'Wed']) // Thursday
    expect(practiceDays('2026-12-29T01:15:00Z')).toEqual(['Thu', 'Fri', 'Sat']) // Monday
  })
  it('knows today only inside the week before kickoff', () => {
    const k = '2026-11-13T01:15:00Z'
    expect(currentPracticeDay(k, new Date('2026-11-10T15:00:00Z'))).toBe('Tue')
    expect(currentPracticeDay(k, new Date('2026-11-09T02:00:00Z'))).toBeUndefined() // Sunday night: too early
    expect(currentPracticeDay(k, new Date('2026-11-14T15:00:00Z'))).toBeUndefined() // after kickoff
  })
  it('fills a cell only when the note says so', () => {
    const note = 'Skattebo (hamstring) did not practice Wednesday. He was a limited participant Thursday.'
    expect(practiceCell(note, 'Wed')).toBe('DNP')
    expect(practiceCell(note, 'Thu')).toBe('LP')
    expect(practiceCell(note, 'Fri')).toBeNull()
    expect(practiceCell('Practiced in full Friday.', 'Fri')).toBe('FP')
    expect(practiceCell(board.practice[1].note, 'Wed')).toBeNull() // a Sunday inactive note
  })
  it('drops "inactive inactive" notes', () => {
    const notes = board.practice.map((p: { note: string }) => cleanNote(p.note))
    expect(board.practice.filter((p: { note: string }) => p.note === 'inactive inactive')).toHaveLength(5)
    expect(notes.filter((n: string | undefined) => n === undefined)).toHaveLength(5)
    expect(cleanNote('  ')).toBeUndefined()
    expect(cleanNote('Out with a hamstring injury')).toBe('Out with a hamstring injury')
  })
})

const injuries: Injury[] = board.injuries.map((i: { id: string; name: string; pos: string; status: string }, n: number) => ({
  playerId: i.id, teamId: '19', name: i.name, pos: i.pos, status: i.status, notedAt: `2026-11-0${(n % 8) + 1}T12:00:00Z`,
}))

describe('injuries (B5, B10)', () => {
  it('sorts the alphabetical list by severity, then latest note', () => {
    // v0 showed the first 6 in feed (alphabetical) order: Adebo first, a day-to-day player.
    expect(injuries[0].name).toBe('Paulson Adebo')
    const sorted = [...injuries].sort(sortInjuries)
    expect(sorted[0].status).toBe('Questionable')
    expect(sorted.at(-1)!.status).toBe('Day To Day')
    const ir = sorted.filter((i) => i.status === 'Injured Reserve')
    expect(ir.map((i) => i.notedAt)).toEqual([...ir.map((i) => i.notedAt)].sort().reverse())
  })
  it('counts the full lists, not the capped ones', () => {
    const inactives: Injury[] = board.practice.map((p: { id: string; name: string; pos: string; status: string }) => ({
      playerId: p.id, teamId: '19', name: p.name, pos: p.pos, status: p.status, notedAt: '2026-11-08T17:00:00Z',
    }))
    const opp: Injury[] = ['Out', 'Out', 'Out', 'Out', 'Questionable'].map((status, n) => ({
      playerId: `w${n}`, teamId: '28', name: `W${n}`, pos: 'LB', status, notedAt: '2026-11-08T17:00:00Z',
    }))
    const c = outCounts([...inactives, ...opp], '19', '28')
    expect(c.us.out).toBe(7) // v0 capped this at 5
    expect(c.them).toMatchObject({ out: 4, questionable: 1 })
  })
})

describe('depth flags (B13)', () => {
  it('flags Berrios: on IR and on the depth chart', () => {
    const roster: RosterPlayer[] = board.roster.map((p: { id: string; name: string; jersey: string; pos: string; unit: RosterPlayer['unit']; status: string }) => ({
      id: p.id, name: p.name, jersey: p.jersey, pos: p.pos, unit: p.unit, status: p.status,
    }))
    const flags = depthFlags(board.depth, roster)
    expect(flags.find((f) => f.name === 'Braxton Berrios')).toMatchObject({ unit: '3WR 1TE', pos: 'WR', status: 'Injured Reserve' })
  })
})

describe('odds (B7)', () => {
  it('turns −125 and +105 into implied percentages', () => {
    expect(impliedPct(-125)).toBe(55.6)
    expect(impliedPct(105)).toBe(48.8)
  })
})

describe('broadcastKind (H3)', () => {
  it('names each kind', () => {
    expect(broadcastKind(['CBS'])).toBe('local-cbs')
    expect(broadcastKind(['FOX'])).toBe('local-fox')
    expect(broadcastKind(['NBC', 'Peacock'])).toBe('national-broadcast')
    expect(broadcastKind(['ESPN', 'ABC'])).toBe('national-broadcast')
    expect(broadcastKind(['ESPN'])).toBe('national-cable')
    expect(broadcastKind(['NFL Network'])).toBe('national-cable')
    expect(broadcastKind(['Prime Video'])).toBe('streaming')
    expect(broadcastKind(['Netflix'])).toBe('streaming')
    expect(broadcastKind([])).toBe('unknown')
  })
})

// ---- season phases (M1): synthetic schedules built from the regular-season shape ----
const g = (week: number, seasonType: Game['seasonType'], done: boolean, us = 20, them = 10, kickoff = '2026-10-01T17:00:00Z'): Game => ({
  id: `${seasonType}-${week}`, week, kind: 'game', seasonType, kickoff, dateLocked: true, networks: [],
  status: done ? 'post' : 'pre', result: done ? { us, them, overtime: false } : undefined,
})

describe('seasonPhase (M1)', () => {
  it('reads the regular season', () => {
    expect(seasonPhase({ year: 2026, type: 'regular' }, games)).toEqual({ phase: 'regular', year: 2026 })
  })
  it('reads preseason from the feed, not the date', () => {
    expect(seasonPhase({ year: 2027, type: 'pre' }, [g(1, 'pre', false)])).toEqual({ phase: 'preseason', year: 2027 })
  })
  it('reads playoffs while the Giants are alive, including a January game of the previous season', () => {
    const jan = g(1, 'post', false, 0, 0, '2027-01-10T18:00:00Z')
    expect(seasonPhase({ year: 2026, type: 'post' }, [...games, jan])).toEqual({ phase: 'playoffs', year: 2026 })
    const wonWildCard = g(1, 'post', true, 24, 17, '2027-01-10T18:00:00Z')
    expect(seasonPhase({ year: 2026, type: 'post' }, [...games, wonWildCard]).phase).toBe('playoffs')
  })
  it('reads the offseason once the Giants are out', () => {
    const lost = g(1, 'post', true, 10, 31, '2027-01-10T18:00:00Z')
    expect(seasonPhase({ year: 2026, type: 'post' }, [...games, lost])).toEqual({ phase: 'offseason', year: 2026 })
    expect(seasonPhase({ year: 2026, type: 'post' }, games).phase).toBe('offseason') // missed the playoffs
    expect(seasonPhase({ year: 2026, type: 'off' }, []).phase).toBe('offseason')
    expect(seasonPhase(undefined, []).phase).toBe('offseason')
  })
})

describe('rosterMoves (M2)', () => {
  it('finds the moves between two pulls a day apart', () => {
    const day1 = [
      { id: '1', name: 'A Starter', unit: 'Offense' as const, status: 'Active' },
      { id: '2', name: 'B Hurt', unit: 'Defense' as const, status: 'Active' },
      { id: '3', name: 'C Squad', unit: 'Practice' as const, status: 'Practice Squad' },
      { id: '4', name: 'D Gone', unit: 'Special' as const, status: 'Active' },
      { id: '5', name: 'E Back', unit: 'Reserve' as const, status: 'Injured Reserve' },
    ]
    const day2 = [
      { id: '1', name: 'A Starter', unit: 'Offense' as const, status: 'Active' },
      { id: '2', name: 'B Hurt', unit: 'Reserve' as const, status: 'Injured Reserve' },
      { id: '3', name: 'C Squad', unit: 'Offense' as const, status: 'Active' },
      { id: '5', name: 'E Back', unit: 'Defense' as const, status: 'Active' },
      { id: '6', name: 'F New', unit: 'Practice' as const, status: 'Practice Squad' },
    ]
    const m = rosterMoves(day1, day2, '2026-12-02T12:00:00Z')
    expect(m.map((x) => `${x.name}:${x.kind}`).sort()).toEqual(
      ['B Hurt:to-reserve', 'C Squad:from-practice', 'D Gone:removed', 'E Back:from-reserve', 'F New:added'].sort(),
    )
    expect(m.find((x) => x.kind === 'to-reserve')!.detail).toBe('Injured Reserve')
    expect(rosterMoves(day2, day2, '2026-12-03T12:00:00Z')).toEqual([])
  })
})
