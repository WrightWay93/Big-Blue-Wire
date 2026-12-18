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
}

export type FetchResult =
  | { ok: true; text: string; url: string; bytes: number; status: number }
  | { ok: false; error: 'bad-url' | 'host' | 'redirect' | 'status' | 'too-big' | 'timeout' | 'network'; detail?: string }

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
        headers: { accept: 'application/json, application/rss+xml, application/atom+xml, text/xml;q=0.9' },
      })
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
        return { ok: false, error: 'status', detail: String(res.status) }
      }
      const declared = Number(res.headers.get('content-length'))
      if (Number.isFinite(declared) && declared > target.maxBytes) {
        await res.body?.cancel()
        return { ok: false, error: 'too-big' }
      }
      const body = await readCapped(res, target.maxBytes)
      if (body === null) return { ok: false, error: 'too-big' }
      return { ok: true, text: body.text, url: url.href, bytes: body.bytes, status: res.status }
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
