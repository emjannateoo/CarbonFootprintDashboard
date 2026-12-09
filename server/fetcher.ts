import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { X509Certificate } from 'node:crypto'
import net from 'node:net'
import tls from 'node:tls'
import zlib from 'node:zlib'

/** Browser-like UA so servers return what a real visitor gets (e.g. WOFF2 from font CDNs). */
export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 CarbonScope/1.0'
export const ROBOTS_TOKEN = 'carbonscope'

const MAX_REDIRECTS = 5
const DEFAULT_TIMEOUT_MS = 15_000
/** Beyond this size the transfer is stopped and the size is treated as unmeasured (unless Content-Length is known). */
const MAX_BODY_BYTES = 40 * 1024 * 1024

export type FetchOutcome =
  | 'ok'
  /** The resource fails for every client (DNS, refused, TLS). A browser transfers ~0 bytes: a measured zero. */
  | 'failed'
  /** We could not measure it (timeout, blocked address, too large). The size is unknown. */
  | 'unmeasured'

export interface FetchResult {
  outcome: FetchOutcome
  url: string
  finalUrl: string
  status: number | null
  contentType: string
  contentEncoding: string | null
  /** Raw body bytes received over the wire (compressed size if the server compressed). */
  transferBytes: number | null
  /** Decoded body (only when `keepBody` was requested). */
  body: Buffer | null
  /** First bytes of the raw body (for image header sniffing). */
  head: Buffer | null
  /** Human-readable (French) reason when the request failed. */
  error: string | null
  /** Node/OpenSSL error code, e.g. CERT_HAS_EXPIRED. */
  errorCode: string | null
}

export interface FetchOptions {
  method?: 'GET' | 'HEAD'
  keepBody?: boolean
  keepHeadBytes?: number
  timeoutMs?: number
  allowPrivate: boolean
  signal?: AbortSignal
  /** Internal: disables fetching of missing intermediate certificates (avoids recursion). */
  noAia?: boolean
}

function isPrivateIPv4(ip: string) {
  const [a, b] = ip.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
}

export function isPrivateAddress(ip: string) {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip)
  const lower = ip.toLowerCase()
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mapped) return isPrivateIPv4(mapped[1])
  return lower === '::' || lower === '::1' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower)
}

class BlockedAddressError extends Error {
  code = 'EBLOCKED'
}

/** DNS lookup that refuses private/loopback targets, so page content cannot make the server probe its own network. */
function guardedLookup(allowPrivate: boolean): net.LookupFunction {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return (callback as any)(err)
      const list = addresses as dns.LookupAddress[]
      if (!allowPrivate && list.some(a => isPrivateAddress(a.address))) {
        return (callback as any)(new BlockedAddressError(`Adresse privée refusée pour ${hostname}`))
      }
      if ((options as dns.LookupAllOptions).all) return (callback as any)(null, list)
      ;(callback as any)(null, list[0].address, list[0].family)
    })
  }
}

/*
 * Certificate trust.
 *
 * Node only trusts its bundled Mozilla roots, while browsers also trust the operating system's
 * store. Roots installed locally (antivirus HTTPS scanning such as Avast Web Shield, corporate
 * proxies) are therefore rejected by Node with "unable to verify the first certificate". We
 * trust the bundled roots plus the system store, like a browser on the same machine.
 *
 * Browsers also download intermediate certificates that a misconfigured server forgets to send
 * (Authority Information Access). We do the same, then verify the full chain normally:
 * certificate verification is never disabled.
 */
