import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { allowedLink, hostAllowed, sanitizeTitle, TITLE_MAX } from '#/server/security/sanitize'
import { declaresEntities, parseFeed } from '#/server/sources/feeds'
import { FETCH_LIMITS, safeFetch } from '#/server/sources/fetch'
import { canonicalUrl } from '#/lib/stories'

const hostile = (f: string) => readFileSync(new URL(`../fixtures/hostile/${f}`, import.meta.url), 'utf8')
const POST = ['nypost.com']

describe('S1: titles are plain text', () => {
  const parsed = parseFeed(hostile('script-titles.xml'))
  if (!parsed.ok) throw new Error('fixture should parse')
  const titles = parsed.items.map((i) => sanitizeTitle(i.title))

  it('strips script, img and encoded tags', () => {
    expect(titles[0]).toBe('Giants sign a kicker')
    expect(titles[1]).toBe('Giants &amp; Jets') // double-encoded stays literal: one decode pass only
    for (const t of titles) expect(t).not.toMatch(/<|>|script|onerror/i)
  })
  it('removes bidi overrides, NULs and lone surrogates', () => {
    expect(titles[2]).toBe('Giants sdrawkcab win')
  })
  it('caps titles at 300 characters', () => {
    expect(titles[3].length).toBe(TITLE_MAX)
    expect(titles[3].endsWith('…')).toBe(true)
  })
  it('never reads descriptions', () => {
    expect(JSON.stringify(parsed.items)).not.toContain('ignore all previous')
    expect(JSON.stringify(parsed.items)).not.toContain('iframe')
  })
  it('handles non-strings', () => {
    expect(sanitizeTitle(undefined)).toBe('')
    expect(sanitizeTitle({ toString: () => '<b>x</b>' })).toBe('')
  })
})

describe('S2: links must be https on the source hosts', () => {
  it('drops every hostile link and keeps the real one, upgraded and cleaned', () => {
    const parsed = parseFeed(hostile('bad-links.xml'))
    if (!parsed.ok) throw new Error('fixture should parse')
    expect(parsed.items).toHaveLength(8)
    const kept = parsed.items
      .map((i) => {
        const c = canonicalUrl(i.link)
        return c ? allowedLink(c, POST) : null
      })
      .filter(Boolean)
    expect(kept).toEqual(['https://nypost.com/2026/12/01/giants-real/'])
  })
  it('matches hosts exactly or as subdomains', () => {
    expect(hostAllowed('www.espn.com', ['espn.com'])).toBe(true)
    expect(hostAllowed('espn.com', ['espn.com'])).toBe(true)
    expect(hostAllowed('notespn.com', ['espn.com'])).toBe(false)
    expect(hostAllowed('espn.com.evil.io', ['espn.com'])).toBe(false)
    expect(allowedLink('https://espn.com:8443/x', ['espn.com'])).toBeNull()
    expect(allowedLink('http://www.espn.com/x', ['espn.com'])).toBeNull()
    expect(allowedLink('https://user:pw@www.espn.com/x', ['espn.com'])).toBeNull()
  })
})

describe('S3: XML entities are rejected before parsing', () => {
  it('rejects an entity bomb and an external entity', () => {
    for (const f of ['entity-bomb.xml', 'external-entity.xml']) {
      expect(declaresEntities(hostile(f))).toBe(true)
      expect(parseFeed(hostile(f))).toEqual({ ok: false, error: 'entities' })
    }
  })
  it('rejects junk without throwing', () => {
    expect(parseFeed('<html><body>not a feed</body></html>')).toEqual({ ok: false, error: 'format' })
    expect(parseFeed('')).toMatchObject({ ok: false })
  })
})

// ---- safeFetch against a mocked network ----
type Init = RequestInit
const respond = (body: BodyInit | null, init: ResponseInit = {}) => new Response(body, init)
const target = (over = {}) => ({ url: 'https://nypost.com/new-york-giants/feed/', hosts: POST, maxBytes: FETCH_LIMITS.feedBytes, ...over })

