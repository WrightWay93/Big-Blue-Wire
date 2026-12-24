// In-app migrations (PROJECT_START §5.6): each NNNN_*.sql runs once, in order, in one db.batch()
// together with its schema_migrations row. Same path in local dev, Previews and production.
const files = import.meta.glob('./migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

export const MIGRATIONS: { name: string; sql: string }[] = Object.entries(files)
  .map(([path, sql]) => ({ name: path.split('/').pop()!.replace(/\.sql$/, ''), sql }))
  .sort((a, b) => a.name.localeCompare(b.name))

/** Splits a migration into statements. Migrations hold no triggers or string literals with ';'. */
export function statements(sql: string): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
}

const ready = new WeakSet<D1Database>()

export async function ensureSchema(db: D1Database): Promise<void> {
  if (ready.has(db)) return
  await db.prepare('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)').run()
  const done = await db.prepare('SELECT name FROM schema_migrations').all<{ name: string }>()
  const applied = new Set(done.results.map((r) => r.name))
  for (const m of MIGRATIONS) {
    if (applied.has(m.name)) continue
    await db.batch([
      ...statements(m.sql).map((s) => db.prepare(s)),
      db.prepare('INSERT OR IGNORE INTO schema_migrations (name, applied_at) VALUES (?1, ?2)').bind(m.name, new Date().toISOString()),
    ])
  }
  ready.add(db)
}
