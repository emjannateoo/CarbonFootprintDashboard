import type { Recommendation, RecommendationTone } from '../src/types/analysis'
import { formatBytes, formatNumber, formatPercent } from '../src/lib/format'
import { co2PerView, estimate } from './estimate'
import { fileName } from './extract'
import type { MeasuredPage, MeasuredResource } from './types'

/**
 * Every recommendation is derived from a measured finding on the analyzed pages.
 *
 * Savings use only the figures published by 1ClickImpact
 * (https://1clickimpact.com/website-carbon, "How to reduce"):
 *   - images converted to WebP/AVIF: "up to 70% lighter"            -> 70 % (upper bound)
 *   - JS/CSS minified, compressed and split: "20-40% less transfer"  -> 30 % (middle of the range)
 *   - green hosting: data-centre energy at 33.4 instead of 494 g CO2e/kWh
 *   - lazy-loading (here: autoplay videos deferred to a click)      -> the video is not transferred
 * Recommendations without a published figure (fonts) are not quantified ("À évaluer") and do not
 * count towards the potential reduction.
 */

/** Displays larger than this are rare; wider images are assumed to be resized down to it. */
const MAX_USEFUL_IMAGE_WIDTH = 1920
/** 1ClickImpact: WebP/AVIF images are "up to 70% lighter". Only legacy formats are converted. */
const MODERN_FORMAT_RATIO: Record<string, number> = { jpeg: 0.3, png: 0.3, gif: 0.3, webp: 1, avif: 1 }
/** 1ClickImpact: minifying, compressing and splitting JS/CSS gives "20-40% less transfer". */
const JS_CSS_SAVING = 0.3
const LEGACY_FONT_FORMATS = new Set(['ttf', 'otf', 'eot', 'woff'])

const MIN_IMAGE_BYTES = 50_000
const MIN_IMAGE_SAVING = 20_000
const MAX_IMAGE_RECOMMENDATIONS = 5
const HIGH_PRIORITY_SAVING = 200_000
/** Below this amount of JS + CSS on a page, bundles are not worth a recommendation. */
const MIN_JS_CSS_BYTES = 100_000
/** Files smaller than this are not worth splitting or minifying individually. */
const MIN_JS_CSS_FILE = 10_000

const FORMAT_LABEL: Record<string, string> = { jpeg: 'JPEG', png: 'PNG', gif: 'GIF', webp: 'WebP', avif: 'AVIF', svg: 'SVG', other: 'image' }

interface Draft extends Omit<Recommendation, 'id' | 'co2SavingPerView' | 'scope' | 'pagePaths' | 'tone'> {
  /** Per-resource savings: used to compute the saving per page and the site-wide reduction. */
  savings: Map<string, number>
  resources: string[]
  tone?: RecommendationTone
}

export interface RecommendationOutput {
  recommendations: Recommendation[]
  /** url → bytes saved by the quantified recommendations (largest saving when several apply). */
  savingsByUrl: Map<string, number>
}

function pageLabel(page: MeasuredPage) {
  return page.result.title || page.result.path
}

function pagesWith(pages: MeasuredPage[], urls: string[]) {
  const set = new Set(urls)
  return pages.filter(p => p.resources.some(r => set.has(r.url)))
}

function kindBytes(page: MeasuredPage, kind: MeasuredResource['kind']) {
  return page.resources.filter(r => r.kind === kind).reduce((sum, r) => sum + (r.bytes ?? 0), 0)
}

function uniqueResources(pages: MeasuredPage[], predicate: (r: MeasuredResource) => boolean) {
  const map = new Map<string, MeasuredResource>()
  for (const page of pages) for (const r of page.resources) if (predicate(r) && !map.has(r.url)) map.set(r.url, r)
  return [...map.values()]
}

