// S1 and S2: feed text is data, never markup; links must be https on the source's own hosts.

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', middot: '·', bull: '•',
}

export const TITLE_MAX = 300

/** One pass of entity decoding. Never recursive, so "&amp;lt;" ends as the text "&lt;". */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      if (!Number.isFinite(code) || code < 0x20 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return ' '
      return String.fromCodePoint(code)
    }
    return NAMED[body.toLowerCase()] ?? m
  })
}

const TAGS = /<\/?[a-z!?][^<>]*>?/gi
// Elements whose contents are code, not text.
const CODE = /<(script|style|iframe|noscript|template)\b[^>]*>[\s\S]*?(<\/\1\s*>|$)/gi
// Control characters and bidi overrides, which can disguise text.
// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g

/** Entities decoded, tags stripped, invisible characters removed, whitespace collapsed, capped at 300. */
export function sanitizeTitle(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  let s = raw.replace(/<!\[CDATA\[|\]\]>/g, '')
  s = s.replace(CODE, ' ').replace(TAGS, ' ')
  s = decodeEntities(s)
  s = s.replace(CODE, ' ').replace(TAGS, ' ') // markup that arrived entity-encoded
  s = s.replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim()
  if (s.length > TITLE_MAX) s = s.slice(0, TITLE_MAX - 1).trimEnd() + '…'
  return s
}

/**
 * For sources whose terms forbid editing (Giants.com): the title only if sanitizing changes nothing
 * but entity decoding and spacing. Markup, hidden characters or a cut to TITLE_MAX → null, and the
 * item is skipped rather than shown altered.
 */
export function verbatimTitle(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const plain = decodeEntities(raw.replace(/<!\[CDATA\[|\]\]>/g, '')).replace(/\s+/g, ' ').trim()
  const clean = sanitizeTitle(raw)
  return clean && clean === plain ? clean : null
}

/** True when host is one of the hosts or a subdomain of one. "espn.com.evil.io" and "notespn.com" fail. */
export function hostAllowed(host: string, allowed: readonly string[]): boolean {
  const h = host.toLowerCase().replace(/\.$/, '')
  return allowed.some((a) => h === a || h.endsWith('.' + a))
}

/** The link if it's https on the source's own hosts, otherwise null (S2). */
export function allowedLink(url: string, allowedHosts: readonly string[]): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  if (!hostAllowed(u.hostname, allowedHosts)) return null
  return u.href
}
