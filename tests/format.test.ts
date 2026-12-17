import { describe, expect, it } from 'vitest'
import {
  formatDate,
  formatKickoff,
  formatKickoffZones,
  formatNumber,
  formatRecord,
  formatSigned,
  formatStamp,
  formatTime,
  formatWeekday,
} from '#/lib/format'

// Kickoffs from v0's board: Wk 1 Sun night (September, daylight time) and Wk 10 Thu night (November, standard time).
const SEP = '2026-09-14T00:20:00Z'
const NOV = '2026-11-13T01:15:00Z'
const DEC = '2026-12-20T18:00:00Z'

describe('kickoff formats (C11, H5)', () => {
  it('reads EDT/CDT/PDT in September', () => {
    expect(formatKickoffZones(SEP)).toBe('8:20 PM EDT · 7:20 PM CDT · 5:20 PM PDT')
    expect(formatKickoff(SEP)).toBe('Sun, Sep 13 · 8:20 PM EDT')
  })
  it('reads EST/CST/PST in November and December', () => {
    expect(formatKickoffZones(NOV)).toBe('8:15 PM EST · 7:15 PM CST · 5:15 PM PST')
    expect(formatKickoff(NOV)).toBe('Thu, Nov 12 · 8:15 PM EST')
    expect(formatKickoffZones(DEC)).toBe('1:00 PM EST · 12:00 PM CST · 10:00 AM PST')
  })
  it('uses the Eastern date, not the UTC date', () => {
    expect(formatDate(NOV)).toBe('Thu, Nov 12')
    expect(formatWeekday(NOV)).toBe('Thu')
    expect(formatTime(NOV, 'PT')).toBe('5:15 PM PST')
  })
  it('stamps updates in Eastern time', () => {
    expect(formatStamp('2026-11-20T20:42:00Z')).toBe('Nov 20, 3:42 PM EST')
  })
})

describe('formatRecord (B1)', () => {
  it('shows ties only when there are some', () => {
    expect(formatRecord({ w: 5, l: 2, t: 1 })).toBe('5-2-1')
    expect(formatRecord({ w: 5, l: 2, t: 0 })).toBe('5-2')
    expect(formatRecord({ w: 0, l: 0, t: 0 })).toBe('0-0')
  })
})

describe('numbers', () => {
  it('groups and fixes decimals', () => {
    expect(formatNumber(1702)).toBe('1,702')
    expect(formatNumber(23.333, 1)).toBe('23.3')
  })
  it('signs differences with a true minus', () => {
    expect(formatSigned(3)).toBe('+3')
    expect(formatSigned(-2)).toBe('\u22122')
    expect(formatSigned(0)).toBe('0')
    expect(formatSigned(1.25, 1)).toBe('+1.3')
  })
})
