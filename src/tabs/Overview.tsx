import { useState } from 'react'
import { annualKg, GRID_INTENSITY, KG_CO2_PER_TREE, KWH_PER_GB, RENEWABLE_INTENSITY, treesFor } from '../../shared/carbon'
import { bytesToMo, formatBytes, formatDateTime, formatGrams, formatNumber, formatPercent } from '../../shared/format'
import type { Analysis, BreakdownKey, HistoryItem } from '../../shared/types'
import { Icon, iconUrl, Metric, PanelHeading } from '../ui'
import { TONE_LABEL } from './Recommendations'

/** Breakdown colours, shared with the page details tab. */
export const BREAKDOWN: Record<BreakdownKey, { label: string; color: string }> = {
  images: { label: 'Images', color: '#315f49' },
  javascript: { label: 'JavaScript', color: '#76a886' },
  css: { label: 'CSS', color: '#b6d2bc' },
  fonts: { label: 'Polices', color: '#a96f20' },
  html: { label: 'HTML', color: '#d8c38f' },
  media: { label: 'Vidéo et audio', color: '#102f25' },
  other: { label: 'Autres', color: '#c9cfc7' },
}

export function breakdownRows(a: Analysis) {
  return (Object.entries(a.breakdown) as [BreakdownKey, number][])
    .filter(([, bytes]) => bytes > 0)
    .sort((x, y) => y[1] - x[1])
    .map(([key, bytes]) => ({ key, bytes, share: a.bytes ? bytes / a.bytes : 0, ...BREAKDOWN[key] }))
}

export function cleanerThanText(a: Analysis) {
  return a.estimate.cleanerThanIsUpperBound ? 'plus lourde que la moitié des pages web' : `plus propre que ${formatPercent(a.estimate.cleanerThan)} des pages web`
}

interface Props {
  analysis: Analysis
  cached: boolean
  previous: HistoryItem | null
  monthlyViews: number
  onTrafficChange: (views: number) => void
  onRerun: () => void
  onShowMethod: () => void
  onShowHistory: () => void
}