function loadTrustedRoots(): string[] {
  const roots = new Set<string>(tls.rootCertificates)
  try {
    const getCACertificates = (tls as unknown as { getCACertificates?: (type: string) => string[] }).getCACertificates
    for (const pem of getCACertificates?.('system') ?? []) roots.add(pem)
    for (const pem of getCACertificates?.('extra') ?? []) roots.add(pem)
  } catch {
    // Older Node versions: bundled roots only.
  }
  return [...roots]
}
const TRUSTED_ROOTS = loadTrustedRoots()
// Also make them the process default, so libraries using fetch() (co2.js's Green Web Foundation
// check) work behind locally installed roots too.
try {
  (tls as unknown as { setDefaultCACertificates?: (certs: string[]) => void }).setDefaultCACertificates?.(TRUSTED_ROOTS)
} catch {
  // Not supported on this Node version.
}
const defaultContext = tls.createSecureContext({ ca: TRUSTED_ROOTS })

const CHAIN_ERRORS = new Set(['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'])
const MAX_CACHED_HOSTS = 500
/** host:port -> secure context including the intermediates fetched for that host (null: none found). */
const hostContexts = new Map<string, Promise<tls.SecureContext | null>>()

function connectionKey(url: URL) {
  return `${url.hostname}:${url.port || 443}`
}

/** Reads the server's certificate (without trusting it) only to find where its issuer can be downloaded. */
function peerCertificate(url: URL, opts: FetchOptions): Promise<X509Certificate | null> {
  return new Promise(resolve => {
    const host = url.hostname.replace(/^\[|\]$/g, '')
    const socket = tls.connect({
      host, port: Number(url.port) || 443, servername: net.isIP(host) ? undefined : host,
      rejectUnauthorized: false, lookup: guardedLookup(opts.allowPrivate), timeout: 10_000,
    }, () => {
      const raw = socket.getPeerCertificate()?.raw
      socket.end()
      try { resolve(raw ? new X509Certificate(raw) : null) } catch { resolve(null) }
    })
    socket.on('error', () => resolve(null))
    socket.on('timeout', () => { socket.destroy(); resolve(null) })
  })
}

