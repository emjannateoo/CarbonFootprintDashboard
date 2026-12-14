import { useState } from 'react'
import { formatBytes, formatDateTime, formatGrams, formatNumber } from '../../shared/format'
import type { Analysis, Recommendation, RecommendationKind } from '../../shared/types'
import { Icon, type IconName } from '../ui'

const ICON: Record<RecommendationKind, IconName> = { image: 'image', video: 'video', compression: 'zip', 'unused-code': 'code', font: 'font', 'third-party': 'plug', hosting: 'leaf' }
export const TONE_LABEL: Record<Recommendation['tone'], string> = { high: 'Priorité haute', medium: 'Priorité moyenne', review: 'À évaluer' }
const VISIBLE = 3

export default function Recommendations({ analysis: a }: { analysis: Analysis }) {
  const [showAll, setShowAll] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const recs = a.recommendations

  return <section id="recommendations" className="anchor-section recommendations-section tab-panel">
    <div className="recommendations-header">
      <div><span className="section-kicker">Plan d’action</span><h2>Les améliorations à plus fort impact</h2><p>Chaque recommandation part d’une mesure faite sur la page le {formatDateTime(a.analyzedAt)}.</p></div>
      <div className="recommendation-summary"><strong>− {formatNumber(a.target.reduction * 100, 0)} %</strong><span>de réduction potentielle</span></div>
    </div>
    {recs.length === 0 && <p className="recommendations-empty">Aucune optimisation importante n’a été détectée sur cette page.</p>}
    <div className="recommendations-list">{(showAll ? recs : recs.slice(0, VISIBLE)).map((rec, index) => {
      const open = openId === rec.id
      return <article className="recommendation" key={rec.id}>
        <div className="recommendation-index">{String(index + 1).padStart(2, '0')}</div>
        <div className="resource-icon"><Icon name={ICON[rec.kind]} size={22}/></div>
        <div className="recommendation-body">
          <div className="recommendation-meta"><span className={`rec-priority ${rec.tone}`}>{TONE_LABEL[rec.tone]}</span></div>
          <h3>{rec.title}</h3>
          <div className="resource-name">{rec.resource}</div>
          <dl><div><dt>Constat</dt><dd>{rec.finding}</dd></div><div><dt>Action suggérée</dt><dd>{rec.action}</dd></div></dl>
          <div className="recommendation-footer">
            <div className="before-after"><span><small>Avant</small>{rec.beforeBytes === null ? '—' : formatBytes(rec.beforeBytes)}</span><Icon name="arrow" size={16}/><span><small>Après</small>{rec.afterBytes === null ? '—' : formatBytes(rec.afterBytes)}</span></div>
            <div className="saving"><small>Économie estimée</small><strong>{rec.savingBytes === null ? (rec.co2SavingPerView === null ? 'À mesurer' : '—') : `− ${formatBytes(rec.savingBytes)}`}</strong><span>{rec.co2SavingPerView === null ? '' : `− ${formatGrams(rec.co2SavingPerView)} g CO₂e / vue`}</span></div>
            <div className="effort"><small>Effort</small><strong>{rec.effort}</strong></div>
            <button className="details-button" aria-expanded={open} onClick={() => setOpenId(open ? null : rec.id)}>{open ? 'Masquer le détail' : 'Voir le détail'} <Icon name="chevron" size={15}/></button>
          </div>
          {open && <div className="recommendation-details">
            <p><strong>Base du calcul :</strong> {rec.basis ?? 'aucune économie chiffrée : l’effet dépend du code du site et doit être mesuré après modification.'}</p>
          </div>}
        </div>
      </article>
    })}</div>
    {recs.length > VISIBLE && <button className="show-more" onClick={() => setShowAll(v => !v)}>{showAll ? 'Afficher moins de recommandations' : `Afficher les ${recs.length - VISIBLE} autres recommandations`} <Icon name="arrow" size={16}/></button>}
  </section>
}