function imageRecommendations(pages: MeasuredPage[]): Draft[] {
  const candidates = uniqueResources(pages, r => r.kind === 'image' && (r.bytes ?? 0) >= MIN_IMAGE_BYTES && !!r.image && r.image.format !== 'svg' && r.image.format !== 'other')
    .map(r => {
      const info = r.image!
      const scale = info.width && info.width > MAX_USEFUL_IMAGE_WIDTH ? (MAX_USEFUL_IMAGE_WIDTH / info.width) ** 2 : 1
      const after = Math.round(r.bytes! * (MODERN_FORMAT_RATIO[info.format] ?? 1) * scale)
      return { r, info, scale, after, saving: r.bytes! - after }
    })
    .filter(c => c.saving >= MIN_IMAGE_SAVING)
    .sort((a, b) => b.saving - a.saving)

  const drafts: Draft[] = candidates.slice(0, MAX_IMAGE_RECOMMENDATIONS).map(({ r, info, scale, after, saving }) => {
    const onPages = pagesWith(pages, [r.url])
    const dims = info.width && info.height ? ` de ${formatNumber(info.width, 0)} × ${formatNumber(info.height, 0)} px` : ''
    let finding = `Image ${FORMAT_LABEL[info.format]}${dims} pesant ${formatBytes(r.bytes)}, chargée sur ${onPages.length > 1 ? `${onPages.length} pages` : 'la page ' + pageLabel(onPages[0])}.`

    // Tie the image to the weight of the page where it matters most.
    const context = onPages
      .map(p => ({ p, total: p.result.measuredBytes, images: kindBytes(p, 'image') }))
      .filter(c => c.total > 0)
      .sort((a, b) => b.images / b.total - a.images / a.total)[0]
    const where = onPages.length === 1 ? 'Sur cette page' : `Sur ${pageLabel(context?.p ?? onPages[0])}`
    if (context && context.images / context.total >= 0.5) {
      finding += ` ${where}, les images représentent ${formatPercent(context.images / context.total)} des ${formatBytes(context.total)} transférés.`
    } else if (context && r.bytes! / context.total >= 0.2) {
      finding += ` Elle représente à elle seule ${formatPercent(r.bytes! / context.total)} du poids ${onPages.length === 1 ? 'de la page' : `de ${pageLabel(context.p)}`}.`
    }

    const convert = (MODERN_FORMAT_RATIO[info.format] ?? 1) < 1
    const resize = scale < 1
    const title = convert && resize ? `Convertir et redimensionner ${fileName(r.url)}`
      : convert ? `Convertir ${fileName(r.url)} en WebP ou AVIF`
      : `Redimensionner ${fileName(r.url)}`
    const steps: string[] = []
    if (resize) steps.push(`la redimensionner à ${formatNumber(MAX_USEFUL_IMAGE_WIDTH, 0)} px de large maximum (variantes plus petites via srcset/sizes)`)
    if (convert) steps.push(`la compresser et l’exporter en AVIF ou WebP, avec srcset pour servir la bonne taille`)
    return {
      kind: 'image', title, finding,
      action: `${steps.join(', puis ').replace(/^./, c => c.toUpperCase())}.`,
      resource: fileName(r.url), beforeBytes: r.bytes, afterBytes: after, savingBytes: saving,
      effort: 'Faible', resources: [r.url], savings: new Map([[r.url, saving]]),
      assumption: [convert ? 'WebP/AVIF « jusqu’à 70 % plus léger » (1ClickImpact) : estimation haute' : null, resize ? 'poids proportionnel au nombre de pixels' : null].filter(Boolean).join(' ; '),
    }
  })

  const rest = candidates.slice(MAX_IMAGE_RECOMMENDATIONS)
  if (rest.length) {
    const before = rest.reduce((s, c) => s + c.r.bytes!, 0)
    const after = rest.reduce((s, c) => s + c.after, 0)
    drafts.push({
      kind: 'image', title: `Optimiser ${rest.length} autres images`,
      finding: `${rest.length} autres images de plus de ${formatBytes(MIN_IMAGE_BYTES)} totalisent ${formatBytes(before)} (${rest.map(c => fileName(c.r.url)).slice(0, 3).join(', ')}${rest.length > 3 ? '…' : ''}).`,
      action: 'Les compresser et les exporter en AVIF ou WebP, avec srcset pour limiter leur largeur à la taille d’affichage réelle.',
      resource: `${rest.length} images`, beforeBytes: before, afterBytes: after, savingBytes: before - after, effort: 'Faible',
      resources: rest.map(c => c.r.url), savings: new Map(rest.map(c => [c.r.url, c.saving])),
      assumption: 'WebP/AVIF « jusqu’à 70 % plus léger » (1ClickImpact) : estimation haute',
    })
  }
  return drafts
}

