import dns from 'node:dns/promises'
import http from 'node:http'
import net from 'node:net'
import type { Duplex } from 'node:stream'
import { gzipSync } from 'node:zlib'
import { chromium, type Request } from 'playwright'

/**
 * Measures a page in a real Chromium (Playwright), like Website Carbon and Ecograder: JavaScript runs, lazy content loads while scrolling, and every request is
 * counted with its real compressed size on the wire (body + headers).
 *
 * All browser traffic goes through a local proxy that refuses private and loopback addresses,
 * so a page cannot make the server probe its own network (SSRF), including via DNS rebinding.
 */

export const SCENARIO = {
  viewport: { width: 1440, height: 900 },
  initialWaitMs: 3000,
  scrollWaitMs: 250,
  maxScrollSteps: 40,
  finalWaitMs: 3000,
  navigationTimeoutMs: 30_000,
} as const

export const SCENARIO_TEXT = `Chromium ${SCENARIO.viewport.width} × ${SCENARIO.viewport.height}, session vierge par page, attente ${SCENARIO.initialWaitMs / 1000} s, défilement jusqu’en bas (${SCENARIO.maxScrollSteps} étapes max), attente ${SCENARIO.finalWaitMs / 1000} s`

export type ResourceKind = 'html' | 'image' | 'script' | 'font' | 'css' | 'media' | 'other'
export type ImageFormat = 'jpeg' | 'png' | 'gif' | 'webp' | 'avif' | 'svg' | 'other'
export type FontFormat = 'woff2' | 'woff' | 'ttf' | 'otf' | 'eot' | 'other'

export interface MeasuredResource {
  url: string
  kind: ResourceKind
  /** Bytes on the wire (compressed body + headers). null when not measured (failed, unfinished, blocked). */
  bytes: number | null
  status: number | null
  contentType: string
  contentEncoding: string | null
  thirdParty: boolean
  image?: { format: ImageFormat; width: number | null; height: number | null; displayWidth: number | null }
  fontFormat?: FontFormat
  /** Bytes on the wire attributable to code never executed (JS) or never applied (CSS), from Chromium coverage. */
  unusedBytes?: number
  /** Body served without compression: its gzip size, measured. */
  gzipBytes?: number
}

export interface MeasuredPage {
  finalUrl: string
  title: string
  resources: MeasuredResource[]
  warnings: string[]
}

// ─── Network safety ────────────────────────────────────────────────────────────

function isPrivateIPv4(ip: string) {
  const [a, b] = ip.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

export function isPrivateAddress(ip: string) {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip)
  const lower = ip.toLowerCase()
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mapped) return isPrivateIPv4(mapped[1])
  const hexMapped = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
  if (hexMapped) {
    const n = (parseInt(hexMapped[1], 16) << 16) | parseInt(hexMapped[2], 16)
    return isPrivateIPv4([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'))
  }
  return lower === '::' || lower === '::1' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower)
}

/** Resolves once and validates, then the proxy connects to that IP: no DNS rebinding. */
export async function publicAddress(host: string, allowPrivate: boolean) {
  host = host.replace(/^\[|\]$/g, '')
  const addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true })
  if (!addresses.length || (!allowPrivate && addresses.some(a => isPrivateAddress(a.address)))) {
    throw new Error('Adresse réseau privée refusée')
  }
  return addresses[0].address
}

