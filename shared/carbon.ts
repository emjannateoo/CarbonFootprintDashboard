/**
 * Carbon calculation based on the Sustainable Web Design model v4
 * (sustainablewebdesign.org):
 *
 *   CO₂e per view (g) = bytes ÷ 1 073 741 824 × 0.30 kWh/GB × 494 g CO₂e/kWh
 *
 * - 0.30 kWh/GB = data centres 0.067 + networks 0.072 + user devices 0.161
 *   (operational + embodied energy; the operational data-centre share is 0.055).
 * - 494 g CO₂e/kWh: global average carbon intensity of electricity (Ember).
 * - Green host (Green Web Foundation directory): the operational data-centre energy
 *   counts at 33.4 g CO₂e/kWh instead of 494.
 * - Every view is a full first load (no cache).
 *
 * Pure functions, no dependency: used by the server and by the dashboard.
 */

export const BYTES_PER_GB = 1024 ** 3
export const KWH_PER_GB = 0.3
const OPERATIONAL_DATA_CENTRE_KWH_PER_GB = 0.055
export const GRID_INTENSITY = 494
export const RENEWABLE_INTENSITY = 33.4

/** US EPA: one urban tree seedling planted and grown for 10 years absorbs 0.060 t CO₂. */
export const KG_CO2_PER_TREE = 60

/** SWD v4 rating scale: upper bound in g CO₂e per view. */
const RATINGS: [string, number][] = [['A+', 0.04], ['A', 0.079], ['B', 0.145], ['C', 0.209], ['D', 0.278], ['E', 0.359]]

/** Share of web pages at or below each rating bound (Digital Carbon Ratings, HTTP Archive). */
const PERCENTILES: [number, number][] = [[0, 0], [0.04, 0.05], [0.079, 0.1], [0.145, 0.2], [0.209, 0.3], [0.278, 0.4], [0.359, 0.5]]

export interface CarbonEstimate {
  /** g CO₂e per view, with the hosting status of the site. */
  grams: number
  /** g CO₂e per view with a standard host. */
  standardGrams: number
  /** g CO₂e per view with a green host. */
  greenGrams: number
  /** kWh per view. */
  energyKWh: number
  rating: string
  /** Share (0–1) of web pages this one is cleaner than. For F, only an upper bound (0.5) is known. */
  cleanerThan: number
  cleanerThanIsUpperBound: boolean
}

/** g CO₂e for one view transferring `bytes`. */
export function gramsPerView(bytes: number, greenHost: boolean): number {
  const gb = bytes / BYTES_PER_GB
  const dataCentreIntensity = greenHost ? RENEWABLE_INTENSITY : GRID_INTENSITY
  return gb * ((KWH_PER_GB - OPERATIONAL_DATA_CENTRE_KWH_PER_GB) * GRID_INTENSITY + OPERATIONAL_DATA_CENTRE_KWH_PER_GB * dataCentreIntensity)
}

export function rating(grams: number): string {
  return RATINGS.find(([, max]) => grams <= max)?.[0] ?? 'F'
}

function cleanerThan(grams: number): { value: number; upperBound: boolean } {
  for (let i = 1; i < PERCENTILES.length; i++) {
    const [g1, p1] = PERCENTILES[i]
    if (grams <= g1) {
      const [g0, p0] = PERCENTILES[i - 1]
      return { value: 1 - (p0 + ((grams - g0) / (g1 - g0)) * (p1 - p0)), upperBound: false }
    }
  }
  return { value: 0.5, upperBound: true }
}

/** Full estimate for one view. `greenHost` null (check failed) counts as a standard host. */
export function estimate(bytes: number, greenHost: boolean | null): CarbonEstimate {
  const standardGrams = gramsPerView(bytes, false)
  const greenGrams = gramsPerView(bytes, true)
  const grams = greenHost ? greenGrams : standardGrams
  const cleaner = cleanerThan(grams)
  return {
    grams, standardGrams, greenGrams,
    energyKWh: (bytes / BYTES_PER_GB) * KWH_PER_GB,
    rating: rating(grams),
    cleanerThan: cleaner.value,
    cleanerThanIsUpperBound: cleaner.upperBound,
  }
}

/** kg CO₂e per year for `monthlyViews` views of `gramsPerView` each. */
export function annualKg(gramsPerViewValue: number, monthlyViews: number): number {
  return (gramsPerViewValue * monthlyViews * 12) / 1000
}

/** Trees to plant (EPA seedlings grown 10 years) to absorb `kg` of CO₂. */
export function treesFor(kg: number): number {
  return kg / KG_CO2_PER_TREE
}