async function buildContextWithIntermediates(url: URL, opts: FetchOptions): Promise<tls.SecureContext | null> {
  let current = await peerCertificate(url, opts)
  const intermediates: string[] = []
  for (let depth = 0; current && depth < 3; depth++) {
    const issuerUrl = current.infoAccess?.match(/CA Issuers - URI:(\S+)/)?.[1]
    if (!issuerUrl || !/^https?:\/\//i.test(issuerUrl)) break
    const res = await fetchResource(issuerUrl, { allowPrivate: opts.allowPrivate, keepBody: true, timeoutMs: 8000, noAia: true })
    if (res.outcome !== 'ok' || (res.status ?? 0) >= 400 || !res.body) break
    let issuer: X509Certificate
    try { issuer = new X509Certificate(res.body) } catch { break }
    if (!current.checkIssued(issuer)) break
    // A self-signed root is never added: it must already be trusted.
    if (issuer.checkIssued(issuer)) break
    intermediates.push(issuer.toString())
    current = issuer
  }
  return intermediates.length ? tls.createSecureContext({ ca: [...TRUSTED_ROOTS, ...intermediates] }) : null
}

function contextWithIntermediates(url: URL, opts: FetchOptions) {
  const key = connectionKey(url)
  let pending = hostContexts.get(key)
  if (!pending) {
    if (hostContexts.size >= MAX_CACHED_HOSTS) hostContexts.clear()
    pending = buildContextWithIntermediates(url, opts).catch(() => null)
    hostContexts.set(key, pending)
  }
  return pending
}

const CHAIN_MESSAGE = 'la chaîne de certificats HTTPS est incomplète ou émise par une autorité non reconnue'
const ERROR_MESSAGES: Record<string, string> = {
  CERT_HAS_EXPIRED: 'le certificat HTTPS du site a expiré',
  CERT_NOT_YET_VALID: 'le certificat HTTPS du site n’est pas encore valide',
  ERR_TLS_CERT_ALTNAME_INVALID: 'le certificat HTTPS ne correspond pas à ce nom de domaine',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'le certificat HTTPS du site est auto-signé',
  SELF_SIGNED_CERT_IN_CHAIN: 'la chaîne de certificats HTTPS contient une autorité non reconnue',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: CHAIN_MESSAGE,
  UNABLE_TO_GET_ISSUER_CERT: CHAIN_MESSAGE,
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: CHAIN_MESSAGE,
  CERT_REVOKED: 'le certificat HTTPS du site a été révoqué',
  ENOTFOUND: 'nom de domaine introuvable',
  EAI_AGAIN: 'nom de domaine introuvable (DNS indisponible)',
  ECONNREFUSED: 'connexion refusée par le serveur',
  ECONNRESET: 'connexion interrompue par le serveur',
  EHOSTUNREACH: 'serveur injoignable',
  ENETUNREACH: 'réseau injoignable',
  EPROTO: 'erreur de protocole HTTPS',
}

function describeError(err: NodeJS.ErrnoException, timedOut: boolean): string {
  if (timedOut) return 'délai de réponse dépassé'
  if (err.code === 'EBLOCKED') return 'Adresse privée refusée'
  return (err.code && ERROR_MESSAGES[err.code]) || err.message
}

function decode(raw: Buffer, encoding: string | null): Buffer {
  try {
    if (encoding === 'br') return zlib.brotliDecompressSync(raw)
    if (encoding === 'gzip' || encoding === 'x-gzip') return zlib.gunzipSync(raw)
    if (encoding === 'deflate') return zlib.inflateSync(raw)
  } catch {
    // Some servers mislabel encodings; fall back to the raw bytes.
  }
  return raw
}

function classifyError(err: NodeJS.ErrnoException, timedOut: boolean): FetchOutcome {
  if (timedOut || err.code === 'EBLOCKED' || err.code === 'ETOOLARGE' || err.name === 'AbortError') return 'unmeasured'
  return 'failed'
}

function requestOnce(target: URL, opts: FetchOptions, secureContext: tls.SecureContext = defaultContext): Promise<{ res?: http.IncomingMessage; result?: FetchResult; location?: string }> {
  return new Promise(resolve => {
    const base: FetchResult = {
      outcome: 'unmeasured', url: target.href, finalUrl: target.href, status: null, contentType: '',
      contentEncoding: null, transferBytes: null, body: null, head: null, error: null, errorCode: null,
    }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return resolve({ result: { ...base, outcome: 'failed', error: 'Protocole non pris en charge' } })
    }
    const hostname = target.hostname.replace(/^\[|\]$/g, '')
    if (net.isIP(hostname) && !opts.allowPrivate && isPrivateAddress(hostname)) {
      return resolve({ result: { ...base, outcome: 'unmeasured', error: 'Adresse privée refusée' } })
    }

    const lib = target.protocol === 'https:' ? https : http
    let timedOut = false
    let tooLarge = false
    let declaredLength = NaN
    let responseMeta = { status: null as number | null, contentType: '', contentEncoding: null as string | null }
    let settled = false
    const done = (value: { result?: FetchResult; location?: string }) => { if (!settled) { settled = true; resolve(value) } }

    const req = lib.request(target, {
      method: opts.method ?? 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: '*/*',
        'Accept-Encoding': 'br, gzip, deflate',
        'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.6',
      },
      lookup: guardedLookup(opts.allowPrivate),
      signal: opts.signal,
      ...(target.protocol === 'https:' ? { secureContext } : {}),
    }, res => {
      const status = res.statusCode ?? 0
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume()
        return done({ location: new URL(res.headers.location, target).href })
      }
      const contentEncoding = (res.headers['content-encoding'] as string | undefined)?.toLowerCase().trim() || null
      const contentType = String(res.headers['content-type'] ?? '').toLowerCase()
      declaredLength = Number(res.headers['content-length'])
      responseMeta = { status, contentType, contentEncoding }
      const chunks: Buffer[] = []
      const headChunks: Buffer[] = []
      let headLength = 0
      let received = 0

      if (opts.method === 'HEAD') {
        res.resume()
        return done({
          result: {
            ...base, status, contentType, contentEncoding,
            outcome: Number.isFinite(declaredLength) ? 'ok' : 'unmeasured',
            transferBytes: Number.isFinite(declaredLength) ? declaredLength : null,
            error: Number.isFinite(declaredLength) ? null : 'Taille non communiquée par le serveur',
          },
        })
      }

      res.on('data', (chunk: Buffer) => {
        received += chunk.length
        if (opts.keepBody) chunks.push(chunk)
        if (opts.keepHeadBytes && headLength < opts.keepHeadBytes) { headChunks.push(chunk); headLength += chunk.length }
        if (received > MAX_BODY_BYTES) {
          tooLarge = true
          req.destroy(Object.assign(new Error('Ressource trop volumineuse'), { code: 'ETOOLARGE' }))
        }
      })
      res.on('end', () => {
        const raw = opts.keepBody ? Buffer.concat(chunks) : null
        done({
          result: {
            ...base, status, contentType, contentEncoding, outcome: 'ok', transferBytes: received,
            body: raw ? decode(raw, contentEncoding) : null,
            head: headChunks.length ? Buffer.concat(headChunks) : null,
          },
        })
      })
      res.on('error', err => fail(err as NodeJS.ErrnoException))
    })

    req.setTimeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS, () => {
      timedOut = true
      req.destroy(new Error('Délai dépassé'))
    })
    function fail(e: NodeJS.ErrnoException) {
      if (tooLarge && Number.isFinite(declaredLength)) {
        return done({ result: { ...base, ...responseMeta, outcome: 'ok', transferBytes: declaredLength } })
      }
      const outcome = tooLarge ? 'unmeasured' : classifyError(e, timedOut)
      done({ result: { ...base, ...responseMeta, outcome, error: tooLarge ? 'Ressource trop volumineuse' : describeError(e, timedOut), errorCode: e.code ?? null } })
    }
    req.on('error', err => fail(err as NodeJS.ErrnoException))
    req.end()
  })
}

