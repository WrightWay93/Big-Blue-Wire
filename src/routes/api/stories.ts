import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { storiesHandler } from '#/server/api'
import { guarded } from '#/server/http'

export const Route = createFileRoute('/api/stories')({
  server: { handlers: { GET: guarded('/api/stories', (req, id) => storiesHandler(req, env, id)) } },
})
