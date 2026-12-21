// One cron run (PROJECT_START §5.2, Step 4): run the jobs due this minute in parallel, then apply
// their outcomes under the eight storage rules, store new stories, and rebuild the snapshot only
// when something changed. Writes go through db.batch() and one query budget (§5.3).
import { sourceById, tierOfOutlet } from '#/config/sources'
import { rosterMoves } from '#/lib/derive'
import { clusterOf, pickLead, rosterNameWords, storyHeat, storyTopic, type ClusterItem } from '#/lib/stories'
import type { StoryItem } from '#/lib/types'
import { ensureSchema } from './db/migrate'
import { Budget, HEARTBEAT, HEARTBEAT_MS, loadSources, mergeKeep, parseBody, sha256Hex } from './db/store'
import { dueJobs, rowName, type JobSpec } from './jobs'
import { namesIn, runJob, type Candidate, type FetchFn, type Outcome, type RosterBody, type ScheduleBody } from './runners'
import { writeSnapshot } from './snapshot'

export type IngestOptions = { all?: boolean; only?: string; core?: boolean; fetchFn?: FetchFn }
export type IngestReport = { jobs: string[]; written: number; changed: string[]; errors: string[]; ms: number; queries: number }

/** New stories stored per run; more wait for the next run (the feed's hash isn't saved until all fit). */
export const MAX_NEW_STORIES = 8
const STORY_WINDOW_MS = 72 * 3600_000
const PRUNE_DAYS = 30

const tierOf = tierOfOutlet

export async function runIngest(env: { DB: D1Database }, scheduled: Date, opts: IngestOptions = {}): Promise<IngestReport> {
  const started = Date.now()
  const db = env.DB
  const budget = new Budget()
  await ensureSchema(db)
  const rows = await loadSources(db)
  budget.spend(1)
  const now = scheduled
  const games = parseBody<ScheduleBody>(rows.get('espn-schedule'))?.games ?? []
  const roster = parseBody<RosterBody>(rows.get('espn-roster'))

  // Storage rule 7: a source in back-off after 429/503 sits out until its time is up.
  const jobs = dueJobs(games, scheduled, opts).filter((j) => {
    const until = rows.get(rowName(j.id))?.retry_until
    return !until || Date.parse(until) <= now.getTime()
  })
  const ctx = { now, rows, games, roster, fetchFn: opts.fetchFn ?? ((i: string, init: RequestInit) => fetch(i, init)) }
  const outcomes = await Promise.all(jobs.map((j) => runJob(j.id, ctx)))

  const writes: D1PreparedStatement[] = []
  const changed: string[] = []
  const errors: string[] = []
  const iso = now.toISOString()

  // Stories first: a feed's hash and validators are saved only when all its new items were stored.
  const storyOutcomes = outcomes.filter((o): o is Extract<Outcome, { kind: 'stories' }> => o.kind === 'stories')
  const stored = storyOutcomes.length ? await storeStories(db, storyOutcomes, roster, iso, budget, writes) : new Set<string>()

  for (const o of outcomes) {
    const row = rows.get(o.name)
    if (o.kind === 'error') {
      errors.push(`${o.name}:${o.error}`)
      // Rule 5: record a failure once, when the status changes (or a new back-off starts).
      const retry = o.retryAfterSec ? new Date(now.getTime() + o.retryAfterSec * 1000).toISOString() : null
      if (row?.ok === 0 && !retry) continue
      writes.push(
        db.prepare(
          `INSERT INTO sources (name, ok, error, failed_at, retry_until) VALUES (?1, 0, ?2, ?3, ?4)
           ON CONFLICT (name) DO UPDATE SET ok = 0, error = ?2, failed_at = COALESCE(sources.failed_at, ?3), retry_until = ?4`,
        ).bind(o.name, o.error, iso, retry),
      )
      changed.push(o.name)
      continue
    }
    if (o.kind === 'same') {
      if (row && row.ok === 0) {
        writes.push(recovered(db, o.name))
        changed.push(o.name)
      }
      continue
    }
    if (o.kind === 'stories') {
      const complete = stored.has(o.name)
      if (complete && row?.hash !== o.hash) {
        writes.push(
          db.prepare(
            `INSERT INTO sources (name, hash, etag, last_modified, ok, changed_at) VALUES (?1, ?2, ?3, ?4, 1, ?5)
             ON CONFLICT (name) DO UPDATE SET hash = ?2, etag = ?3, last_modified = ?4, ok = 1, error = NULL,
               failed_at = NULL, retry_until = NULL, changed_at = ?5`,
          ).bind(o.name, o.hash, o.etag, o.lastModified, iso),
        )
        changed.push(o.name)
      } else if (row?.ok === 0) {
        writes.push(recovered(db, o.name))
        changed.push(o.name)
      }
      continue
    }
    // Data: rule 3 (keep good fields), rule 2 (write only when the hash differs).
    const body = mergeKeep(parseBody<object>(row), o.body, o.lists)
    const text = JSON.stringify(body)
    const hash = await sha256Hex(text)
    if (row?.hash === hash) {
      if (row.ok === 0) {
        writes.push(recovered(db, o.name))
        changed.push(o.name)
      }
      continue
    }
    writes.push(
      db.prepare(
        `INSERT INTO sources (name, body, hash, ok, changed_at) VALUES (?1, ?2, ?3, 1, ?4)
         ON CONFLICT (name) DO UPDATE SET body = ?2, hash = ?3, ok = 1, error = NULL, failed_at = NULL,
           retry_until = NULL, changed_at = ?4`,
      ).bind(o.name, text, hash, iso),
    )
    changed.push(o.name)
    if (o.name === 'espn-roster' && roster) writes.push(...movesFor(db, roster, body as RosterBody, iso, budget))
  }

  // Rule 8: prune stories older than 30 days once a day (first run after midnight UTC).
  if (now.getUTCHours() === 0 && now.getUTCMinutes() === 0) writes.push(...pruneStatements(db, now))

  // Heartbeat for "delayed" and /api/health, at most every 5 minutes (idle runs in between write nothing).
  const beat = rows.get(HEARTBEAT)?.changed_at
  if (!beat || now.getTime() - Date.parse(beat) >= HEARTBEAT_MS) {
    writes.push(
      db.prepare('INSERT INTO sources (name, ok, changed_at) VALUES (?1, 1, ?2) ON CONFLICT (name) DO UPDATE SET changed_at = ?2').bind(HEARTBEAT, iso),
    )
  }

  if (writes.length) {
    budget.spend(writes.length)
    await db.batch(writes)
  }

  let written = writes.length
  if (changed.length || !(await hasSnapshot(db))) {
    budget.spend(1)
    written += await writeSnapshot(db, await loadSources(db), now, budget)
  }

  const report: IngestReport = {
    jobs: jobs.map((j: JobSpec) => j.id), written, changed, errors, ms: Date.now() - started, queries: budget.used,
  }
  // Step 4 item 8: one line per run. No personal data, no upstream bodies.
  console.log(JSON.stringify({ evt: 'ingest', ...report }))
  return report
}

