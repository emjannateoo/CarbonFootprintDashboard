import { randomUUID } from 'node:crypto'
import tls from 'node:tls'
import { estimate, gramsPerView } from '../shared/carbon'
import { METHOD_VERSION, type Analysis, type AnalysisStage, type Breakdown, type BreakdownKey } from '../shared/types'
import { measurePage, SCENARIO_TEXT, type ResourceKind } from './measure'
import { recommend } from './recommendations'

/**
 * Analysis of one page, in three steps:
 *  1. measure it in Chromium (server/measure.ts) while checking green hosting;
 *  2. compute CO₂e per view with the Sustainable Web Design formula (shared/carbon.ts);
 *  3. build the recommendations and the "after optimisation" target.
 */

export class AnalysisError extends Error {}

export interface AnalyzeOptions {
  allowPrivate: boolean
  signal?: AbortSignal
  onStage?: (stage: AnalysisStage) => void
}

const BREAKDOWN_OF: Record<ResourceKind, BreakdownKey> = { image: 'images', script: 'javascript', css: 'css', font: 'fonts', html: 'html', media: 'media', other: 'other' }
const GREEN_CHECK_URL = 'https://api.thegreenwebfoundation.org/api/v3/greencheck/'

// Trust the operating system's certificates too (antivirus HTTPS scanning, company proxies),
// so the Green Web Foundation check works wherever a browser on the same machine would.
try {
  const t = tls as unknown as { getCACertificates?: (type: string) => string[]; setDefaultCACertificates?: (certs: string[]) => void }
  if (t.getCACertificates && t.setDefaultCACertificates) t.setDefaultCACertificates([...new Set([...t.getCACertificates('default'), ...t.getCACertificates('system')])])
} catch { /* older Node: bundled certificates only */ }

/** Adds https:// when missing and rejects anything that is not a web address. */
export function normaliseUrl(input: string): URL {
  const trimmed = input.trim()
  if (!trimmed) throw new AnalysisError('Saisissez l’adresse de la page à analyser.')
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
  } catch {
    throw new AnalysisError('Adresse invalide. Exemple : https://votre-site.fr')
  }
  if (!/^https?:$/.test(url.protocol)) throw new AnalysisError('Seules les adresses http et https sont prises en charge.')
  if (!url.hostname.includes('.') && url.hostname !== 'localhost' && !url.hostname.startsWith('[')) throw new AnalysisError('Adresse invalide. Exemple : https://votre-site.fr')
  url.hash = ''
  return url
}

/** Green Web Foundation directory. null when the check could not be completed. */
export async function checkGreenHosting(host: string): Promise<boolean | null> {
  if (process.env.CARBONSCOPE_GREEN_CHECK === '0') return null
  try {
    const response = await fetch(GREEN_CHECK_URL + encodeURIComponent(host), { signal: AbortSignal.timeout(8000) })
    const body = await response.json() as { green?: unknown }
    return typeof body.green === 'boolean' ? body.green : null
  } catch {
    return null
  }
}

function explain(error: Error): string {
  const message = error.message
  if (/ERR_NAME_NOT_RESOLVED/.test(message)) return 'Nom de domaine introuvable.'
  if (/ERR_TUNNEL|ERR_PROXY|ERR_ACCESS_DENIED/.test(message)) return 'Cette adresse pointe vers un réseau privé ou n’est pas joignable.'
  if (/Timeout/i.test(message)) return 'La page n’a pas répondu à temps.'
  if (/Chromium/.test(message)) return message
  return `Impossible d’analyser la page : ${message.split('\n')[0]}`
}

export async function analyzePage(input: string, options: AnalyzeOptions): Promise<Analysis> {
  const started = Date.now()
  const requested = normaliseUrl(input)
  options.onStage?.('browser')

  const green = checkGreenHosting(requested.hostname)
  let page
  try {
    setTimeout(() => options.onStage?.('visit'), 1500)
    page = await measurePage(requested.href, options.allowPrivate, options.signal)
  } catch (err) {
    if (options.signal?.aborted) throw new AnalysisError('Analyse annulée.')
    throw new AnalysisError(explain(err as Error))
  }
  options.onStage?.('compute')

  const host = new URL(page.finalUrl).hostname
  const greenHost = host === requested.hostname ? await green : await checkGreenHosting(host)
  const breakdown: Breakdown = { images: 0, javascript: 0, css: 0, fonts: 0, html: 0, media: 0, other: 0 }
  let bytes = 0
  let thirdPartyBytes = 0
  for (const r of page.resources) {
    if (r.bytes === null) continue
    bytes += r.bytes
    breakdown[BREAKDOWN_OF[r.kind]] += r.bytes
    if (r.thirdParty) thirdPartyBytes += r.bytes
  }
  const unmeasured = page.resources.filter(r => r.bytes === null).length
  const warnings = [...page.warnings]
  if (unmeasured) warnings.push(`${unmeasured} requête${unmeasured > 1 ? 's' : ''} encore en cours ou en échec à la fin de la visite (flux continus, erreurs) : non comptée${unmeasured > 1 ? 's' : ''}.`)
  if (greenHost === null) warnings.push('La vérification d’hébergement vert (Green Web Foundation) n’a pas abouti : hébergement compté comme standard.')

  const { recommendations, savingsByUrl } = recommend(page.resources, bytes, greenHost, host)
  const saved = page.resources.reduce((t, r) => t + (savingsByUrl.get(r.url) ?? 0), 0)
  const targetBytes = Math.max(bytes - saved, 0)
  const now = estimate(bytes, greenHost)
  const targetGrams = gramsPerView(targetBytes, greenHost || recommendations.some(r => r.kind === 'hosting'))

  return {
    id: randomUUID(),
    url: page.finalUrl,
    requestedUrl: requested.href,
    host,
    title: page.title.trim() || host,
    analyzedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    methodVersion: METHOD_VERSION,
    engine: page.engine,
    greenHosting: greenHost,
    bytes,
    requests: page.resources.length,
    unmeasuredRequests: unmeasured,
    thirdPartyBytes,
    breakdown,
    estimate: now,
    target: { bytes: targetBytes, grams: targetGrams, reduction: now.grams > 0 ? Math.min(Math.max(1 - targetGrams / now.grams, 0), 1) : 0 },
    recommendations,
    warnings: [`Scénario de mesure : ${SCENARIO_TEXT}.`, ...warnings],
  }
}
