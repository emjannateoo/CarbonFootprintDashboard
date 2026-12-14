import type { Analysis, AnalysisStage, AnalysisStreamEvent, HistoryItem } from '../shared/types'

// Calls to the analysis API (server/api.ts).

/** Runs an analysis; the server streams progress events (one JSON object per line), then the result. */
export async function runAnalysis(url: string, force: boolean, onStage: (stage: AnalysisStage) => void, signal: AbortSignal) {
  const response = await fetch('/api/analyze', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, force }), signal,
  })
  if (!response.body) throw new Error('Le service d’analyse ne répond pas.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines.filter(Boolean)) {
      const event = JSON.parse(line) as AnalysisStreamEvent
      if (event.type === 'progress') onStage(event.stage)
      else if (event.type === 'error') throw new Error(event.message)
      else return { analysis: event.analysis, cached: event.cached }
    }
  }
  throw new Error('L’analyse s’est interrompue avant la fin.')
}

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(response.status === 404 ? 'Analyse introuvable.' : 'Le service d’analyse ne répond pas.')
  return response.json()
}

export const getAnalysis = (id: string) => fetch(`/api/analyses/${encodeURIComponent(id)}`).then(r => json<Analysis>(r))
export const getHistory = () => fetch('/api/history').then(r => json<HistoryItem[]>(r))
export const deleteAnalysis = (id: string) => fetch(`/api/analyses/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(r => json<object>(r))
