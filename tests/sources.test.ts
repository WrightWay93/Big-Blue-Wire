// Normalizers against real captured responses (fixtures/espn, fixtures/weather, fixtures/feeds; captured 2026-12-19).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DIVISION, TEAM } from '#/config/team'
import { SOURCES, sourceById } from '#/config/sources'
import { canonicalUrl, isGiantsStory } from '#/lib/stories'
import { allowedLink, decodeEntities, sanitizeTitle, TITLE_MAX } from '#/server/security/sanitize'
import * as E from '#/server/sources/espn'
import { parseFeed, toStoryItem } from '#/server/sources/feeds'
import { forecastUrl, gameWeather, geocodeUrl, normalizeGeocode } from '#/server/sources/weather'

const fx = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8')
const j = (f: string) => JSON.parse(fx(f)) as unknown
const US = TEAM.espnId

describe('ESPN schedule', () => {
  const s = E.normalizeSchedule(j('espn/schedule.json'), US)!
  const wk = (n: number) => s.games.find((g) => g.week === n)!

  it('reads the season from the feed and lists 17 games plus the bye', () => {
    expect(s.season).toEqual({ year: 2026, type: 'regular' })
    expect(s.games.filter((g) => g.kind === 'game')).toHaveLength(17)
    expect(wk(8)).toMatchObject({ kind: 'bye', networks: [] })
    expect(s.games.map((g) => g.week)).toEqual([...s.games.map((g) => g.week)].sort((a, b) => a - b))
  })

  it('keeps raw scores, flags overtime, and leaves the tie for outcome()', () => {
    expect(wk(5)).toMatchObject({ home: false, status: 'post', result: { us: 27, them: 27, overtime: true }, networks: ['Fox'] })
    expect(wk(5).opponent).toEqual({ id: '28', abbr: 'WSH', name: 'Washington Commanders', record: { w: 1, l: 3, t: 1 } })
  })

  it('gives no kickoff when ESPN marks the time not valid (Week 18)', () => {
    expect(wk(18)).toMatchObject({ dateLocked: false, kickoff: undefined, networks: [] })
  })

  it('takes kickoff in ISO UTC and the next game from the feed', () => {
    expect(wk(15)).toMatchObject({ id: '401873130', kickoff: '2026-12-20T18:00:00.000Z', home: true, status: 'pre', networks: ['CBS'] })
    expect(wk(16).networks).toEqual(['ESPN', 'ABC'])
  })

  it('returns null, never throws, on a payload that does not match', () => {
    expect(E.normalizeSchedule({ events: 'nope' }, US)).toBeNull()
    expect(E.normalizeSchedule(null, US)).toBeNull()
  })
})

describe('ESPN team, roster, standings', () => {
  it('reads the record and next event', () => {
    expect(E.normalizeTeam(j('espn/team.json'))).toEqual({
      id: '19', abbr: 'NYG', name: 'New York Giants', record: { w: 7, l: 5, t: 1 }, nextEventId: '401873130',
    })
  })

  it('maps roster groups to units, takes the coach, and lists injury statuses', () => {
    const r = E.normalizeRoster(j('espn/roster.json'), US)!
    expect(r.coach).toBe('John Harbaugh')
    expect(r.roster.length).toBeGreaterThan(50)
    expect(new Set(r.roster.map((p) => p.unit))).toEqual(new Set(['Offense', 'Defense', 'Special', 'Reserve', 'Practice']))
    const austin = r.roster.find((p) => p.name === 'Calvin Austin III')!
    expect(austin).toMatchObject({ unit: 'Reserve', status: 'Injured Reserve', pos: 'WR' })
    expect(r.injuries.find((i) => i.name === 'Darnell Mooney')).toMatchObject({ status: 'Out', teamId: '19', notedAt: '2026-12-18T21:13:00.000Z' })
    expect(r.roster.every((p) => !('headshot' in p))).toBe(true)
  })

  it('builds the NFC East table and the Giants division rank', () => {
    const s = E.normalizeStandings(j('espn/standings.json'), DIVISION, US)!
    expect(s.standings.division).toBe('NFC East')
    expect(s.standings.rows.map((r) => r.teamId)).toEqual(['19', '28', '6', '21'])
    expect(s.standings.rows[0]).toMatchObject({ record: { w: 7, l: 5, t: 1 }, pointsFor: 293, pointsAgainst: 315, streak: 'L2' })
    expect(s.divisionRank).toBe(1)
  })

  it('reads team rates, with "allowed" from the opponent side', () => {
    const t = E.normalizeStatistics(j('espn/statistics.json'))!
    expect(t).not.toBeNull()
    expect(t.pointsAllowedPerGame).toBeCloseTo(24.231, 2)
    expect(t.yardsAllowedPerGame).toBeCloseTo(341.385, 2)
    for (const v of Object.values(t)) expect(Number.isFinite(v)).toBe(true)
  })

  it('reads the depth chart units', () => {
    const d = E.normalizeDepth(j('espn/depthcharts.json'))!
    expect(d.map((u) => u.name).sort()).toEqual(['3WR 1TE', 'Base 3-4 D', 'Special Teams'])
    expect(d.every((u) => u.rows.every((r) => r.pos && r.players.every((p) => p.id && p.name)))).toBe(true)
  })
})

