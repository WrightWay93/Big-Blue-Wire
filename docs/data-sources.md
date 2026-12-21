# Data sources

Every upstream the desk reads, checked on 2026-12-19 (Step 3). Responses are saved under `fixtures/` and replayed by `tests/sources.test.ts`. Sizes are this capture's. Upstream calls live only in `src/server/sources/`; the converters are in `espn.ts` and `weather.ts`, and the feed parser is `feeds.ts`.

Feed text is data, never markup: titles go through `sanitizeTitle()` (S1), links through `canonicalUrl()` and `allowedLink()` against the source's `allowedHosts` (S2), and every fetch through `safeFetch()` (S3: 8 s, 2 MB per feed, 5 MB per ESPN response, 3 redirects, each one host-checked).

## ESPN (v0's calls, §3.2)

The terms aren't rechecked here: ESPN is v0's source, kept by the spec. Titles and links only; no descriptions or images.

User-Agent (Step 4): ESPN answers 403 to a User-Agent that contains a URL, so ESPN calls send `BigBlueWire/1.0 (unofficial Giants news desk)`. Feeds and Open-Meteo get the full one with the /about URL (storage rule 7). Each feed request sends the stored `If-None-Match` and `If-Modified-Since`; a 429 or 503 sets `retry_until` from `Retry-After` (1 min to 6 h, default 10 min).

| Call | Address | Size | Fields read | Status |
|---|---|---|---|---|
| Team | `site.api.espn.com/apis/site/v2/sports/football/nfl/teams/nyg` | 21 KB | `team.id, abbreviation, displayName, record.items[0].stats` (wins, losses, ties), `nextEvent[0].id` | used: `normalizeTeam` |
| Schedule | `…/teams/19/schedule` | 337 KB | `season{year,type}`, `byeWeek`, `events[].{id, date, timeValid, seasonType.type, week.number}`, `competitions[0].{venue.fullName, venue.address.city, competitors[].{team.id/abbreviation/displayName, homeAway, score.value, record[type=total]}, broadcasts[].media.shortName, status.{period, type.state/name/detail}}` | used: `normalizeSchedule`. Kickoff only when `timeValid`; OT when period > 4 or "OT" in the detail |
| News | `…/news?team=nyg&limit=20` | 189 KB | `articles[].{headline, type, published, links.web.href, categories[].{type, sportId, teamId, athleteId}}` | used: `normalizeNews`. Only NFL team tags count (sportId 28); college tags are ignored |
| Roster | `…/teams/19/roster` | 402 KB | `athletes[].{position (group), items[].{id, fullName, jersey, position.abbreviation, status.name, injuries[0].{status,date}, displayHeight, weight, age, experience.years, college.name}}`, `coach[0].{firstName,lastName}` | used: `normalizeRoster`. Coach comes from here (team has none) |
| Standings | `site.api.espn.com/apis/v2/sports/football/nfl/standings` | 161 KB | `children[].standings.entries[].{team.id, displayName, stats (wins, losses, ties, pointsFor, pointsAgainst, winPercent, divisionWinPercent, streak)}` | used: `normalizeStandings`. Grouped by conference only, so the NFC East is filtered by `DIVISION.teamIds` and ranked by win %, then division win % |
| Scoreboard | `…/scoreboard` | 289 KB | none | **dropped**: odds and the line come from the summary's `pickcenter` (P9). Fixture kept for reference |
| Statistics | `…/teams/19/statistics` | 88 KB | `results.stats.categories` (scoring.totalPointsPerGame, passing.yardsPerGame/netPassingYards/netPassingYardsPerGame, rushing.rushingYards/rushingYardsPerGame, miscellaneous.totalTakeaways/turnOverDifferential, defensive.sacks); `results.opponent` (passing.totalPointsPerGame, passing.yardsPerGame) for "allowed" | used: `normalizeStatistics`. Some values are null; schema allows it |
| Depth chart | `…/teams/19/depthcharts` | 241 KB | `depthchart[].{name, positions{key: {position.abbreviation, athletes[].{id, displayName}}}}` | used: `normalizeDepth` |
| Injuries (league-wide) | `…/nfl/injuries` | **> 8 MB** | none | **dropped**: over the 5 MB cap (S3). Replaced, see below |
| Game summary | `…/summary?event={id}` | 136 KB before a game, 582 KB after | `header.{id, competitions[0].competitors[].{id, homeAway}}`, `gameInfo.venue.{id, fullName, grass, address.city/zipCode}`, `injuries[].{team.id, injuries[].{status, date, athlete.{id, displayName, position}, details.type}}`, `pickcenter[0].{provider.name, spread, overUnder, home/awayTeamOdds.moneyLine}`, `predictor.{home,away}Team.gameProjection`, `lastFiveGames`, `leaders` | used: `normalizeSummary`. Spread is flipped for an away game so it reads from the Giants' side |

**Core API** (`sports.core.api.espn.com/v2/sports/football/leagues/nfl/…`), small reads:

| Call | Path | Size | Fields | Status |
|---|---|---|---|---|
| Live status | `events/{id}/competitions/{id}/status` | ≈ 350 B | `displayClock, period, type.state/completed` | used: `normalizeLive` (P9 live line; replaces the summary for live ticks) |
| Live score | `…/competitors/{teamId}/score` | ≈ 235 B | `value` | used: `normalizeLive` |
| Team injuries | `teams/19/injuries?limit=100` | 9 KB | `items[].$ref` → athlete id, injury id | used: `normalizeInjuryList` |
| One injury | `…/athletes/{a}/injuries/{i}` | ≈ 1 KB | `id, status, date, shortComment, longComment` | used: `normalizeInjuryNote` (feeds the practice grid; comment text is not shown) |
| Venue | `venues/{id}` | ≈ 560 B | `id, fullName, indoor, grass, address.city/zipCode` | used: `normalizeVenue`. The only ESPN field that says indoor |

