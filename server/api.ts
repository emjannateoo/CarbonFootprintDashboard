import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect, Plugin } from 'vite'
import type { AnalysisStreamEvent } from '../shared/types'
import { AnalysisError, analyzePage, normaliseUrl } from './analyze'
import { deleteAnalysis, findRecent, getAnalysis, listHistory, saveAnalysis } from './store'

/**
 * HTTP API, added to the Vite server as a plugin (Vite runs the app in Figma Make and locally,
 * so the interface and the API start together with `pnpm dev` or `pnpm preview`).
 *
 *   POST   /api/analyze          { url, force? }  → application/x-ndjson: `progress` events, then `result` or `error`.
 *                                 A result less than 7 days old is returned from the database unless `force` is true.
 *   GET    /api/analyses/:id     a saved analysis (shareable link /r/:id in the interface)
 *   DELETE /api/analyses/:id     removes it from the history
 *   GET    /api/history          saved analyses, newest first
 *
 * Environment:
 *   CARBONSCOPE_ALLOW_PRIVATE_HOSTS  "1" to allow localhost / private IPs (local testing only)
 *   CARBONSCOPE_GREEN_CHECK          "0" to skip the Green Web Foundation check
 *   CARBONSCOPE_DB                   SQLite file (default .carbonscope/carbonscope.db)
 */

const MAX_BODY = 4096

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

function readJson(req: IncomingMessage): Promise<{ url?: unknown; force?: unknown }> {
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

async function analyze(req: IncomingMessage, res: ServerResponse) {
  let body
  try {
    body = await readJson(req)
  } catch (err) {
    return sendJson(res, 400, { type: 'error', message: (err as Error).message })
  }

  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' })
  const send = (event: AnalysisStreamEvent) => { if (!res.writableEnded) res.write(`${JSON.stringify(event)}\n`) }
  const controller = new AbortController()
  res.on('close', () => { if (!res.writableFinished) controller.abort() })

  try {
    const url = typeof body.url === 'string' ? body.url : ''
    const cached = body.force === true ? null : findRecent(normaliseUrl(url).href)
    if (cached) {
      send({ type: 'result', analysis: cached, cached: true })
    } else {
      const analysis = await analyzePage(url, {
        allowPrivate: process.env.CARBONSCOPE_ALLOW_PRIVATE_HOSTS === '1',
        signal: controller.signal,
        onStage: stage => send({ type: 'progress', stage }),
      })
      saveAnalysis(analysis)
      send({ type: 'result', analysis, cached: false })
    }
  } catch (err) {
    if (!(err instanceof AnalysisError)) console.error('[carbonscope] analysis failed', err)
    send({ type: 'error', message: err instanceof AnalysisError ? err.message : 'L’analyse a échoué à cause d’une erreur interne.' })
  }
  res.end()
}

async function route(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const path = req.url?.split('?')[0] ?? ''
  if (path === '/api/analyze' && req.method === 'POST') { await analyze(req, res); return true }
  if (path === '/api/history' && req.method === 'GET') { sendJson(res, 200, listHistory()); return true }
  const match = /^\/api\/analyses\/([\w-]+)$/.exec(path)
  if (match && req.method === 'GET') {
    const analysis = getAnalysis(match[1])
    sendJson(res, analysis ? 200 : 404, analysis ?? { message: 'Analyse introuvable.' })
    return true
  }
  if (match && req.method === 'DELETE') { sendJson(res, deleteAnalysis(match[1]) ? 200 : 404, {}); return true }
  if (path.startsWith('/api/')) { sendJson(res, 404, { message: 'Route inconnue.' }); return true }
  return false
}

function middleware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    route(req, res).then(handled => { if (!handled) next() }).catch(err => {
      console.error('[carbonscope]', err)
      if (!res.headersSent) sendJson(res, 500, { message: 'Erreur interne.' })
      else res.end()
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