describe('ESPN game summary (next game)', () => {
  const s = E.normalizeSummary(j('espn/summary-401873130.json'), US)!

  it('gives designations with body part for both teams', () => {
    expect(s.opponentId).toBe('5')
    expect(s.injuries.find((i) => i.name === 'Francis Mauigoa')).toMatchObject({ teamId: '19', status: 'Out', body: 'Shoulder' })
    expect(new Set(s.injuries.map((i) => i.teamId)).size).toBe(2)
  })

  it('reads odds from the Giants side, projection, surface and venue ZIP', () => {
    expect(s.gameFile.odds).toEqual({ usMoneyline: -151, themMoneyline: 127, spread: -3, total: 41.5, provider: 'DraftKings' })
    expect(s.gameFile.projection).toEqual({ usPct: 62.6, source: 'ESPN' })
    expect(s.gameFile.surface).toBe('turf')
    expect(s.venue).toMatchObject({ id: '3839', name: 'MetLife Stadium', zip: '07073' })
  })

  it('reads form and leaders for both sides', () => {
    expect(s.gameFile.form.us).toHaveLength(5)
    expect(s.gameFile.form.us[4]).toEqual({ week: 14, opponentAbbr: 'SEA', home: false, us: 10, them: 38, overtime: false })
    expect(s.gameFile.leaders.filter((l) => l.team === 'us').map((l) => l.category)).toEqual(['passing', 'rushing', 'receiving'])
  })
})

describe('ESPN core API (small reads)', () => {
  it('reads live status and score', () => {
    const now = new Date('2026-12-19T12:00:00Z')
    const s = j('espn/core-score-401873130.json')
    expect(E.normalizeLive('401873130', j('espn/core-status-401873130.json'), s, s, now)).toEqual({
      gameId: '401873130', us: 0, them: 0, period: 0, clock: '0:00', updatedAt: now.toISOString(), state: 'pre',
    })
    expect(E.normalizeLive('x', {}, s, s, now)).toBeNull()
  })

  it('lists injury ids and reads one note, sanitized', () => {
    const list = E.normalizeInjuryList(j('espn/core-team-injuries.json'))!
    expect(list.length).toBeGreaterThan(20)
    expect(list[0]).toEqual({ athleteId: '4870914', injuryId: '654014' })
    const n = E.normalizeInjuryNote(j('espn/core-injury-detail.json'))!
    expect(n).toMatchObject({ injuryId: '653976', status: 'Active', notedAt: '2026-12-19T01:27:00.000Z' })
    expect(n.note).toMatch(/^Gipson \(knee\)/)
    expect(E.normalizeInjuryNote({ id: 1, status: 'Out', date: 'x', shortComment: '<script>alert(1)</script>Hi' })).toBeNull()
    expect(E.normalizeInjuryNote({ id: 1, status: 'Out', date: '2026-12-01T00:00Z', shortComment: '<b>Hi</b> <script>x()</script>' })!.note).toBe('Hi')
  })

  it('reads the venue indoor flag (the only ESPN field that has it)', () => {
    expect(E.normalizeVenue(j('espn/core-venue-3891.json'))).toMatchObject({ id: '3891', indoor: true, zip: '77054' })
    expect(E.normalizeVenue(j('espn/core-venue-3839.json'))).toMatchObject({ indoor: false, grass: false })
  })
})