export default function Overview({ analysis: a, cached, previous, monthlyViews, onTrafficChange, onRerun, onShowMethod, onShowHistory }: Props) {
  const [copied, setCopied] = useState(false)
  const kgNow = annualKg(a.estimate.grams, monthlyViews)
  const kgAfter = annualKg(a.target.grams, monthlyViews)
  const change = previous ? a.estimate.grams / previous.grams - 1 : null
  const rows = breakdownRows(a)
  const recCount = a.recommendations.length

  async function copyLink() {
    await navigator.clipboard.writeText(`${location.origin}/r/${a.id}`)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return <section id="overview" className="results-section anchor-section tab-panel">
    <div className="result-heading">
      <div><span className="demo-label">Analyse du {formatDateTime(a.analyzedAt)}</span><h2>Vue d’ensemble</h2><p>{a.title} · {a.url}</p></div>
      <div className="result-actions">
        <button className="text-button" onClick={onShowMethod}><Icon name="info" size={16}/> Comprendre le calcul</button>
        <button className="secondary-button compact-button" onClick={onRerun}><Icon name="refresh" size={15}/>Relancer</button>
        <button className="secondary-button compact-button" onClick={copyLink}><Icon name="link" size={15}/>{copied ? 'Lien copié' : 'Copier le lien'}</button>
        <button className="secondary-button compact-button" onClick={() => window.print()}><Icon name="download" size={15}/>Exporter le PDF</button>
      </div>
    </div>

    {cached && <p className="cached-note"><Icon name="info" size={14}/>Résultat enregistré, mesuré il y a moins de 7 jours. « Relancer » mesure la page à nouveau.</p>}
    {change !== null && <p className="run-outcome"><Icon name={Math.abs(change) < 0.005 ? 'check' : 'trend'} size={14}/>
      {Math.abs(change) < 0.005 ? 'Émissions stables' : `Émissions ${change < 0 ? 'en baisse' : 'en hausse'} de ${formatPercent(Math.abs(change))}`} depuis l’analyse du {formatDateTime(previous!.analyzedAt)}. <button className="inline-link" onClick={onShowHistory}>Voir l’historique</button>
    </p>}

    <div className="metrics-grid">
      <Metric featured nature="Estimé" label="CO₂e par vue" value={formatGrams(a.estimate.grams)} unit="g" hint={<><span className={`rating-badge rating-${a.estimate.rating.replace('+', 'plus')}`}>{a.estimate.rating}</span> {cleanerThanText(a)}</>}/>
      <Metric nature="Estimé" label="Émissions annuelles" value={formatNumber(kgNow, kgNow >= 10 ? 0 : 1)} unit="kg / an" hint={<label className="traffic-input">pour <span className="print-only">{formatNumber(monthlyViews, 0)}</span><input value={monthlyViews} inputMode="numeric" onChange={e => onTrafficChange(Number(e.target.value.replace(/\D/g, '')) || 0)} aria-label="Nombre de vues mensuelles"/> vues / mois</label>}/>
      <Metric nature="Mesuré" label="Poids de la page" value={formatNumber(bytesToMo(a.bytes), 2)} unit="Mo" hint={`${a.requests} requêtes · première visite`}/>
      <Metric nature="Estimé" label="Énergie par vue" value={formatNumber(a.estimate.energyKWh * 1000, 3)} unit="Wh" hint={a.greenHosting ? 'Hébergeur vert vérifié' : a.greenHosting === false ? 'Hébergeur non vert' : 'Hébergement non vérifié'}/>
      <Metric nature="Estimé" label="Réduction potentielle" value={`− ${formatNumber(a.target.reduction * 100, 0)}`} unit="%" hint={<><span className="positive">{recCount} action{recCount > 1 ? 's' : ''}</span> identifiée{recCount > 1 ? 's' : ''}</>}/>
    </div>

    <div className="insights-grid">
      <article className="panel impact-panel">
        <PanelHeading number="01" title="Répartition du poids transféré" subtitle={`${formatBytes(a.bytes)} transférés · ${formatPercent(a.bytes ? a.thirdPartyBytes / a.bytes : 0)} depuis d’autres domaines`} nature="Mesuré"/>
        <div className="stacked-bar">{rows.map(r => <span key={r.key} style={{ width: `${r.share * 100}%`, background: r.color }}/>)}</div>
        <div className="breakdown-list">{rows.map(r => <div key={r.key}><span className="legend-dot" style={{ background: r.color }}/><span>{r.label}</span><strong>{formatBytes(r.bytes)}</strong><small>{formatPercent(r.share)}</small></div>)}</div>
      </article>
      <article className="panel opportunity-panel">
        <PanelHeading number="02" title="Potentiel d’amélioration" subtitle="Après les optimisations chiffrées" nature="Estimé"/>
        <div className="potential-visual"><div><span>Actuel</span><strong>{formatGrams(a.estimate.grams)}</strong><small>g CO₂e / vue</small></div><Icon name="arrow"/><div className="future"><span>Objectif</span><strong>{formatGrams(a.target.grams)}</strong><small>g CO₂e / vue</small></div></div>
        <div className="saving-row"><span><Icon name="leaf" size={16}/> Gain annuel estimé</span><strong>{formatNumber(kgNow - kgAfter, kgNow - kgAfter >= 10 ? 0 : 1)} kg CO₂e</strong></div>
      </article>
    </div>

    <TreesPanel kgNow={kgNow} kgAfter={kgAfter} monthlyViews={monthlyViews}/>
    <PrintAppendix analysis={a}/>
  </section>
}

/* ---------- Trees: yearly emissions drawn as a forest ---------- */

const MAX_DRAWN = 60

/** Smallest round scale (0.001, 0.002, 0.005 … 1, 2, 5 … trees per drawing) that fits at most 60 drawings. */
function treeScale(trees: number) {
  for (let power = -4; power <= 6; power++) {
    for (const step of [1, 2, 5]) {
      const unit = step * 10 ** power
      if (trees / unit <= MAX_DRAWN) return unit
    }
  }
  return Math.ceil(trees / MAX_DRAWN)
}

function unitText(unit: number) {
  if (unit === 1) return '1 arbre'
  if (unit > 1) return `${formatNumber(unit, 0)} arbres`
  const kg = unit * KG_CO2_PER_TREE
  return `${formatNumber(unit, Math.ceil(-Math.log10(unit) - 1e-9))} arbre (${formatNumber(kg, kg >= 1 ? 0 : 2)} kg de CO₂)`
}

const treeText = (trees: number) => formatNumber(trees, trees >= 10 ? 0 : trees >= 1 ? 1 : 2)
const everyYears = (trees: number) => trees > 0 && trees < 0.5 ? `soit 1 arbre tous les ${formatNumber(1 / trees, 0)} ans` : null

/** One tree picture: grey; dark part = still needed after optimisation, light part = saved. */
function Tree({ needed, saved }: { needed: number; saved: number }) {
  const a = needed * 100, b = (needed + saved) * 100
  return <span className="tree" style={{ ['--tree' as string]: `url("${iconUrl('tree')}")`, background: `linear-gradient(to right, #315f49 ${a}%, #9fd37c ${a}% ${b}%, #e6ebe4 ${b}%)` }}/>
}

/**
 * Trees to plant to absorb one year of the page's emissions (US EPA: 60 kg CO₂ per urban tree grown
 * for 10 years), today and after the recommendations. Partly filled drawings show fractions.
 */
function TreesPanel({ kgNow, kgAfter, monthlyViews }: { kgNow: number; kgAfter: number; monthlyViews: number }) {
  const now = treesFor(kgNow)
  const after = Math.min(treesFor(kgAfter), now)
  const saved = now - after
  const unit = treeScale(now)
  const drawn = Math.max(Math.ceil(now / unit - 1e-9), 1)

  return <article className="panel trees-panel">
    <PanelHeading number="03" title="Votre empreinte en arbres" subtitle={`Pour ${formatNumber(monthlyViews, 0)} vues par mois, sur un an`} nature="Estimé"/>
    <div className="trees-figures">
      <div><span>Aujourd’hui</span><strong>{treeText(now)}</strong><small>arbres à planter pour absorber une année d’émissions ({formatNumber(kgNow, kgNow >= 10 ? 0 : 1)} kg CO₂e){everyYears(now) && <><br/>{everyYears(now)}</>}</small></div>
      <div className="future"><span>Après les optimisations</span><strong>{treeText(after)}</strong><small>arbres ({formatNumber(kgAfter, kgAfter >= 10 ? 0 : 1)} kg CO₂e){everyYears(after) && <><br/>{everyYears(after)}</>}</small></div>
      <div className="saved"><span>Gain chaque année</span><strong>{treeText(saved)}</strong><small>arbres qu’il n’est plus nécessaire de planter ({formatNumber(kgNow - kgAfter, kgNow - kgAfter >= 10 ? 0 : 1)} kg CO₂e)</small></div>
    </div>
    <div className="trees-forest" role="img" aria-label={`${treeText(now)} arbres aujourd’hui, dont ${treeText(saved)} évités par les optimisations`}>
      {Array.from({ length: drawn }, (_, i) => {
        const needed = Math.min(Math.max(after / unit - i, 0), 1)
        const total = Math.min(Math.max(now / unit - i, 0), 1)
        return <Tree key={i} needed={needed} saved={total - needed}/>
      })}
    </div>
    <p className="trees-legend">
      <span><i className="tree-dot"/>Encore nécessaires après les optimisations</span>
      <span><i className="tree-dot saved"/>Évités grâce aux optimisations</span>
      <strong>1 dessin = {unitText(unit)}</strong>
    </p>
    <p className="trees-source">1 arbre = {KG_CO2_PER_TREE} kg de CO₂ captés par un jeune arbre urbain planté et cultivé pendant 10 ans (US EPA, Greenhouse Gas Equivalencies Calculator).</p>
  </article>
}

/* ---------- PDF only: action plan and method, so the exported report stands on its own ---------- */

function PrintAppendix({ analysis: a }: { analysis: Analysis }) {
  return <div className="print-only print-appendix">
    <article className="panel print-plan">
      <PanelHeading number="04" title="Plan d’action" subtitle={a.recommendations.length ? `${a.recommendations.length} action${a.recommendations.length > 1 ? 's' : ''}, de la plus utile à la moins utile` : 'Aucune action nécessaire'} nature="Estimé"/>
      {a.recommendations.length > 0 && <table>
        <thead><tr><th>Action</th><th>Gain</th><th>CO₂e évité / vue</th><th>Priorité</th></tr></thead>
        <tbody>{a.recommendations.map(r => <tr key={r.id}>
          <td><strong>{r.title}</strong><span>{r.action}</span></td>
          <td>{r.savingBytes != null ? formatBytes(r.savingBytes) : 'à évaluer'}</td>
          <td>{r.co2SavingPerView != null ? `${formatGrams(r.co2SavingPerView)} g` : '—'}</td>
          <td>{TONE_LABEL[r.tone]}</td>
        </tr>)}</tbody>
      </table>}
    </article>
    <article className="panel print-method">
      <PanelHeading number="05" title="Méthode de calcul" subtitle="Modèle Sustainable Web Design v4"/>
      <ol>
        <li>Mesure : {formatBytes(a.bytes)} transférés lors d’une première visite, mesurés dans {a.engine}.</li>
        <li>Énergie : octets ÷ 1024³ × {formatNumber(KWH_PER_GB, 2)} kWh par Go.</li>
        <li>CO₂ : énergie × {GRID_INTENSITY} g/kWh{a.greenHosting ? ` ; la part des centres de données à ${formatNumber(RENEWABLE_INTENSITY, 1)} g/kWh (hébergeur vert)` : ''}.</li>
        <li>Par an : grammes par vue × vues par mois × 12 ; arbres : kg ÷ {KG_CO2_PER_TREE}.</li>
      </ol>
      {a.warnings.length > 0 && <p className="print-warnings">À noter : {a.warnings.join(' ')}</p>}
      <p className="print-source">Estimation pour comparer et prioriser, pas un bilan carbone réglementaire. Rapport en ligne : {location.origin}/r/{a.id}</p>
    </article>
  </div>
}
