import type { Analysis } from '../types/analysis'
import { bytesToMo, formatNumber } from './format'

/**
 * Single source of truth for every indicator shown in the results view, the history and the PDF:
 * its inputs, calculation, unit and display precision. History comparisons and the PDF use the
 * same precision as the screen.
 *
 * Calculation method: 1ClickImpact Website Carbon (Sustainable Web Design v4), computed with co2.js.
 */
export type IndicatorKey =
  | 'co2PerView' | 'energyPerView' | 'annualEmissions' | 'pagesAnalyzed' | 'avgPageWeight'
  | 'potentialReduction' | 'targetCo2PerView' | 'annualSaving' | 'actions'

export interface IndicatorDef {
  key: IndicatorKey
  label: string
  /** Full unit (history, PDF). */
  unit: string
  decimals: number
  nature: 'Estimé' | 'Mesuré'
  inputs: string
  calculation: string
  /** Compared between analyses. Traffic-based values are not: they change with the traffic typed in. */
  tracked: boolean
  /** Value in the display unit, or null when a required input is missing. */
  value: (analysis: Analysis, monthlyViews: number | null) => number | null
}

const greenRule = 'si l’hébergement est vérifié vert (Green Web Foundation), l’énergie opérationnelle du centre de données est comptée à 33,4 g CO₂e/kWh'

export const INDICATORS: IndicatorDef[] = [
  {
    key: 'co2PerView', label: 'CO₂e par vue', unit: 'g CO₂e', decimals: 3, nature: 'Estimé', tracked: true,
    inputs: 'Poids moyen transféré des pages entièrement mesurées ; statut d’hébergement vert.',
    calculation: `Méthode 1ClickImpact via co2.js (Sustainable Web Design v4) : octets ÷ 1 073 741 824 × 0,30 kWh/Go × 494 g CO₂e/kWh ; ${greenRule}.`,
    value: a => a.indicators.co2PerView,
  },
  {
    key: 'energyPerView', label: 'Énergie par vue', unit: 'Wh', decimals: 2, nature: 'Estimé', tracked: true,
    inputs: 'Poids moyen transféré des pages entièrement mesurées.',
    calculation: 'Octets ÷ 1 073 741 824 × 0,30 kWh/Go (centres de données, réseaux, appareils, fabrication comprise) × 1 000.',
    value: a => a.indicators.estimate === null ? null : a.indicators.estimate.energyKWh * 1000,
  },
  {
    key: 'annualEmissions', label: 'Émissions annuelles', unit: 'kg CO₂e', decimals: 1, nature: 'Estimé', tracked: false,
    inputs: 'CO₂e par vue et nombre de vues mensuelles saisi.',
    calculation: 'CO₂e par vue × vues par mois × 12 ÷ 1 000.',
    value: (a, views) => a.indicators.co2PerView === null || views === null ? null : (a.indicators.co2PerView * views * 12) / 1000,
  },
  {
    key: 'pagesAnalyzed', label: 'Pages analysées', unit: 'pages', decimals: 0, nature: 'Mesuré', tracked: true,
    inputs: 'Page saisie, liens internes de cette page et sitemap.xml, filtrés par robots.txt.',
    calculation: 'Nombre de pages HTML téléchargées avec succès, dans la limite de pages par analyse.',
    value: a => a.pagesAnalyzed,
  },
  {
    key: 'avgPageWeight', label: 'Poids moyen', unit: 'Mo', decimals: 2, nature: 'Mesuré', tracked: true,
    inputs: 'Octets transférés au chargement : page HTML, CSS, JavaScript, images (hors loading="lazy"), polices, vidéos en lecture automatique, ressources tierces.',
    calculation: 'Moyenne des pages entièrement mesurées ÷ 1 048 576.',
    value: a => a.indicators.avgPageBytes === null ? null : bytesToMo(a.indicators.avgPageBytes),
  },
  {
    key: 'potentialReduction', label: 'Réduction potentielle', unit: '%', decimals: 0, nature: 'Estimé', tracked: true,
    inputs: 'Économies chiffrées des recommandations (hypothèses publiées par 1ClickImpact) et passage à un hébergeur vert si recommandé.',
    calculation: '(1 − objectif CO₂e par vue ÷ CO₂e par vue) × 100.',
    value: a => a.indicators.potentialReduction === null ? null : a.indicators.potentialReduction * 100,
  },
  {
    key: 'targetCo2PerView', label: 'Objectif CO₂e par vue', unit: 'g CO₂e', decimals: 3, nature: 'Estimé', tracked: true,
    inputs: 'Poids moyen, octets économisés par les recommandations, hébergement vert.',
    calculation: 'Même calcul que le CO₂e par vue, appliqué au poids moyen après optimisation.',
    value: a => a.indicators.targetCo2PerView,
  },
  {
    key: 'annualSaving', label: 'Gain annuel estimé', unit: 'kg CO₂e', decimals: 1, nature: 'Estimé', tracked: false,
    inputs: 'CO₂e par vue, objectif et vues mensuelles saisies.',
    calculation: '(CO₂e par vue − objectif) × vues par mois × 12 ÷ 1 000.',
    value: (a, views) => a.indicators.co2PerView === null || a.indicators.targetCo2PerView === null || views === null
      ? null : ((a.indicators.co2PerView - a.indicators.targetCo2PerView) * views * 12) / 1000,
  },
  {
    key: 'actions', label: 'Actions identifiées', unit: 'actions', decimals: 0, nature: 'Mesuré', tracked: true,
    inputs: 'Ressources mesurées sur les pages analysées et statut d’hébergement.',
    calculation: 'Nombre de recommandations générées.',
    value: a => a.recommendations.length,
  },
]

export const INDICATOR = Object.fromEntries(INDICATORS.map(i => [i.key, i])) as Record<IndicatorKey, IndicatorDef>

export function indicatorValue(key: IndicatorKey, analysis: Analysis, monthlyViews: number | null) {
  return INDICATOR[key].value(analysis, monthlyViews)
}

/** Formatted number at the indicator's display precision, or "Indisponible". */
export function indicatorText(key: IndicatorKey, analysis: Analysis, monthlyViews: number | null) {
  return formatNumber(indicatorValue(key, analysis, monthlyViews), INDICATOR[key].decimals)
}
