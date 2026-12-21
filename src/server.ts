// Custom Worker entry (PROJECT_START §7, Step 4): TanStack Start's fetch handler with the security
// headers added in one place, plus the cron's scheduled() handler.
import handler from '@tanstack/react-start/server-entry'
import { runIngest } from './server/ingest'
import { errorResponse, logError, requestId, withSecurityHeaders } from './server/http'

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    let res: Response
    try {
      res = await (handler.fetch as (r: Request, e: Env, c: ExecutionContext) => Promise<Response>)(request, env, ctx)
    } catch (e) {
      const id = requestId()
      logError(id, new URL(request.url).pathname, e)
      res = errorResponse(500, 'internal', id)
    }
    return withSecurityHeaders(res, env.ENVIRONMENT)
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runIngest(env, new Date(controller.scheduledTime)))
  },
} satisfies ExportedHandler<Env>
