import { randomUUID } from 'node:crypto'
import type { Analysis, AnalysisProgress, Breakdown, BreakdownKey, PagePriority, PageResult } from '../src/types/analysis'
import { checkGreenHosting, estimate, methodology } from './estimate'
import { dedupe, isSameSite, parseCss, parsePage, parseSitemap, type ResourceKind, type ResourceRef } from './extract'
import { createLimiter, fetchResource, fetchWithRetry, ROBOTS_TOKEN, type FetchOptions } from './fetcher'
import { inspectImage } from './image'
import { generateRecommendations } from './recommendations'
import { allowAll, parseRobots, type Robots } from './robots'
import type { FontFormat, MeasuredPage, MeasuredResource } from './types'

export class AnalysisError extends Error {}

export interface AnalyzeOptions {
  maxPages: number
  allowPrivate: boolean
  signal?: AbortSignal
  onProgress?: (progress: AnalysisProgress) => void
}

const RESOURCE_CONCURRENCY = 8
const PAGE_CONCURRENCY = 3
const MAX_DISCOVERED = 1000
const MAX_CSS_DEPTH = 3

const BREAKDOWN_OF: Record<ResourceKind, BreakdownKey> = {
  image: 'images', script: 'javascript', font: 'fonts', css: 'css', html: 'other', media: 'other', other: 'other',
}
const KIND_LABEL: Record<ResourceKind, string> = {
  image: 'Images', script: 'JavaScript', font: 'Polices', css: 'CSS', html: 'HTML', media: 'Vidéo', other: 'Autres',
}

export function normaliseInputUrl(input: string): URL {
  const trimmed = input.trim()
  if (!trimmed) throw new AnalysisError('Saisissez l’adresse du site à analyser.')
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
  } catch {
    throw new AnalysisError('Adresse invalide. Exemple : https://votre-site.fr')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new AnalysisError('Seules les adresses http et https sont prises en charge.')
  if (!url.hostname.includes('.') && !url.hostname.includes(':')) throw new AnalysisError('Adresse invalide. Exemple : https://votre-site.fr')
  url.hash = ''
  return url
}

/** Key used to deduplicate pages: no hash, no trailing slash (except the root). */
function pageKey(url: string) {
  const u = new URL(url)
  u.hash = ''
  if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '')
  return u.href
}

function shortTitle(title: string, path: string) {
  const first = title.split(/\s+[|–—-]\s+|\s+·\s+/).map(s => s.trim()).find(Boolean)
  const label = first || title.trim()
  if (!label) return path
  return label.length > 48 ? `${label.slice(0, 47)}…` : label
}

function kindFromContentType(declared: ResourceKind, contentType: string): ResourceKind {
  const ct = contentType.split(';')[0].trim()
  if (!ct) return declared
  if (ct.startsWith('image/')) return 'image'
  if (ct.startsWith('font/') || /font|woff|opentype|truetype|fontobject/.test(ct)) return 'font'
  if (ct === 'text/css') return 'css'
  if (/javascript|ecmascript/.test(ct)) return 'script'
  if (ct.startsWith('video/') || ct.startsWith('audio/')) return 'media'
  // An image or script URL answering with an HTML error page.
  if (ct === 'text/html' && declared !== 'html') return 'other'
  return declared
}

function fontFormat(head: Buffer | null, contentType: string, url: string): FontFormat {
  if (head && head.length >= 4) {
    const sig = head.toString('latin1', 0, 4)
    if (sig === 'wOF2') return 'woff2'
    if (sig === 'wOFF') return 'woff'
    if (sig === 'OTTO') return 'otf'
    if (head.readUInt32BE(0) === 0x00010000 || sig === 'true') return 'ttf'
  }
  const hint = `${contentType} ${new URL(url).pathname.toLowerCase()}`
  if (/woff2/.test(hint)) return 'woff2'
  if (/woff/.test(hint)) return 'woff'
  if (/\.ttf|truetype|x-font-ttf|font\/ttf/.test(hint)) return 'ttf'
  if (/\.otf|opentype|font\/otf/.test(hint)) return 'otf'
  if (/\.eot|fontobject/.test(hint)) return 'eot'
  return 'other'
}

function emptyBreakdown(): Breakdown {
  return { images: 0, javascript: 0, fonts: 0, css: 0, other: 0 }
}

