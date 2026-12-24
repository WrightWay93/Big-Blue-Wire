import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { liveHandler } from '#/server/api'
import { guarded } from '#/server/http'

export const Route = createFileRoute('/api/live')({
  server: { handlers: { GET: guarded('/api/live', (req, id) => liveHandler(req, env, id)) } },
})
