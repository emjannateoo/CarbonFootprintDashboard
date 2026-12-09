import { METHOD_VERSION, type Analysis } from '../types/analysis'
import { roundTo } from './format'
import { INDICATORS, type IndicatorKey } from './indicators'

/**
 * Analysis history, grouped by website URL and kept in this browser (localStorage).
 *
 * - The first successful analysis of a URL is its baseline.
 * - Each later successful analysis is compared with the previous successful one, at the
 *   precision shown in the interface. Changed indicators produce one change entry.
 * - When nothing displayed changed, only the "last checked" date moves forward.
 * - Values computed with a different calculation method are never compared: the first analysis
 *   with a new method starts a new reference ("method" entry).
 */

const STORAGE_KEY = 'carbonscope.history.v1'

export const TRACKED = INDICATORS.filter(i => i.tracked)
export type Snapshot = Partial<Record<IndicatorKey, number | null>>

export interface ChangeItem {
  key: IndicatorKey
  label: string
  unit: string
  decimals: number
  previous: number | null
  next: number | null
  /** null when one side is unavailable. */
  diff: number | null
}

export interface HistoryEntry {
  analysisId: string
  date: string
  /** baseline: first analysis; change: values changed; method: new calculation method, new reference. */
  kind: 'baseline' | 'change' | 'method'
  snapshot: Snapshot
  changes: ChangeItem[]
}

export interface SiteHistory {
  key: string
  url: string
  host: string
  firstCheckedAt: string
  lastCheckedAt: string
  checkCount: number
  latestAnalysisId: string
  latestSnapshot: Snapshot
  /** Calculation method of `latestSnapshot` (missing = method 1, before 1ClickImpact's method). */
  latestMethodVersion?: number
  entries: HistoryEntry[]
}

export interface HistoryStore {
  version: 1
  sites: Record<string, SiteHistory>
  analyses: Record<string, Analysis>
}

export const emptyStore = (): HistoryStore => ({ version: 1, sites: {}, analyses: {} })

/** Groups http/https, "www." aside, and trailing slashes under one URL. */
export function siteKey(url: string) {
  const u = new URL(url)
  const path = u.pathname.replace(/\/+$/, '') || ''
  return `${u.hostname.toLowerCase()}${u.port ? `:${u.port}` : ''}${path}${u.search}`
}

/** Values rounded to the displayed precision: what the user actually sees. */
export function snapshotOf(analysis: Analysis): Snapshot {
  const snap: Snapshot = {}
  for (const def of TRACKED) {
    const v = def.value(analysis, null)
    snap[def.key] = v === null ? null : roundTo(v, def.decimals)
  }
  return snap
}

export function compareSnapshots(previous: Snapshot, next: Snapshot): ChangeItem[] {
  const changes: ChangeItem[] = []
  for (const def of TRACKED) {
    const a = previous[def.key] ?? null
    const b = next[def.key] ?? null
    if (a === b) continue
    changes.push({
      key: def.key, label: def.label, unit: def.unit, decimals: def.decimals, previous: a, next: b,
      diff: a === null || b === null ? null : roundTo(b - a, def.decimals),
    })
  }
  return changes
}

export type RecordOutcome = 'baseline' | 'method' | 'changed' | 'unchanged'

export function recordAnalysis(store: HistoryStore, analysis: Analysis): { store: HistoryStore; outcome: RecordOutcome; site: SiteHistory } {
  const key = siteKey(analysis.url)
  const snapshot = snapshotOf(analysis)
  const method = analysis.methodology.methodVersion
  const existing = store.sites[key]
  const analyses = { ...store.analyses, [analysis.id]: analysis }

  if (!existing) {
    const site: SiteHistory = {
      key, url: analysis.url, host: analysis.host,
      firstCheckedAt: analysis.analyzedAt, lastCheckedAt: analysis.analyzedAt, checkCount: 1,
      latestAnalysisId: analysis.id, latestSnapshot: snapshot, latestMethodVersion: method,
      entries: [{ analysisId: analysis.id, date: analysis.analyzedAt, kind: 'baseline', snapshot, changes: [] }],
    }
    return { store: { ...store, sites: { ...store.sites, [key]: site }, analyses }, outcome: 'baseline', site }
  }

  if ((existing.latestMethodVersion ?? 1) !== method) {
    // Different calculation method: values are not comparable, this analysis is the new reference.
    const site: SiteHistory = {
      ...existing, url: analysis.url, lastCheckedAt: analysis.analyzedAt, checkCount: existing.checkCount + 1,
      latestAnalysisId: analysis.id, latestSnapshot: snapshot, latestMethodVersion: method,
      entries: [...existing.entries, { analysisId: analysis.id, date: analysis.analyzedAt, kind: 'method', snapshot, changes: [] }],
    }
    return { store: { ...store, sites: { ...store.sites, [key]: site }, analyses }, outcome: 'method', site }
  }

  const changes = compareSnapshots(existing.latestSnapshot, snapshot)
  const site: SiteHistory = {
    ...existing,
    url: analysis.url,
    lastCheckedAt: analysis.analyzedAt,
    checkCount: existing.checkCount + 1,
    latestAnalysisId: analysis.id,
    latestSnapshot: snapshot,
    latestMethodVersion: method,
    entries: changes.length
      ? [...existing.entries, { analysisId: analysis.id, date: analysis.analyzedAt, kind: 'change', snapshot, changes }]
      : existing.entries,
  }
  // An unchanged repeat replaces the previous "latest" record unless an entry still points to it.
  const previousId = existing.latestAnalysisId
  if (!changes.length && !existing.entries.some(e => e.analysisId === previousId)) delete analyses[previousId]
  return { store: { ...store, sites: { ...store.sites, [key]: site }, analyses }, outcome: changes.length ? 'changed' : 'unchanged', site }
}

export function sitesByRecency(store: HistoryStore) {
  return Object.values(store.sites).sort((a, b) => b.lastCheckedAt.localeCompare(a.lastCheckedAt))
}

export function loadHistory(): HistoryStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyStore()
    const parsed = JSON.parse(raw) as HistoryStore
    if (parsed?.version !== 1 || !parsed.sites || !parsed.analyses) return emptyStore()
    // Full analyses from an older calculation method cannot be displayed with the current one;
    // their history entries (values at the time) are kept.
    const analyses = Object.fromEntries(Object.entries(parsed.analyses).filter(([, a]) => a?.methodology?.methodVersion === METHOD_VERSION))
    return { ...parsed, analyses }
  } catch {
    return emptyStore()
  }
}

/** Saves the store; when storage is full, drops the oldest full analyses (history entries keep their values). */
export function saveHistory(store: HistoryStore): boolean {
  let current = store
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(current))
      return true
    } catch {
      const keep = new Set(Object.values(current.sites).map(s => s.latestAnalysisId))
      const removable = Object.values(current.analyses)
        .filter(a => !keep.has(a.id))
        .sort((a, b) => a.analyzedAt.localeCompare(b.analyzedAt))
      if (!removable.length) return false
      const analyses = { ...current.analyses }
      delete analyses[removable[0].id]
      current = { ...current, analyses }
    }
  }
  return false
}
