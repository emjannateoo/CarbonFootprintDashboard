import { gramsPerView } from '../shared/carbon'
import { formatBytes, formatNumber, formatPercent } from '../shared/format'
import type { Recommendation } from '../shared/types'
import type { MeasuredResource } from './measure'

/**
 * Recommendations built from what Chromium measured during the visit (like Lighthouse audits):
 *  - unused JavaScript / CSS: Chromium code coverage;
 *  - text compression: gzip size of the files served uncompressed, actually computed;
 *  - image size: intrinsic width versus displayed width (2× for high-density screens);
 *  - image format: JPEG/PNG/GIF → WebP/AVIF, 30 % lighter (Google: WebP is 25–34 % lighter than JPEG);
 *  - media loaded without a click: deferring it removes its transfer;
 *  - green host: carbon formula with and without a green host.
 * Fonts and third parties are flagged without a figure ("À évaluer").
 */

const MODERN_FORMAT_RATIO: Record<string, number> = { jpeg: 0.7, png: 0.7, gif: 0.7 }
const DENSITY = 2
const MIN_IMAGE_BYTES = 30_000
const MIN_SAVING = 10_000
const MIN_UNUSED = 20_000
const MAX_IMAGES = 5
const HIGH_PRIORITY_SAVING = 200_000
const LEGACY_FONTS = new Set(['ttf', 'otf', 'eot', 'woff'])
const FORMAT_LABEL: Record<string, string> = { jpeg: 'JPEG', png: 'PNG', gif: 'GIF', webp: 'WebP', avif: 'AVIF', other: 'image' }

/** A recommendation before its CO₂ figure is computed; `savings` maps resource URL → bytes saved. */
type Draft = Omit<Recommendation, 'id' | 'co2SavingPerView' | 'tone'> & { savings: Map<string, number>; tone?: Recommendation['tone'] }

export function fileName(url: string) {
  try {
    const { pathname, hostname } = new URL(url)
    return decodeURIComponent(pathname.split('/').filter(Boolean).pop() ?? '') || hostname
  } catch {
    return url
  }
}

const sum = (items: MeasuredResource[]) => items.reduce((t, r) => t + (r.bytes ?? 0), 0)
const s = (n: number) => (n > 1 ? 's' : '')

function images(resources: MeasuredResource[]): Draft[] {
  const candidates = resources
    .filter(r => r.kind === 'image' && (r.bytes ?? 0) >= MIN_IMAGE_BYTES && r.image && r.image.format !== 'svg')
    .map(r => {
      const { width, height, displayWidth, format } = r.image!
      const needed = displayWidth ? displayWidth * DENSITY : null
      const scale = width && needed && width > needed * 1.2 ? (needed / width) ** 2 : 1
      const ratio = MODERN_FORMAT_RATIO[format] ?? 1
      const after = Math.round(r.bytes! * scale * ratio)
      return { r, width, height, displayWidth, format, resize: scale < 1, convert: ratio < 1, after, saving: r.bytes! - after }
    })
    .filter(c => c.saving >= MIN_SAVING)
    .sort((a, b) => b.saving - a.saving)

  const drafts: Draft[] = candidates.slice(0, MAX_IMAGES).map(c => {
    const steps = [
      c.resize ? `la redimensionner à ${formatNumber(c.displayWidth! * DENSITY, 0)} px de large (2× la taille affichée) avec srcset/sizes` : null,
      c.convert ? 'l’exporter en AVIF ou WebP' : null,
    ].filter(Boolean).join(', puis ')
    return {
      kind: 'image',
      title: `${c.resize && c.convert ? 'Redimensionner et convertir' : c.resize ? 'Redimensionner' : 'Convertir'} ${fileName(c.r.url)}`,
      finding: `Image ${FORMAT_LABEL[c.format]}${c.width && c.height ? ` de ${formatNumber(c.width, 0)} × ${formatNumber(c.height, 0)} px` : ''}${c.resize ? `, affichée sur ${formatNumber(c.displayWidth!, 0)} px de large` : ''} : ${formatBytes(c.r.bytes)} transférés.`,
      action: `${steps.charAt(0).toUpperCase()}${steps.slice(1)}.`,
      resource: fileName(c.r.url), beforeBytes: c.r.bytes, afterBytes: c.after, savingBytes: c.saving, effort: 'Faible',
      savings: new Map([[c.r.url, c.saving]]),
      basis: [c.resize ? 'largeur affichée mesurée dans Chromium, poids proportionnel au nombre de pixels' : null, c.convert ? 'WebP/AVIF ≈ 30 % plus léger que JPEG/PNG (étude Google : 25 à 34 %)' : null].filter(Boolean).join(' ; '),
    }
  })

  const rest = candidates.slice(MAX_IMAGES)
  if (rest.length) {
    const before = sum(rest.map(c => c.r))
    const after = rest.reduce((t, c) => t + c.after, 0)
    drafts.push({
      kind: 'image', title: `Optimiser ${rest.length} autre${s(rest.length)} image${s(rest.length)}`,
      finding: `${rest.length} autre${s(rest.length)} image${s(rest.length)} : ${formatBytes(before)} au total (${rest.slice(0, 3).map(c => fileName(c.r.url)).join(', ')}${rest.length > 3 ? '…' : ''}).`,
      action: 'Les exporter en AVIF ou WebP et servir leur taille d’affichage réelle avec srcset/sizes.',
      resource: `${rest.length} images`, beforeBytes: before, afterBytes: after, savingBytes: before - after, effort: 'Faible',
      savings: new Map(rest.map(c => [c.r.url, c.saving])), basis: 'largeur affichée mesurée ; WebP/AVIF ≈ 30 % plus léger',
    })
  }
  return drafts
}