export async function analyzeSite(input: string, options: AnalyzeOptions): Promise<Analysis> {
  const started = Date.now()
  const requested = normaliseInputUrl(input)
  const fetchOpts: Omit<FetchOptions, 'method'> = { allowPrivate: options.allowPrivate, signal: options.signal }
  const limit = createLimiter(RESOURCE_CONCURRENCY)
  const progress: AnalysisProgress = { stage: 'robots', discovered: 0, toAnalyze: 0, analyzed: 0, current: null, excluded: 0, failed: 0 }
  const emit = () => options.onProgress?.({ ...progress })
  const checkAborted = () => { if (options.signal?.aborted) throw new AnalysisError('Analyse annulée.') }
  emit()

  const loadRobots = async (origin: string): Promise<Robots> => {
    const res = await fetchResource(`${origin}/robots.txt`, { ...fetchOpts, keepBody: true, timeoutMs: 8000 })
    // Missing or unreadable robots.txt means no restriction.
    if (res.outcome === 'ok' && res.status === 200 && res.body && !res.contentType.includes('html')) {
      return parseRobots(res.body.toString('utf8'), ROBOTS_TOKEN)
    }
    return allowAll
  }
  // 1. robots.txt is read before any page is requested. It governs the automatic discovery of
  // other pages; the page the user typed is a user-triggered fetch (like PageSpeed Insights or
  // 1ClickImpact) and is analyzed even when robots.txt disallows it, with a note in the results.
  let robots = await loadRobots(requested.origin)
  checkAborted()

  // 2. Start page (follows redirects so we analyze the canonical host).
  const start = await fetchWithRetry(requested.href, { ...fetchOpts, keepBody: true })
  checkAborted()
  if (start.outcome !== 'ok') {
    throw new AnalysisError(start.error?.includes('privée')
      ? 'Cette adresse pointe vers un réseau privé et ne peut pas être analysée.'
      : `Impossible d’accéder au site : ${start.error ?? 'erreur réseau'}.`)
  }
  if ((start.status ?? 0) >= 400) throw new AnalysisError(`La page a répondu avec une erreur HTTP ${start.status}.`)
  if (!start.contentType.includes('html')) throw new AnalysisError('L’adresse ne renvoie pas une page HTML.')
  const startUrl = start.finalUrl
  const origin = new URL(startUrl).origin
  const host = new URL(startUrl).hostname
  if (origin !== requested.origin) robots = await loadRobots(origin)
  const startDisallowed = !robots.isAllowed(startUrl)
  const startKey = pageKey(startUrl)
  // Green hosting (co2.js → Green Web Foundation), checked while pages are measured.
  const greenHostingCheck = checkGreenHosting(host)

  // 3. Discovery: links on the start page, then the sitemap.
  progress.stage = 'discover'
  emit()
  const startHtml = start.body!.toString('utf8')
  const startParsed = parsePage(startHtml, startUrl)
  const discovered = new Map<string, string>()
  const addPage = (url: string) => {
    if (discovered.size >= MAX_DISCOVERED) return
    try {
      if (!isSameSite(url, host)) return
      const key = pageKey(url)
      if (!discovered.has(key)) discovered.set(key, url)
    } catch { /* ignore malformed */ }
  }
  addPage(startUrl)
  startParsed.links.forEach(addPage)

  const sitemapUrls = robots.sitemaps.length ? robots.sitemaps.slice(0, 3) : [`${origin}/sitemap.xml`]
  for (let i = 0; i < sitemapUrls.length && i < 6 && discovered.size < MAX_DISCOVERED; i++) {
    checkAborted()
    const res = await fetchResource(sitemapUrls[i], { ...fetchOpts, keepBody: true, timeoutMs: 8000 })
    if (res.outcome !== 'ok' || res.status !== 200 || !res.body) continue
    const parsed = parseSitemap(res.body.toString('utf8'))
    parsed.pages.forEach(addPage)
    for (const child of parsed.sitemaps.slice(0, 3)) if (!sitemapUrls.includes(child)) sitemapUrls.push(child)
  }

  const all = [...discovered.values()]
  // The typed page is always kept (user request); other pages must be allowed by robots.txt.
  const allowed = all.filter(u => pageKey(u) === startKey || robots.isAllowed(u))
  progress.discovered = all.length
  progress.excluded = all.length - allowed.length
  // Start page first, then pages linked from it (navigation), then sitemap entries.
  const toAnalyze = allowed.slice(0, options.maxPages)
  progress.toAnalyze = toAnalyze.length
  progress.stage = 'pages'
  emit()

  // 4. Measure resources (shared cache across pages, like a crawler, but each page counts its full first-visit weight).
  const cache = new Map<string, Promise<MeasuredResource>>()
  const measure = (ref: ResourceRef): Promise<MeasuredResource> => {
    const existing = cache.get(ref.url)
    if (existing) return existing
    const task = limit(async (): Promise<MeasuredResource> => {
      const wantsBody = ref.kind === 'css'
      const res = await fetchWithRetry(ref.url, {
        ...fetchOpts, method: ref.sizeWith, keepBody: wantsBody,
        keepHeadBytes: ref.kind === 'image' ? 512 * 1024 : ref.kind === 'font' ? 16 : undefined,
      })
      const kind = kindFromContentType(ref.kind, res.contentType)
      const thirdParty = !isSameSite(res.finalUrl, host)
      const measured: MeasuredResource = {
        url: ref.url, kind, outcome: res.outcome, status: res.status, contentType: res.contentType,
        contentEncoding: res.contentEncoding, thirdParty, poster: ref.poster,
        // A failed request transfers (almost) nothing for any visitor: a measured zero, not a missing value.
        bytes: res.outcome === 'ok' ? res.transferBytes : res.outcome === 'failed' ? 0 : null,
      }
      if (kind === 'image' && res.outcome === 'ok') measured.image = inspectImage(res.head, res.contentType, res.finalUrl)
      if (kind === 'font' && res.outcome === 'ok') measured.fontFormat = fontFormat(res.head, res.contentType, res.finalUrl)
      if (kind === 'css' && res.outcome === 'ok' && (res.status ?? 0) < 400 && res.body) measured.cssText = res.body.toString('utf8')
      return measured
    })
    cache.set(ref.url, task)
    return task
  }

  const analyzePage = async (url: string): Promise<MeasuredPage | null> => {
    checkAborted()
    const isStart = url === startUrl
    const doc = isStart ? start : await fetchWithRetry(url, { ...fetchOpts, keepBody: true })
    if (doc.outcome !== 'ok' || (doc.status ?? 0) >= 400 || !doc.contentType.includes('html') || !doc.body) return null
    // Redirected to another site: not part of this site's pages.
    if (!isSameSite(doc.finalUrl, host)) return null
    const html = isStart ? startHtml : doc.body.toString('utf8')
    const parsed = isStart ? startParsed : parsePage(html, doc.finalUrl)

    const htmlResource: MeasuredResource = {
      url: doc.finalUrl, kind: 'html', bytes: doc.transferBytes, outcome: 'ok', status: doc.status,
      contentType: doc.contentType, contentEncoding: doc.contentEncoding, thirdParty: false,
    }

    const refs = dedupe([...parsed.resources, ...parsed.inlineCss.flatMap(css => parseCss(css, doc.finalUrl))])
    const seen = new Set(refs.map(r => r.url))
    const measured: MeasuredResource[] = []
    let frontier = refs
    for (let depth = 0; frontier.length && depth <= MAX_CSS_DEPTH; depth++) {
      const results = await Promise.all(frontier.map(measure))
      measured.push(...results)
      const next: ResourceRef[] = []
      for (const r of results) {
        if (!r.cssText) continue
        for (const child of parseCss(r.cssText, r.url)) if (!seen.has(child.url)) { seen.add(child.url); next.push(child) }
      }
      frontier = next
    }

    const resources = [htmlResource, ...measured]
    const breakdown = emptyBreakdown()
    const byKind = new Map<ResourceKind, number>()
    let measuredBytes = 0
    for (const r of resources) {
      if (r.bytes === null) continue
      measuredBytes += r.bytes
      breakdown[BREAKDOWN_OF[r.kind]] += r.bytes
      byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + r.bytes)
    }
    const unmeasured = resources.filter(r => r.bytes === null).length
    const bytes = unmeasured ? null : measuredBytes
    const main = [...byKind.entries()].sort((a, b) => b[1] - a[1])[0]
    const path = new URL(doc.finalUrl).pathname + new URL(doc.finalUrl).search

    const result: PageResult = {
      url: doc.finalUrl, path, title: shortTitle(parsed.title, path),
      // CO₂ is computed once the green hosting check has completed (step 5).
      bytes, measuredBytes, co2PerView: null, estimate: null,
      resourceCount: resources.length, unmeasuredResources: unmeasured,
      failedResources: resources.filter(r => r.outcome === 'failed').length,
      breakdown, mainSource: main && main[1] > 0 ? KIND_LABEL[main[0]] : null, priority: null,
    }
    return { result, resources }
  }

  const pageLimit = createLimiter(PAGE_CONCURRENCY)
  const measuredPages = (await Promise.all(toAnalyze.map(url => pageLimit(async () => {
    progress.current = new URL(url).pathname
    emit()
    const page = await analyzePage(url)
    if (page) progress.analyzed++
    else progress.failed++
    emit()
    return page
  })))).filter((p): p is MeasuredPage => p !== null)
  checkAborted()

  if (!measuredPages.length) throw new AnalysisError('Aucune page n’a pu être analysée.')
  // Two URLs can redirect to the same page: keep the first.
  const uniquePages = [...new Map(measuredPages.map(p => [pageKey(p.result.url), p])).values()]

  // 5. Indicators
  progress.stage = 'compute'
  progress.current = null
  emit()
  const green = await greenHostingCheck
  const method = methodology(options.maxPages, green)
  // Priority follows the rating: A+/A excellent, B/C good to average, D/E/F room for improvement.
  const priorityOf = (rating: string): PagePriority => (rating === 'A+' || rating === 'A' ? 'Faible' : rating === 'B' || rating === 'C' ? 'Moyenne' : 'Élevée')
  for (const page of uniquePages) {
    if (page.result.bytes === null) continue
    const e = estimate(page.result.bytes, green)
    page.result.estimate = e
    page.result.co2PerView = e.grams
    page.result.priority = priorityOf(e.rating)
  }

  const complete = uniquePages.filter(p => p.result.bytes !== null)
  const avgPageBytes = complete.length ? complete.reduce((s, p) => s + p.result.bytes!, 0) / complete.length : null
  let breakdown: Breakdown | null = null
  if (complete.length) {
    breakdown = emptyBreakdown()
    for (const p of complete) for (const key of Object.keys(breakdown) as BreakdownKey[]) breakdown[key] += p.result.breakdown[key] / complete.length
  }

  const { recommendations, savingsByUrl } = generateRecommendations(uniquePages, green, avgPageBytes)
  const average = avgPageBytes === null ? null : estimate(avgPageBytes, green)
  let target: number | null = null
  let potentialReduction: number | null = null
  if (average && complete.length) {
    // Bytes saved by the quantified recommendations, then green hosting if it is recommended.
    const saved = complete.reduce((s, p) => s + p.resources.reduce((acc, r) => acc + (savingsByUrl.get(r.url) ?? 0), 0), 0) / complete.length
    const greenAfter = recommendations.some(r => r.kind === 'hosting') ? true : green
    target = estimate(Math.max(avgPageBytes! - saved, 0), greenAfter).grams
    potentialReduction = average.grams > 0 ? Math.min(Math.max(1 - target / average.grams, 0), 1) : 0
  }

  const limitations = [
    'Mesure statique : les ressources ajoutées par JavaScript après le chargement ne sont pas détectées.',
    'Les images d’arrière-plan déclarées dans les feuilles de style ne sont pas comptées.',
    'Comme au premier chargement dans un navigateur, les images en loading="lazy" ne sont pas comptées.',
    'Seuls les corps de réponse sont mesurés ; les en-têtes HTTP ne sont pas inclus.',
  ]
  if (all.length > toAnalyze.length + progress.excluded) limitations.push(`Analyse limitée aux ${options.maxPages} premières pages découvertes.`)
  if (startDisallowed) limitations.push('Le fichier robots.txt du site interdit cette page aux robots : elle a été analysée parce que vous l’avez demandée, comme le font les outils de mesure (PageSpeed Insights, 1ClickImpact). Les autres pages interdites n’ont pas été visitées.')
  if (green === null) limitations.push('La vérification d’hébergement vert (Green Web Foundation) n’a pas abouti : la valeur sur réseau standard est utilisée.')

  return {
    id: randomUUID(),
    url: startUrl,
    requestedUrl: requested.href,
    host,
    analyzedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    methodology: method,
    pagesDiscovered: all.length,
    pagesAnalyzed: uniquePages.length,
    pagesExcludedByRobots: progress.excluded,
    pagesFailed: progress.failed,
    pagesIncomplete: uniquePages.length - complete.length,
    pages: uniquePages.map(p => p.result),
    indicators: { co2PerView: average?.grams ?? null, estimate: average, avgPageBytes, potentialReduction, targetCo2PerView: target },
    breakdown,
    recommendations,
    limitations,
  }
}