const isCompressed = (r: MeasuredResource) => !!r.contentEncoding && r.contentEncoding !== 'identity'

/** 1ClickImpact: "Minify, compress and split JS/CSS bundles", 20-40 % less transfer. */
function jsCssRecommendation(pages: MeasuredPage[]): Draft[] {
  const isJsCss = (r: MeasuredResource) => (r.kind === 'script' || r.kind === 'css') && (r.bytes ?? 0) > 0
  const heavyPages = pages
    .map(p => ({ p, files: p.resources.filter(isJsCss) }))
    .map(x => ({ ...x, bytes: x.files.reduce((s, r) => s + r.bytes!, 0) }))
    .filter(x => x.bytes >= MIN_JS_CSS_BYTES)
    .sort((a, b) => b.bytes - a.bytes)
  if (!heavyPages.length) return []
  const worst = heavyPages[0]
  const files = uniqueResources(heavyPages.map(x => x.p), r => isJsCss(r) && r.bytes! >= MIN_JS_CSS_FILE).sort((a, b) => b.bytes! - a.bytes!)
  if (!files.length) return []
  const before = files.reduce((s, r) => s + r.bytes!, 0)
  const savings = new Map(files.map(r => [r.url, Math.round(r.bytes! * JS_CSS_SAVING)]))
  const saving = [...savings.values()].reduce((a, b) => a + b, 0)
  const jsBytes = worst.files.filter(f => f.kind === 'script').reduce((s, r) => s + r.bytes!, 0)
  const third = files.filter(f => f.thirdParty)
  const uncompressed = files.filter(f => !isCompressed(f))
  const details = [
    third.length ? `${third.length} fichier${third.length > 1 ? 's' : ''} tiers (${formatBytes(third.reduce((s, r) => s + r.bytes!, 0))})` : null,
    uncompressed.length ? `${uncompressed.length} servi${uncompressed.length > 1 ? 's' : ''} sans compression` : null,
  ].filter(Boolean)
  return [{
    kind: 'script', title: 'Minifier, compresser et découper le JavaScript et le CSS',
    finding: `Sur ${pageLabel(worst.p)}, le JavaScript et le CSS pèsent ${formatBytes(worst.bytes)}, soit ${formatPercent(worst.bytes / worst.p.result.measuredBytes)} des ${formatBytes(worst.p.result.measuredBytes)} transférés (dont ${formatBytes(jsBytes)} de JavaScript). Le plus lourd : ${fileName(files[0].url)} (${formatBytes(files[0].bytes)})${details.length ? ` ; ${details.join(', ')}` : ''}.`,
    action: `Minifier les fichiers, activer la compression Brotli ou gzip, découper les bundles par page (import() dynamique)${third.length ? ' et auditer les scripts tiers : retirer ceux qui ne servent plus, charger les autres après consentement ou interaction' : ''}.`,
    resource: files.length > 1 ? `${files.length} fichiers JS/CSS` : fileName(files[0].url),
    beforeBytes: before, afterBytes: before - saving, savingBytes: saving, effort: 'Moyen',
    resources: files.map(f => f.url), savings, assumption: '« 20 à 40 % de transfert en moins » (1ClickImpact) : valeur médiane de 30 % retenue',
  }]
}

