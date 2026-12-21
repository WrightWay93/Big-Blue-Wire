// HTTP helpers for the API (PROJECT_START §6.7): generic errors with a request ID (S15), security
// headers (§6.5), per-client rate-limit keys that are never stored (S5, S7) and the admin token check (S6).

export type ApiEnv = Env

export const requestId = (): string => crypto.randomUUID()

export function json(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers)
  headers.set('content-type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(body), { ...init, headers })
}

/** S15: no stack traces or upstream bodies; just a code and the request ID that the log line carries. */
export function errorResponse(status: number, code: string, id: string, extra: HeadersInit = {}): Response {
  return json({ error: code, requestId: id }, { status, headers: { 'cache-control': 'no-store', ...extra } })
}

/** Logs carry the request ID, route and error name only: never IPs, query strings, tokens or bodies. */
export function logError(id: string, route: string, e: unknown) {
  console.error(JSON.stringify({ evt: 'error', requestId: id, route, name: e instanceof Error ? e.name : 'unknown' }))
}

/** Wraps an API handler so anything thrown becomes the generic S15 shape. */
export function guarded(route: string, fn: (request: Request, id: string) => Promise<Response>) {
  return async ({ request }: { request: Request }): Promise<Response> => {
    const id = requestId()
    try {
      return await fn(request, id)
    } catch (e) {
      logError(id, route, e)
      return errorResponse(500, 'internal', id)
    }
  }
}

// ---------- security headers (§6.5, S8) ----------

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

/**
 * Applied to every response in one place (src/server.ts). The CSP ships report-only until Step 7's
 * reports are clean: TanStack Start's inline hydration scripts need nonces before it can be enforced.
 */
export function withSecurityHeaders(res: Response, environment: string | undefined): Response {
  const out = new Response(res.body, res)
  const h = out.headers
  h.set('Content-Security-Policy-Report-Only', CSP)
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  h.set('X-Content-Type-Options', 'nosniff')
  h.set('X-Frame-Options', 'DENY')
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()')
  if (environment !== 'production') h.set('X-Robots-Tag', 'noindex')
  return out
}

// ---------- S5: rate limits ----------

let salt: { day: string; value: string } | null = null

/** Rotates each UTC day and lives only in this isolate's memory. */
function dailySalt(now: Date): string {
  const day = now.toISOString().slice(0, 10)
  if (salt?.day !== day) salt = { day, value: crypto.randomUUID() }
  return salt.value
}

/** SHA-256 of the client IP and the daily salt: used for the limit check only, never stored or logged (S7). */
export async function clientKey(request: Request, now = new Date()): Promise<string> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown'
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${dailySalt(now)}|${ip}`))
  return [...new Uint8Array(buf)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Per-client limit first, then the route-wide backstop that protects the daily quota. */
export async function overLimit(
  route: string, request: Request, perClient: RateLimit, routeWide?: RateLimit,
): Promise<boolean> {
  const mine = await perClient.limit({ key: `${route}:${await clientKey(request)}` })
  if (!mine.success) return true
  if (routeWide) {
    const all = await routeWide.limit({ key: route })
    if (!all.success) return true
  }
  return false
}

export const tooMany = (id: string) => errorResponse(429, 'rate-limited', id, { 'retry-after': '60' })

// ---------- S6: admin token ----------

async function digest(text: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
}

/**
 * Compares SHA-256 digests of the sent and stored tokens in constant time. Equal-length digests mean
 * timingSafeEqual never short-circuits on length. No token configured → always false.
 */
export async function tokenMatches(request: Request, stored: string | undefined): Promise<boolean> {
  const header = request.headers.get('authorization') ?? ''
  const sent = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!stored || !sent) return false
  const [a, b] = await Promise.all([digest(sent), digest(stored)])
  // Workers-only method; the DOM lib's SubtleCrypto type doesn't declare it.
  return (crypto.subtle as SubtleCrypto & { timingSafeEqual(a: ArrayBuffer, b: ArrayBuffer): boolean }).timingSafeEqual(a, b)
}