describe('ESPN news through the relevance rule', () => {
  const r = E.normalizeNews(j('espn/news.json'))!
  const roster = E.normalizeRoster(j('espn/roster.json'), US)!
  const ctx = { roster: roster.roster.map((p) => ({ id: p.id, name: p.name })), coach: roster.coach }
  const keep = (t: string) => {
    const a = r.find((x) => x.title.startsWith(t))!
    return isGiantsStory(a.title, ctx, a.tags, US)
  }

  it('counts NFL team tags only, as distinct strings', () => {
    for (const a of r) {
      expect(new Set(a.tags.teamIds).size).toBe(a.tags.teamIds.length)
      expect(a.tags.teamIds.every((t) => typeof t === 'string')).toBe(true)
    }
    const judge = r.find((a) => a.title.includes('Joe Judge'))!
    expect(judge.tags.teamIds).toEqual(['19'])   // Ole Miss and LSU tags are college teams, not counted
  })

  it('keeps Giants items and drops league-wide ones', () => {
    expect(keep('Dak Prescott to check scoreboard')).toBe(false)  // 3 NFL teams tagged, no Giants name in the title
    expect(keep('A look at Week 15')).toBe(false)
    expect(keep('NFL Power Rankings')).toBe(false)
    expect(keep('Browns RB Quinshon Judkins')).toBe(true)        // 2 teams tagged, Giants one of them
    expect(keep('Sources: Giants center Bryan Hudson')).toBe(true)
    expect(r.filter((a) => isGiantsStory(a.title, ctx, a.tags, US))).toHaveLength(9)
  })

  it('marks video clips and passes only https links on ESPN hosts', () => {
    expect(r.filter((a) => a.video).length).toBeGreaterThan(0)
    const hosts = sourceById('espn-news')!.allowedHosts
    for (const a of r) expect(allowedLink(canonicalUrl(a.url) ?? '', hosts)).not.toBeNull()
  })
})

describe('NY Post feed (mixed scope)', () => {
  const src = sourceById('nypost')!
  const roster = E.normalizeRoster(j('espn/roster.json'), US)!
  const ctx = { roster: roster.roster.map((p) => ({ id: p.id, name: p.name })), coach: roster.coach }
  const f = parseFeed(fx('feeds/nypost.xml'))

  it('is marked mixed and stays disabled pending the terms decision', () => {
    expect(src.scope).toBe('mixed')
    expect(src.enabled).toBe(false)
  })

  it('decodes titles once and drops the non-Giants items', () => {
    if (!f.ok) throw new Error('parse failed')
    const titles = f.items.map((i) => sanitizeTitle(i.title))
    expect(titles.some((t) => t.includes('&#'))).toBe(false)
    const kept = titles.filter((t) => isGiantsStory(t, ctx))
    expect(kept).toContain('Two bust-to-boom QBs have turned Giants-Browns into the biggest game no one saw coming')
    expect(kept.some((t) => t.startsWith('Tom Brady'))).toBe(false)
    expect(kept.some((t) => t.startsWith('Breakout running back Bucky Irving'))).toBe(false)
    expect(kept).toHaveLength(f.items.length - 2)
    for (const i of f.items) expect(allowedLink(canonicalUrl(i.link) ?? '', src.allowedHosts)).not.toBeNull()
  })
})

describe('Open-Meteo', () => {
  it('builds only fixed https URLs on its own hosts', () => {
    expect(geocodeUrl('07073')).toBe('https://geocoding-api.open-meteo.com/v1/search?name=07073&count=3&countryCode=US&language=en&format=json')
    expect(geocodeUrl('07073&x=1')).toBeNull()
    expect(new URL(forecastUrl(40.83399, -74.09709)).host).toBe('api.open-meteo.com')
  })

  it('geocodes by ZIP and refuses a result without that postcode', () => {
    expect(normalizeGeocode(j('weather/geocode-07073.json'), '07073')).toEqual({ lat: 40.83399, lon: -74.09709 })
    expect(normalizeGeocode(j('weather/geocode-07073.json'), '77054')).toBeNull()
  })

  const now = new Date('2026-12-19T12:00:00Z')
  const fc = j('weather/forecast-metlife.json')

  it('picks the forecast hour at kickoff', () => {
    expect(gameWeather(fc, '2026-12-20T18:00:00.000Z', false, now)).toEqual({
      tempF: 40.8, precipPct: 1, gustMph: 18.3, forecastFor: '2026-12-20T18:00:00.000Z',
    })
  })

  it('says indoor without a forecast, and nothing outside the window or when indoor is unknown', () => {
    expect(gameWeather(undefined, '2026-12-20T18:00:00.000Z', true, now)).toEqual({ indoor: true })
    expect(gameWeather(fc, '2026-12-29T01:15:00.000Z', false, now)).toBeUndefined()   // 9+ days out
    expect(gameWeather(fc, '2026-12-18T18:00:00.000Z', false, now)).toBeUndefined()   // already played
    expect(gameWeather(fc, '2026-12-20T18:00:00.000Z', undefined, now)).toBeUndefined()
    expect(gameWeather(fc, undefined, false, now)).toBeUndefined()
    expect(gameWeather({ hourly: {} }, '2026-12-20T18:00:00.000Z', false, now)).toBeUndefined()
  })
})

