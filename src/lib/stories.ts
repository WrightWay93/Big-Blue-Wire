// The story pipeline's pure rules (PROJECT_START §5.5): canonical links, relevance, grouping,
// topic, heat, ranking and the front's selection. Thresholds are starting numbers, tuned by fixtures.
import type { Heat, Story, StoryItem, Tier, Topic } from './types'

// ---------- canonicalUrl (B15) ----------

const TRACKING = /^(utm_[a-z]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|_ga|_gl|ocid|cmpid|smid|smtyp|ref|ref_src|sr_share|cid|xid|taid)$/i

/** https, no tracking parameters, no fragment, AMP folded into the regular URL. Null when unparseable. */
export function canonicalUrl(raw: string): string | null {
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  if (u.protocol === 'http:') u.protocol = 'https:'
  if (u.protocol !== 'https:') return null
  u.hash = ''
  u.hostname = u.hostname.toLowerCase().replace(/^amp\./, 'www.')
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k)
  if (u.searchParams.get('outputType') === 'amp') u.searchParams.delete('outputType')
  if (u.searchParams.get('amp') !== null) u.searchParams.delete('amp')
  u.pathname = u.pathname.replace(/^\/amp\//, '/').replace(/\/amp\/?$/, '/').replace(/\.amp\.html$/, '.html')
  const s = u.href
  return s.endsWith('?') ? s.slice(0, -1) : s
}

// ---------- text helpers ----------

