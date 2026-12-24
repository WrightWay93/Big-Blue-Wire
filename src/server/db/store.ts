// Source rows and the per-run query budget (PROJECT_START §5.2 storage rules, §5.3 limits).
export type SourceRow = {
  name: string
  body: string | null
  hash: string | null
  etag: string | null
  last_modified: string | null
  ok: number
  error: string | null
  changed_at: string | null
  failed_at: string | null
  retry_until: string | null
}

/** Name of the heartbeat row: written at most every HEARTBEAT_MS, so idle runs write nothing in between. */
export const HEARTBEAT = '_ingest'
export const HEARTBEAT_MS = 5 * 60_000

export async function loadSources(db: D1Database): Promise<Map<string, SourceRow>> {
  const r = await db.prepare('SELECT * FROM sources').all<SourceRow>()
  return new Map(r.results.map((row) => [row.name, row]))
}

export function parseBody<T>(row: SourceRow | undefined): T | undefined {
  if (!row?.body) return undefined
  try {
    return JSON.parse(row.body) as T
  } catch {
    return undefined
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * D1 Free allows 50 queries per invocation. Every statement counts, batched or not, so each run
 * spends from one budget and story writes stop early (and retry next run) when it runs low.
 */
export class Budget {
  used = 0
  constructor(readonly max = 45) {}
  get left(): number {
    return this.max - this.used
  }
  spend(n = 1): boolean {
    if (this.used + n > this.max) return false
    this.used += n
    return true
  }
}

/**
 * Storage rule 3: an empty or partial pull replaces only the fields it actually has. A field that
 * comes back missing or null keeps the last good value; so does an empty list in `lists`, the fields
 * that can't really be empty (a roster, a schedule). Lists that can honestly empty out, such as a
 * team's injuries, are taken as sent.
 */
export function mergeKeep<T extends object>(prev: T | undefined, next: T, lists: readonly string[] = []): T {
  if (!prev) return next
  const out: Record<string, unknown> = { ...(prev as Record<string, unknown>) }
  for (const [k, v] of Object.entries(next)) {
    const missing = v === undefined || v === null
    const emptied = Array.isArray(v) && v.length === 0 && lists.includes(k)
    if (!(missing || emptied) || !(k in prev)) out[k] = v
  }
  return out as T
}
