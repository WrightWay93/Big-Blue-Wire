// S3: upstream hygiene. Only configured addresses, 8 s timeouts, size caps while streaming,
// every redirect checked against the source's hosts. Never throws: failures come back as values.
import { hostAllowed } from '../security/sanitize'

export const FETCH_LIMITS = {
  timeoutMs: 8_000,
  feedBytes: 2 * 1024 * 1024,
  espnBytes: 5 * 1024 * 1024,
  maxRedirects: 3,
} as const

export type FetchTarget = {
  url: string
  /** Hosts the request (and any redirect) may go to. */
  hosts: readonly string[]
  maxBytes: number
  timeoutMs?: number
  /** Storage rule 7: conditional GET validators from the last good response. */
  etag?: string | null
  lastModified?: string | null
  userAgent?: string
}

/** Storage rule 7: name the site and its /about page; no personal email. */
export const USER_AGENT = 'BigBlueWire/1.0 (unofficial Giants news desk; +https://big-blue-wire.unrulyai93.workers.dev/about)'
/** ESPN answers 403 to any User-Agent that contains a URL (checked 2026-12-21), so it gets the name only. */
export const USER_AGENT_NO_URL = 'BigBlueWire/1.0 (unofficial Giants news desk)'

export type FetchResult =
  | {
      ok: true; text: string; url: string; bytes: number; status: number
      notModified: boolean; etag: string | null; lastModified: string | null
    }
  | {
      ok: false; error: 'bad-url' | 'host' | 'redirect' | 'status' | 'too-big' | 'timeout' | 'network'; detail?: string
      /** On 429 or 503: seconds to wait, from Retry-After (default 600). */
      retryAfterSec?: number
    }

/** Retry-After as seconds (delta or HTTP date), clamped to 1 min – 6 h. */
export function retryAfterSeconds(header: string | null, now = Date.now()): number {
  let sec = 600
  if (header) {
    const n = Number(header)
    if (Number.isFinite(n)) sec = n
    else if (Number.isFinite(Date.parse(header))) sec = (Date.parse(header) - now) / 1000
  }
  return Math.min(6 * 3600, Math.max(60, Math.round(sec)))
}

type FetchFn = (input: string, init: RequestInit) => Promise<Response>

function checkUrl(raw: string, hosts: readonly string[]): URL | null {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:' || u.username || u.password) return null
    return hostAllowed(u.hostname, hosts) ? u : null
  } catch {
    return null
  }
}

export async function safeFetch(target: FetchTarget, fetchFn: FetchFn = fetch): Promise<FetchResult> {
  const first = checkUrl(target.url, target.hosts)
  if (!first) return { ok: false, error: 'bad-url' }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), target.timeoutMs ?? FETCH_LIMITS.timeoutMs)
  try {
    let url = first
    for (let hop = 0; ; hop++) {
      const res = await fetchFn(url.href, {
        redirect: 'manual',
        signal: ctrl.signal,
        headers: {
          accept: 'application/json, application/rss+xml, application/atom+xml, text/xml;q=0.9',
          'user-agent': target.userAgent ?? USER_AGENT,
          ...(target.etag ? { 'if-none-match': target.etag } : {}),
          ...(target.lastModified ? { 'if-modified-since': target.lastModified } : {}),
        },
      })
      if (res.status === 304) {
        await res.body?.cancel()
        return { ok: true, text: '', url: url.href, bytes: 0, status: 304, notModified: true, etag: target.etag ?? null, lastModified: target.lastModified ?? null }
      }
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel()
        const loc = res.headers.get('location')
        if (!loc || hop >= FETCH_LIMITS.maxRedirects) return { ok: false, error: 'redirect' }
        const next = checkUrl(new URL(loc, url).href, target.hosts)
        if (!next) return { ok: false, error: 'host', detail: 'redirect left the allowed hosts' }
        url = next
        continue
      }
      if (!res.ok) {
        await res.body?.cancel()
        const backoff = res.status === 429 || res.status === 503
        return {
          ok: false, error: 'status', detail: String(res.status),
          ...(backoff ? { retryAfterSec: retryAfterSeconds(res.headers.get('retry-after')) } : {}),
        }
      }
      const declared = Number(res.headers.get('content-length'))
      if (Number.isFinite(declared) && declared > target.maxBytes) {
        await res.body?.cancel()
        return { ok: false, error: 'too-big' }
      }
      const body = await readCapped(res, target.maxBytes)
      if (body === null) return { ok: false, error: 'too-big' }
      return {
        ok: true, text: body.text, url: url.href, bytes: body.bytes, status: res.status, notModified: false,
        etag: res.headers.get('etag'), lastModified: res.headers.get('last-modified'),
      }
    }
  } catch (e) {
    return ctrl.signal.aborted ? { ok: false, error: 'timeout' } : { ok: false, error: 'network', detail: (e as Error).name }
  } finally {
    clearTimeout(timer)
  }
}

async function readCapped(res: Response, max: number): Promise<{ text: string; bytes: number } | null> {
  if (!res.body) return { text: '', bytes: 0 }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > max) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const all = new Uint8Array(bytes)
  let at = 0
  for (const c of chunks) {
    all.set(c, at)
    at += c.byteLength
  }
  return { text: new TextDecoder().decode(all), bytes }
}