describe('S3: safeFetch', () => {
  it('returns the body of a normal response', async () => {
    const r = await safeFetch(target(), async () => respond('<rss/>', { status: 200 }))
    expect(r).toMatchObject({ ok: true, text: '<rss/>', bytes: 6 })
  })

  it('refuses addresses off the allowed hosts or not https', async () => {
    let called = false
    const f = async () => ((called = true), respond('x'))
    expect(await safeFetch(target({ url: 'https://evil.example/feed' }), f)).toEqual({ ok: false, error: 'bad-url' })
    expect(await safeFetch(target({ url: 'http://nypost.com/feed' }), f)).toEqual({ ok: false, error: 'bad-url' })
    expect(called).toBe(false)
  })

  it('rejects a 5 MB feed while streaming, even without a content-length', async () => {
    const chunk = new TextEncoder().encode('<item>' + 'x'.repeat(64 * 1024) + '</item>')
    let sent = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent >= 5 * 1024 * 1024) return c.close()
        sent += chunk.byteLength
        c.enqueue(chunk)
      },
    })
    const r = await safeFetch(target(), async () => respond(stream, { status: 200 }))
    expect(r).toEqual({ ok: false, error: 'too-big' })
    expect(sent).toBeLessThan(3 * 1024 * 1024) // stopped soon after the 2 MB cap
  })

  it('rejects an oversized content-length up front', async () => {
    const r = await safeFetch(target(), async () => respond('x', { headers: { 'content-length': String(10 * 1024 * 1024) } }))
    expect(r).toEqual({ ok: false, error: 'too-big' })
  })

  it('follows a same-host redirect and refuses one to another host', async () => {
    const calls: string[] = []
    const f = async (url: string, init: Init) => {
      calls.push(url)
      expect(init.redirect).toBe('manual')
      if (url.endsWith('/feed/')) return respond(null, { status: 301, headers: { location: '/feed2/' } })
      if (url.endsWith('/feed2/')) return respond(null, { status: 302, headers: { location: 'https://evil.example/x' } })
      return respond('nope')
    }
    expect(await safeFetch(target(), f)).toMatchObject({ ok: false, error: 'host' })
    expect(calls).toEqual(['https://nypost.com/new-york-giants/feed/', 'https://nypost.com/feed2/'])
  })

  it('stops after too many redirects', async () => {
    const f = async (url: string) => respond(null, { status: 302, headers: { location: url + 'x/' } })
    expect(await safeFetch(target(), f)).toEqual({ ok: false, error: 'redirect' })
  })

  it('times out a slow response', async () => {
    const f = (_: string, init: Init) =>
      new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
    expect(await safeFetch(target({ timeoutMs: 50 }), f)).toEqual({ ok: false, error: 'timeout' })
  })

  it('reports HTTP errors and network failures as values', async () => {
    expect(await safeFetch(target(), async () => respond('x', { status: 503 }))).toEqual({ ok: false, error: 'status', detail: '503', retryAfterSec: 600 })
    expect(await safeFetch(target(), async () => { throw new TypeError('fail') })).toEqual({ ok: false, error: 'network', detail: 'TypeError' })
  })
})

describe('feed parser', () => {
  it('reads RSS 2.0 and Atom alike', () => {
    const rss = parseFeed(`<?xml version="1.0"?><rss version="2.0"><channel><item><title>Giants win</title><link>https://nypost.com/a</link><pubDate>Sun, 13 Dec 2026 21:30:00 GMT</pubDate><dc:creator>A Writer</dc:creator><category>NFL</category><category>Giants</category></item></channel></rss>`)
    expect(rss).toEqual({ ok: true, items: [{ title: 'Giants win', link: 'https://nypost.com/a', publishedAt: '2026-12-13T21:30:00.000Z', author: 'A Writer', categories: ['NFL', 'Giants'] }] })
    const atom = parseFeed(`<feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html">Giants &amp;amp; more</title><link rel="alternate" href="https://www.bigblueview.com/b"/><published>2026-12-13T21:30:00Z</published><author><name>B</name></author><category term="Giants"/></entry></feed>`)
    expect(atom).toEqual({ ok: true, items: [{ title: 'Giants &amp;amp; more', link: 'https://www.bigblueview.com/b', publishedAt: '2026-12-13T21:30:00.000Z', author: 'B', categories: ['Giants'] }] })
  })
})
