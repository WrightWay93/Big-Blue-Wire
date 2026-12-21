// PROJECT_START §6.7 controls added in Step 4, each with its test: S4 (bound SQL / FTS input),
// S5 (rate limits), S6 (admin token), S13 (D1 down), S15 (generic errors), S8 (headers).
import { env } from 'cloudflare:workers'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { adminRefreshHandler, healthHandler, storiesHandler, deskHandler } from '#/server/api'
import { guarded, withSecurityHeaders } from '#/server/http'
import { runIngest } from '#/server/ingest'
import { resetMemo } from '#/server/snapshot'
import { NOW, count, fakeUpstream, resetDb } from './helpers'

const TOKEN = 'synthetic-test-token-not-a-secret'
let ip = 0
/** A fresh client address per request group, so the S5 per-client limit doesn't leak between tests. */
const nextIp = () => `198.51.100.${++ip}`
const stories = (qs: string, addr = nextIp()) =>
  storiesHandler(new Request(`https://desk.test/api/stories${qs}`, { headers: { 'cf-connecting-ip': addr } }), env, 'req', { now: () => NOW })

/** A D1 stand-in whose every call throws, as when D1 is unavailable. */
const brokenDb = new Proxy({}, { get: () => () => { throw new Error('D1_ERROR: unavailable') } }) as unknown as D1Database

beforeAll(async () => {
  await resetDb(env.DB)
  for (let i = 0; i < 20; i++) {
    const r = await runIngest(env, NOW, { all: true, fetchFn: fakeUpstream().fetchFn })
    if (r.written === 0) break
  }
})

describe('S4: archive search only through bound parameters', () => {
  it('finds stories by title words', async () => {
    const res = await stories('?q=giants')
    expect(res.status).toBe(200)
    const body = await res.json<{ items: { title: string; url: string }[] }>()
    expect(body.items.length).toBeGreaterThan(0)
    expect(body.items.every((i) => i.url.startsWith('https://'))).toBe(true)
  })

  it.each([
    "' OR 1=1 --", '"', 'NEAR(', '*', 'giants" OR "a', "x'); DROP TABLE stories; --", 'title:giants', '-giants', 'a'.repeat(59),
  ])('hostile q %j gives a safe 200 or 400 and leaves the tables alone', async (q) => {
    const before = await count(env.DB, 'stories')
    const res = await stories(`?q=${encodeURIComponent(q)}`)
    expect([200, 400]).toContain(res.status)
    if (res.status === 200) expect(Array.isArray((await res.json<{ items: unknown[] }>()).items)).toBe(true)
    expect(await count(env.DB, 'stories')).toBe(before)
  })

  it.each([
    ['?q=' + 'a'.repeat(1000)], ['?q=a'], ['?topic=nonsense'], ['?outlet=evil.example'], ['?limit=0'], ['?limit=51'],
    ['?limit=abc'], ['?before=yesterday'], ['?extra=1'], ['?q=ab&q=cd'], ['?outlet=espn'],
  ])('rejects %s with 400 and the generic shape', async (qs) => {
    const res = await stories(qs)
    expect(res.status).toBe(400)
    const body = await res.json<Record<string, unknown>>()
    expect(Object.keys(body).sort()).toEqual(['error', 'requestId'])
  })

  it('pages with nextBefore and respects topic and outlet filters', async () => {
    const res = await stories('?limit=2')
    const body = await res.json<{ items: { publishedAt: string }[]; nextBefore: string | null }>()
    expect(body.items).toHaveLength(2)
    expect(body.nextBefore).toBe(body.items[1].publishedAt)
    const espn = await (await stories('?outlet=espn-news')).json<{ items: { outlet: string }[] }>()
    expect(espn.items.every((i) => i.outlet === 'ESPN')).toBe(true)
  })
})

describe('S5: rate limits', () => {
  it('the 61st search in a minute from one client gets 429; another client is not locked out', async () => {
    const addr = nextIp()
    const codes: number[] = []
    for (let i = 0; i < 61; i++) codes.push((await stories('?limit=1', addr)).status)
    expect(codes.slice(0, 60).every((c) => c === 200)).toBe(true)
    const last = await stories('?limit=1', addr)
    expect(last.status).toBe(429)
    expect(last.headers.get('retry-after')).toBe('60')
    expect((await stories('?limit=1')).status).toBe(200)
  })
})

