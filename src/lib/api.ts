import type { Analysis, AnalysisProgress, AnalysisStreamEvent } from '../types/analysis'

/** Calls the backend and streams progress until the analysis result (or error) arrives. */
export async function runAnalysis(url: string, onProgress: (p: AnalysisProgress) => void, signal?: AbortSignal): Promise<Analysis> {
  let response: Response
  try {
    response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal,
    })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    throw new Error('Le service d’analyse est injoignable. Vérifiez que le serveur est démarré.')
  }
  if (!response.ok || !response.body) {
    const detail = await response.json().catch(() => null) as { message?: string } | null
    throw new Error(detail?.message ?? (response.status === 404
      ? 'Le service d’analyse n’est pas disponible sur ce déploiement.'
      : `Le service d’analyse a répondu avec une erreur (${response.status}).`))
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    buffer += decoder.decode(value, { stream: !done })
    let newline: number
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (!line) continue
      const event = JSON.parse(line) as AnalysisStreamEvent
      if (event.type === 'progress') onProgress(event.progress)
      else if (event.type === 'result') return event.analysis
      else throw new Error(event.message)
    }
    if (done) break
  }
  throw new Error('L’analyse s’est interrompue avant la fin.')
}