/** Fetches a URL, following redirects, and reports the raw bytes transferred for the final response body. */
export async function fetchResource(url: string, opts: FetchOptions): Promise<FetchResult> {
  let current = new URL(url)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const known = current.protocol === 'https:' ? hostContexts.get(connectionKey(current)) : undefined
    let { result, location } = await requestOnce(current, opts, (known && await known) || defaultContext)
    // The server did not send its intermediate certificate: fetch it like a browser would, then retry once.
    if (result?.errorCode && CHAIN_ERRORS.has(result.errorCode) && current.protocol === 'https:' && !opts.noAia && !known) {
      const context = await contextWithIntermediates(current, opts)
      if (context) ({ result, location } = await requestOnce(current, opts, context))
    }
    if (result) return { ...result, url, finalUrl: current.href }
    current = new URL(location!)
  }
  return {
    outcome: 'failed', url, finalUrl: current.href, status: null, contentType: '', contentEncoding: null,
    transferBytes: 0, body: null, head: null, error: 'trop de redirections', errorCode: 'ETOOMANYREDIRECTS',
  }
}

/** Retries once when the size could not be measured (typically a transient timeout). */
export async function fetchWithRetry(url: string, opts: FetchOptions): Promise<FetchResult> {
  const first = await fetchResource(url, opts)
  if (first.outcome !== 'unmeasured' || first.error?.includes('privée') || opts.signal?.aborted) return first
  return fetchResource(url, opts)
}

/** Minimal concurrency limiter. */
export function createLimiter(max: number) {
  let active = 0
  const queue: (() => void)[] = []
  const next = () => {
    if (active >= max || queue.length === 0) return
    active++
    queue.shift()!()
  }
  return function limit<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(() => task().then(resolve, reject).finally(() => { active--; next() }))
      next()
    })
  }
}