describe('S6: admin refresh needs the token', () => {
  const call = (init: RequestInit, qs = '') =>
    adminRefreshHandler(new Request(`https://desk.test/api/admin/refresh${qs}`, init), env, 'req', { now: () => NOW, fetchFn: fakeUpstream().fetchFn })

  it('refuses a missing or wrong token, other methods and unknown sources; runs with the right token', async () => {
    expect((await call({ method: 'POST' })).status).toBe(401)
    expect((await call({ method: 'POST', headers: { authorization: 'Bearer wrong' } })).status).toBe(401)
    expect((await call({ method: 'POST', headers: { authorization: TOKEN } })).status).toBe(401)   // no "Bearer "
    const get = await call({ method: 'GET', headers: { authorization: `Bearer ${TOKEN}` } })
    expect(get.status).toBe(405)
    expect(get.headers.get('allow')).toBe('POST')
    const ok = await call({ method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({ ok: true, errors: [] })
    const unknown = await call({ method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } }, '?source=evil')
    expect(unknown.status).toBe(400)
    // Five per minute: the sixth is refused before the token is even checked.
    expect((await call({ method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } })).status).toBe(429)
  })

  it('refuses everything when no token is configured', async () => {
    const res = await adminRefreshHandler(
      new Request('https://desk.test/api/admin/refresh', { method: 'POST', headers: { authorization: 'Bearer ' } }),
      { ...env, REFRESH_TOKEN: undefined, ADMIN_LIMIT: { limit: async () => ({ success: true }) } } as unknown as typeof env, 'req',
    )
    expect(res.status).toBe(401)
  })
})

describe('S13: D1 unavailable', () => {
  beforeEach(() => resetMemo())

  it('after a good read, serves the memo labeled delayed', async () => {
    const good = await deskHandler(new Request('https://desk.test/api/desk'), env, 'req', { now: () => NOW })
    expect(good.status).toBe(200)
    const res = await deskHandler(new Request('https://desk.test/api/desk'), { ...env, DB: brokenDb }, 'req', { now: () => new Date(NOW.getTime() + 60_000) })
    expect(res.status).toBe(200)
    const snap = await res.json<{ source: string; team: unknown }>()
    expect(snap.source).toBe('delayed')
    expect(snap.team).toBeTruthy()
  })

  it('with no memo, answers 503 with the generic shape; health says d1:false', async () => {
    const res = await deskHandler(new Request('https://desk.test/api/desk'), { ...env, DB: brokenDb }, 'req-x', { now: () => NOW })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'unavailable', requestId: 'req-x' })
    const health = await healthHandler(new Request('https://desk.test/api/health'), { ...env, DB: brokenDb }, 'req-y')
    expect(health.status).toBe(503)
    expect(await health.json()).toMatchObject({ ok: false, d1: false })
  })
})

describe('S15: generic errors', () => {
  it('a thrown handler error gives {error, requestId} with no stack, and the log carries no detail', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const route = guarded('/api/x', async () => { throw new Error('secret detail at /home/user/file.ts:12') })
    const res = await route({ request: new Request('https://desk.test/api/x?zip=07073') })
    expect(res.status).toBe(500)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const text = await res.text()
    expect(text).not.toMatch(/secret|file\.ts|at /)
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(['error', 'requestId'])
    const logged = log.mock.calls.map((c) => String(c[0])).join('\n')
    expect(logged).not.toMatch(/secret|07073/)
    log.mockRestore()
  })
})

describe('S8: security headers', () => {
  it('sets the headers on every response; Previews also say noindex', () => {
    const prod = withSecurityHeaders(new Response('ok'), 'production')
    expect(prod.headers.get('content-security-policy-report-only')).toContain("frame-ancestors 'none'")
    expect(prod.headers.get('x-content-type-options')).toBe('nosniff')
    expect(prod.headers.get('x-frame-options')).toBe('DENY')
    expect(prod.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    expect(prod.headers.get('x-robots-tag')).toBeNull()
    expect(withSecurityHeaders(new Response('ok'), 'preview').headers.get('x-robots-tag')).toBe('noindex')
  })
})
