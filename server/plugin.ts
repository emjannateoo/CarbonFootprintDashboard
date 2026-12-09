import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect, Plugin } from 'vite'
import type { AnalysisStreamEvent } from '../src/types/analysis'
import { AnalysisError, analyzeSite } from './analyze'
import { handleLive } from './live'

/**
 * Backend API, mounted on the Vite dev and preview servers.
 *
 *   POST /api/analyze  { "url": "https://example.com" }
 *   → 200 application/x-ndjson, one AnalysisStreamEvent per line:
 *     progress events while crawling, then a single `result` or `error` event.
 *
 *   /api/live/*        live view tracking, see server/live.ts
 *
 * Environment:
 *   CARBONSCOPE_MAX_PAGES            pages analyzed per site (default 10, max 50)
 *   CARBONSCOPE_ALLOW_PRIVATE_HOSTS  "1" to allow localhost / private IPs (local testing only)
 */
const MAX_BODY = 4096

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY) { reject(new AnalysisError('Requête trop volumineuse.')); req.destroy(); return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch { reject(new AnalysisError('Requête invalide.')) }
    })
    req.on('error', reject)
  })
}

async function handleAnalyze(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') {
    res.statusCode = 405
    res.setHeader('Allow', 'POST')
    return res.end()
  }

  let url: unknown
  try {
    url = ((await readJson(req)) as { url?: unknown }).url
  } catch (err) {
    res.statusCode = 400
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    return res.end(JSON.stringify({ type: 'error', message: (err as Error).message }))
  }

  res.statusCode = 200
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Accel-Buffering', 'no')
  const send = (event: AnalysisStreamEvent) => { if (!res.writableEnded) res.write(`${JSON.stringify(event)}\n`) }

  const controller = new AbortController()
  res.on('close', () => { if (!res.writableFinished) controller.abort() })

  const maxPages = Math.min(Math.max(Number(process.env.CARBONSCOPE_MAX_PAGES) || 10, 1), 50)
  try {
    if (typeof url !== 'string') throw new AnalysisError('Saisissez l’adresse du site à analyser.')
    const analysis = await analyzeSite(url, {
      maxPages,
      allowPrivate: process.env.CARBONSCOPE_ALLOW_PRIVATE_HOSTS === '1',
      signal: controller.signal,
      onProgress: progress => send({ type: 'progress', progress }),
    })
    send({ type: 'result', analysis })
  } catch (err) {
    const message = err instanceof AnalysisError ? err.message : 'L’analyse a échoué à cause d’une erreur interne.'
    if (!(err instanceof AnalysisError)) console.error('[carbonscope] analysis failed', err)
    send({ type: 'error', message })
  }
  res.end()
}

function middleware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    const path = req.url?.split('?')[0]
    if (path?.startsWith('/api/live/') && handleLive(req, res, path)) return
    if (path !== '/api/analyze') return next()
    handleAnalyze(req, res).catch(err => {
      console.error('[carbonscope]', err)
      if (!res.headersSent) res.statusCode = 500
      res.end()
    })
  }
}

export function carbonScopeApi(): Plugin {
  return {
    name: 'carbonscope-api',
    configureServer(server) { server.middlewares.use(middleware()) },
    configurePreviewServer(server) { server.middlewares.use(middleware()) },
  }
}
