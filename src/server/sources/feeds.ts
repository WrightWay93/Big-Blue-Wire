// One parser for RSS 2.0 and Atom. Reads only title, link, date, author and categories;
// descriptions, full text and images are ignored even when present (§5.5, legal pass).
import { XMLParser } from 'fast-xml-parser'
import { allowedLink, decodeEntities, sanitizeTitle, verbatimTitle } from '../security/sanitize'
import type { SourceConfig } from '#/config/sources'
import { canonicalUrl } from '#/lib/stories'
import type { StoryItem } from '#/lib/types'

export type RawFeedItem = {
  title: string            // raw; sanitizeTitle() runs in the pipeline
  link: string             // raw; canonicalUrl() and allowedLink() run in the pipeline
  publishedAt?: string     // ISO UTC
  author?: string
  categories: string[]
}

export type FeedParse = { ok: true; items: RawFeedItem[] } | { ok: false; error: 'entities' | 'xml' | 'format' }

export const MAX_FEED_ITEMS = 100

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  processEntities: false,      // entities are decoded once, by sanitizeTitle()
  htmlEntities: false,
  ignoreDeclaration: true,
  ignorePiTags: true,
  parseTagValue: false,
  trimValues: true,
  // Only these elements matter; dropping the rest keeps memory small.
  stopNodes: ['*.description', '*.content:encoded', '*.content', '*.summary', '*.media:content', '*.media:group'],
})

/** XML that declares entities is rejected before parsing (S3: entity bombs, external entities). */
export function declaresEntities(xml: string): boolean {
  return /<!ENTITY/i.test(xml) || /<!DOCTYPE[^>]*\[/i.test(xml)
}

const list = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v])

function text(v: unknown): string {
  if (typeof v === 'string') return v
  if (typeof v === 'number') return String(v)
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    if ('#text' in o) return text(o['#text'])
    if ('name' in o) return text(o.name)
  }
  return ''
}

function isoDate(v: unknown): string | undefined {
  const t = Date.parse(text(v))
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined
}

function atomLink(v: unknown): string {
  const links = list(v as Record<string, unknown> | Record<string, unknown>[])
  const pick = links.find((l) => typeof l === 'object' && (!l['@rel'] || l['@rel'] === 'alternate')) ?? links[0]
  if (typeof pick === 'string') return pick
  return pick && typeof pick === 'object' ? text(pick['@href']) : ''
}

export function parseFeed(xml: string): FeedParse {
  if (declaresEntities(xml)) return { ok: false, error: 'entities' }
  let doc: Record<string, unknown>
  try {
    doc = parser.parse(xml) as Record<string, unknown>
  } catch {
    return { ok: false, error: 'xml' }
  }
  const rss = doc.rss as { channel?: { item?: unknown } } | undefined
  const atom = doc.feed as { entry?: unknown } | undefined
  let items: RawFeedItem[]
  if (rss?.channel) {
    items = list(rss.channel.item as Record<string, unknown>[]).map((it) => ({
      title: text(it.title),
      link: decodeEntities(text(it.link)) || (text((it.guid as Record<string, unknown>)?.['@isPermaLink']) !== 'false' ? text(it.guid) : ''),
      publishedAt: isoDate(it.pubDate ?? it['dc:date']),
      author: text(it['dc:creator'] ?? it.author) || undefined,
      categories: list(it.category).map(text).filter(Boolean),
    }))
  } else if (atom) {
    items = list(atom.entry as Record<string, unknown>[]).map((it) => ({
      title: text(it.title),
      link: decodeEntities(atomLink(it.link)),
      publishedAt: isoDate(it.published ?? it.updated),
      author: text((it.author as Record<string, unknown>)?.name ?? it.author) || undefined,
      categories: list(it.category as Record<string, unknown>[]).map((c) => text(c?.['@term'] ?? c)).filter(Boolean),
    }))
  } else {
    return { ok: false, error: 'format' }
  }
  return { ok: true, items: items.filter((i) => i.title && i.link).slice(0, MAX_FEED_ITEMS) }
}

/**
 * One feed item → what the desk shows, or null when it fails a rule. `key` is the canonical article
 * link: used to spot duplicates and group stories, never shown. For a home-link source (Giants.com)
 * the shown link is the outlet's home page and the reader is told to search for the unedited title.
 */
export function toStoryItem(src: SourceConfig, raw: RawFeedItem): { item: StoryItem; key: string } | null {
  const key = allowedLink(canonicalUrl(raw.link) ?? '', src.allowedHosts)
  if (!key || !raw.publishedAt) return null
  if (src.link === 'home') {
    const title = verbatimTitle(raw.title)
    const home = allowedLink(src.homeUrl ?? '', src.allowedHosts)
    if (!title || !home) return null
    return { key, item: { outlet: src.name, title, url: home, searchFor: title, publishedAt: raw.publishedAt } }
  }
  const title = sanitizeTitle(raw.title)
  if (!title) return null
  return { key, item: { outlet: src.name, title, url: key, publishedAt: raw.publishedAt } }
}
