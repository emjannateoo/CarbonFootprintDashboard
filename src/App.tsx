import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { formatRelativeDay } from '../shared/format'
import type { Analysis, AnalysisStage, HistoryItem } from '../shared/types'
import { deleteAnalysis, getAnalysis, getHistory, runAnalysis } from './api'
import Details from './tabs/Details'
import History from './tabs/History'
import Method from './tabs/Method'
import Overview from './tabs/Overview'
import Recommendations from './tabs/Recommendations'
import { BrandArtwork, EmptyState, Icon, SidebarBrand, type IconName } from './ui'

/**
 * Application shell: sidebar navigation, analysis form and progress, and which tab is shown.
 * A result has its own address, /r/<id>, which can be shared and reopened later.
 */

type Tab = 'overview' | 'details' | 'recommendations' | 'history' | 'method'

const ANALYSIS_TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'overview', label: 'Vue d’ensemble', icon: 'overview' },
  { id: 'details', label: 'Détail de la page', icon: 'pages' },
  { id: 'recommendations', label: 'Recommandations', icon: 'spark' },
]

const STAGES: Record<AnalysisStage, { percent: number; step: string }> = {
  browser: { percent: 10, step: 'Démarrage du navigateur de mesure' },
  visit: { percent: 45, step: 'Visite de la page : chargement, défilement, mesure des octets' },
  compute: { percent: 92, step: 'Calcul des émissions et des recommandations' },
}

const TRAFFIC_KEY = 'carbonscope.traffic'

const reportId = () => /^\/r\/([\w-]+)$/.exec(location.pathname)?.[1] ?? null

