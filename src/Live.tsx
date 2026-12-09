import { useMemo, useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Analysis } from './types/analysis'
import { LIVE_ACTIVE_SECONDS, LIVE_WINDOW_MINUTES, normalizeHost } from './types/live'
import { formatDateTime, formatNumber, UNAVAILABLE } from './lib/format'
import { countViews, emissions, resetLive, sendTestView, useLive, viewCost } from './lib/live'

const RATE_MINUTES = 5
const TOP_PAGES = 10

/** "0,42" g below 1 kg, "1,25" kg above. */
function mass(grams: number | null): { value: string; unit: string } {
  if (grams === null) return { value: UNAVAILABLE, unit: '' }
  return grams >= 1000 ? { value: formatNumber(grams / 1000, 2), unit: 'kg CO₂e' } : { value: formatNumber(grams, 2), unit: 'g CO₂e' }
}

function clock(t: number) {
  return new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
}

function ago(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `il y a ${seconds} s`
  if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)} min`
  return `il y a ${Math.floor(seconds / 3600)} h`
}

function LiveMetric({ label, nature, value, unit, hint, featured }: { label: string; nature: 'Estimé' | 'Mesuré'; value: string; unit: string; hint: ReactNode; featured?: boolean }) {
  const unavailable = value === UNAVAILABLE
  return <article className={`metric ${featured ? 'metric-featured' : ''}`}>
    <div className="metric-label">{label} <span className="estimate">{nature}</span></div>
    <div className={`metric-value ${unavailable ? 'metric-unavailable' : ''}`}>{value}{!unavailable && <small>{unit}</small>}</div>
    <div className="metric-hint">{hint}</div>
  </article>
}

export default function LivePanel({ analysis }: { analysis: Analysis }) {
  const host = normalizeHost(analysis.host)
  const { snapshot, status } = useLive(host)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const cost = useMemo(() => viewCost(analysis), [analysis])

  const origin = window.location.origin
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
  const snippet = `<script defer src="${origin}/api/live/tracker.js"></script>`

  const series = useMemo(() => {
    if (!snapshot) return []
    const byMinute = new Map(snapshot.minutes.map(m => [m.t, m.views]))
    const current = Math.floor(snapshot.now / 60000) * 60000
    return Array.from({ length: LIVE_WINDOW_MINUTES }, (_, i) => {
      const t = current - (LIVE_WINDOW_MINUTES - 1 - i) * 60000
      const views = byMinute.get(t) ?? {}
      return { t, label: clock(t), views: countViews(views), grams: emissions(views, cost) }
    })
  }, [snapshot, cost])

  const pages = useMemo(() => !snapshot ? [] : Object.entries(snapshot.byPath)
    .map(([path, views]) => { const c = cost(path); return { path, views, ...c, total: c.grams === null ? null : c.grams * views } })
    .sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || b.views - a.views), [snapshot, cost])

  // Any unquantifiable minute makes the sum unavailable rather than silently too low.
  const sum = (items: typeof series) => items.reduce<number | null>((acc, m) => acc === null || m.grams === null ? null : acc + m.grams, 0)
  const windowViews = series.reduce((a, m) => a + m.views, 0)
  const windowGrams = sum(series)
  const recentGrams = sum(series.slice(-RATE_MINUTES))
  const hourly = recentGrams === null ? null : recentGrams * (60 / RATE_MINUTES)
  const totalGrams = snapshot ? emissions(snapshot.byPath, cost) : null
  const lastView = snapshot?.recent[0] ?? null
  const chartReady = series.some(m => m.views > 0) && windowGrams !== null

  async function run(action: (host: string) => Promise<void>) {
    setBusy(true)
    try { await action(host) } catch { /* the stream status already shows a server that cannot be reached */ }
    setBusy(false)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* clipboard unavailable: the snippet stays selectable */ }
  }

  const total = mass(totalGrams), windowMass = mass(windowGrams), rate = mass(hourly)

  return <section id="live" className="results-section anchor-section tab-panel">
    <div className="result-heading">
      <div><span className="demo-label">Suivi en temps réel</span><h2>En direct</h2><p>Chaque vue reçue de {host} est multipliée par le CO₂e mesuré de sa page lors de l’analyse du {formatDateTime(analysis.analyzedAt)}.</p></div>
      <span className={`live-status live-status-${status}`} role="status"><span className="live-status-dot"/>{status === 'live' ? 'Connecté' : status === 'connecting' ? 'Connexion…' : 'Connexion perdue, nouvelle tentative…'}</span>
    </div>

    <div className="metrics-grid">
      <LiveMetric featured nature="Estimé" label="CO₂e émis depuis le début du suivi" value={snapshot ? total.value : '…'} unit={total.unit} hint={!snapshot ? 'Chargement' : snapshot.since === null ? 'Aucune vue reçue pour le moment' : `${formatNumber(snapshot.totalViews, 0)} vue${snapshot.totalViews > 1 ? 's' : ''} depuis le ${formatDateTime(new Date(snapshot.since).toISOString())}`}/>
      <LiveMetric nature="Mesuré" label="Visiteurs actifs" value={snapshot ? formatNumber(snapshot.activeVisitors, 0) : '…'} unit="en ce moment" hint={`vus au cours des ${LIVE_ACTIVE_SECONDS} dernières secondes`}/>
      <LiveMetric nature="Mesuré" label={`Vues · ${LIVE_WINDOW_MINUTES} dernières min`} value={snapshot ? formatNumber(windowViews, 0) : '…'} unit="vues" hint={lastView && snapshot ? `dernière vue ${ago(snapshot.now - lastView.t)}` : 'en attente de la première vue'}/>
      <LiveMetric nature="Estimé" label={`CO₂e · ${LIVE_WINDOW_MINUTES} dernières min`} value={snapshot ? windowMass.value : '…'} unit={windowMass.unit} hint="vues × CO₂e par vue de chaque page"/>
      <LiveMetric nature="Estimé" label="Rythme actuel" value={snapshot ? rate.value : '…'} unit={rate.unit && `${rate.unit} / h`} hint={`extrapolé des ${RATE_MINUTES} dernières minutes`}/>
    </div>

    <div className="insights-grid">
      <article className="panel">
        <div className="panel-heading"><div><span className="section-number">01</span><div><h3>Émissions par minute</h3><p>g CO₂e · {LIVE_WINDOW_MINUTES} dernières minutes</p></div></div><span className="estimate">Estimé</span></div>
        {chartReady ? <div className="live-chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="#e9ede7"/>
              <XAxis dataKey="label" interval={4} tickLine={false} axisLine={{ stroke: '#dfe6dc' }} tick={{ fill: '#8c958e', fontSize: 10 }}/>
              <YAxis width={44} tickLine={false} axisLine={false} tick={{ fill: '#8c958e', fontSize: 10 }} tickFormatter={(v: number) => formatNumber(v, v < 10 ? 2 : 0)}/>
              <Tooltip cursor={{ fill: '#edf3ed' }} content={({ active, payload }) => {
                const point = active ? payload?.[0]?.payload as (typeof series)[number] | undefined : undefined
                return point ? <div className="live-tooltip"><strong>{point.label}</strong><span>{formatNumber(point.grams, 3)} g CO₂e</span><span>{point.views} vue{point.views > 1 ? 's' : ''}</span></div> : null
              }}/>
              <Bar dataKey="grams" fill="#315f49" radius={[3, 3, 0, 0]} isAnimationActive={false}/>
            </BarChart>
          </ResponsiveContainer>
        </div> : <p className="unavailable-note">{windowViews > 0 ? `${UNAVAILABLE} : le CO₂e par vue de ce site n’a pas pu être mesuré.` : `Aucune vue reçue au cours des ${LIVE_WINDOW_MINUTES} dernières minutes.`}</p>}
      </article>
      <article className="panel">
        <div className="panel-heading"><div><span className="section-number">02</span><div><h3>Dernières vues</h3><p>Reçues du site suivi</p></div></div><span className="estimate">Mesuré</span></div>
        {snapshot?.recent.length ? <ul className="live-feed">{snapshot.recent.map((view, i) => {
          const { grams } = cost(view.path)
          return <li key={`${view.t}-${i}`}><span className="live-feed-path">{view.path}</span><strong>{grams === null ? UNAVAILABLE : `${formatNumber(grams, 3)} g`}</strong><small>{ago(snapshot.now - view.t)}</small></li>
        })}</ul> : <p className="unavailable-note">Les vues apparaîtront ici dès leur réception.</p>}
      </article>
    </div>

    {pages.length > 0 && <div className="table-panel"><div className="table-scroll"><table className="live-table"><thead><tr><th>Page</th><th>Vues</th><th>CO₂e / vue</th><th>CO₂e émis</th><th>Base du calcul</th></tr></thead>
      <tbody>{pages.slice(0, TOP_PAGES).map(page => <tr key={page.path}>
        <td><span className="live-feed-path">{page.path}</span></td>
        <td>{formatNumber(page.views, 0)}</td>
        <td>{page.grams === null ? UNAVAILABLE : `${formatNumber(page.grams, 3)} g`}</td>
        <td><strong>{page.total === null ? UNAVAILABLE : `${mass(page.total).value} ${mass(page.total).unit}`}</strong></td>
        <td><span className={`priority ${page.source === 'page' ? 'priority-moyenne' : 'priority-faible'}`}>{page.source === 'page' ? 'Page mesurée' : 'Moyenne du site'}</span></td>
      </tr>)}</tbody></table></div>
      {pages.length > TOP_PAGES && <p className="live-table-note">{pages.length - TOP_PAGES} autre{pages.length - TOP_PAGES > 1 ? 's' : ''} page{pages.length - TOP_PAGES > 1 ? 's' : ''} comptée{pages.length - TOP_PAGES > 1 ? 's' : ''} dans les totaux.</p>}
    </div>}

    <article className="panel live-setup">
      <div className="panel-heading"><div><span className="section-number">03</span><div><h3>Brancher {host}</h3><p>Collez cette ligne dans le <code>&lt;head&gt;</code> de chaque page du site. Sans cookie ni donnée personnelle.</p></div></div></div>
      <div className="live-snippet"><code>{snippet}</code><button className="secondary-button compact-button" onClick={copy}>{copied ? 'Copié' : 'Copier'}</button></div>
      {local && <p className="live-warning">Ce serveur tourne sur votre ordinateur ({origin}) : seules les visites faites depuis cet ordinateur lui parviennent. Pour compter les vrais visiteurs, hébergez CarbonScope sur une adresse publique en HTTPS, puis recopiez la ligne ci-dessus.</p>}
      <div className="live-actions">
        <button className="secondary-button compact-button" disabled={busy} onClick={() => run(sendTestView)}>Envoyer une vue de test</button>
        <button className="text-button" disabled={busy || !snapshot?.totalViews} onClick={() => { if (window.confirm(`Remettre à zéro les compteurs de ${host} ?`)) run(resetLive) }}>Remettre les compteurs à zéro</button>
      </div>
      <p className="live-method">Chaque vue est comptée comme un chargement complet de la page, comme dans le reste de l’analyse. Une page non analysée utilise la moyenne du site. Les visiteurs qui bloquent les scripts de mesure ne sont pas comptés.</p>
    </article>
  </section>
}