function fontRecommendations(pages: MeasuredPage[]): Draft[] {
  const drafts: Draft[] = []
  const legacy = uniqueResources(pages, r => r.kind === 'font' && (r.bytes ?? 0) > 0 && !!r.fontFormat && LEGACY_FONT_FORMATS.has(r.fontFormat))
    .sort((a, b) => b.bytes! - a.bytes!)
  if (legacy.length) {
    const before = legacy.reduce((s, r) => s + r.bytes!, 0)
    const formats = [...new Set(legacy.map(r => r.fontFormat!.toUpperCase()))].join(', ')
    const pageCount = pagesWith(pages, [legacy[0].url]).length
    drafts.push({
      kind: 'font', title: 'Servir les polices en WOFF2',
      finding: legacy.length > 1
        ? `${legacy.length} fichiers de police au format ${formats} (${formatBytes(before)}), dont ${fileName(legacy[0].url)} (${formatBytes(legacy[0].bytes)}).`
        : `La police ${fileName(legacy[0].url)} est servie au format ${formats} (${formatBytes(before)}), chargée sur ${pageCount > 1 ? `${pageCount} pages` : 'une page'}.`,
      action: 'Convertir les polices en WOFF2, en ne gardant que les caractères utilisés (sous-ensemble latin), et le déclarer en premier dans src de @font-face.',
      resource: legacy.length > 1 ? `${legacy.length} polices` : fileName(legacy[0].url),
      beforeBytes: before, afterBytes: null, savingBytes: null, effort: 'Faible',
      resources: legacy.map(r => r.url), savings: new Map(), assumption: null,
    })
  }

  const heavy = pages
    .map(p => ({ p, fonts: p.resources.filter(r => r.kind === 'font' && (r.bytes ?? 0) > 0) }))
    .map(x => ({ ...x, bytes: x.fonts.reduce((s, r) => s + r.bytes!, 0) }))
    .filter(x => x.fonts.length >= 4 && x.bytes >= 150_000)
    .sort((a, b) => b.bytes - a.bytes)[0]
  if (heavy) {
    drafts.push({
      kind: 'font', title: 'Réduire le nombre de variantes de police',
      finding: `${pageLabel(heavy.p)} charge ${heavy.fonts.length} fichiers de police (${formatBytes(heavy.bytes)}), soit ${formatPercent(heavy.bytes / heavy.p.result.measuredBytes)} de son poids.`,
      action: 'Limiter les graisses et styles réellement utilisés, ou les remplacer par une police variable unique ; envisager une pile de polices système pour le texte courant.',
      resource: `${heavy.fonts.length} polices`, beforeBytes: heavy.bytes, afterBytes: null, savingBytes: null, effort: 'Moyen',
      resources: heavy.fonts.map(f => f.url), savings: new Map(), assumption: null,
    })
  }
  return drafts
}

function videoRecommendations(pages: MeasuredPage[]): Draft[] {
  return uniqueResources(pages, r => r.kind === 'media').map(r => {
    const onPages = pagesWith(pages, [r.url])
    const quantified = r.bytes !== null
    return {
      kind: 'video' as const, title: `Différer la vidéo ${fileName(r.url)}`,
      finding: `Vidéo ${quantified ? `de ${formatBytes(r.bytes)} ` : ''}en lecture automatique ou préchargée, transférée dès l’ouverture de ${onPages.length > 1 ? `${onPages.length} pages` : pageLabel(onPages[0])}${quantified ? '' : ' (taille non communiquée par le serveur)'}.`,
      action: `Retirer autoplay, ajouter preload="none" et ${r.poster ? 'garder l’image poster existante' : 'afficher une image poster légère (WebP)'} ; ne charger la vidéo qu’au clic.`,
      resource: fileName(r.url), beforeBytes: r.bytes, afterBytes: quantified ? 0 : null, savingBytes: r.bytes, effort: 'Moyen' as const,
      resources: [r.url], savings: quantified ? new Map([[r.url, r.bytes!]]) : new Map<string, number>(),
      assumption: quantified ? 'chargement différé (1ClickImpact) : la vidéo n’est plus transférée à l’ouverture de la page' : null,
    }
  })
}