export default function App() {
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [cached, setCached] = useState(false)
  const [saved, setSaved] = useState<HistoryItem[] | null>(null)
  const [url, setUrl] = useState('')
  const [monthlyViews, setMonthlyViews] = useState(() => Number(localStorage.getItem(TRAFFIC_KEY)) || 25_000)
  const [error, setError] = useState('')
  const [stage, setStage] = useState<AnalysisStage | null>(null)
  const [tab, setTab] = useState<Tab>('overview')
  const [mobileNav, setMobileNav] = useState(false)
  /** True when an analysis has just finished with recommendations not yet looked at: the sidebar button flashes. */
  const [newRecs, setNewRecs] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const refreshHistory = useCallback(() => getHistory().then(setSaved, () => setSaved([])), [])
  useEffect(() => { void refreshHistory() }, [refreshHistory])
  useEffect(() => localStorage.setItem(TRAFFIC_KEY, String(monthlyViews)), [monthlyViews])

  /** Shows a saved analysis and puts its id in the address bar. */
  const show = useCallback((a: Analysis, fromCache: boolean, push = true) => {
    setAnalysis(a)
    setCached(fromCache)
    setUrl(a.requestedUrl)
    if (push && reportId() !== a.id) window.history.pushState(null, '', `/r/${a.id}`)
  }, [])

  const open = useCallback((id: string, push: boolean) => {
    setError('')
    setNewRecs(false)
    getAnalysis(id).then(a => { show(a, false, push); setTab('overview') }, (e: Error) => setError(e.message))
  }, [show])

  // Shared link on load, and the browser's back/forward buttons.
  useEffect(() => {
    const id = reportId()
    if (id) open(id, false)
    const onPop = () => { const next = reportId(); if (next) open(next, false); else setAnalysis(null) }
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [open])

  function openTab(next: Tab) {
    setTab(next)
    setMobileNav(false)
    if (next === 'recommendations') setNewRecs(false)
    // The sidebar expands while it has focus: release it so the tab content is visible.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    scrollTo({ top: 0, behavior: 'smooth' })
  }

  function focusForm() {
    openTab('overview')
    inputRef.current?.focus()
  }

  async function analyze(address: string, force: boolean) {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setError('')
    setStage('browser')
    try {
      const result = await runAnalysis(address, force, setStage, controller.signal)
      show(result.analysis, result.cached)
      setTab('overview')
      void refreshHistory()
      scrollTo({ top: 0, behavior: 'smooth' })
      setNewRecs(result.analysis.recommendations.length > 0)
    } catch (err) {
      if (!controller.signal.aborted) setError((err as Error).message || 'L’analyse a échoué.')
    } finally {
      if (abortRef.current === controller) setStage(null)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!url.trim()) { setError('Saisissez l’adresse d’une page, par exemple https://votre-site.fr'); return }
    void analyze(url, false)
  }

  async function remove(id: string) {
    await deleteAnalysis(id)
    if (analysis?.id === id) { setAnalysis(null); window.history.pushState(null, '', '/') }
    void refreshHistory()
  }

  const previous = analysis && saved?.find(h => h.url === analysis.url && h.analyzedAt < analysis.analyzedAt && h.methodVersion === analysis.methodVersion) || null
  const recCount = analysis?.recommendations.length ?? 0
  const loading = stage !== null
  const navButton = (item: { id: Tab; label: string; icon: IconName }) =>
    <button key={item.id} className={`nav-item ${tab === item.id ? 'active' : ''} ${item.id === 'recommendations' && newRecs ? 'attention' : ''}`} aria-current={tab === item.id ? 'page' : undefined} onClick={() => openTab(item.id)}>
      <Icon name={item.icon}/><span className="nav-item-label">{item.label}</span>
      {item.id === 'recommendations' && recCount > 0 && <span className="nav-count">{recCount}</span>}
    </button>

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
      <SidebarBrand/>
      <button className="mobile-close" onClick={() => setMobileNav(false)} aria-label="Fermer la navigation"><Icon name="close"/></button>
      <nav aria-label="Navigation principale">
        <p className="nav-caption">Analyse</p>
        {ANALYSIS_TABS.map(navButton)}
        <p className="nav-caption nav-caption-second">Suivi</p>
        {navButton({ id: 'history', label: 'Historique des analyses', icon: 'history' })}
        {navButton({ id: 'method', label: 'Méthode de calcul', icon: 'calculator' })}
      </nav>
      <div className="sidebar-note"><span className="status-dot"/> Mesure Chromium<strong>Sustainable Web Design v4</strong></div>
    </aside>

    <main className="main">
      <header className="desktop-header"><BrandArtwork/><span>Audit environnemental du web</span></header>
      <header className="mobile-header"><button className={newRecs ? 'attention' : ''} onClick={() => setMobileNav(true)} aria-label={newRecs ? 'Ouvrir la navigation (nouvelles recommandations)' : 'Ouvrir la navigation'}><Icon name="menu"/></button><BrandArtwork/><span className="demo-chip">Estimé</span></header>

      <section className="intro">
        <div className="intro-copy"><p className="eyebrow">Audit environnemental du web</p><h1>Une page plus légère,<br/><em>une empreinte réduite.</em></h1><p>Mesurez une page dans un vrai navigateur, estimez son CO₂ par vue et identifiez les éléments à optimiser.</p></div>
        {analysis && <div className="intro-meta"><span className="live-dot"/> Analyse affichée <strong>{formatRelativeDay(analysis.analyzedAt)}</strong></div>}
      </section>

      <form className={`url-form ${error ? 'has-error' : ''}`} onSubmit={submit}>
        <div className="url-icon"><Icon name="globe"/></div>
        <div className="url-field"><label htmlFor="page-url">Adresse de la page</label><input ref={inputRef} id="page-url" value={url} onChange={e => { setUrl(e.target.value); setError('') }} placeholder="https://votre-site.fr/page" inputMode="url" autoComplete="url" aria-describedby={error ? 'url-error' : undefined}/></div>
        <button className="primary-button" disabled={loading}>{loading ? 'Analyse en cours…' : 'Analyser la page'}<Icon name="arrow" size={17}/></button>
      </form>
      {error && <p id="url-error" className="form-error" role="alert"><Icon name="warning" size={15}/>{error}</p>}

      {loading ? <section className="analysis-progress" aria-live="polite">
        <div className="progress-head"><div><span className="loading-mark"><Icon name="leaf"/></span><div><p>Analyse en cours dans Chromium</p><strong>{STAGES[stage].step}</strong></div></div><span>{STAGES[stage].percent}%</span></div>
        <div className="progress-track"><span style={{ width: `${STAGES[stage].percent}%` }}/></div>
        <p className="progress-note"><Icon name="info" size={15}/> La page est observée une dizaine de secondes (chargement, défilement, attente). Gardez cette page ouverte.</p>
        <button className="text-button" type="button" onClick={() => { abortRef.current?.abort(); setStage(null) }}>Annuler l’analyse</button>
      </section>
      : tab === 'history' ? <History items={saved} onShow={id => open(id, true)} onDelete={remove} onNewAnalysis={focusForm}/>
      : tab === 'method' ? <Method analysis={analysis}/>
      : !analysis ? <EmptyState onStart={focusForm}/>
      : tab === 'overview' ? <Overview analysis={analysis} cached={cached} previous={previous} monthlyViews={monthlyViews} onTrafficChange={setMonthlyViews}
          onRerun={() => analyze(analysis.requestedUrl, true)} onShowMethod={() => openTab('method')} onShowHistory={() => openTab('history')}/>
      : tab === 'details' ? <Details analysis={analysis}/>
      : <Recommendations key={analysis.id} analysis={analysis}/>}

      <footer><p>Les résultats sont des estimations basées sur les octets mesurés dans Chromium, le modèle Sustainable Web Design et le trafic renseigné.</p><span>CarbonScope · Chromium · Sustainable Web Design v4</span></footer>
    </main>
  </div>
}
