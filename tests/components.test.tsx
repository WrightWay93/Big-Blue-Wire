import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StoryLink, httpsHref } from '#/components/StoryLink'
import { Ticker } from '#/components/Ticker'
import { PracticeGrid } from '#/components/PracticeGrid'
import { PlayerStatusRow } from '#/components/PlayerStatusRow'
import type { Story } from '#/lib/types'

const HOSTILE = '<script>alert("x")</script><img src=x onerror=alert(1)> & "q"'

const story = (over: Partial<Story> = {}): Story => ({
  id: 's',
  lead: { outlet: 'ESPN', title: 'Title', url: 'https://www.espn.com/nfl/story/_/id/1/a', publishedAt: '2026-11-09T00:00:00Z' },
  coverage: [],
  topic: 'other',
  playerIds: [],
  publishedAt: '2026-11-09T00:00:00Z',
  updatedAt: '2026-11-09T00:00:00Z',
  video: false,
  paywall: false,
  ...over,
})

describe('S1: feed text renders as text, never markup', () => {
  it('escapes a hostile headline and coverage titles', () => {
    const html = renderToStaticMarkup(
      <StoryLink
        size="lead"
        story={story({
          lead: { outlet: '<b>Out</b>', title: HOSTILE, url: 'https://www.espn.com/x', publishedAt: '2026-11-09T00:00:00Z' },
          coverage: [{ outlet: 'B', title: HOSTILE, url: 'https://example.com/b', publishedAt: '2026-11-09T00:00:00Z' }],
        })}
      />,
    )
    expect(html).not.toMatch(/<script/i)
    expect(html).not.toMatch(/<img/i)
    expect(html).not.toMatch(/<b>/i)
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('escapes hostile names in status and practice rows', () => {
    const html = renderToStaticMarkup(
      <>
        <ul>
          <PlayerStatusRow name={HOSTILE} pos="<i>QB</i>" status="<u>Out</u>" body={HOSTILE} />
        </ul>
        <PracticeGrid
          report={{
            days: ['Mon'],
            rows: [{ playerId: '1', name: HOSTILE, pos: 'RB', status: 'Out', notedAt: '2026-11-08T17:00:00Z', byDay: { Mon: 'DNP' } }],
            reserve: [],
          }}
        />
      </>,
    )
    expect(html).not.toMatch(/<(script|img|i|u)[ >]/i)
  })
})

describe('external links', () => {
  it('open in a new tab without a referrer or opener', () => {
    const html = renderToStaticMarkup(
      <StoryLink
        size="card"
        story={story({ coverage: [{ outlet: 'B', title: 't', url: 'https://example.com/b', publishedAt: '2026-11-09T00:00:00Z' }] })}
      />,
    )
    const anchors = html.match(/<a [^>]*>/g) ?? []
    expect(anchors).toHaveLength(2)
    for (const a of anchors) {
      expect(a).toContain('target="_blank"')
      expect(a).toContain('rel="noreferrer"')
      expect(a).toMatch(/href="https:\/\//)
    }
  })

  it('say where they open for screen readers (R7)', () => {
    const html = renderToStaticMarkup(<StoryLink size="row" story={story()} />)
    expect(html).toContain('opens on ESPN in a new tab')
  })

  it('render non-https URLs as plain text', () => {
    for (const url of ['javascript:alert(1)', 'http://www.espn.com/x', 'data:text/html,hi', '//evil.example/x', 'not a url']) {
      expect(httpsHref(url)).toBeNull()
      const html = renderToStaticMarkup(
        <StoryLink size="row" story={story({ lead: { outlet: 'ESPN', title: 'T', url, publishedAt: '2026-11-09T00:00:00Z' } })} />,
      )
      expect(html).not.toContain('<a ')
      expect(html).not.toContain('javascript:')
      expect(html).not.toContain('<svg')
    }
    expect(httpsHref('https://www.espn.com/a')).toBe('https://www.espn.com/a')
  })
})

describe('home-page links (Giants.com terms)', () => {
  it('links to the home page, says so to screen readers, and shows what to search for', () => {
    const title = '10 things to watch in Giants vs. Browns'
    const lead = { outlet: 'Giants.com', title, url: 'https://www.giants.com/', searchFor: title, publishedAt: '2026-12-19T00:00:00Z' }
    const html = renderToStaticMarkup(<StoryLink size="card" story={story({ lead })} />)
    expect(html).toContain('href="https://www.giants.com/"')
    expect(html).toContain('opens the Giants.com home page in a new tab')
    expect(html).toContain('On the Giants.com home page, search for:')
    expect(html).toContain(`<q class="font-semibold text-ink">${title}</q>`)
  })

  it('shows no hint for ordinary article links', () => {
    expect(renderToStaticMarkup(<StoryLink size="row" story={story()} />)).not.toContain('search for')
  })
})

describe('Ticker (C9, R10)', () => {
  it('renders the items once plus one aria-hidden clone', () => {
    const html = renderToStaticMarkup(<Ticker items={['A', 'B']} />)
    expect(html).toMatch(/^<div class="ticker" aria-hidden="true">/)
    expect(html.match(/data-clone/g)).toHaveLength(1)
    expect(html.match(/>A</g)).toHaveLength(2)
  })
  it('renders nothing without items', () => {
    expect(renderToStaticMarkup(<Ticker items={[]} />)).toBe('')
  })
})

describe('PracticeGrid (R9)', () => {
  it('shows the empty state instead of rows of dashes', () => {
    const html = renderToStaticMarkup(<PracticeGrid report={{ days: ['Mon', 'Tue'], rows: [], reserve: [] }} />)
    expect(html).toContain('No practice notes yet')
    expect(html).not.toContain('—')
  })
  it('shows a cell only when the note says so', () => {
    const html = renderToStaticMarkup(
      <PracticeGrid
        report={{
          days: ['Mon', 'Tue'],
          rows: [{ playerId: '1', name: 'P', pos: 'RB', status: 'Out', notedAt: '2026-11-08T17:00:00Z', byDay: { Mon: 'LP', Tue: null } }],
          reserve: [],
        }}
      />,
    )
    expect(html).toContain('Limited')
    expect(html).toContain('Not reported')
    expect(html).toContain('Noted Sun')
  })
})
