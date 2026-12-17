import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Every text color pair the components use must reach WCAG AA 4.5:1 (Step 2 Done when, B9).
// Token values are read from src/styles.css so a token change re-runs this check.
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const token = (name: string): string => {
  const m = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`))
  if (!m) throw new Error(`token ${name} missing`)
  return m[1]
}

type RGB = [number, number, number]
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB
const lum = ([r, g, b]: RGB) => {
  const c = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b)
}
const ratio = (a: RGB, b: RGB) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
/** Text color at an opacity over its background, as the browser paints it (e.g. text-on-navy/80). */
const blend = (fg: RGB, bg: RGB, alpha: number): RGB =>
  fg.map((v, i) => Math.round(v * alpha + bg[i] * (1 - alpha))) as RGB

// [text, background, alpha] for every pair used in src/components and /styleguide.
const pairs: [string, string, number][] = [
  ['ink', 'paper', 1],
  ['ink', 'card', 1],
  ['ink', 'chip', 1],
  ['muted', 'paper', 1],
  ['muted', 'card', 1],
  ['muted', 'chip', 1],
  ['navy', 'paper', 1],
  ['navy', 'card', 1],
  ['red', 'paper', 1],
  ['red', 'card', 1],
  ['red', 'chip', 1],
  ['on-navy', 'navy', 1],
  ['on-navy', 'navy', 0.8],
  ['red-on-navy', 'navy', 1],
  ['on-red', 'red', 1],
]

describe('text contrast (WCAG AA 4.5:1)', () => {
  it.each(pairs)('%s on %s at %s', (fg, bg, alpha) => {
    const b = rgb(token(bg))
    const f = alpha === 1 ? rgb(token(fg)) : blend(rgb(token(fg)), b, alpha)
    expect(ratio(f, b)).toBeGreaterThanOrEqual(4.5)
  })

  it('red on navy fails, which is why red-on-navy exists (B9)', () => {
    expect(ratio(rgb(token('red')), rgb(token('navy')))).toBeLessThan(4.5)
  })

  it('no component uses text-red on a navy surface or an untested opacity', () => {
    const files = ['Kicker', 'StatTile', 'WatchCard', 'Ticker', 'Wordmark', 'Badge', 'StoryLink', 'PracticeGrid', 'PlayerStatusRow', 'SectionHeader']
    for (const f of files) {
      const src = readFileSync(new URL(`../src/components/${f}.tsx`, import.meta.url), 'utf8')
      for (const m of src.matchAll(/text-([a-z-]+)\/(\d+)/g)) {
        expect([`${m[1]}/${m[2]}`], f).toEqual(['on-navy/80'])
      }
    }
  })
})
