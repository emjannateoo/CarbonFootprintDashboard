import { useState } from 'react'
import { formatBytes, formatDateTime, formatGrams, formatNumber } from '../../shared/format'
import { METHOD_VERSION, type HistoryItem } from '../../shared/types'
import { Icon } from '../ui'

interface Props {
  items: HistoryItem[] | null
  onShow: (id: string) => void
  onDelete: (id: string) => void
  onNewAnalysis: () => void
}

/** Saved analyses grouped by address, newest first, with the change since the previous measurement. */
export default function History({ items, onShow, onDelete, onNewAnalysis }: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const toggle = (url: string) => setExpanded(prev => { const next = new Set(prev); if (!next.delete(url)) next.add(url); return next })

  const groups = new Map<string, HistoryItem[]>()
  for (const item of items ?? []) groups.set(item.url, [...(groups.get(item.url) ?? []), item])

  return <section id="history" className="history-section tab-panel">
    <div className="history-banner">
      <div className="history-icon"><Icon name="history"/></div>
      <div><h3>Suivez vos progrès dans le temps</h3><p>Relancez une analyse après vos optimisations pour mesurer leur effet réel. Les analyses sont enregistrées sur le serveur et gardent leur lien de partage.</p></div>
      <button className="secondary-button" onClick={onNewAnalysis}>Nouvelle analyse <Icon name="arrow" size={15}/></button>
    </div>
    {items === null ? <p className="history-empty">Chargement…</p>
      : groups.size === 0 ? <p className="history-empty">Aucune analyse enregistrée pour le moment.</p>
      : <div className="history-list">{[...groups].map(([url, entries], index) => {
        const open = expanded.has(url)
        const panelId = `history-site-${index}`
        return <article key={url} className={`history-site ${open ? 'open' : ''}`}>
          <h3><button className="history-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => toggle(url)}>
            <span className="history-url"><strong>{url}</strong><small>Dernière analyse : {formatDateTime(entries[0].analyzedAt)}</small></span>
            <span className="history-stats"><span>{entries.length} analyse{entries.length > 1 ? 's' : ''}</span><span>{formatGrams(entries[0].grams)} g · {entries[0].rating}</span></span>
            <Icon name="chevron" size={17}/>
          </button></h3>
          {open && <div className="history-body" id={panelId}>
            <div className="change-scroll"><table className="change-table">
              <thead><tr><th>Date</th><th>Note</th><th>g CO₂e / vue</th><th>Poids</th><th>Écart</th><th/></tr></thead>
              <tbody>{entries.map((entry, i) => {
                const previous = entries.slice(i + 1).find(p => p.methodVersion === entry.methodVersion)
                const diff = previous ? entry.grams / previous.grams - 1 : null
                return <tr key={entry.id}>
                  <td>{formatDateTime(entry.analyzedAt)}</td>
                  <td>{entry.methodVersion === METHOD_VERSION ? <span className={`rating-badge rating-${entry.rating.replace('+', 'plus')}`}>{entry.rating}</span> : 'ancienne méthode'}</td>
                  <td className="mono">{formatGrams(entry.grams)}</td>
                  <td className="mono">{formatBytes(entry.bytes)}</td>
                  <td className={`mono ${diff === null || Math.abs(diff) < 0.005 ? '' : diff < 0 ? 'positive' : 'negative'}`}>
                    {diff === null ? 'référence' : Math.abs(diff) < 0.005 ? 'stable' : `${diff > 0 ? '+' : '−'} ${formatNumber(Math.abs(diff) * 100, 0)} %`}
                  </td>
                  <td><button className="inline-link" onClick={() => onShow(entry.id)}>Afficher</button>{' '}
                    <button className="inline-link" onClick={() => { if (confirm('Supprimer cette analyse de l’historique ?')) onDelete(entry.id) }} aria-label="Supprimer"><Icon name="trash" size={13}/></button></td>
                </tr>
              })}</tbody>
            </table></div>
            <p className="history-footnote">L’écart compare les émissions par vue avec l’analyse précédente de la même adresse et de la même méthode.</p>
          </div>}
        </article>
      })}</div>}
  </section>
}
