import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import carbonScopeLogo from './assets/carbonscope-logo.png'

type IconName =
  | 'leaf' | 'overview' | 'pages' | 'spark' | 'history' | 'arrow' | 'globe'
  | 'info' | 'trend' | 'weight' | 'check' | 'warning' | 'image' | 'code'
  | 'video' | 'font' | 'chevron' | 'menu' | 'close' | 'external' | 'filter'

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    leaf: <><path d="M19 4C11 4 5 8.2 5 14c0 3.3 2.7 6 6 6 5.8 0 8-7 8-16Z"/><path d="M4 21c2.6-5.6 6-8.8 11-11"/></>,
    overview: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    pages: <><path d="M6 2h9l4 4v16H6z"/><path d="M14 2v5h5M9 12h6M9 16h6"/></>,
    spark: <><path d="m12 3 1.2 3.8L17 8l-3.8 1.2L12 13l-1.2-3.8L7 8l3.8-1.2L12 3Z"/><path d="m5 14 .8 2.2L8 17l-2.2.8L5 20l-.8-2.2L2 17l2.2-.8L5 14ZM19 13l.7 1.8 1.8.7-1.8.7L19 18l-.7-1.8-1.8-.7 1.8-.7L19 13Z"/></>,
    history: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></>,
    arrow: <><path d="M5 12h14M14 7l5 5-5 5"/></>,
    globe: <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.4 2.5 3.5 5.5 3.5 9s-1.1 6.5-3.5 9c-2.4-2.5-3.5-5.5-3.5-9S9.6 5.5 12 3Z"/></>,
    info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></>,
    trend: <><path d="m3 17 5-5 4 3 7-8"/><path d="M14 7h5v5"/></>,
    weight: <><path d="M7 9h10l2 12H5L7 9Z"/><circle cx="12" cy="6" r="3"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    warning: <><path d="M12 3 2.7 20h18.6L12 3Z"/><path d="M12 9v5M12 17h.01"/></>,
    image: <><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m3 17 5-4 4 3 3-2 6 5"/></>,
    code: <><path d="m8 9-3 3 3 3M16 9l3 3-3 3M14 5l-4 14"/></>,
    video: <><rect x="3" y="5" width="14" height="14" rx="2"/><path d="m17 10 4-2v8l-4-2"/></>,
    font: <><path d="M5 20 11 4h2l6 16M7 15h10"/></>,
    chevron: <path d="m9 18 6-6-6-6"/>,
    menu: <><path d="M4 7h16M4 12h16M4 17h16"/></>,
    close: <><path d="m6 6 12 12M18 6 6 18"/></>,
    external: <><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v6H5V6h6"/></>,
    filter: <path d="M4 5h16l-6 7v5l-4 2v-7L4 5Z"/>,
  }
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
}

function BrandArtwork({ compact = false }: { compact?: boolean }) {
  return <span className={`brand-artwork ${compact ? 'brand-artwork-compact' : ''}`} aria-label="CarbonScope">
    <img src={carbonScopeLogo} alt="" aria-hidden="true"/>
  </span>
}

type PageData = {
  title: string
  path: string
  weight: number
  carbon: number
  source: string
  priority: 'Élevée' | 'Moyenne' | 'Faible'
  status?: 'À vérifier'
}

const pages: PageData[] = [
  { title: 'Accueil', path: '/', weight: 3.84, carbon: 0.61, source: 'Image hero', priority: 'Élevée' },
  { title: 'Nos collections', path: '/collections', weight: 2.96, carbon: 0.48, source: 'Images produit', priority: 'Élevée' },
  { title: 'Journal', path: '/journal', weight: 2.21, carbon: 0.37, source: 'JavaScript', priority: 'Moyenne' },
  { title: 'Notre démarche', path: '/notre-demarche', weight: 1.72, carbon: 0.29, source: 'Polices', priority: 'Moyenne' },
  { title: 'Points de vente', path: '/boutiques', weight: 1.31, carbon: 0.23, source: 'Carte tierce', priority: 'Faible', status: 'À vérifier' },
]

