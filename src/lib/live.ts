import { useEffect, useState } from 'react'
import type { Analysis } from '../types/analysis'
import { normalizePath, type LiveSnapshot } from '../types/live'

export type LiveStatus = 'connecting' | 'live' | 'offline'

/** Subscribes to the live view counters of `host`. The browser reconnects by itself after a cut. */
export function useLive(host: string) {
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null)
  const [status, setStatus] = useState<LiveStatus>('connecting')
  useEffect(() => {
    setSnapshot(null)
    setStatus('connecting')
    const source = new EventSource(`/api/live/stream?host=${encodeURIComponent(host)}`)
    source.onmessage = event => { setSnapshot(JSON.parse(event.data) as LiveSnapshot); setStatus('live') }
    source.onerror = () => setStatus('offline')
    return () => source.close()
  }, [host])
  return { snapshot, status }
}

/** Counts one view of the home page, sent from the dashboard to check the whole chain. */
export async function sendTestView(host: string) {
  await fetch('/api/live/hit', { method: 'POST', body: JSON.stringify({ h: host, p: '/', v: 'dashboardtest', k: 'view' }) })
}

export async function resetLive(host: string) {
  await fetch('/api/live/reset', { method: 'POST', body: JSON.stringify({ h: host }) })
}

export interface ViewCost {
  /** g CO₂e for one view; null when neither the page nor the site average could be measured. */
  grams: number | null
  /** Whether the value is the page's own measurement or the site average. */
  source: 'page' | 'average'
}

/** g CO₂e of one view of a path: the analyzed page's value when it was measured, the site average otherwise. */
export function viewCost(analysis: Analysis): (path: string) => ViewCost {
  const measured = new Map<string, number>()
  for (const page of analysis.pages) {
    if (page.co2PerView === null) continue
    const key = normalizePath(new URL(page.url).pathname)
    if (!measured.has(key)) measured.set(key, page.co2PerView)
  }
  const average = analysis.indicators.co2PerView
  return path => {
    const grams = measured.get(path)
    return grams === undefined ? { grams: average, source: 'average' } : { grams, source: 'page' }
  }
}

/** g CO₂e of a set of views. null when one of them cannot be quantified (never counted as 0). */
export function emissions(views: Record<string, number>, cost: (path: string) => ViewCost): number | null {
  let total = 0
  for (const [path, count] of Object.entries(views)) {
    const { grams } = cost(path)
    if (grams === null) return null
    total += grams * count
  }
  return total
}

export function countViews(views: Record<string, number>) {
  return Object.values(views).reduce((a, b) => a + b, 0)
}
