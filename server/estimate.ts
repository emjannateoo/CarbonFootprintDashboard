import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { co2, hosting } from '@tgwf/co2'
import { METHOD_VERSION } from '../src/types/analysis'
import type { CarbonEstimate, Methodology } from '../src/types/analysis'

/**
 * Calculation method of 1ClickImpact's Website Carbon Calculator
 * (https://1clickimpact.com/website-carbon/how-it-works), computed with co2.js.
 *
 *   CO₂ per view = transferSize / 1 073 741 824 × 0.30 kWh/GB × 494 g CO₂e/kWh
 *
 * - Model: Sustainable Web Design v4 (co2.js `swd` v4): 0.30 kWh/GB split into data centres
 *   (0.067), networks (0.072) and user devices (0.161), operational + embodied.
 * - Grid: global average 494 g CO₂e/kWh (Ember), co2.js's SWD v4 default.
 * - Green hosting: checked with co2.js against the Green Web Foundation directory. When verified,
 *   the operational data-centre energy uses 33.4 g CO₂e/kWh instead of 494.
 * - Every view is a full page load (no cache reuse).
 * - Rating A+…F: co2.js SWD v4 rating scale (Digital Carbon Ratings, HTTP Archive June 2023).
 *
 * 1ClickImpact converts bytes with 1 GB = 1024³ bytes, co2.js with 1 GB = 10⁹ bytes: the byte
 * count is rescaled before calling co2.js so the results match 1ClickImpact's formula exactly.
 */
const BYTES_PER_GB = 1024 ** 3
const CO2JS_BYTES_PER_GB = 1e9
const KWH_PER_GB = 0.3
const GRID_INTENSITY = 494
const RENEWABLE_INTENSITY = 33.4

const swd = new co2({ model: 'swd', version: 4, rating: true })
const visit = { firstVisitPercentage: 1, returnVisitPercentage: 0, dataReloadRatio: 0 }

function swdPerView(bytes: number, renewableDataCentre: boolean) {
  const options = renewableDataCentre ? { ...visit, gridIntensity: { dataCenter: RENEWABLE_INTENSITY } } : visit
  const result = swd.perVisitTrace(bytes * (CO2JS_BYTES_PER_GB / BYTES_PER_GB), false, options).co2 as { total: number; rating: string }
  return result
}

/** Rating thresholds of co2.js SWD v4 (g CO₂e per view) and the share of pages at or below them. */
const PERCENTILES: [number, number][] = [[0, 0], [0.04, 0.05], [0.079, 0.1], [0.145, 0.2], [0.209, 0.3], [0.278, 0.4], [0.359, 0.5]]

/** Share of tested pages this page is cleaner than, interpolated within the rating bands. */
function cleanerThan(grams: number): { value: number; upperBound: boolean } {
  for (let i = 1; i < PERCENTILES.length; i++) {
    const [g1, p1] = PERCENTILES[i]
    if (grams <= g1) {
      const [g0, p0] = PERCENTILES[i - 1]
      return { value: 1 - (p0 + ((grams - g0) / (g1 - g0)) * (p1 - p0)), upperBound: false }
    }
  }
  // Rating F: the published scale stops at the median, so only an upper bound is known.
  return { value: 0.5, upperBound: true }
}

/** Estimate for one page view of `bytes` transferred bytes. `green` null = hosting status unknown (grid value used). */
export function estimate(bytes: number, green: boolean | null): CarbonEstimate {
  const grid = swdPerView(bytes, false)
  const renewable = swdPerView(bytes, true)
  const value = green ? renewable : grid
  return {
    grams: value.total,
    gridGrams: grid.total,
    renewableGrams: renewable.total,
    energyKWh: (bytes / BYTES_PER_GB) * KWH_PER_GB,
    rating: value.rating,
    cleanerThan: cleanerThan(value.total),
  }
}

/** g CO₂e per view, green-hosting aware. */
export function co2PerView(bytes: number, green: boolean | null): number {
  return estimate(bytes, green).grams
}

/** Green Web Foundation check through co2.js. null when the check could not be completed. */
export async function checkGreenHosting(host: string): Promise<boolean | null> {
  if (process.env.CARBONSCOPE_GREEN_CHECK === '0') return null
  try {
    const result = await Promise.race([
      (hosting as unknown as (domain: string, agent: string) => Promise<boolean>)(host, 'CarbonScope'),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000)),
    ])
    return typeof result === 'boolean' ? result : null
  } catch {
    return null
  }
}

const require = createRequire(import.meta.url)
function co2jsVersion(): string {
  try {
    // package.json is not in the package's export map: walk up from the resolved entry point.
    let dir = path.dirname(require.resolve('@tgwf/co2'))
    for (let i = 0; i < 5; i++, dir = path.dirname(dir)) {
      try {
        const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { name?: string; version?: string }
        if (pkg.name === '@tgwf/co2' && pkg.version) return pkg.version
      } catch { /* keep walking */ }
    }
  } catch { /* fall through */ }
  return 'inconnue'
}

export function methodology(maxPages: number, greenHosting: boolean | null): Methodology {
  return {
    methodVersion: METHOD_VERSION,
    method: '1ClickImpact Website Carbon (SWD v4)',
    co2jsVersion: co2jsVersion(),
    model: 'Sustainable Web Design v4',
    kWhPerGB: KWH_PER_GB,
    bytesPerGB: BYTES_PER_GB,
    gridIntensity: GRID_INTENSITY,
    renewableIntensity: RENEWABLE_INTENSITY,
    greenHosting,
    maxPages,
  }
}
