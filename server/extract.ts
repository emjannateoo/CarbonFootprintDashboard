import { parse, type HTMLElement } from 'node-html-parser'

export type ResourceKind = 'html' | 'image' | 'script' | 'font' | 'css' | 'media' | 'other'

export interface ResourceRef {
  url: string
  kind: ResourceKind
  /** Media is sized with HEAD (it streams); everything else is downloaded. */
  sizeWith: 'GET' | 'HEAD'
  /** Video poster URL, used to describe the "after" state of a deferred video. */
  poster?: string
}

/** Assumed viewport for picking a srcset candidate: a 1440 CSS px wide desktop at DPR 1. */
const VIEWPORT_WIDTH = 1440

const NON_PAGE_EXTENSIONS = /\.(jpe?g|png|gif|webp|avif|svg|ico|pdf|zip|gz|rar|7z|mp4|webm|mov|mp3|wav|ogg|css|js|mjs|json|xml|txt|woff2?|ttf|otf|eot|docx?|xlsx?|pptx?|csv|rss|atom)$/i

function resolve(raw: string | undefined, base: string): string | null {
  if (!raw) return null
  const value = raw.trim()
  if (!value || value.startsWith('data:') || value.startsWith('javascript:') || value.startsWith('#') || value.startsWith('blob:')) return null
  try {
    const url = new URL(value, base)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    url.hash = ''
    return url.href
  } catch {
    return null
  }
}

/** Picks the srcset candidate a browser would most likely download for the assumed viewport. */
export function pickFromSrcset(srcset: string | undefined): string | null {
  if (!srcset) return null
  const candidates = srcset.split(/,\s+(?=\S)/).map(entry => {
    const [url, descriptor = '1x'] = entry.trim().split(/\s+/)
    const width = descriptor.endsWith('w') ? Number.parseFloat(descriptor) : null
    const density = descriptor.endsWith('x') ? Number.parseFloat(descriptor) : null
    return { url, width, density }
  }).filter(c => c.url)
  if (!candidates.length) return null
  const widths = candidates.filter(c => c.width).sort((a, b) => a.width! - b.width!)
  if (widths.length) return (widths.find(c => c.width! >= VIEWPORT_WIDTH) ?? widths[widths.length - 1]).url
  return (candidates.find(c => (c.density ?? 1) === 1) ?? candidates[0]).url
}

function imageFrom(img: HTMLElement): string | undefined {
  // <picture>: the first <source> without a media query (type support assumed for AVIF/WebP in current browsers).
  const picture = img.parentNode as HTMLElement | null
  if (picture?.rawTagName?.toLowerCase() === 'picture') {
    for (const source of picture.querySelectorAll('source')) {
      if (source.getAttribute('media')) continue
      const picked = pickFromSrcset(source.getAttribute('srcset') ?? source.getAttribute('data-srcset'))
      if (picked) return picked
    }
  }
  return pickFromSrcset(img.getAttribute('srcset')) ?? img.getAttribute('src') ?? undefined
}

export interface ParsedPage {
  title: string
  resources: ResourceRef[]
  inlineCss: string[]
  links: string[]
}

export function parsePage(html: string, pageUrl: string): ParsedPage {
  const root = parse(html, { comment: false, blockTextElements: { script: true, style: true, noscript: false } })
  const baseHref = root.querySelector('base[href]')?.getAttribute('href')
  const base = resolve(baseHref, pageUrl) ?? pageUrl
  const resources: ResourceRef[] = []
  const add = (raw: string | undefined | null, kind: ResourceKind, sizeWith: 'GET' | 'HEAD' = 'GET', extra: Partial<ResourceRef> = {}) => {
    const url = resolve(raw ?? undefined, base)
    if (url) resources.push({ url, kind, sizeWith, ...extra })
  }

  for (const link of root.querySelectorAll('link[href]')) {
    const rel = (link.getAttribute('rel') ?? '').toLowerCase().split(/\s+/)
    const href = link.getAttribute('href')
    if (rel.includes('stylesheet') && !rel.includes('alternate')) add(href, 'css')
    else if (rel.includes('modulepreload')) add(href, 'script')
    else if (rel.includes('preload')) {
      const as = (link.getAttribute('as') ?? '').toLowerCase()
      const kind: ResourceKind = as === 'font' ? 'font' : as === 'image' ? 'image' : as === 'script' ? 'script' : as === 'style' ? 'css' : as === 'video' || as === 'audio' ? 'media' : 'other'
      add(as === 'image' ? pickFromSrcset(link.getAttribute('imagesrcset')) ?? href : href, kind, kind === 'media' ? 'HEAD' : 'GET')
    } else if (rel.includes('icon') && !resources.some(r => r.kind === 'other' && r.url.includes('icon'))) add(href, 'other')
  }

  for (const script of root.querySelectorAll('script[src]')) {
    const type = (script.getAttribute('type') ?? '').toLowerCase()
    if (script.hasAttribute('nomodule')) continue
    if (type && !/^(module|text\/javascript|application\/javascript|application\/ecmascript|text\/ecmascript)$/.test(type)) continue
    add(script.getAttribute('src'), 'script')
  }

  // Like a browser's initial load (1ClickImpact measures a real page load): images marked
  // loading="lazy" are only fetched when scrolled into view, so they are not counted.
  for (const img of root.querySelectorAll('img')) {
    if ((img.getAttribute('loading') ?? '').toLowerCase() === 'lazy') continue
    add(imageFrom(img) ?? img.getAttribute('data-src'), 'image')
  }

  for (const video of root.querySelectorAll('video')) {
    const poster = resolve(video.getAttribute('poster') ?? undefined, base) ?? undefined
    if (poster) add(poster, 'image')
    const preload = (video.getAttribute('preload') ?? '').toLowerCase()
    // Only videos that start downloading on page load count towards the page weight.
    if (video.hasAttribute('autoplay') || preload === 'auto') {
      const src = video.getAttribute('src') ?? video.querySelector('source[src]')?.getAttribute('src')
      add(src, 'media', 'HEAD', { poster })
    }
  }

  for (const el of root.querySelectorAll('[style]')) {
    const style = el.getAttribute('style') ?? ''
    for (const m of style.matchAll(/background(?:-image)?\s*:[^;]*url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)) add(m[1], 'image')
  }

  const inlineCss = root.querySelectorAll('style').map(s => s.text)

  const links = root.querySelectorAll('a[href]')
    .map(a => resolve(a.getAttribute('href') ?? undefined, base))
    .filter((u): u is string => !!u && !NON_PAGE_EXTENSIONS.test(new URL(u).pathname))

  const title = (root.querySelector('title')?.text ?? '').replace(/\s+/g, ' ').trim()
  return { title, resources: dedupe(resources), inlineCss, links: [...new Set(links)] }
}