/** 1ClickImpact: "Move to a green host": data-centre energy at 33.4 instead of 494 g CO2e/kWh. */
function hostingRecommendation(pages: MeasuredPage[], green: boolean | null, avgPageBytes: number | null): Draft[] {
  if (green !== false || avgPageBytes === null || !pages.length) return []
  const e = estimate(avgPageBytes, false)
  const host = new URL(pages[0].result.url).hostname
  return [{
    kind: 'hosting', title: 'Passer à un hébergeur vert',
    finding: `L’hébergeur de ${host} ne figure pas dans l’annuaire des hébergeurs verts de la Green Web Foundation : la part centre de données est calculée avec l’intensité moyenne du réseau (494 g CO₂e/kWh).`,
    action: 'Choisir un hébergeur alimenté en énergie renouvelable et vérifié par la Green Web Foundation (thegreenwebfoundation.org), ou demander à l’hébergeur actuel de s’y faire référencer s’il l’est déjà.',
    resource: host, beforeBytes: null, afterBytes: null, savingBytes: null, effort: 'Élevé', tone: 'medium',
    co2Before: e.gridGrams, co2After: e.renewableGrams,
    resources: pages.map(p => p.result.url), savings: new Map(),
    assumption: 'énergie opérationnelle du centre de données à 33,4 g CO₂e/kWh au lieu de 494 (1ClickImpact)',
  }]
}

export function generateRecommendations(pages: MeasuredPage[], green: boolean | null, avgPageBytes: number | null): RecommendationOutput {
  const drafts = [
    ...imageRecommendations(pages),
    ...videoRecommendations(pages),
    ...jsCssRecommendation(pages),
    ...hostingRecommendation(pages, green, avgPageBytes),
    ...fontRecommendations(pages),
  ]

  const savingsByUrl = new Map<string, number>()
  for (const d of drafts) for (const [url, s] of d.savings) savingsByUrl.set(url, Math.max(savingsByUrl.get(url) ?? 0, s))

  const recommendations = drafts.map((d, index): Recommendation => {
    const affected = pagesWith(pages, d.resources)
    // Saving for one view of an affected page, averaged over the affected pages.
    const perPage = affected.map(p => p.resources.reduce((s, r) => s + (d.savings.get(r.url) ?? 0), 0))
    const avgSaving = perPage.length ? perPage.reduce((a, b) => a + b, 0) / perPage.length : 0
    const tone: RecommendationTone = d.tone ?? (d.savingBytes === null ? 'review' : d.savingBytes >= HIGH_PRIORITY_SAVING || d.kind === 'video' ? 'high' : 'medium')
    const { savings: _s, resources: _r, tone: _t, ...rest } = d
    return {
      ...rest,
      id: `${d.kind}-${index}`,
      tone,
      pagePaths: affected.map(p => p.result.path),
      scope: affected.length === 0 ? '—' : affected.length === 1 ? pageLabel(affected[0]) : `${pageLabel(affected[0])} · ${affected.length} pages`,
      co2SavingPerView: d.kind === 'hosting'
        ? (d.co2Before ?? 0) - (d.co2After ?? 0)
        : d.savingBytes === null ? null : co2PerView(avgSaving, green),
    }
  })

  const rank = { high: 0, medium: 1, review: 2 }
  recommendations.sort((a, b) => rank[a.tone] - rank[b.tone] || (b.co2SavingPerView ?? 0) - (a.co2SavingPerView ?? 0))
  return { recommendations, savingsByUrl }
}