**Injury sourcing** (replaces the league-wide list): the Giants' full statuses from the roster; game designations with body part for both teams from the summary; notes from the core per-injury records, fetched only when an id is new (Step 4 sets the per-run cap within the 50-subrequest budget).

**"Reliant Stadium" (H6):** ESPN's own venue record 3891 is named "Reliant Stadium" in the schedule, the summary and the core venue API. ESPN has no other name for it, and a hand table isn't allowed, so the desk shows ESPN's name (Wayne, 2026-12-19).

## Open-Meteo (weather, H6)

Free for non-commercial use, no key; under 10,000 calls a day, 5,000 an hour, 600 a minute. Data is CC BY 4.0, so the site must credit Open-Meteo (Step 5: /about and the game file).

| Call | Address | Size | Fields | Status |
|---|---|---|---|---|
| Geocoding | `geocoding-api.open-meteo.com/v1/search?name={zip}&countryCode=US` | < 1 KB | `results[].{latitude, longitude, country_code, postcodes}` | used: `normalizeGeocode`. By venue ZIP, not city: "East Rutherford" also matches a Pennsylvania town. A result counts only if it lists that ZIP |
| Forecast | `api.open-meteo.com/v1/forecast?…hourly=temperature_2m,precipitation_probability,wind_gusts_10m&timezone=UTC&forecast_days=7` | 5.6 KB | `hourly.{time, temperature_2m, precipitation_probability, wind_gusts_10m}` | used: `gameWeather`. Outdoor venues only, inside 7 days, nearest hour within 90 min of kickoff |

## Outlet feeds (§5.5)

| id | Address | Format, items | All Giants? | robots.txt | Terms | Status |
|---|---|---|---|---|---|---|
| `espn-news` | v0's news call (above) | JSON, 20 | no → mixed | n/a (API) | v0's source | **enabled** |
| `giants-com` | `https://www.giants.com/rss/news` | RSS 2.0, 100 (106 KB) | yes → team | feed path allowed | Terms (effective Aug 1, 2026): use for "individual non-commercial and informational purposes"; RSS "Modular Content" may be used if branding isn't obscured and the content isn't excerpted or edited; **"For any other type of link [than the home page], you must obtain our express written permission."** | **enabled, home-page links** (Wayne, 2026-12-19): each headline links to `https://www.giants.com/` with "On the Giants.com home page, search for: …" and the headline. Titles are shown unedited: an item whose title would need any change beyond entity decoding (markup, hidden characters, a cut) is skipped. The article link is kept only as a grouping key, never shown |
| `nypost` | `https://nypost.com/new-york-giants/feed/` | RSS 2.0, 20 (52 KB) | no → mixed (Tom Brady, Bucky Irving items) | feed path allowed | Terms (Jan 9, 2026) §4.2 personal non-commercial use only; §4.3 no display on a third-party site without written consent; no automated collection | disabled (Wayne, 2026-12-19): terms conflict |
| `njcom` | `https://www.nj.com/arc/outboundfeeds/rss/category/giants/?outputType=xml` | RSS 2.0, 22 (171 KB) | no → mixed (one Eagles item) | `*` allows the feed path; ClaudeBot and other AI crawlers disallowed by name | not read: nj.com answers 403 to its home and user-agreement pages | disabled: terms unread |
| `nyt` | `https://www.nytimes.com/svc/…/new-york-giants/rss.xml` | RSS 2.0, 10 (15 KB), newest Oct 26 | no → mixed | **`Disallow: /svc` for every agent**; header bars automated use without written permission | robots header: personal, non-commercial use | disabled: robots disallows the feed path |
| `bigblueview` | `https://www.bigblueview.com/rss/index.xml` | Atom, 10 (97 KB) | yes → team | `*` allows; anthropic-ai, ClaudeBot, Claude-User and others disallowed by name | on pmc.com (not reachable here) | disabled: terms unread |
| `giantswire` | `https://giantswire.usatoday.com/feed/` | HTTP 402 "Access Restricted" | — | AI bots (anthropic-ai, ClaudeBot and others) disallowed by name | — | disabled: refused, not worked around |
| `si-giants` | `https://www.si.com/nfl/giants/.rss/full/` | 404 | — | allows | on minutegroup.com (not reachable here) | disabled: no Giants feed; si.com advertises only a site-wide `https://www.si.com/feed` |
| `pfr` | `https://www.profootballrumors.com/new-york-giants-rumors-news/feed` | RSS 2.0, 15 (111 KB; served as text/html) | no → mixed (league-wide transaction posts) | allows, crawl-delay 1 | the site links no terms page | disabled: terms not found |

Fixtures: `fixtures/feeds/{giants-com,nypost,njcom,nyt,bigblueview,pfr}.xml`. Every saved feed parses, every link passes its source's host check, and titles decode to plain text (`tests/sources.test.ts`).

## Not captured in Step 3

- **Zippopotam** (`api.zippopotam.us`, v0's ZIP → city call) is the reader's ZIP for TV markets, Step 6. Its host isn't allowed in this environment; it gets checked in Step 6.