describe('outlet feeds captured 2026-12-19', () => {
  const roster = E.normalizeRoster(j('espn/roster.json'), US)!
  const ctx = { roster: roster.roster.map((p) => ({ id: p.id, name: p.name })), coach: roster.coach }
  const cases: [id: string, file: string, format: number, kept: number][] = [
    ['giants-com', 'giants-com.xml', 100, 100],   // team scope: every item kept
    ['njcom', 'njcom.xml', 22, 21],
    ['nyt', 'nyt.xml', 10, 7],
    ['bigblueview', 'bigblueview.xml', 10, 10],    // Atom
    ['pfr', 'pfr.xml', 15, 9],
  ]

  it.each(cases)('%s parses, links stay on its hosts, scope rule keeps the right items', (id, file, count, kept) => {
    const src = sourceById(id)!
    const f = parseFeed(fx(`feeds/${file}`))
    if (!f.ok) throw new Error(f.error)
    expect(f.items).toHaveLength(count)
    for (const i of f.items) {
      expect(allowedLink(canonicalUrl(i.link) ?? '', src.allowedHosts)).not.toBeNull()
      expect(Number.isFinite(Date.parse(i.publishedAt ?? ''))).toBe(true)
      expect(sanitizeTitle(i.title)).not.toMatch(/[<>]|&#?\w+;/)
    }
    const titles = f.items.map((i) => sanitizeTitle(i.title))
    const keep = src.scope === 'team' ? titles : titles.filter((t) => isGiantsStory(t, ctx))
    expect(keep).toHaveLength(kept)
  })

  it('enables only ESPN and Giants.com; the rest wait on their terms', () => {
    expect(SOURCES.filter((s) => s.enabled).map((s) => s.id)).toEqual(['espn-news', 'giants-com'])
    expect(sourceById('nypost')!.enabled).toBe(false)
  })
})

describe('Giants.com: home-page links, titles unedited (its terms)', () => {
  const src = sourceById('giants-com')!
  const f = parseFeed(fx('feeds/giants-com.xml'))
  if (!f.ok) throw new Error(f.error)
  const out = f.items.map((r) => ({ raw: r, got: toStoryItem(src, r) }))

  it('links every item to the home page and says what to search for', () => {
    expect(src.link).toBe('home')
    for (const { got } of out) {
      if (!got) continue
      expect(got.item.url).toBe('https://www.giants.com/')
      expect(got.item.searchFor).toBe(got.item.title)
      expect(got.item.outlet).toBe('Giants.com')
      expect(new URL(got.key).host).toBe('www.giants.com')   // the article link: a grouping key only
    }
  })

  it('shows each title exactly as the feed gives it, entities decoded and nothing else', () => {
    const kept = out.filter((o) => o.got)
    expect(kept.length).toBe(f.items.length)   // this capture needs no changes, so nothing is skipped
    for (const { raw, got } of kept) expect(got!.item.title).toBe(decodeEntities(raw.title).replace(/\s+/g, ' ').trim())
    expect(kept.some((o) => o.got!.item.title.startsWith('📸 '))).toBe(true)   // emoji kept as published
  })

  it('skips an item instead of altering its title', () => {
    const base = { link: 'https://www.giants.com/news/x', publishedAt: '2026-12-19T00:00:00.000Z', categories: [] }
    expect(toStoryItem(src, { ...base, title: 'Giants <b>win</b>' })).toBeNull()
    expect(toStoryItem(src, { ...base, title: 'Giants\u202Ewin' })).toBeNull()
    expect(toStoryItem(src, { ...base, title: 'G'.repeat(TITLE_MAX + 1) })).toBeNull()
    expect(toStoryItem(src, { ...base, title: 'Giants &amp; Browns' })!.item.title).toBe('Giants & Browns')
    expect(toStoryItem(src, { ...base, link: 'https://evil.example/news/x', title: 'Giants' })).toBeNull()
  })

  it('leaves article-link sources linking to the article', () => {
    const espn = sourceById('pfr')!
    const got = toStoryItem(espn, { title: 'Giants <i>sign</i> CB', link: 'https://www.profootballrumors.com/2026/12/x?utm_source=rss', publishedAt: '2026-12-19T00:00:00.000Z', categories: [] })!
    expect(got.item).toEqual({ outlet: 'Pro Football Rumors', title: 'Giants sign CB', url: 'https://www.profootballrumors.com/2026/12/x', publishedAt: '2026-12-19T00:00:00.000Z' })
  })
})