function unusedCode(resources: MeasuredResource[]): Draft[] {
  const files = resources.filter(r => (r.unusedBytes ?? 0) >= MIN_UNUSED).sort((a, b) => b.unusedBytes! - a.unusedBytes!)
  if (!files.length) return []
  const saving = files.reduce((t, r) => t + r.unusedBytes!, 0)
  const before = sum(files)
  const hasJs = files.some(f => f.kind === 'script')
  const third = files.filter(f => f.thirdParty).length
  return [{
    kind: 'unused-code', title: 'Supprimer le JavaScript et le CSS inutilisés',
    finding: `${formatBytes(saving)} de code chargé n’ont jamais servi pendant la visite (${formatPercent(saving / before)} ${files.length > 1 ? `de ${files.length} fichiers` : 'du fichier'}). Le plus concerné : ${fileName(files[0].url)}, ${formatBytes(files[0].unusedBytes)} inutilisés sur ${formatBytes(files[0].bytes)}${third ? ` ; ${third} fichier${s(third)} tiers` : ''}.`,
    action: `${hasJs ? 'Découper le JavaScript par page (import() dynamique) et retirer les bibliothèques inutilisées' : 'Purger le CSS inutilisé'}${hasJs && files.some(f => f.kind === 'css') ? ', purger le CSS non appliqué' : ''}${third ? ' ; charger les scripts tiers après une interaction' : ''}.`,
    resource: files.length > 1 ? `${files.length} fichiers JS/CSS` : fileName(files[0].url),
    beforeBytes: before, afterBytes: before - saving, savingBytes: saving, effort: 'Moyen',
    savings: new Map(files.map(f => [f.url, f.unusedBytes!])),
    basis: 'couverture de code Chromium mesurée pendant la visite (comme l’audit Lighthouse « Reduce unused JavaScript »)',
  }]
}

function compression(resources: MeasuredResource[]): Draft[] {
  const files = resources.filter(r => r.gzipBytes !== undefined && r.bytes !== null && r.bytes - r.gzipBytes >= 1024)
    .sort((a, b) => (b.bytes! - b.gzipBytes!) - (a.bytes! - a.gzipBytes!))
  const saving = files.reduce((t, r) => t + r.bytes! - r.gzipBytes!, 0)
  if (saving < MIN_SAVING) return []
  const before = sum(files)
  return [{
    kind: 'compression', title: 'Activer la compression Brotli ou gzip',
    finding: `${files.length > 1 ? `${files.length} fichiers texte servis` : 'Un fichier texte servi'} sans compression (HTML, JS, CSS, JSON, SVG) : ${formatBytes(before)}, dont ${fileName(files[0].url)} (${formatBytes(files[0].bytes)}).`,
    action: 'Activer Brotli (ou gzip) sur le serveur ou le CDN pour les fichiers texte.',
    resource: files.length > 1 ? `${files.length} fichiers` : fileName(files[0].url),
    beforeBytes: before, afterBytes: before - saving, savingBytes: saving, effort: 'Faible',
    savings: new Map(files.map(f => [f.url, f.bytes! - f.gzipBytes!])),
    basis: 'taille gzip calculée sur le contenu réellement reçu',
  }]
}

function media(resources: MeasuredResource[]): Draft[] {
  return resources.filter(r => r.kind === 'media' && (r.bytes ?? 0) >= 100_000).sort((a, b) => b.bytes! - a.bytes!).map(r => ({
    kind: 'video' as const, title: `Différer la vidéo ${fileName(r.url)}`,
    finding: `${formatBytes(r.bytes)} de vidéo ou d’audio transférés sans action du visiteur.`,
    action: 'Retirer autoplay, ajouter preload="none" et une image d’aperçu légère ; ne charger le média qu’au clic.',
    resource: fileName(r.url), beforeBytes: r.bytes, afterBytes: 0, savingBytes: r.bytes, effort: 'Moyen' as const, tone: 'high' as const,
    savings: new Map([[r.url, r.bytes!]]), basis: 'octets du média mesurés pendant la visite',
  }))
}

