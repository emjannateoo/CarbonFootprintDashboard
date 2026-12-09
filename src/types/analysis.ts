// Shared between the analysis backend (server/) and the React frontend (src/).

/** Version of the calculation method. History never compares values computed with different versions. */
export const METHOD_VERSION = 2
// Byte values are raw transferred bytes. `null` always means "could not be
// measured" and must never be confused with a measured 0.

/** Buckets shown in the "Répartition du poids transféré" panel. */
export type BreakdownKey = 'images' | 'javascript' | 'fonts' | 'css' | 'other'
export type Breakdown = Record<BreakdownKey, number>

export type PagePriority = 'Élevée' | 'Moyenne' | 'Faible'

/** Result of the 1ClickImpact method (SWD v4 via co2.js) for one page view. */
export interface CarbonEstimate {
  /** g CO₂e per view: renewable value when green hosting is verified, grid value otherwise. */
  grams: number
  /** g CO₂e per view on the standard grid (494 g CO₂e/kWh everywhere). */
  gridGrams: number
  /** g CO₂e per view if the data centre runs on renewable energy (33.4 g CO₂e/kWh). */
  renewableGrams: number
  /** kWh per view (transfer × 0.30 kWh/GB). */
  energyKWh: number
  /** A+ … F (co2.js SWD v4 rating scale). */
  rating: string
  /** Share (0–1) of tested pages this page is cleaner than. For F only an upper bound is known. */
  cleanerThan: { value: number; upperBound: boolean }
}

export interface PageResult {
  url: string
  path: string
  title: string
  /** Transferred bytes for a full first visit. null when at least one resource could not be measured. */
  bytes: number | null
  /** Bytes that were measured, even when `bytes` is null (used for context only). */
  measuredBytes: number
  /** g CO₂e per view (1ClickImpact method via co2.js). null when `bytes` is null. */
  co2PerView: number | null
  /** Full estimate (rating, energy…). null when `bytes` is null. */
  estimate: CarbonEstimate | null
  resourceCount: number
  /** Resources whose size could not be measured (timeout, blocked, too large). */
  unmeasuredResources: number
  /** Resources that failed for every client (DNS error, refused): counted as 0 bytes. */
  failedResources: number
  breakdown: Breakdown
  /** Label of the heaviest resource type, e.g. "Images". */
  mainSource: string | null
  priority: PagePriority | null
}

export type RecommendationKind = 'image' | 'compression' | 'script' | 'font' | 'video' | 'hosting'
export type RecommendationTone = 'high' | 'medium' | 'review'

export interface Recommendation {
  id: string
  kind: RecommendationKind
  title: string
  /** The measured finding from the analyzed site. */
  finding: string
  /** The concrete change to make. */
  action: string
  /** Resource name shown under the title (file name or "N fichiers"). */
  resource: string
  /** Where it applies, e.g. "Accueil · 3 pages". */
  scope: string
  pagePaths: string[]
  beforeBytes: number | null
  /** null when the saving cannot be quantified from the measurements. */
  afterBytes: number | null
  savingBytes: number | null
  /** g CO₂e saved per view of a page that loads the resource. */
  co2SavingPerView: number | null
  /** For recommendations that change CO₂ without changing bytes (green hosting): g CO₂e per view before/after. */
  co2Before?: number | null
  co2After?: number | null
  effort: 'Faible' | 'Moyen' | 'Élevé'
  tone: RecommendationTone
  /** Assumption used to estimate the saving, shown with the estimate. */
  assumption: string | null
}

export interface Methodology {
  /** Bumped when the calculation changes, so history does not compare values across methods. */
  methodVersion: number
  method: string
  co2jsVersion: string
  model: string
  kWhPerGB: number
  /** 1 073 741 824 (1 GB = 1024³ bytes, as in 1ClickImpact's formula). */
  bytesPerGB: number
  /** g CO₂e / kWh, global average. */
  gridIntensity: number
  /** g CO₂e / kWh applied to the data-centre share when green hosting is verified. */
  renewableIntensity: number
  /** Green Web Foundation result for the analyzed host; null when the check failed. */
  greenHosting: boolean | null
  maxPages: number
}

export interface Analysis {
  id: string
  /** URL as analyzed (after normalisation and redirects of the start page). */
  url: string
  requestedUrl: string
  host: string
  analyzedAt: string
  durationMs: number
  methodology: Methodology
  pagesDiscovered: number
  pagesAnalyzed: number
  pagesExcludedByRobots: number
  pagesFailed: number
  pagesIncomplete: number
  pages: PageResult[]
  indicators: {
    /** g CO₂e per view, average over fully measured pages (green hosting aware). */
    co2PerView: number | null
    /** Estimate for the average page (rating, energy, grid/renewable values). */
    estimate: CarbonEstimate | null
    /** Average transferred bytes per fully measured page. */
    avgPageBytes: number | null
    /** Share of CO₂e per view (0–1) removed by the quantified recommendations. */
    potentialReduction: number | null
    /** g CO₂e per view after the quantified recommendations. */
    targetCo2PerView: number | null
  }
  /** Average bytes per fully measured page, by type. null when no page was fully measured. */
  breakdown: Breakdown | null
  recommendations: Recommendation[]
  limitations: string[]
}

export type AnalysisStage = 'robots' | 'discover' | 'pages' | 'compute'

export interface AnalysisProgress {
  stage: AnalysisStage
  discovered: number
  toAnalyze: number
  analyzed: number
  current: string | null
  excluded: number
  failed: number
}

export type AnalysisStreamEvent =
  | { type: 'progress'; progress: AnalysisProgress }
  | { type: 'result'; analysis: Analysis }
  | { type: 'error'; message: string }