const recovered = (db: D1Database, name: string) =>
  db.prepare('UPDATE sources SET ok = 1, error = NULL, failed_at = NULL, retry_until = NULL WHERE name = ?1').bind(name)

async function hasSnapshot(db: D1Database): Promise<boolean> {
  return !!(await db.prepare('SELECT 1 AS one FROM snapshot WHERE id = 1').first())
}

function pruneStatements(db: D1Database, now: Date): D1PreparedStatement[] {
  const cutoff = new Date(now.getTime() - PRUNE_DAYS * 86_400_000).toISOString()
  return [
    db.prepare('DELETE FROM stories_fts WHERE story_id IN (SELECT id FROM stories WHERE published_at < ?1)').bind(cutoff),
    db.prepare('DELETE FROM stories WHERE published_at < ?1').bind(cutoff),
    db.prepare('DELETE FROM clusters WHERE id NOT IN (SELECT DISTINCT cluster_id FROM stories)'),
    db.prepare('DELETE FROM roster_moves WHERE seen_at < ?1').bind(cutoff),
  ]
}

/** Roster moves between the last stored pull and this one (§5.7). The first pull records none. */
function movesFor(db: D1Database, prev: RosterBody, next: RosterBody, iso: string, budget: Budget): D1PreparedStatement[] {
  const moves = rosterMoves(prev.roster, next.roster, iso).slice(0, 10)
  if (budget.left < moves.length + 10) return []
  return moves.map((m) =>
    db
      .prepare('INSERT OR IGNORE INTO roster_moves (id, player_id, name, kind, detail, seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(`${m.playerId}:${m.kind}:${iso.slice(0, 10)}`, m.playerId, m.name, m.kind, m.detail ?? null, m.seenAt),
  )
}

// ---------- stories (§5.5) ----------

type StoredStory = {
  id: string; url: string; title: string; outlet: string; published_at: string; cluster_id: string
  player_ids: string; video: number; search_for: string | null
}

const toItem = (s: StoredStory): StoryItem => {
  const src = sourceById(s.outlet)
  return {
    outlet: src?.name ?? s.outlet, title: s.title,
    url: s.search_for ? src?.homeUrl ?? s.url : s.url,
    ...(s.search_for ? { searchFor: s.search_for } : {}),
    publishedAt: s.published_at,
  }
}

/**
 * Adds new items to the stories table: group each with a recent story (clusterOf), then upsert the
 * affected clusters' lead, topic, heat and outlet count. Returns the sources whose new items all fit.
 */
async function storeStories(
  db: D1Database,
  outcomes: Extract<Outcome, { kind: 'stories' }>[],
  roster: RosterBody | undefined,
  iso: string,
  budget: Budget,
  writes: D1PreparedStatement[],
): Promise<Set<string>> {
  const all = outcomes.flatMap((o) => o.candidates.map((c) => ({ ...c, source: o.name })))
  const known = new Set<string>()
  for (let i = 0; i < all.length; i += 90) {
    const chunk = all.slice(i, i + 90).map((c) => c.id)
    if (!chunk.length || !budget.spend(1)) break
    const r = await db.prepare(`SELECT id FROM stories WHERE id IN (${chunk.map((_, n) => `?${n + 1}`).join(',')})`).bind(...chunk).all<{ id: string }>()
    r.results.forEach((x) => known.add(x.id))
  }
  const seen = new Set<string>()
  const oldest = new Date(Date.parse(iso) - PRUNE_DAYS * 86_400_000).toISOString()
  // Newest first, so a backlog never holds today's news back; nothing older than the 30-day archive.
  const fresh = all
    .filter((c) => c.item.publishedAt >= oldest && !known.has(c.id) && !seen.has(c.id) && seen.add(c.id))
    .sort((a, b) => b.item.publishedAt.localeCompare(a.item.publishedAt) || a.id.localeCompare(b.id))

  // Each new story costs about 3 statements (story, search row, cluster); keep room for the rest of the run.
  const room = Math.max(0, Math.min(MAX_NEW_STORIES, Math.floor((budget.left - 12) / 3)))
  const take = fresh.slice(0, room)
  const complete = new Set(outcomes.map((o) => o.name).filter((n) => !fresh.slice(room).some((c) => c.source === n)))
  if (!take.length) return complete

  const since = new Date(Date.parse(take.at(-1)!.item.publishedAt) - STORY_WINDOW_MS).toISOString()
  budget.spend(1)
  const recent = (
    await db
      .prepare('SELECT id, url, title, outlet, published_at, cluster_id, player_ids, video, search_for FROM stories WHERE published_at >= ?1 ORDER BY published_at')
      .bind(since)
      .all<StoredStory>()
  ).results

  const groups = new Map<string, { id: string; items: (ClusterItem & { story: StoredStory })[] }>()
  for (const s of recent) {
    const g = groups.get(s.cluster_id) ?? { id: s.cluster_id, items: [] }
    g.items.push({ url: s.url, title: s.title, publishedAt: s.published_at, playerIds: JSON.parse(s.player_ids), story: s })
    groups.set(s.cluster_id, g)
  }
  const nameWords = rosterNameWords((roster?.roster ?? []).map((p) => ({ id: p.id, name: p.name })), roster?.coach)
  const rosterIds = new Set((roster?.roster ?? []).map((p) => p.id))
  const touched = new Set<string>()
  const storyWrites: D1PreparedStatement[] = []

  for (const c of take as (Candidate & { source: string })[]) {
    const playerIds = [...new Set([...namesIn(c.item.title, roster), ...c.athleteIds.filter((a) => rosterIds.has(a))])]
    const ci: ClusterItem = { url: c.key, title: c.item.title, publishedAt: c.item.publishedAt, playerIds }
    const clusterId = clusterOf(ci, [...groups.values()], nameWords) ?? c.id
    const story: StoredStory = {
      id: c.id, url: c.key, title: c.item.title, outlet: c.source, published_at: c.item.publishedAt, cluster_id: clusterId,
      player_ids: JSON.stringify(playerIds), video: c.video ? 1 : 0, search_for: c.item.searchFor ?? null,
    }
    const g = groups.get(clusterId) ?? { id: clusterId, items: [] }
    g.items.push({ ...ci, story })
    groups.set(clusterId, g)
    touched.add(clusterId)
    storyWrites.push(
      db.prepare(
        `INSERT OR IGNORE INTO stories (id, url, title, outlet, published_at, first_seen_at, cluster_id, player_ids, video, search_for)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
      ).bind(story.id, story.url, story.title, story.outlet, story.published_at, iso, clusterId, story.player_ids, story.video, story.search_for),
      db.prepare('INSERT INTO stories_fts (title, story_id) VALUES (?1, ?2)').bind(story.title, story.id),
    )
  }

  const confirmed = new Set<string>()   // roster-move confirmation for heat arrives with the rumor rail (Step 5)
  for (const id of touched) {
    const g = groups.get(id)!
    const items = g.items.map((i) => ({ item: toItem(i.story), story: i.story }))
    const { lead, coverage } = pickLead(items.map((i) => i.item), tierOf)
    const leadStory = items.find((i) => i.item === lead)!.story
    const playerIds = [...new Set(g.items.flatMap((i) => i.playerIds))]
    const topic = storyTopic(lead.title, playerIds)
    const heat = storyHeat({ lead, coverage, topic, playerIds }, { tierOf, confirmedPlayerIds: confirmed })
    const times = g.items.map((i) => i.publishedAt).sort()
    const outlets = new Set(g.items.map((i) => i.story.outlet)).size
    writes.push(
      db.prepare(
        `INSERT INTO clusters (id, lead_story_id, topic, heat, outlet_count, first_published_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT (id) DO UPDATE SET lead_story_id = ?2, topic = ?3, heat = ?4, outlet_count = ?5, first_published_at = ?6, updated_at = ?7`,
      ).bind(id, leadStory.id, topic, heat ?? null, outlets, times[0], times.at(-1)!),
    )
  }
  writes.push(...storyWrites)
  return complete
}