export function dedupe(resources: ResourceRef[]): ResourceRef[] {
  const seen = new Map<string, ResourceRef>()
  for (const r of resources) if (!seen.has(r.url)) seen.set(r.url, r)
  return [...seen.values()]
}

/** True when a unicode-range includes Basic Latin letters, i.e. the subset is downloaded for Latin text. */
function coversLatin(unicodeRange: string | null) {
  if (!unicodeRange) return true
  return unicodeRange.split(',').some(part => {
    const m = part.trim().match(/^u\+([0-9a-f?]+)(?:-([0-9a-f]+))?$/i)
    if (!m) return false
    const start = Number.parseInt(m[1].replace(/\?/g, '0'), 16)
    const end = m[2] ? Number.parseInt(m[2], 16) : Number.parseInt(m[1].replace(/\?/g, 'f'), 16)
    return start <= 0x61 && end >= 0x7a
  })
}

/**
 * Extracts the stylesheets imported and the font files a browser would download from CSS.
 * Background images in stylesheets are not counted: whether they load depends on which selectors match.
 */
export function parseCss(css: string, cssUrl: string): ResourceRef[] {
  const out: ResourceRef[] = []
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const m of clean.matchAll(/@import\s+(?:url\(\s*)?['"]?([^'")\s;]+)['"]?\s*\)?[^;]*;/gi)) {
    const url = resolve(m[1], cssUrl)
    if (url) out.push({ url, kind: 'css', sizeWith: 'GET' })
  }
  for (const block of clean.matchAll(/@font-face\s*{([^}]*)}/gi)) {
    const body = block[1]
    const range = body.match(/unicode-range\s*:\s*([^;]+)/i)?.[1] ?? null
    if (!coversLatin(range)) continue
    const src = body.match(/(?:^|;)\s*src\s*:\s*([^;]+)/i)?.[1]
    if (!src) continue
    const candidates = [...src.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)\s*(?:format\(\s*['"]?([^'")]+)['"]?\s*\))?/gi)]
      .map(m => ({ url: m[1], format: (m[2] ?? '').toLowerCase() }))
      .filter(c => !c.url.startsWith('data:'))
    // Browsers use the first format they support; current browsers all support WOFF2.
    const chosen = candidates.find(c => c.format === 'woff2' || /\.woff2(\?|$)/i.test(c.url)) ?? candidates[0]
    const url = chosen && resolve(chosen.url, cssUrl)
    if (url) out.push({ url, kind: 'font', sizeWith: 'GET' })
  }
  return dedupe(out)
}

export function isSameSite(url: string, host: string) {
  const h = new URL(url).hostname.replace(/^www\./, '')
  return h === host.replace(/^www\./, '')
}

export function parseSitemap(xml: string): { pages: string[]; sitemaps: string[] } {
  const locs = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map(m => m[1].trim())
  const isIndex = /<sitemapindex/i.test(xml)
  return isIndex ? { pages: [], sitemaps: locs } : { pages: locs, sitemaps: [] }
}

export function fileName(url: string) {
  try {
    const { pathname, hostname } = new URL(url)
    const last = decodeURIComponent(pathname.split('/').filter(Boolean).pop() ?? '')
    return last || hostname
  } catch {
    return url
  }
}