async function createProxy(allowPrivate: boolean) {
  const blockedHosts = new Set<string>()
  const resolve = async (host: string) => {
    try { return await publicAddress(host, allowPrivate) } catch (error) { blockedHosts.add(host); throw error }
  }
  const sockets = new Set<Duplex>()
  const track = (socket: Duplex) => {
    sockets.add(socket)
    socket.on('error', () => socket.destroy())
    socket.once('close', () => sockets.delete(socket))
    return socket
  }
  const server = http.createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '')
      if (url.protocol !== 'http:') throw new Error('Protocole refusé')
      const address = await resolve(url.hostname)
      const upstream = http.request({ hostname: address, port: url.port || 80, method: req.method, path: url.pathname + url.search, headers: { ...req.headers, host: url.host } }, response => {
        res.writeHead(response.statusCode ?? 502, response.headers)
        response.pipe(res)
      })
      upstream.on('socket', track)
      upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end() })
      res.on('close', () => upstream.destroy())
      upstream.setTimeout(30_000, () => upstream.destroy())
      req.pipe(upstream)
    })().catch(() => { res.writeHead(403); res.end() })
  })
  server.on('connection', track)
  // HTTPS: a validated tunnel; TLS stays end-to-end between Chromium and the site.
  server.on('connect', (req, client: Duplex, head: Buffer) => {
    void (async () => {
      const url = new URL(`https://${req.url}`)
      const address = await resolve(url.hostname)
      if (client.destroyed) return
      const remote = net.connect(Number(url.port) || 443, address)
      track(remote)
      remote.setTimeout(30_000, () => remote.destroy())
      client.once('close', () => remote.destroy())
      remote.once('close', () => client.destroy())
      remote.once('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length) remote.write(head)
        remote.pipe(client)
        client.pipe(remote)
      })
    })().catch(() => client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'))
  })
  await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', () => ok()) })
  return {
    server: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`,
    blockedHosts,
    close: async () => {
      for (const socket of sockets) socket.destroy()
      await new Promise<void>(ok => server.close(() => ok()))
    },
  }
}

// ─── Resource details ──────────────────────────────────────────────────────────

/** "www.example.com" and "example.com" are the same site. */
export function isSameSite(url: string, host: string) {
  return new URL(url).hostname.replace(/^www\./, '') === host.replace(/^www\./, '')
}

function resourceKind(request: Request, contentType: string): ResourceKind {
  const ct = contentType.split(';')[0].trim().toLowerCase()
  if (ct.startsWith('image/')) return 'image'
  if (ct.startsWith('font/') || /woff|opentype|truetype|fontobject/.test(ct)) return 'font'
  if (ct === 'text/css') return 'css'
  if (/javascript|ecmascript/.test(ct)) return 'script'
  if (/^(video|audio)\//.test(ct)) return 'media'
  if (ct === 'text/html' && request.resourceType() === 'document') return 'html'
  const types: Record<string, ResourceKind> = { document: 'html', stylesheet: 'css', script: 'script', image: 'image', font: 'font', media: 'media' }
  return types[request.resourceType()] ?? 'other'
}

function imageFormat(b: Buffer | null, contentType: string): ImageFormat {
  if (b && b.length >= 12) {
    if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg'
    if (b.readUInt32BE(0) === 0x89504e47) return 'png'
    if (b.toString('ascii', 0, 3) === 'GIF') return 'gif'
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp'
    if (b.toString('ascii', 4, 8) === 'ftyp' && /avi[fs]/.test(b.toString('ascii', 8, 12))) return 'avif'
  }
  const m = contentType.match(/image\/(jpe?g|png|gif|webp|avif|svg)/)
  return !m ? 'other' : m[1].startsWith('jp') ? 'jpeg' : m[1] as ImageFormat
}

function imageSize(b: Buffer, format: ImageFormat): [number, number] | null {
  try {
    if (format === 'png' && b.length >= 24) return [b.readUInt32BE(16), b.readUInt32BE(20)]
    if (format === 'gif' && b.length >= 10) return [b.readUInt16LE(6), b.readUInt16LE(8)]
    if (format === 'webp' && b.length >= 30) {
      const chunk = b.toString('ascii', 12, 16)
      if (chunk === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
      if (chunk === 'VP8L') { const bits = b.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1] }
      if (chunk === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
    }
    if (format === 'jpeg') {
      let i = 2
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i++; continue }
        const marker = b[i + 1]
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue }
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]
        i += 2 + b.readUInt16BE(i + 2)
      }
    }
  } catch { /* truncated header */ }
  return null
}

function fontFormat(b: Buffer | null, url: string): FontFormat {
  const sig = b && b.length >= 4 ? b.toString('latin1', 0, 4) : ''
  if (sig === 'wOF2') return 'woff2'
  if (sig === 'wOFF') return 'woff'
  if (sig === 'OTTO') return 'otf'
  if (sig === 'true' || (b && b.length >= 4 && b.readUInt32BE(0) === 0x00010000)) return 'ttf'
  const ext = new URL(url).pathname.toLowerCase().match(/\.(woff2|woff|ttf|otf|eot)$/)?.[1]
  return (ext as FontFormat | undefined) ?? 'other'
}

const TEXT_TYPES = /^(text\/|application\/(javascript|json|xml|ld\+json|manifest\+json)|image\/svg\+xml)/

/** Share of a script never executed, from V8 block coverage (inner ranges override outer ones). */
function unusedJsRatio(source: string, functions: { ranges: { startOffset: number; endOffset: number; count: number }[] }[]) {
  if (!source.length) return 0
  const marks = new Uint8Array(source.length)
  const ranges = functions.flatMap(f => f.ranges).sort((a, b) => (b.endOffset - b.startOffset) - (a.endOffset - a.startOffset))
  for (const r of ranges) marks.fill(r.count > 0 ? 1 : 2, r.startOffset, Math.min(r.endOffset, source.length))
  let unused = 0
  for (const m of marks) if (m !== 1) unused++
  return unused / source.length
}

// ─── Browser session ───────────────────────────────────────────────────────────

export async function openBrowser(allowPrivate: boolean, signal?: AbortSignal) {
  const proxy = await createProxy(allowPrivate)
  const browser = await chromium.launch({
    proxy: { server: proxy.server, bypass: '<-loopback>' },
    args: ['--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
  }).catch(async () => {
    await proxy.close()
    throw new Error('Chromium est introuvable. Exécutez « pnpm.cmd browser:install » puis relancez le serveur.')
  })
  // Same browser as a visitor's Chrome, without the "HeadlessChrome" marker some sites block.
  const probe = await browser.newPage()
  const userAgent = (await probe.evaluate(() => navigator.userAgent)).replace('HeadlessChrome', 'Chrome')
  await probe.close()
  const abort = () => { void browser.close().catch(() => undefined) }
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()

  const newContext = () => browser.newContext({ viewport: SCENARIO.viewport, deviceScaleFactor: 1, locale: 'fr-FR', userAgent, serviceWorkers: 'block', acceptDownloads: false })

  return {
    engine: `Chromium ${browser.version()}`,

    /** Visits one page with the measurement scenario and returns every request it made. */
    async measure(url: string): Promise<MeasuredPage> {
      signal?.throwIfAborted()
      const context = await newContext()
      try {
        const page = await context.newPage()
        const records = new Map<Request, MeasuredResource>()
        const tasks: Promise<void>[] = []
        const warnings: string[] = []
        let frozen = false
        context.on('page', popup => { if (popup !== page) void popup.close().catch(() => undefined) })
        context.on('request', request => {
          if (frozen || !/^https?:/.test(request.url())) return
          records.set(request, { url: request.url(), kind: resourceKind(request, ''), bytes: null, status: null, contentType: '', contentEncoding: null, thirdParty: false })
        })
        context.on('response', response => {
          const record = records.get(response.request())
          if (!record || frozen) return
          const headers = response.headers()
          record.status = response.status()
          record.contentType = headers['content-type'] ?? ''
          record.contentEncoding = headers['content-encoding'] ?? null
          record.kind = resourceKind(response.request(), record.contentType)
        })
        context.on('requestfinished', request => {
          const record = records.get(request)
          if (!record || frozen) return
          tasks.push((async () => {
            const sizes = await request.sizes()
            if (sizes.responseBodySize < 0 || sizes.responseHeadersSize < 0) return
            record.bytes = sizes.responseBodySize + sizes.responseHeadersSize
            const wantsBody = record.kind === 'image' || record.kind === 'font' ||
              (!record.contentEncoding && sizes.responseBodySize > 1400 && TEXT_TYPES.test(record.contentType))
            if (!wantsBody || sizes.responseBodySize > 10 * 1024 * 1024) return
            // Inspect the bytes Chromium already received: nothing is downloaded twice.
            const body = await (await request.response())?.body().catch(() => null) ?? null
            if (record.kind === 'image') {
              const format = imageFormat(body, record.contentType)
              const size = body ? imageSize(body, format) : null
              record.image = { format, width: size?.[0] ?? null, height: size?.[1] ?? null, displayWidth: null }
            } else if (record.kind === 'font') {
              record.fontFormat = fontFormat(body, record.url)
            } else if (body) {
              record.gzipBytes = gzipSync(body).length + sizes.responseHeadersSize
            }
          })().catch(() => undefined))
        })

        await Promise.all([page.coverage.startJSCoverage({ resetOnNavigation: false }), page.coverage.startCSSCoverage({ resetOnNavigation: false })])
        const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: SCENARIO.navigationTimeoutMs })
        if (!response || response.status() >= 400 || !(response.headers()['content-type'] ?? '').includes('html')) {
          throw new Error(`Page inaccessible ou non HTML (${response?.status() ?? 'sans réponse'})`)
        }
        await page.waitForTimeout(SCENARIO.initialWaitMs)
        let bottom = false
        for (let step = 0; step < SCENARIO.maxScrollSteps && !bottom; step++) {
          signal?.throwIfAborted()
          bottom = await page.evaluate(() => {
            window.scrollBy(0, Math.max(1, window.innerHeight * 0.8))
            return window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
          })
          await page.waitForTimeout(SCENARIO.scrollWaitMs)
        }
        if (!bottom) warnings.push(`Défilement limité à ${SCENARIO.maxScrollSteps} étapes : page très longue ou à défilement infini.`)
        await page.waitForTimeout(SCENARIO.finalWaitMs)

        const finalUrl = page.url()
        const title = await page.title()
        const { images } = await page.evaluate(() => ({
          images: [...document.querySelectorAll('img')].map(img => ({ src: img.currentSrc || img.src, width: img.getBoundingClientRect().width * devicePixelRatio })),
        }))
        frozen = true
        // Freeze the observation window, then stop persistent transfers.
        await page.evaluate(() => window.stop()).catch(() => undefined)
        const [js, css] = await Promise.all([page.coverage.stopJSCoverage(), page.coverage.stopCSSCoverage()])
        await Promise.all(tasks)

        const host = new URL(finalUrl).hostname
        const resources = [...records.values()]
        const unused = new Map<string, number>()
        for (const entry of js) if (entry.source && entry.url !== finalUrl) unused.set(entry.url, Math.max(unused.get(entry.url) ?? 0, unusedJsRatio(entry.source, entry.functions)))
        for (const entry of css) {
          if (!entry.text || entry.url === finalUrl) continue
          const used = entry.ranges.reduce((s, r) => s + r.end - r.start, 0)
          unused.set(entry.url, Math.max(0, 1 - used / entry.text.length))
        }
        const displayed = new Map<string, number>()
        for (const img of images) if (img.src && img.width > 0) displayed.set(img.src, Math.max(displayed.get(img.src) ?? 0, Math.round(img.width)))

        for (const r of resources) {
          r.thirdParty = !isSameSite(r.url, host)
          if (proxy.blockedHosts.has(new URL(r.url).hostname)) r.bytes = null
          const ratio = unused.get(r.url)
          if (ratio !== undefined && r.bytes !== null && (r.kind === 'script' || r.kind === 'css')) r.unusedBytes = Math.round(r.bytes * ratio)
          if (r.image) r.image.displayWidth = displayed.get(r.url) ?? null
        }
        return { finalUrl, title, resources, warnings }
      } finally {
        await context.close().catch(() => undefined)
      }
    },

    async close() {
      signal?.removeEventListener('abort', abort)
      try { await browser.close() } finally { await proxy.close() }
    },
  }
}

/** Opens Chromium, measures one page, closes Chromium. */
export async function measurePage(url: string, allowPrivate: boolean, signal?: AbortSignal): Promise<MeasuredPage & { engine: string }> {
  const browser = await openBrowser(allowPrivate, signal)
  try {
    return { ...(await browser.measure(url)), engine: browser.engine }
  } finally {
    await browser.close().catch(() => undefined)
  }
}