const breakdown = [
  { name: 'Images', value: 62, size: '2,38 Mo', color: '#315f49' },
  { name: 'JavaScript', value: 17, size: '653 Ko', color: '#76a886' },
  { name: 'Polices', value: 9, size: '346 Ko', color: '#b6d2bc' },
  { name: 'CSS', value: 5, size: '192 Ko', color: '#d5a85c' },
  { name: 'Autres', value: 7, size: '269 Ko', color: '#dfe7df' },
]

const recommendations = [
  {
    icon: 'image' as IconName, resource: 'hero-printemps.jpg', page: 'Accueil · au-dessus de la ligne de flottaison',
    title: 'Alléger l’image principale', issue: 'Image JPEG de 2 400 × 1 600 px affichée à 1 280 px.',
    action: 'Redimensionner à 1 440 px et convertir en AVIF avec un WebP de repli.',
    before: '1,82 Mo', after: '~ 420 Ko', saving: '− 1,40 Mo', carbon: '− 0,18 g CO₂e', effort: 'Faible', priority: 'Priorité élevée', tone: 'high',
  },
  {
    icon: 'video' as IconName, resource: 'atelier-loop.mp4', page: 'Accueil · section “Notre atelier”',
    title: 'Différer la vidéo en lecture automatique', issue: 'La vidéo de 3,6 Mo est transférée avant d’entrer dans la zone visible.',
    action: 'Afficher un poster WebP et charger la vidéo après interaction.',
    before: '3,60 Mo', after: '~ 180 Ko', saving: '− 3,42 Mo', carbon: '− 0,31 g CO₂e', effort: 'Moyen', priority: 'Priorité élevée', tone: 'high',
  },
  {
    icon: 'code' as IconName, resource: 'analytics-vendor.js', page: 'Toutes les pages · script tiers',
    title: 'Conditionner le script analytics', issue: 'Le script de 184 Ko bloque le thread principal et se charge sans consentement.',
    action: 'Le déclencher après consentement et supprimer le module heatmap inutilisé.',
    before: '184 Ko', after: '~ 76 Ko', saving: '− 108 Ko', carbon: 'À confirmer', effort: 'Moyen', priority: 'À vérifier', tone: 'review',
  },
]

const navItems = [
  { id: 'overview', label: 'Vue d’ensemble', icon: 'overview' as IconName },
  { id: 'pages', label: 'Pages analysées', icon: 'pages' as IconName },
  { id: 'recommendations', label: 'Recommandations', icon: 'spark' as IconName },
  { id: 'history', label: 'Historique des analyses', icon: 'history' as IconName },
]

function scrollTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

type ActiveTab = 'overview' | 'pages' | 'recommendations' | 'history'

function Metric({ label, value, unit, hint, featured }: { label: string; value: string; unit?: string; hint: ReactNode; featured?: boolean }) {
  return <article className={`metric ${featured ? 'metric-featured' : ''}`}>
    <div className="metric-label">{label} <span className="estimate">Estimé</span></div>
    <div className="metric-value">{value}<small>{unit}</small></div>
    <div className="metric-hint">{hint}</div>
  </article>
}

