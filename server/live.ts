import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { LIVE_ACTIVE_SECONDS, LIVE_WINDOW_MINUTES, normalizeHost, normalizePath } from '../src/types/live'
import type { LiveSnapshot } from '../src/types/live'

/**
 * Live view tracking, measured by CarbonScope itself (no third-party analytics).
 *
 *   GET  /api/live/tracker.js          script the tracked site embeds; reports each page view
 *   POST /api/live/hit                 { h: host, p: path, v: visitor id, k: "view" | "ping" }
 *   GET  /api/live/stream?host=…       Server-Sent Events, one LiveSnapshot per message
 *   POST /api/live/reset               { h: host }, dashboard only
 *
 * A site is tracked once its dashboard has been opened; views for unknown sites are dropped.
 * The browser's Origin header must match the claimed host, so a page cannot report views for
 * another site. Counters are saved to .carbonscope/live.json and survive a restart.
 */

const MAX_SITES = 50
const MAX_PATHS = 300
const MAX_VISITORS = 20000
const MAX_HITS_PER_SECOND = 200
const MAX_BODY = 1024
const KEPT_MINUTES = 60
const RECENT = 12
const OTHER_PATHS = '(autres pages)'
const STORE_FILE = path.resolve(process.cwd(), '.carbonscope/live.json')

interface Site {
  host: string
  since: number | null
  total: number
  byPath: Record<string, number>
  minutes: Map<number, Record<string, number>>
  visitors: Map<string, number>
  recent: { t: number; path: string }[]
  clients: Set<ServerResponse>
  watchedAt: number
  pushTimer: ReturnType<typeof setTimeout> | null
  rate: { second: number; count: number }
}

interface State {
  sites: Map<string, Site>
  saveTimer: ReturnType<typeof setTimeout> | null
}

// Kept on globalThis so the counters and open streams survive Vite reloading this module.
const state: State = ((globalThis as { __carbonscopeLive?: State }).__carbonscopeLive ??= start())

function start(): State {
  const created: State = { sites: new Map(), saveTimer: null }
  try {
    const saved = JSON.parse(readFileSync(STORE_FILE, 'utf8')) as { host: string; since: number | null; total: number; byPath: Record<string, number> }[]
    for (const s of saved.slice(0, MAX_SITES)) created.sites.set(s.host, newSite(s.host, s))
  } catch { /* no saved counters yet */ }
  // Refresh open dashboards so active visitors and the minute window keep moving without new views.
  setInterval(() => { for (const site of created.sites.values()) if (site.clients.size) push(site) }, 5000).unref()
  return created
}

function newSite(host: string, saved?: { since: number | null; total: number; byPath: Record<string, number> }): Site {
  return {
    host, since: saved?.since ?? null, total: saved?.total ?? 0, byPath: saved?.byPath ?? {},
    minutes: new Map(), visitors: new Map(), recent: [], clients: new Set(), watchedAt: Date.now(), pushTimer: null, rate: { second: 0, count: 0 },
  }
}

function scheduleSave() {
  if (state.saveTimer) return
  state.saveTimer = setTimeout(() => {
    state.saveTimer = null
    try {
      mkdirSync(path.dirname(STORE_FILE), { recursive: true })
      writeFileSync(STORE_FILE, JSON.stringify([...state.sites.values()].map(({ host, since, total, byPath }) => ({ host, since, total, byPath }))))
    } catch (err) {
      console.error('[carbonscope] live counters could not be saved', err)
    }
  }, 1000)
}

function validHost(host: string) {
  return /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/.test(host)
}

/** Site to watch from a dashboard; created on first use. null when the site limit is reached. */
function watch(host: string): Site | null {
  let site = state.sites.get(host)
  if (!site) {
    if (state.sites.size >= MAX_SITES) {
      const idle = [...state.sites.values()].filter(s => !s.clients.size).sort((a, b) => a.watchedAt - b.watchedAt)[0]
      if (!idle) return null
      state.sites.delete(idle.host)
    }
    site = newSite(host)
    state.sites.set(host, site)
    scheduleSave()
  }
  site.watchedAt = Date.now()
  return site
}

function snapshot(site: Site): LiveSnapshot {
  const now = Date.now()
  const minute = Math.floor(now / 60000) * 60000
  for (const t of site.minutes.keys()) if (t <= minute - KEPT_MINUTES * 60000) site.minutes.delete(t)
  for (const [id, seen] of site.visitors) if (seen < now - LIVE_ACTIVE_SECONDS * 1000) site.visitors.delete(id)
  return {
    host: site.host, now, since: site.since, totalViews: site.total, byPath: site.byPath,
    activeVisitors: site.visitors.size,
    minutes: [...site.minutes].filter(([t]) => t > minute - LIVE_WINDOW_MINUTES * 60000).sort((a, b) => a[0] - b[0]).map(([t, views]) => ({ t, views })),
    recent: site.recent,
  }
}

function push(site: Site) {
  const message = `data: ${JSON.stringify(snapshot(site))}\n\n`
  for (const client of site.clients) client.write(message)
}

/** Pushes at most twice per second, however many views arrive. */
function schedulePush(site: Site) {
  if (site.pushTimer || !site.clients.size) return
  site.pushTimer = setTimeout(() => { site.pushTimer = null; push(site) }, 500)
}

