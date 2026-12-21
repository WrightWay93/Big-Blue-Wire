import { createFileRoute } from '@tanstack/react-router'
import { env, waitUntil } from 'cloudflare:workers'
import { deskHandler } from '#/server/api'
import { guarded } from '#/server/http'

export const Route = createFileRoute('/api/desk')({
  server: { handlers: { GET: guarded('/api/desk', (req, id) => deskHandler(req, env, id, { waitUntil })) } },
})
