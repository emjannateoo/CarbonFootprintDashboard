import type { Analysis, Breakdown, BreakdownKey, CarbonEstimate, Recommendation, RecommendationTone } from '../types/analysis'
import { formatBytes, formatNumber, formatPercent, UNAVAILABLE } from './format'

// Display helpers shared by the results view and the PDF report, so both show the same strings.

export const NOT_QUANTIFIED = 'À évaluer'

export const BREAKDOWN_META: { key: BreakdownKey; name: string; color: string }[] = [
  { key: 'images', name: 'Images', color: '#315f49' },
  { key: 'javascript', name: 'JavaScript', color: '#76a886' },
  { key: 'fonts', name: 'Polices', color: '#b6d2bc' },
  { key: 'css', name: 'CSS', color: '#d5a85c' },
  { key: 'other', name: 'Autres', color: '#dfe7df' },
]

export interface BreakdownRow { key: BreakdownKey; name: string; color: string; bytes: number; share: number; size: string; percent: string }

export function breakdownRows(breakdown: Breakdown | null): BreakdownRow[] | null {
  if (!breakdown) return null
  const total = Object.values(breakdown).reduce((a, b) => a + b, 0)
  return BREAKDOWN_META.map(meta => {
    const bytes = breakdown[meta.key]
    const share = total > 0 ? bytes / total : 0
    return { ...meta, bytes, share, size: formatBytes(bytes), percent: formatPercent(share) }
  })
}

export const TONE_LABEL: Record<RecommendationTone, string> = {
  high: 'Priorité élevée',
  medium: 'Priorité moyenne',
  review: 'À vérifier',
}

export function recommendationFigures(rec: Recommendation) {
  const carbon = rec.co2SavingPerView === null ? NOT_QUANTIFIED : `− ${formatNumber(rec.co2SavingPerView, 3)} g CO₂e / vue`
  if (rec.kind === 'hosting') {
    // Green hosting changes the CO₂e per view, not the bytes: show grams before / after.
    const g = (v: number | null | undefined) => v === null || v === undefined ? UNAVAILABLE : `${formatNumber(v, 3)} g`
    return { before: g(rec.co2Before), after: `~ ${g(rec.co2After)}`, saving: carbon, carbon: 'même poids de page' }
  }
  return {
    before: formatBytes(rec.beforeBytes),
    after: rec.afterBytes === null ? NOT_QUANTIFIED : `~ ${formatBytes(rec.afterBytes)}`,
    saving: rec.savingBytes === null ? NOT_QUANTIFIED : `− ${formatBytes(rec.savingBytes)}`,
    carbon,
  }
}

/** "Plus propre que 76 % des pages testées" (1ClickImpact's "cleaner than"). */
export function cleanerThanText(estimate: CarbonEstimate | null) {
  if (!estimate) return UNAVAILABLE
  const { value, upperBound } = estimate.cleanerThan
  return upperBound
    ? 'plus propre que moins de 50 % des pages testées'
    : `plus propre que ${formatNumber(value * 100, 0)} % des pages testées`
}

export function ratingText(estimate: CarbonEstimate | null) {
  return estimate ? `Note ${estimate.rating} · ${cleanerThanText(estimate)}` : UNAVAILABLE
}

export function greenHostingText(green: boolean | null) {
  return green === true ? 'hébergement vert vérifié' : green === false ? 'hébergement non vert' : 'hébergement vert : vérification indisponible'
}

export function pageSummary(analysis: Analysis) {
  const parts = [`${analysis.pagesAnalyzed} page${analysis.pagesAnalyzed > 1 ? 's' : ''} analysée${analysis.pagesAnalyzed > 1 ? 's' : ''} sur ${analysis.host}`, greenHostingText(analysis.methodology.greenHosting)]
  if (analysis.pagesExcludedByRobots) parts.push(`${analysis.pagesExcludedByRobots} exclue${analysis.pagesExcludedByRobots > 1 ? 's' : ''} par robots.txt`)
  if (analysis.pagesFailed) parts.push(`${analysis.pagesFailed} inaccessible${analysis.pagesFailed > 1 ? 's' : ''}`)
  if (analysis.pagesIncomplete) parts.push(`${analysis.pagesIncomplete} mesurée${analysis.pagesIncomplete > 1 ? 's' : ''} partiellement`)
  return parts.join(' · ')
}