const fold = (s: string) =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘`]/g, "'").toLowerCase()

/** Words in a title, lowercased, accents folded, possessives dropped. */
export function words(title: string): string[] {
  return fold(title)
    .replace(/'s\b/g, '')
    .split(/[^a-z0-9.'-]+/)
    .map((w) => w.replace(/^[.'-]+|[.'-]+$/g, ''))
    .filter(Boolean)
}

// Hyphens split words here, so "Giants-Browns" names the Giants and "Robertson-Harris" still matches itself.
const spaced = (s: string) => words(s).join(' ').replace(/-/g, ' ')
const has = (title: string, phrase: string) => ` ${spaced(title)} `.includes(` ${spaced(phrase)} `)

// ---------- isGiantsStory (B14) ----------

export type RosterName = { id: string; name: string }

export type RelevanceContext = {
  roster: RosterName[]
  coach?: string
}

/** Common surnames that never count alone, even when unique on the roster. */
export const SURNAME_STOPLIST = new Set([
  'smith', 'johnson', 'williams', 'brown', 'jones', 'miller', 'davis', 'wilson', 'moore', 'taylor',
  'anderson', 'thomas', 'jackson', 'white', 'harris', 'martin', 'thompson', 'robinson', 'lewis', 'walker',
  'allen', 'young', 'hill', 'scott', 'green', 'adams', 'baker', 'nelson', 'carter', 'mitchell', 'roberts',
  'turner', 'phillips', 'campbell', 'parker', 'evans', 'edwards', 'collins', 'stewart', 'morris', 'reed',
  'cook', 'bell', 'murphy', 'bailey', 'cooper', 'howard', 'ward', 'cox', 'gray', 'james', 'watson', 'brooks',
  'wood', 'long', 'price', 'bennett', 'hughes', 'ross', 'jordan', 'black', 'reader', 'mack', 'hood', 'king',
  'love', 'banks', 'golden', 'christian', 'washington', 'house', 'young', 'payton',
])

const NON_NFL_GIANTS = ['san francisco giants', 'sf giants', 'yomiuri giants', 'giants causeway', "giant's causeway"]
const TEAM_NAMES = ['giants', 'nyg', 'big blue']

const SUFFIX = /^(jr|sr|ii|iii|iv|v)\.?$/i

function nameParts(full: string): { first: string; last: string } {
  const parts = words(full).filter((p) => !SUFFIX.test(p))
  return { first: parts[0] ?? '', last: parts[parts.length - 1] ?? '' }
}

/** Roster players named in a title: their full name, or a surname that is unique on the roster and not
 *  on the stoplist. A different Title-case first name right before the surname blocks the match. */
export function namedPlayers(title: string, roster: RosterName[]): string[] {
  const tokens = title.split(/[\s:;,!?()"“”]+/).filter(Boolean)
  const norm = tokens.map((t) => fold(t).replace(/'s$/, '').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
  const lastCount = new Map<string, number>()
  for (const p of roster) {
    const l = nameParts(p.name).last
    lastCount.set(l, (lastCount.get(l) ?? 0) + 1)
  }
  const ids = new Set<string>()
  for (const p of roster) {
    if (has(title, p.name)) {
      ids.add(p.id)
      continue
    }
    const { first, last } = nameParts(p.name)
    if (last.length < 3 || lastCount.get(last) !== 1 || SURNAME_STOPLIST.has(last)) continue
    for (let i = 0; i < norm.length; i++) {
      if (norm[i] !== last) continue
      const prev = i > 0 ? tokens[i - 1] : ''
      const blocked = /^[A-Z][a-z]/.test(prev) && norm[i - 1] !== first
      if (!blocked) {
        ids.add(p.id)
        break
      }
    }
  }
  return [...ids]
}

export type EspnTags = { teamIds: string[]; athleteIds: string[] }

export function isGiantsStory(
  title: string,
  ctx: RelevanceContext,
  espn?: EspnTags,
  giantsTeamId = '19',
): boolean {
  const t = ` ${fold(title)} `
  if (NON_NFL_GIANTS.some((n) => t.includes(n))) {
    // Only drop when nothing else ties it to the NFL club.
    const scrubbed = NON_NFL_GIANTS.reduce((s, n) => s.split(n).join(' '), t)
    if (!TEAM_NAMES.some((n) => has(scrubbed, n))) return false
    title = scrubbed
  }
  if (TEAM_NAMES.some((n) => has(title, n))) return true
  if (ctx.coach && has(title, ctx.coach)) return true
  if (namedPlayers(title, ctx.roster).length > 0) return true
  if (espn && espn.teamIds.length <= 2) {
    if (espn.teamIds.includes(giantsTeamId)) return true
    const rosterIds = new Set(ctx.roster.map((p) => p.id))
    if (espn.athleteIds.some((a) => rosterIds.has(a))) return true
  }
  return false
}

// ---------- content words and grouping (R3) ----------

const STOPWORDS = new Set(
  ('a an the and or but if of to in on at by for with from into over after before about as is are was were be been ' +
    'being it its this that these those vs vs. v new york ny nfl week wk game games season team says say said will ' +
    'can could would should may might his her their they he she we you i not no yes up out off more most than then ' +
    'how why what who when where which do does did has have had get gets got just still amid ahead s').split(' '),
)

const NFL_TEAMS = new Set(
  ('giants nyg big blue cardinals falcons ravens bills panthers bears bengals browns cowboys broncos lions packers ' +
    'texans colts jaguars jags chiefs raiders chargers rams dolphins vikings patriots saints jets eagles steelers ' +
    '49ers niners seahawks buccaneers bucs titans commanders').split(' '),
)

export function contentWords(title: string, nameWords: Set<string>): Set<string> {
  return new Set(words(title).filter((w) => w.length > 2 && !STOPWORDS.has(w) && !NFL_TEAMS.has(w) && !nameWords.has(w)))
}

export function rosterNameWords(roster: RosterName[], coach?: string): Set<string> {
  const s = new Set<string>()
  for (const n of [...roster.map((p) => p.name), coach ?? '']) for (const w of words(n)) s.add(w)
  return s
}

export const CLUSTER_WINDOW_MS = 48 * 3600_000
export const JACCARD_MIN = 0.5

export type ClusterItem = { url: string; title: string; publishedAt: string; playerIds: string[] }

function sameStory(a: ClusterItem, b: ClusterItem, nameWords: Set<string>): boolean {
  if (a.url === b.url) return true
  if (Math.abs(Date.parse(a.publishedAt) - Date.parse(b.publishedAt)) > CLUSTER_WINDOW_MS) return false
  const ca = contentWords(a.title, nameWords)
  const cb = contentWords(b.title, nameWords)
  const shared = [...ca].filter((w) => cb.has(w)).length
  const sharedPlayer = a.playerIds.some((p) => b.playerIds.includes(p))
  if (sharedPlayer) return shared >= 1
  if (a.playerIds.length || b.playerIds.length) return false
  const union = new Set([...ca, ...cb]).size
  return union > 0 && shared / union >= JACCARD_MIN
}

/** The id of the story this item belongs to, or null for a new story. */
export function clusterOf(
  item: ClusterItem,
  recent: { id: string; items: ClusterItem[] }[],
  nameWords: Set<string>,
): string | null {
  for (const s of recent) if (s.items.some((i) => sameStory(item, i, nameWords))) return s.id
  return null
}

// ---------- topic (B17) ----------

const TOPIC_WORDS: [Topic, RegExp][] = [
  ['trade', /\b(trade[sd]?|trading|deadline deal|dealt|acquire[sd]?|swap)\b/],
  ['contract', /\b(contract|extension|extend(s|ed)?|re-?sign(s|ed)?|deal|franchise tag|tagged|restructure[sd]?|holdout|salary|cap space|guaranteed|free agen(t|cy))\b/],
  ['roster', /\b(sign(s|ed|ing)?|waive[sd]?|release[sd]?|cut[s]?|claim(s|ed)?|promote[sd]?|elevate[sd]?|activate[sd]?|practice squad|roster move|depth chart|start(er|ing)? (qb|quarterback)|named starter|bench(ed)?|demote[sd]?)\b/],
  ['coaching', /\b(coach(es|ing)?|coordinator|fire[sd]?|hire[sd]?|interview(s|ed)?|staff|play-?call(er|ing))\b/],
  ['draft', /\b(draft|mock|prospect|pick|first-round|round 1|combine)\b/],
  ['game', /\b(vs\.?|at|beat|beats|lose|loses|lost|win|wins|won|preview|recap|takeaways|highlights|final|score|kickoff|matchup|odds|prediction|picks|grades)\b/],
  ['analysis', /\b(analysis|film|why|how|numbers|stats|ranking|rankings|grade|breakdown|explain|take|column)\b/],
]

const INJURY_STATUS = /\b(injur(y|ies|ed|es)|out|questionable|doubtful|ir|pup|limited|sidelined|torn|tear|concussion|sprain(ed)?|hamstring|ankle|knee|hip|mri|surgery|inactive|day-to-day|week-to-week|dnp)\b/

/** Topic by keyword precedence: injury → trade → contract → roster → coaching → draft → game → analysis → other.
 *  "injury" needs a status word and a Giants player named in the same title. */
export function storyTopic(title: string, playerIds: string[]): Topic {
  const t = fold(title)
  if (playerIds.length > 0 && INJURY_STATUS.test(t) && !/\bin wake of\b/.test(t)) return 'injury'
  for (const [topic, re] of TOPIC_WORDS) if (re.test(t)) return topic
  return 'other'
}

export const RUMOR_TOPICS: readonly Topic[] = ['trade', 'contract', 'roster', 'coaching', 'draft']

// ---------- heat (B17) ----------

const HEDGE = /\b(could|might|may|would|should|eyeing|eyes|interest(ed)?|linked|rumou?rs?|rumored|potential(ly)?|possible|possibly|target(s|ing)?|mock|reportedly considering|weighing|expected to|plan to|considering|candidate)\b|\?/

export type HeatContext = {
  tierOf: (outlet: string) => Tier
  /** Players whose move ESPN's roster or injury data already shows (a roster move, §5.7). */
  confirmedPlayerIds?: Set<string>
}

export function storyHeat(story: Pick<Story, 'lead' | 'coverage' | 'topic' | 'playerIds'>, ctx: HeatContext): Heat | undefined {
  if (!RUMOR_TOPICS.includes(story.topic)) return undefined
  const items = [story.lead, ...story.coverage]
  if (items.some((i) => ctx.tierOf(i.outlet) === 'official')) return 'confirmed'
  if (ctx.confirmedPlayerIds && story.playerIds.some((p) => ctx.confirmedPlayerIds!.has(p))) return 'confirmed'
  if (items.some((i) => ctx.tierOf(i.outlet) === 'newsroom' && !HEDGE.test(fold(i.title)))) return 'reported'
  return 'buzz'
}

// ---------- lead item, ranking and the front (R3) ----------

const TIER_RANK: Record<Tier, number> = { official: 0, newsroom: 1, blog: 2 }
export const TIER_WEIGHT: Record<Tier, number> = { official: 1, newsroom: 0.9, blog: 0.7 }

/** A story's lead: highest tier, then earliest. The rest are coverage, newest first. */
export function pickLead(items: StoryItem[], tierOf: (outlet: string) => Tier): { lead: StoryItem; coverage: StoryItem[] } {
  const sorted = [...items].sort(
    (a, b) => TIER_RANK[tierOf(a.outlet)] - TIER_RANK[tierOf(b.outlet)] || a.publishedAt.localeCompare(b.publishedAt),
  )
  const [lead, ...rest] = sorted
  return { lead, coverage: rest.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)) }
}

export const HALF_LIFE_MS = 12 * 3600_000

export function storyScore(story: Story, now: Date, gameDay: boolean, tierOf: (outlet: string) => Tier): number {
  const age = Math.max(0, now.getTime() - Date.parse(story.updatedAt))
  const recency = 0.5 ** (age / HALF_LIFE_MS)
  const outlets = new Set([story.lead, ...story.coverage].map((i) => i.outlet)).size
  const spread = 1 + Math.min(0.6, 0.2 * (outlets - 1))
  const boost = gameDay && (story.topic === 'game' || story.topic === 'injury') ? 1.3 : 1
  return recency * TIER_WEIGHT[tierOf(story.lead.outlet)] * spread * boost
}

/** Deterministic: score, then the newer story, then id. */
export function rankStories(stories: Story[], now: Date, gameDay: boolean, tierOf: (outlet: string) => Tier): Story[] {
  return stories
    .map((s) => ({ s, score: storyScore(s, now, gameDay, tierOf) }))
    .sort((a, b) => b.score - a.score || b.s.updatedAt.localeCompare(a.s.updatedAt) || a.s.id.localeCompare(b.s.id))
    .map((x) => x.s)
}

export type Front = { lead?: Story; cards: Story[]; rumors: Story[]; wire: Story[] }

/** Lead, cards and rumors from a ranked list without repeats; The Wire gets what's left (R3). */
export function selectFront(ranked: Story[], limits: { cards: number; rumors: number; wire: number }): Front {
  const [lead, ...rest] = ranked
  const rumors = rest.filter((s) => RUMOR_TOPICS.includes(s.topic)).slice(0, limits.rumors)
  const used = new Set(rumors.map((s) => s.id))
  const cards = rest.filter((s) => !used.has(s.id)).slice(0, limits.cards)
  for (const c of cards) used.add(c.id)
  const wire = rest.filter((s) => !used.has(s.id)).slice(0, limits.wire)
  return { lead, cards, rumors, wire }
}
