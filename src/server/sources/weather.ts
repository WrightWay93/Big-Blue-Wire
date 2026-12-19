// Open-Meteo (free, no key; CC BY 4.0, credit shown on the site). Two calls:
//   geocode: the venue's ZIP → coordinates, once per venue (cached in D1 from Step 4)
//   forecast: hourly temperature, rain chance and gusts for 7 days, in UTC
// Geocoding by ZIP, not city name: "East Rutherford" also matches a town in Pennsylvania (H6).
import { z } from 'zod'
import type { GameFile } from '#/lib/types'

export const WEATHER = {
  geocodeHost: 'geocoding-api.open-meteo.com',
  forecastHost: 'api.open-meteo.com',
  /** The forecast is only shown inside this window before kickoff (it's 7 days long). */
  windowMs: 7 * 24 * 3600_000,
  /** The nearest forecast hour must be within this of kickoff. */
  maxGapMs: 90 * 60_000,
} as const

export function geocodeUrl(zip: string): string | null {
  if (!/^\d{5}$/.test(zip)) return null
  const u = new URL(`https://${WEATHER.geocodeHost}/v1/search`)
  u.search = new URLSearchParams({ name: zip, count: '3', countryCode: 'US', language: 'en', format: 'json' }).toString()
  return u.toString()
}

export function forecastUrl(lat: number, lon: number): string {
  const u = new URL(`https://${WEATHER.forecastHost}/v1/forecast`)
  u.search = new URLSearchParams({
    latitude: lat.toFixed(4), longitude: lon.toFixed(4),
    hourly: 'temperature_2m,precipitation_probability,wind_gusts_10m',
    temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', timezone: 'UTC', forecast_days: '7',
  }).toString()
  return u.toString()
}

const GeocodeSchema = z.object({
  results: z
    .array(z.object({ latitude: z.number(), longitude: z.number(), country_code: z.string().optional(), postcodes: z.array(z.string()).optional() }))
    .optional(),
})

/** The first US result that lists this ZIP among its postcodes; null when none does. */
export function normalizeGeocode(json: unknown, zip: string): { lat: number; lon: number } | null {
  const r = GeocodeSchema.safeParse(json)
  if (!r.success) return null
  const hit = (r.data.results ?? []).find((x) => x.country_code === 'US' && x.postcodes?.includes(zip))
  return hit ? { lat: hit.latitude, lon: hit.longitude } : null
}

const ForecastSchema = z.object({
  utc_offset_seconds: z.literal(0),
  hourly: z.object({
    time: z.array(z.string()),
    temperature_2m: z.array(z.number().nullable()),
    precipitation_probability: z.array(z.number().nullable()),
    wind_gusts_10m: z.array(z.number().nullable()),
  }),
})

export type GameWeather = NonNullable<GameFile['weather']>

/**
 * The forecast hour nearest kickoff. Indoor venues get { indoor: true } with no call needed;
 * outdoors, nothing is returned until kickoff is inside the forecast window.
 */
export function gameWeather(
  json: unknown,
  kickoff: string | undefined,
  indoor: boolean | undefined,
  now: Date,
): GameWeather | undefined {
  if (indoor) return { indoor: true }
  if (!kickoff || indoor === undefined) return undefined
  const ko = Date.parse(kickoff)
  if (!Number.isFinite(ko) || ko < now.getTime() || ko - now.getTime() > WEATHER.windowMs) return undefined
  const r = ForecastSchema.safeParse(json)
  if (!r.success) return undefined
  const h = r.data.hourly
  let best = -1
  let gap = Infinity
  h.time.forEach((t, i) => {
    const d = Math.abs(Date.parse(`${t}Z`) - ko)
    if (d < gap) {
      gap = d
      best = i
    }
  })
  if (best < 0 || gap > WEATHER.maxGapMs) return undefined
  const temp = h.temperature_2m[best]
  const precip = h.precipitation_probability[best]
  const gust = h.wind_gusts_10m[best]
  if (temp == null || precip == null || gust == null) return undefined
  return { tempF: temp, precipPct: precip, gustMph: gust, forecastFor: new Date(Date.parse(`${h.time[best]}Z`)).toISOString() }
}
