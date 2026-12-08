/**
 * Date, number and duration formatting for both dashboards, in the viewer's
 * locale. Times take an optional IANA time zone: the user's saved preference
 * on the user dashboard, the browser's own zone in the admin console.
 */

/** The browser's time zone, UTC when it cannot tell. */
export function viewerTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

function safeZone(timeZone) {
  if (!timeZone) return undefined
  try {
    new Intl.DateTimeFormat('en', { timeZone })
    return timeZone
  } catch {
    return undefined // an unknown zone falls back to the browser's
  }
}

/** "8 Dec 2026, 09:12" */
export function formatDateTime(iso, timeZone, locale) {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: safeZone(timeZone) }).format(
    new Date(iso),
  )
}

/** "Tuesday, 8 December 2026 at 09:12:05 WAT", for detail views. */
export function formatFullDateTime(iso, timeZone, locale) {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
    timeZone: safeZone(timeZone),
  }).format(new Date(iso))
}

/** The hour of day (0 to 23) at `date` in `timeZone`, for greetings. */
export function hourIn(date, timeZone) {
  const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: safeZone(timeZone) }).format(date)
  return Number(hour)
}

const UNITS = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
]

/** "just now", "5 minutes ago", "yesterday", "3 weeks ago". */
export function formatRelative(iso, now = Date.now(), locale) {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000)
  if (Math.abs(seconds) < 45) return 'just now'
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit)
  }
  return rtf.format(Math.round(seconds / 60), 'minute')
}

/** "7 Dec" for a YYYY-MM-DD calendar day (formatted in UTC so the day never shifts). */
export function formatDay(day, locale, options = { day: 'numeric', month: 'short' }) {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
}

export function formatCount(n, locale) {
  return new Intl.NumberFormat(locale).format(n)
}

/** A length of time for people: "under a minute", "45 min", "3 h 20 min", "2 days 4 h". null gives "Not yet". */
export function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return 'Not yet'
  if (seconds < 60) return 'under a minute'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`
  const days = Math.floor(hours / 24)
  const rest = hours % 24
  return `${days} ${days === 1 ? 'day' : 'days'}${rest ? ` ${rest} h` : ''}`
}

/** The first `max` characters (code points) of a message on one line, with an ellipsis when cut. */
export function preview(text, max = 90) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim()
  const chars = [...flat]
  return chars.length > max ? `${chars.slice(0, max).join('').trimEnd()}...` : flat
}

/** Time zone names for a picker: the browser's full list where supported, otherwise a short common list. */
export function timeZoneOptions(current) {
  let zones
  try {
    zones = Intl.supportedValuesOf('timeZone')
  } catch {
    zones = []
  }
  if (!zones.length) {
    zones = ['UTC', 'Africa/Lagos', 'Africa/Cairo', 'Africa/Johannesburg', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/Berlin', 'Europe/London']
  }
  const all = new Set(['UTC', ...zones])
  if (current) all.add(current)
  return [...all].sort((a, b) => (a === 'UTC' ? -1 : b === 'UTC' ? 1 : a.localeCompare(b)))
}
