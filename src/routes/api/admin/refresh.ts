import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { adminRefreshHandler } from '#/server/api'
import { guarded } from '#/server/http'

// POST only (S6); every other method gets a bare 405 from the handler.
const handle = guarded('/api/admin/refresh', (req, id) => adminRefreshHandler(req, env, id))

export const Route = createFileRoute('/api/admin/refresh')({
  server: { handlers: { POST: handle, GET: handle, PUT: handle, PATCH: handle, DELETE: handle } },
})
