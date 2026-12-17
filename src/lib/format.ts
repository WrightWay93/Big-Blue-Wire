// Named display formats (C11). Data stays raw (numbers, ISO UTC); every page formats here, at render.
// Times show in the three US zones the desk uses; Intl's short zone names give EDT/EST etc. (H5).
import type { Record3 } from './types'

export const ZONES = {
  ET: 'America/New_York',
  CT: 'America/Chicago',
  PT: 'America/Los_Angeles',
} as const
export type Zone = keyof typeof ZONES

const cache = new Map<string, Intl.DateTimeFormat>()
function fmt(zone: Zone, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = zone + JSON.stringify(opts)
  let f = cache.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: ZONES[zone], ...opts })
    cache.set(key, f)
  }
  return f
}

/** "Thu, Nov 12" in Eastern time. */
export function formatDate(iso: string): string {
  return fmt('ET', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(iso))
}

/** "Sun" in Eastern time; used for the short "Noted Sun" tag (R7). */
export function formatWeekday(iso: string): string {
  return fmt('ET', { weekday: 'short' }).format(new Date(iso))
}

/** "8:15 PM EST" in the given zone (default Eastern). */
export function formatTime(iso: string, zone: Zone = 'ET'): string {
  return fmt(zone, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(iso))
}

/** "Thu, Nov 12 · 8:15 PM EST": the one kickoff line used everywhere (C11). */
export function formatKickoff(iso: string): string {
  return `${formatDate(iso)} · ${formatTime(iso)}`
}

/** "8:15 PM EST · 7:15 PM CST · 5:15 PM PST" (H5). */
export function formatKickoffZones(iso: string): string {
  return (Object.keys(ZONES) as Zone[]).map((z) => formatTime(iso, z)).join(' · ')
}

/** "Nov 20, 3:42 PM EST": when something was updated or noted. */
export function formatStamp(iso: string): string {
  return fmt('ET', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso))
}

/** "5-2-1", or "5-2" when there are no ties (B1). */
export function formatRecord(r: Record3): string {
  return r.t > 0 ? `${r.w}-${r.l}-${r.t}` : `${r.w}-${r.l}`
}

/** "1,702" or "23.3": grouped, with a fixed number of decimals. */
export function formatNumber(n: number, decimals = 0): string {
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

/** "+3", "−2" (a true minus sign) or "0". */
export function formatSigned(n: number, decimals = 0): string {
  if (n === 0) return formatNumber(0, decimals)
  const body = formatNumber(Math.abs(n), decimals)
  return n > 0 ? `+${body}` : `\u2212${body}`
}
