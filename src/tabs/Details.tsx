import { formatBytes, formatGrams, formatNumber, formatPercent, bytesToMo } from '../../shared/format'
import type { Analysis } from '../../shared/types'
import { Icon } from '../ui'
import { breakdownRows, cleanerThanText } from './Overview'

const RATINGS = ['A+', 'A', 'B', 'C', 'D', 'E', 'F']
const RATING_COLOR: Record<string, string> = { 'A+': '#2f8f4e', A: '#5aa055', B: '#94b84a', C: '#d2b43f', D: '#d98c36', E: '#c8623a', F: '#a9493e' }

/** Donut of the transferred bytes by resource type, drawn in SVG (one circle per slice). */
function Donut({ analysis }: { analysis: Analysis }) {
  const r = 58
  const length = 2 * Math.PI * r
  let offset = 0
  return <svg viewBox="0 0 160 160" width="100%" height="100%" aria-hidden="true">
    {breakdownRows(analysis).map(row => {
      const dash = row.share * length
      const circle = <circle key={row.key} cx="80" cy="80" r={r} fill="none" stroke={row.color} strokeWidth="20"
        strokeDasharray={`${Math.max(dash - 1.5, 0)} ${length}`} strokeDashoffset={-offset} transform="rotate(-90 80 80)"/>
      offset += dash
      return circle
    })}
  </svg>
}

/** Everything measured on the page: score, rating scale, weight by type, measurement facts and warnings. */
export default function Details({ analysis: a }: { analysis: Analysis }) {
  const rows = breakdownRows(a)
  return <section id="page-detail" className="anchor-section page-detail tab-panel">
    <div className="detail-top">
      <div><span className="section-kicker">Page analysée</span><h2>{a.title}</h2><p>{a.url}</p></div>
      <a className="secondary-button" href={a.url} target="_blank" rel="noopener noreferrer">Ouvrir la page <Icon name="external" size={15}/></a>
    </div>
    <div className="detail-grid">
      <article className="detail-score">
        <span>Impact estimé</span>
        <strong>{formatGrams(a.estimate.grams)}<small> g CO₂e</small></strong>
        <p>par consultation · {a.requests} requêtes · {formatBytes(a.thirdPartyBytes)} de services tiers</p>
        <div className="rating-scale">{RATINGS.map(r => <span key={r} className={r === a.estimate.rating ? 'current' : ''} style={{ background: RATING_COLOR[r] }}>{r}</span>)}</div>
        <small>Note {a.estimate.rating} : {cleanerThanText(a)}.</small>
        {a.warnings.slice(1).map(w => <small key={w} className="detail-warning"><Icon name="warning" size={13}/> {w}</small>)}
      </article>
      <article className="resource-card">
        <div className="donut-wrap">
          <Donut analysis={a}/>
          <div><strong>{formatNumber(bytesToMo(a.bytes), 2)}</strong><small>Mo</small></div>
        </div>
        <div className="resource-legend"><h3>Ressources transférées</h3>{rows.map(r => <p key={r.key}><span><i style={{ background: r.color }}/>{r.label}</span><strong>{formatBytes(r.bytes)} · {formatPercent(r.share)}</strong></p>)}</div>
      </article>
    </div>

    <article className="panel" style={{ marginTop: 16 }}>
      <dl className="facts">
        <div><dt>Adresse demandée</dt><dd>{a.requestedUrl}</dd></div>
        <div><dt>Adresse finale</dt><dd>{a.url}</dd></div>
        <div><dt>Navigateur de mesure</dt><dd>{a.engine}</dd></div>
        <div><dt>Durée de l’analyse</dt><dd>{formatNumber(a.durationMs / 1000, 1)} s</dd></div>
        <div><dt>Octets transférés</dt><dd>{formatNumber(a.bytes, 0)} octets</dd></div>
        <div><dt>Requêtes</dt><dd>{a.requests}{a.unmeasuredRequests > 0 ? ` (${a.unmeasuredRequests} non comptées)` : ''}</dd></div>
        <div><dt>Hébergement</dt><dd>{a.greenHosting ? 'Vert (Green Web Foundation)' : a.greenHosting === false ? 'Non vert (Green Web Foundation)' : 'Non vérifié'}</dd></div>
        <div><dt>Scénario</dt><dd>{a.warnings[0]?.replace(/^Scénario de mesure : /, '')}</dd></div>
      </dl>
    </article>
  </section>
}
