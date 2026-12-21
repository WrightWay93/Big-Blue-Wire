import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { healthHandler } from '#/server/api'
import { guarded } from '#/server/http'

export const Route = createFileRoute('/api/health')({
  server: { handlers: { GET: guarded('/api/health', (req, id) => healthHandler(req, env, id)) } },
})