export default function App() {
  const [url, setUrl] = useState('https://maison-lierre.fr')
  const [error, setError] = useState('')
  const [phase, setPhase] = useState<'result' | 'loading'>('result')
  const [progress, setProgress] = useState(0)
  const [mobileNav, setMobileNav] = useState(false)
  const [traffic, setTraffic] = useState(25000)
  const [priority, setPriority] = useState('Toutes')
  const [impact, setImpact] = useState('Tous')
  const [sort, setSort] = useState<'carbon' | 'weight'>('carbon')
  const [selectedPage, setSelectedPage] = useState(pages[0])
  const [methodOpen, setMethodOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview')

  useEffect(() => {
    if (phase !== 'loading') return
    setProgress(8)
    const timer = window.setInterval(() => setProgress(value => Math.min(value + 9, 96)), 210)
    const done = window.setTimeout(() => {
      window.clearInterval(timer)
      setProgress(100)
      setPhase('result')
      setActiveTab('overview')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }, 2400)
    return () => { window.clearInterval(timer); window.clearTimeout(done) }
  }, [phase])

  const visiblePages = useMemo(() => pages
    .filter(page => priority === 'Toutes' || page.priority === priority)
    .filter(page => impact === 'Tous' || (impact === 'Fort' ? page.carbon >= .45 : page.carbon < .45))
    .sort((a, b) => sort === 'carbon' ? b.carbon - a.carbon : b.weight - a.weight), [priority, impact, sort])

  function analyze(event: FormEvent) {
    event.preventDefault()
    try {
      const candidate = url.startsWith('http') ? url : `https://${url}`
      const parsed = new URL(candidate)
      if (!parsed.hostname.includes('.')) throw new Error()
      setError('')
      setPhase('loading')
    } catch {
      setError('Saisissez une URL valide, par exemple https://votre-site.fr')
    }
  }

  const currentStep = progress < 28 ? 'Découverte du plan du site' : progress < 64 ? 'Analyse des ressources de /collections' : 'Calcul des émissions estimées'
  const analyzed = Math.min(18, Math.floor(progress / 5.3))
  const monthly = Math.round((0.42 * traffic) / 1000)

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
      <BrandArtwork compact/>
      <button className="mobile-close" onClick={() => setMobileNav(false)} aria-label="Fermer la navigation"><Icon name="close"/></button>
      <nav aria-label="Navigation principale">
        <p className="nav-caption">Analyse</p>
        {navItems.slice(0, 3).map((item) => <button key={item.id} className={activeTab === item.id ? 'nav-item active' : 'nav-item'} aria-current={activeTab === item.id ? 'page' : undefined} onClick={() => { setActiveTab(item.id as ActiveTab); setMobileNav(false); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
          <Icon name={item.icon}/><span className="nav-item-label">{item.label}</span>{item.id === 'recommendations' && <span className="nav-count">8</span>}
        </button>)}
        <p className="nav-caption nav-caption-second">Espace</p>
        <button className={activeTab === 'history' ? 'nav-item active' : 'nav-item'} aria-current={activeTab === 'history' ? 'page' : undefined} onClick={() => { setActiveTab('history'); setMobileNav(false); window.scrollTo({ top: 0, behavior: 'smooth' }) }}><Icon name="history"/><span className="nav-item-label">Historique des analyses</span></button>
      </nav>
      <div className="sidebar-note">
        <span className="status-dot"/> Méthode mise à jour
        <strong>Version 2025.1</strong>
      </div>
      <div className="sidebar-profile"><span>ML</span><div><strong>Maison Lierre</strong><small>Plan découverte</small></div><Icon name="chevron" size={15}/></div>
    </aside>

    <main className="main">
      <header className="desktop-header"><BrandArtwork/><span>Audit environnemental du web</span></header>
      <header className="mobile-header"><button onClick={() => setMobileNav(true)} aria-label="Ouvrir la navigation"><Icon name="menu"/></button><BrandArtwork/><span className="demo-chip">Démo</span></header>

      <section className="intro">
        <div className="intro-copy"><p className="eyebrow">Audit environnemental du web</p><h1>Un site plus léger,<br/><em>une empreinte réduite.</em></h1><p>Analysez les pages de votre site et identifiez les éléments à optimiser pour réduire leur impact.</p></div>
        <div className="intro-meta"><span className="live-dot"/> Dernière analyse <strong>aujourd’hui, 10:42</strong></div>
      </section>

      <form className={`url-form ${error ? 'has-error' : ''}`} onSubmit={analyze}>
        <div className="url-icon"><Icon name="globe"/></div>
        <div className="url-field"><label htmlFor="site-url">Adresse du site</label><input id="site-url" value={url} onChange={e => { setUrl(e.target.value); setError('') }} placeholder="https://votre-site.fr" aria-describedby={error ? 'url-error' : undefined}/></div>
        <span className="https-chip">HTTPS</span>
        <button className="primary-button" disabled={phase === 'loading'}>{phase === 'loading' ? 'Analyse en cours…' : 'Analyser le site'}<Icon name="arrow" size={17}/></button>
      </form>
      {error && <p id="url-error" className="form-error"><Icon name="warning" size={15}/>{error}</p>}

      {phase === 'loading' ? <section className="analysis-progress" aria-live="polite">
        <div className="progress-head"><div><span className="loading-mark"><Icon name="leaf"/></span><div><p>Analyse complète en cours</p><strong>{currentStep}</strong></div></div><span>{progress}%</span></div>
        <div className="progress-track"><span style={{ width: `${progress}%` }}/></div>
        <div className="progress-grid">
          <div><span>Pages découvertes</span><strong>21</strong></div><div><span>Pages analysées</span><strong>{analyzed} / 21</strong></div><div><span>Page actuelle</span><strong>{progress < 64 ? '/collections' : '/journal'}</strong></div><div className="progress-warning"><span>Pages inaccessibles</span><strong>2 <small>robots.txt</small></strong></div>
        </div>
        <p className="progress-note"><Icon name="info" size={15}/> Vous pouvez quitter cette page. L’analyse continue en arrière-plan.</p>
      </section> : <>
        {activeTab === 'overview' && <section id="overview" className="results-section anchor-section tab-panel">
          <div className="result-heading"><div><span className="demo-label">Données de démonstration</span><h2>Vue d’ensemble</h2><p>18 pages analysées sur maison-lierre.fr · 2 pages exclues par robots.txt</p></div><button className="text-button" onClick={() => setMethodOpen(true)}><Icon name="info" size={16}/> Comprendre le calcul</button></div>

          <div className="metrics-grid">
            <Metric featured label="CO₂e par vue" value="0,42" unit="g" hint={<><span className="positive"><Icon name="trend" size={14}/> − 18 %</span> sous la médiane du web</>}/>
            <Metric label="Émissions mensuelles" value={String(monthly)} unit="kg" hint={<label className="traffic-input">pour <input value={traffic} onChange={e => setTraffic(Number(e.target.value) || 0)} aria-label="Nombre de visites mensuelles"/> vues / mois</label>}/>
            <Metric label="Pages analysées" value="18" unit="/ 21" hint="86 % de couverture"/>
            <Metric label="Poids moyen" value="2,14" unit="Mo" hint="1,28 Mo pour la médiane"/>
            <Metric label="Réduction potentielle" value="− 31" unit="%" hint={<><span className="positive">8 actions</span> identifiées</>}/>
          </div>

          <div className="insights-grid">
            <article className="panel impact-panel"><div className="panel-heading"><div><span className="section-number">01</span><div><h3>Répartition du poids transféré</h3><p>Moyenne par page · 2,14 Mo</p></div></div><span className="estimate">Estimé</span></div>
              <div className="stacked-bar" aria-label="Images 62 %, JavaScript 17 %, Polices 9 %, CSS 5 %, Autres 7 %">{breakdown.map(item => <span key={item.name} style={{ width: `${item.value}%`, background: item.color }}/>)}</div>
              <div className="breakdown-list">{breakdown.map(item => <div key={item.name}><span className="legend-dot" style={{ background: item.color }}/><span>{item.name}</span><strong>{item.size}</strong><small>{item.value}%</small></div>)}</div>
            </article>
            <article className="panel opportunity-panel"><div className="panel-heading"><div><span className="section-number">02</span><div><h3>Potentiel d’amélioration</h3><p>Après les optimisations prioritaires</p></div></div></div>
              <div className="potential-visual"><div><span>Actuel</span><strong>0,42</strong><small>g CO₂e / vue</small></div><Icon name="arrow"/><div className="future"><span>Objectif</span><strong>0,29</strong><small>g CO₂e / vue</small></div></div>
              <div className="saving-row"><span><Icon name="leaf" size={16}/> Gain annuel estimé</span><strong>39 kg CO₂e</strong></div>
            </article>
          </div>
        </section>}

        {activeTab === 'pages' && <>
        <section id="pages" className="anchor-section content-section tab-panel">
          <div className="section-heading"><div><span className="section-kicker">03 · Diagnostic par page</span><h2>Pages analysées</h2><p>Repérez les pages les plus lourdes et ouvrez leur diagnostic détaillé.</p></div><div className="filters"><span><Icon name="filter" size={15}/> Filtrer</span><select value={impact} onChange={e => setImpact(e.target.value)} aria-label="Filtrer par impact"><option>Tous</option><option>Fort</option><option>Modéré</option></select><select value={priority} onChange={e => setPriority(e.target.value)} aria-label="Filtrer par priorité"><option>Toutes</option><option>Élevée</option><option>Moyenne</option><option>Faible</option></select></div></div>
          <div className="table-panel"><div className="table-scroll"><table><thead><tr><th>Page</th><th><button onClick={() => setSort('weight')}>Poids {sort === 'weight' && '↓'}</button></th><th><button onClick={() => setSort('carbon')}>CO₂e / vue {sort === 'carbon' && '↓'}</button></th><th>Source principale</th><th>Priorité</th><th><span className="sr-only">Action</span></th></tr></thead>
            <tbody>{visiblePages.map(page => <tr key={page.path} className={selectedPage.path === page.path ? 'selected-row' : ''}><td><button className="page-name" onClick={() => { setSelectedPage(page); scrollTo('page-detail') }}><span>{page.title}</span><small>maison-lierre.fr{page.path}</small></button></td><td className="mono">{page.weight.toFixed(2).replace('.', ',')} Mo</td><td className="mono">{page.carbon.toFixed(2).replace('.', ',')} g</td><td>{page.source}</td><td><span className={`priority priority-${page.priority.toLowerCase().replace('é', 'e')}`}>{page.priority}</span>{page.status && <span className="review-tag">{page.status}</span>}</td><td><button className="row-action" aria-label={`Voir le détail de ${page.title}`} onClick={() => { setSelectedPage(page); scrollTo('page-detail') }}><Icon name="chevron" size={17}/></button></td></tr>)}</tbody></table></div></div>
        </section>

        <section id="page-detail" className="anchor-section page-detail">
          <div className="detail-top"><div><span className="section-kicker">Page sélectionnée</span><h2>{selectedPage.title}</h2><p>maison-lierre.fr{selectedPage.path}</p></div><button className="secondary-button">Ouvrir la page <Icon name="external" size={15}/></button></div>
          <div className="detail-grid"><article className="detail-score"><span>Impact estimé</span><strong>{selectedPage.carbon.toFixed(2).replace('.', ',')}<small> g CO₂e</small></strong><p>par consultation</p><div className="score-line"><span style={{ width: `${Math.min(selectedPage.carbon * 120, 100)}%` }}/></div><small>Plus élevée que 64 % des pages auditées</small></article>
            <article className="resource-card"><div className="donut-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={breakdown} dataKey="value" innerRadius={48} outerRadius={69} paddingAngle={2} stroke="none">{breakdown.map(item => <Cell key={item.name} fill={item.color}/>)}</Pie><Tooltip formatter={(value) => `${value}%`} contentStyle={{ borderRadius: 8, borderColor: '#dfe6dc', fontSize: 12 }}/></PieChart></ResponsiveContainer><div><strong>3,84</strong><small>Mo</small></div></div><div className="resource-legend"><h3>Ressources transférées</h3>{breakdown.slice(0, 4).map(item => <p key={item.name}><span><i style={{ background: item.color }}/>{item.name}</span><strong>{item.size}</strong></p>)}</div></article></div>
        </section>
        </>}

        {activeTab === 'recommendations' && <section id="recommendations" className="anchor-section recommendations-section tab-panel">
          <div className="recommendations-header"><div><span className="section-kicker">04 · Plan d’action</span><h2>Les améliorations à plus fort impact</h2><p>Des observations précises, reliées aux ressources réellement détectées.</p></div><div className="recommendation-summary"><strong>− 31 %</strong><span>de réduction potentielle</span></div></div>
          <div className="recommendations-list">{recommendations.map((rec, index) => <article className="recommendation" key={rec.resource}><div className="recommendation-index">0{index + 1}</div><div className="resource-icon"><Icon name={rec.icon} size={22}/></div><div className="recommendation-body"><div className="recommendation-meta"><span className={`rec-priority ${rec.tone}`}>{rec.priority}</span><span>{rec.page}</span></div><h3>{rec.title}</h3><div className="resource-name">{rec.resource}</div><dl><div><dt>Constat</dt><dd>{rec.issue}</dd></div><div><dt>Action suggérée</dt><dd>{rec.action}</dd></div></dl><div className="recommendation-footer"><div className="before-after"><span><small>Avant</small>{rec.before}</span><Icon name="arrow" size={16}/><span><small>Après</small>{rec.after}</span></div><div className="saving"><small>Économie estimée</small><strong>{rec.saving}</strong><span>{rec.carbon}</span></div><div className="effort"><small>Effort</small><strong>{rec.effort}</strong></div><button className="details-button">Voir le détail <Icon name="chevron" size={15}/></button></div></div></article>)}</div>
          <button className="show-more">Afficher les 5 autres recommandations <Icon name="arrow" size={16}/></button>
        </section>}

        {activeTab === 'history' && <section id="history" className="history-banner tab-panel"><div className="history-icon"><Icon name="history"/></div><div><h3>Suivez vos progrès dans le temps</h3><p>Relancez une analyse après vos optimisations pour mesurer leur effet réel.</p></div><button className="secondary-button">Nouvelle analyse <Icon name="arrow" size={15}/></button></section>}
      </>}

      <footer><p>Les résultats sont des estimations basées sur le poids transféré, l’intensité carbone du réseau et le trafic renseigné.</p><span>CarbonScope · Méthodologie 2025.1</span></footer>
    </main>

    {methodOpen && <div className="modal-backdrop" role="presentation" onMouseDown={() => setMethodOpen(false)}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="method-title" onMouseDown={e => e.stopPropagation()}><button className="modal-close" onClick={() => setMethodOpen(false)} aria-label="Fermer"><Icon name="close"/></button><span className="modal-icon"><Icon name="info"/></span><h2 id="method-title">Comprendre le calcul</h2><p>L’estimation combine le volume de données transférées, l’énergie nécessaire au réseau et aux appareils, ainsi que l’intensité carbone moyenne de l’électricité.</p><h3>Hypothèses de cette analyse</h3><ul><li>Une première visite avec cache vide.</li><li>Une intensité réseau moyenne européenne.</li><li>{traffic.toLocaleString('fr-FR')} consultations mensuelles renseignées.</li><li>18 pages accessibles sur les 21 découvertes.</li></ul><div className="modal-warning"><Icon name="warning" size={17}/><p>Ces valeurs servent à comparer et prioriser. Elles ne constituent pas un bilan carbone réglementaire.</p></div><button className="primary-button" onClick={() => setMethodOpen(false)}>J’ai compris</button></section></div>}
  </div>
}