function record(site: Site, kind: unknown, rawPath: unknown, visitor: unknown) {
  const now = Date.now()
  const second = Math.floor(now / 1000)
  if (site.rate.second !== second) site.rate = { second, count: 0 }
  if (++site.rate.count > MAX_HITS_PER_SECOND) return

  if (typeof visitor === 'string' && /^[a-z0-9]{6,40}$/i.test(visitor) && (site.visitors.has(visitor) || site.visitors.size < MAX_VISITORS)) site.visitors.set(visitor, now)
  if (kind === 'view' && typeof rawPath === 'string') {
    let pagePath = normalizePath(rawPath).slice(0, 200)
    if (!(pagePath in site.byPath) && Object.keys(site.byPath).length >= MAX_PATHS) pagePath = OTHER_PATHS
    site.since ??= now
    site.total++
    site.byPath[pagePath] = (site.byPath[pagePath] ?? 0) + 1
    const minute = Math.floor(now / 60000) * 60000
    const bucket = site.minutes.get(minute) ?? {}
    bucket[pagePath] = (bucket[pagePath] ?? 0) + 1
    site.minutes.set(minute, bucket)
    site.recent = [{ t: now, path: pagePath }, ...site.recent].slice(0, RECENT)
    scheduleSave()
  }
  schedulePush(site)
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise(resolve => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY) { resolve(null); req.destroy(); return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
        resolve(body && typeof body === 'object' ? body as Record<string, unknown> : null)
      } catch { resolve(null) }
    })
    req.on('error', () => resolve(null))
  })
}

/** Origin of the request relative to this server and to the claimed host. */
function originOf(req: IncomingMessage): { sameOrigin: boolean; host: string } | null {
  try {
    const origin = new URL(req.headers.origin ?? '')
    return { sameOrigin: origin.host === req.headers.host, host: normalizeHost(origin.hostname) }
  } catch { return null }
}

async function handleHit(req: IncomingMessage, res: ServerResponse) {
  // The tracker runs on other sites: allow them to post, and never tell them whether the view counted.
  res.setHeader('Access-Control-Allow-Origin', '*')
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    res.statusCode = 204
    return res.end()
  }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end() }
  const body = await readBody(req)
  res.statusCode = 204
  res.end()
  const origin = originOf(req)
  if (!body || !origin || typeof body.h !== 'string') return
  const host = normalizeHost(body.h)
  // A browser can only report views for the site it is on (or from this dashboard, for the test view).
  if (!origin.sameOrigin && origin.host !== host) return
  const site = state.sites.get(host)
  if (site) record(site, body.k, body.p, body.v)
}

function handleStream(req: IncomingMessage, res: ServerResponse) {
  const host = normalizeHost(new URL(req.url ?? '', 'http://localhost').searchParams.get('host') ?? '')
  if (!validHost(host)) { res.statusCode = 400; return res.end() }
  const site = watch(host)
  if (!site) { res.statusCode = 503; return res.end() }
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
  res.write('retry: 3000\n\n')
  site.clients.add(res)
  res.write(`data: ${JSON.stringify(snapshot(site))}\n\n`)
  req.on('close', () => site.clients.delete(res))
}

async function handleReset(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') { res.statusCode = 405; return res.end() }
  const body = await readBody(req)
  if (!originOf(req)?.sameOrigin || typeof body?.h !== 'string') { res.statusCode = 403; return res.end() }
  const site = state.sites.get(normalizeHost(body.h))
  if (site) {
    Object.assign(site, { since: null, total: 0, byPath: {}, recent: [] })
    site.minutes.clear()
    site.visitors.clear()
    scheduleSave()
    push(site)
  }
  res.statusCode = 204
  res.end()
}

/** Embedded by the tracked site. Cookieless: the visitor id lives in sessionStorage and holds no personal data. */
const TRACKER = `(function () {
  if (navigator.webdriver || !document.currentScript) return
  var api = new URL(document.currentScript.src).origin + '/api/live/hit'
  var id
  try {
    id = sessionStorage.getItem('_carbonscope')
    if (!id) sessionStorage.setItem('_carbonscope', id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36))
  } catch (e) { id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36) }
  function send(kind) {
    var body = JSON.stringify({ h: location.hostname, p: location.pathname, v: id, k: kind })
    if (!navigator.sendBeacon || !navigator.sendBeacon(api, body)) fetch(api, { method: 'POST', body: body, keepalive: true, mode: 'no-cors' }).catch(function () {})
  }
  var last
  function view() {
    if (last === location.pathname) return
    last = location.pathname
    send('view')
  }
  if (document.visibilityState === 'prerender') document.addEventListener('visibilitychange', view, { once: true })
  else view()
  var pushState = history.pushState
  history.pushState = function () { pushState.apply(this, arguments); view() }
  addEventListener('popstate', view)
  setInterval(function () { if (document.visibilityState === 'visible') send('ping') }, 30000)
})()
`

function handleTracker(res: ServerResponse) {
  res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'Cross-Origin-Resource-Policy': 'cross-origin' })
  res.end(TRACKER)
}

/** Handles /api/live/* requests. Returns false when the path is not a live route. */
export function handleLive(req: IncomingMessage, res: ServerResponse, route: string): boolean {
  const fail = (err: unknown) => {
    console.error('[carbonscope] live', err)
    if (!res.headersSent) res.statusCode = 500
    res.end()
  }
  switch (route) {
    case '/api/live/tracker.js': handleTracker(res); return true
    case '/api/live/hit': handleHit(req, res).catch(fail); return true
    case '/api/live/stream': handleStream(req, res); return true
    case '/api/live/reset': handleReset(req, res).catch(fail); return true
    default: return false
  }
}