function fonts(resources: MeasuredResource[]): Draft[] {
  const all = resources.filter(r => r.kind === 'font' && (r.bytes ?? 0) > 0)
  const legacy = all.filter(r => LEGACY_FONTS.has(r.fontFormat ?? '')).sort((a, b) => b.bytes! - a.bytes!)
  const drafts: Draft[] = []
  if (legacy.length) drafts.push({
    kind: 'font', title: 'Servir les polices en WOFF2',
    finding: `${legacy.length} police${s(legacy.length)} au format ${[...new Set(legacy.map(r => r.fontFormat!.toUpperCase()))].join(', ')} (${formatBytes(sum(legacy))}), dont ${fileName(legacy[0].url)}.`,
    action: 'Convertir en WOFF2 et ne garder que les caractères utilisés (sous-ensemble latin).',
    resource: legacy.length > 1 ? `${legacy.length} polices` : fileName(legacy[0].url),
    beforeBytes: sum(legacy), afterBytes: null, savingBytes: null, effort: 'Faible', savings: new Map(), basis: null,
  })
  if (all.length >= 4 && sum(all) >= 150_000) drafts.push({
    kind: 'font', title: 'Réduire le nombre de variantes de police',
    finding: `La page charge ${all.length} fichiers de police (${formatBytes(sum(all))}).`,
    action: 'Garder les graisses réellement utilisées ou une police variable unique ; envisager les polices système pour le texte courant.',
    resource: `${all.length} polices`, beforeBytes: sum(all), afterBytes: null, savingBytes: null, effort: 'Moyen', savings: new Map(), basis: null,
  })
  return drafts
}

function thirdParties(resources: MeasuredResource[], totalBytes: number): Draft[] {
  const third = resources.filter(r => r.thirdParty && r.bytes)
  const bytes = sum(third)
  if (bytes < 200_000 || bytes / totalBytes < 0.3) return []
  const byHost = new Map<string, number>()
  for (const r of third) byHost.set(new URL(r.url).hostname, (byHost.get(new URL(r.url).hostname) ?? 0) + r.bytes!)
  const top = [...byHost].sort((a, b) => b[1] - a[1]).slice(0, 3)
  return [{
    kind: 'third-party', title: 'Alléger les services tiers',
    finding: `${formatBytes(bytes)} (${formatPercent(bytes / totalBytes)}) viennent d’autres domaines : ${top.map(([h, b]) => `${h} (${formatBytes(b)})`).join(', ')}.`,
    action: 'Retirer les services inutiles ; remplacer les intégrations lourdes (vidéos, cartes, chat) par un aperçu chargé au clic ; héberger les polices soi-même.',
    resource: `${byHost.size} domaine${s(byHost.size)}`, beforeBytes: bytes, afterBytes: null, savingBytes: null, effort: 'Moyen', savings: new Map(), basis: null,
  }]
}

function hosting(greenHost: boolean | null, host: string): Draft[] {
  if (greenHost !== false) return []
  return [{
    kind: 'hosting', title: 'Passer à un hébergeur vert',
    finding: `L’hébergeur de ${host} ne figure pas dans l’annuaire de la Green Web Foundation : ses centres de données sont comptés à 494 g CO₂e/kWh.`,
    action: 'Choisir un hébergeur alimenté en énergie renouvelable et référencé par la Green Web Foundation (ou faire référencer l’hébergeur actuel).',
    resource: host, beforeBytes: null, afterBytes: null, savingBytes: null, effort: 'Élevé', tone: 'medium', savings: new Map(),
    basis: 'modèle Sustainable Web Design : énergie des centres de données à 33,4 g CO₂e/kWh au lieu de 494',
  }]
}

/** Recommendations for one page, plus the bytes saved per resource (largest saving when several apply). */
export function recommend(resources: MeasuredResource[], totalBytes: number, greenHost: boolean | null, host: string) {
  const drafts = [...images(resources), ...media(resources), ...unusedCode(resources), ...compression(resources), ...hosting(greenHost, host), ...fonts(resources), ...thirdParties(resources, totalBytes)]
  const savingsByUrl = new Map<string, number>()
  for (const d of drafts) for (const [url, saving] of d.savings) savingsByUrl.set(url, Math.max(savingsByUrl.get(url) ?? 0, saving))

  const recommendations = drafts.map(({ savings: _, tone, ...d }, index): Recommendation => ({
    ...d,
    id: `${d.kind}-${index}`,
    tone: tone ?? (d.savingBytes === null ? 'review' : d.savingBytes >= HIGH_PRIORITY_SAVING ? 'high' : 'medium'),
    co2SavingPerView: d.kind === 'hosting' ? gramsPerView(totalBytes, false) - gramsPerView(totalBytes, true)
      : d.savingBytes === null ? null : gramsPerView(d.savingBytes, !!greenHost),
  }))
  const rank = { high: 0, medium: 1, review: 2 }
  recommendations.sort((a, b) => rank[a.tone] - rank[b.tone] || (b.co2SavingPerView ?? 0) - (a.co2SavingPerView ?? 0))
  return { recommendations, savingsByUrl }
}
