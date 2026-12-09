// Shared between the live tracking backend (server/live.ts) and the "En direct" dashboard.

/** Minutes of per-minute history sent to the dashboard. */
export const LIVE_WINDOW_MINUTES = 30
/** A visitor is "active" when a view or heartbeat was received within this many seconds. */
export const LIVE_ACTIVE_SECONDS = 90

/** Views counted during one minute, by page path. */
export interface LiveMinute {
  /** Start of the minute (epoch ms). */
  t: number
  views: Record<string, number>
}

export interface LiveSnapshot {
  host: string
  /** Server clock when the snapshot was built (epoch ms). */
  now: number
  /** Time of the first view ever received for this site; null while none was received. */
  since: number | null
  /** Views received since `since`. */
  totalViews: number
  /** Views since `since`, by page path. */
  byPath: Record<string, number>
  /** Visitors seen in the last LIVE_ACTIVE_SECONDS seconds. */
  activeVisitors: number
  /** Non-empty minutes of the last LIVE_WINDOW_MINUTES minutes, oldest first. */
  minutes: LiveMinute[]
  /** Latest views, newest first. */
  recent: { t: number; path: string }[]
}

/** "www.Example.com" and "example.com" are the same tracked site. */
export function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/:\d+$/, '').replace(/^www\./, '')
}

/** Path without query string or trailing slash, so it matches the analyzed pages. */
export function normalizePath(path: string): string {
  const clean = path.split(/[?#]/)[0].replace(/\/+$/, '')
  return clean.startsWith('/') ? clean : `/${clean}`
}
