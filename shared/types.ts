// Data exchanged between the analysis server (server/) and the dashboard (src/).
// Byte values are bytes transferred over the network; `null` always means "not measured".

import type { CarbonEstimate } from './carbon'

export type { CarbonEstimate }

/** Bumped when the calculation changes: older results are then not compared with new ones. */
export const METHOD_VERSION = 4

export type BreakdownKey = 'images' | 'javascript' | 'css' | 'fonts' | 'html' | 'media' | 'other'
export type Breakdown = Record<BreakdownKey, number>

export type RecommendationKind = 'image' | 'unused-code' | 'compression' | 'font' | 'video' | 'third-party' | 'hosting'
export type RecommendationTone = 'high' | 'medium' | 'review'

export interface Recommendation {
  id: string
  kind: RecommendationKind
  title: string
  /** What was measured on the page. */
  finding: string
  /** The change to make. */
  action: string
  /** File name or "N fichiers". */
  resource: string
  beforeBytes: number | null
  afterBytes: number | null
  savingBytes: number | null
  /** g CO₂e saved per view; null when not quantified. */
  co2SavingPerView: number | null
  effort: 'Faible' | 'Moyen' | 'Élevé'
  tone: RecommendationTone
  /** How the saving was obtained. */
  basis: string | null
}

export interface Analysis {
  id: string
  /** Address analyzed, after redirects. */
  url: string
  requestedUrl: string
  host: string
  title: string
  analyzedAt: string
  durationMs: number
  methodVersion: number
  /** Browser used for the measurement, e.g. "Chromium 140.0". */
  engine: string
  /** Green Web Foundation result; null when the check failed. */
  greenHosting: boolean | null
  /** Bytes transferred during the visit (finished requests). */
  bytes: number
  requests: number
  /** Requests still running or failed at the end of the visit: not counted. */
  unmeasuredRequests: number
  thirdPartyBytes: number
  breakdown: Breakdown
  estimate: CarbonEstimate
  /** After the quantified recommendations. */
  target: { bytes: number; grams: number; reduction: number }
  recommendations: Recommendation[]
  warnings: string[]
}

export type AnalysisStage = 'browser' | 'visit' | 'compute'

export type AnalysisStreamEvent =
  | { type: 'progress'; stage: AnalysisStage }
  | { type: 'result'; analysis: Analysis; cached: boolean }
  | { type: 'error'; message: string }

/** One saved analysis, as listed in the history. */
export interface HistoryItem {
  id: string
  url: string
  host: string
  analyzedAt: string
  methodVersion: number
  grams: number
  bytes: number
  rating: string
}
