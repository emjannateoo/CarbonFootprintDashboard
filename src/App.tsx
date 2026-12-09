import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import carbonScopeLockup from './assets/carbonscope-logo-lockup.png'
import carbonScopeLockupLight from './assets/carbonscope-logo-lockup-light.png'
import carbonScopeMark from './assets/carbonscope-mark.png'
import type { Analysis, AnalysisProgress, PageResult, Recommendation, RecommendationKind } from './types/analysis'
import LivePanel from './Live'
import { runAnalysis } from './lib/api'
import { bytesToMo, formatBytes, formatDateTime, formatNumber, formatRelativeDay, formatSigned, UNAVAILABLE } from './lib/format'
import { loadHistory, recordAnalysis, saveHistory, siteKey, sitesByRecency, TRACKED, type HistoryStore, type RecordOutcome } from './lib/history'
import { INDICATORS, indicatorText, indicatorValue, type IndicatorKey } from './lib/indicators'
import { buildReport, preloadPdfLibrary } from './lib/report'
import { breakdownRows, cleanerThanText, greenHostingText, pageSummary, ratingText, recommendationFigures, TONE_LABEL } from './lib/view'

type IconName =
  | 'leaf' | 'overview' | 'pages' | 'spark' | 'history' | 'arrow' | 'globe'
  | 'info' | 'trend' | 'weight' | 'check' | 'warning' | 'image' | 'code'
  | 'video' | 'font' | 'chevron' | 'menu' | 'close' | 'external' | 'filter'
  | 'download' | 'share' | 'zip' | 'pulse'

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
    download: <><path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/></>,
    share: <><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></>,
    pulse: <path d="M3 12h4l3-8 4 16 3-8h4"/>,
    zip: <><path d="M4 7h16v12H4z"/><path d="M8 7V5h8v2M9 12h6"/></>,
  }
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
}

/** Full logo for light headers: the image is contained in its box (no crop, aspect ratio kept). */
function BrandArtwork() {
  return <span className="brand-artwork" role="img" aria-label="CarbonScope">
    <img src={carbonScopeLockup} alt="" aria-hidden="true"/>
  </span>
}

/** Sidebar logo: the square mark when collapsed, the light lockup when expanded. Both fit their box. */
function SidebarBrand() {
  return <span className="sidebar-brand" role="img" aria-label="CarbonScope">
    <img className="brand-mark" src={carbonScopeMark} alt="" aria-hidden="true"/>
    <img className="brand-lockup" src={carbonScopeLockupLight} alt="" aria-hidden="true"/>
  </span>
}

const navItems = [
  { id: 'overview', label: 'Vue d’ensemble', icon: 'overview' as IconName },
  { id: 'pages', label: 'Pages analysées', icon: 'pages' as IconName },
  { id: 'recommendations', label: 'Recommandations', icon: 'spark' as IconName },
  { id: 'live', label: 'En direct', icon: 'pulse' as IconName },
  { id: 'history', label: 'Historique des analyses', icon: 'history' as IconName },
]

const REC_ICON: Record<RecommendationKind, IconName> = { image: 'image', video: 'video', compression: 'zip', script: 'code', font: 'font', hosting: 'leaf' }
const LOWER_IS_BETTER: IndicatorKey[] = ['co2PerView', 'avgPageWeight', 'targetCo2PerView']
const VISIBLE_RECS = 3
const TRAFFIC_KEY = 'carbonscope.traffic'

function scrollTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

type ActiveTab = 'overview' | 'pages' | 'recommendations' | 'live' | 'history'

function Metric({ label, value, unit, hint, featured, nature }: { label: string; value: string; unit?: string; hint: ReactNode; featured?: boolean; nature: 'Estimé' | 'Mesuré' }) {
  const unavailable = value === UNAVAILABLE
  return <article className={`metric ${featured ? 'metric-featured' : ''}`}>
    <div className="metric-label">{label} <span className="estimate">{nature}</span></div>
    <div className={`metric-value ${unavailable ? 'metric-unavailable' : ''}`}>{value}{!unavailable && <small>{unit}</small>}</div>
    <div className="metric-hint">{hint}</div>
  </article>
}

function readTraffic() {
  try { return localStorage.getItem(TRAFFIC_KEY) ?? '25000' } catch { return '25000' }
}

/** Monthly views typed by the user; null when empty or invalid (shown as "Indisponible", never as 0). */
function parseTraffic(raw: string): number | null {
  const digits = raw.replace(/[\s  ]/g, '')
  if (!/^\d+$/.test(digits)) return null
  return Number(digits)
}

function progressView(progress: AnalysisProgress | null) {
  if (!progress) return { percent: 3, step: 'Connexion au service d’analyse' }
  switch (progress.stage) {
    case 'robots': return { percent: 6, step: 'Lecture de robots.txt' }
    case 'discover': return { percent: 12, step: 'Découverte du plan du site' }
    case 'pages': return {
      percent: 15 + Math.round((80 * progress.analyzed) / Math.max(progress.toAnalyze, 1)),
      step: progress.current ? `Analyse des ressources de ${progress.current}` : 'Analyse des pages',
    }
    default: return { percent: 97, step: 'Calcul des émissions estimées' }
  }
}

function sortPages(pages: PageResult[], sort: 'carbon' | 'weight') {
  const key = (p: PageResult) => sort === 'carbon' ? p.co2PerView : p.bytes
  // Unavailable values last, never treated as zero.
  return [...pages].sort((a, b) => (key(b) ?? -1) - (key(a) ?? -1))
}

export default function App() {
  const [store, setStore] = useState<HistoryStore>(() => loadHistory())
  const storeRef = useRef(store)
  storeRef.current = store
  const [currentId, setCurrentId] = useState<string | null>(() => sitesByRecency(store)[0]?.latestAnalysisId ?? null)
  const analysis: Analysis | null = currentId ? store.analyses[currentId] ?? null : null

  const [url, setUrl] = useState(() => analysis?.url ?? '')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState<AnalysisProgress | null>(null)
  const [mobileNav, setMobileNav] = useState(false)
  const [trafficInput, setTrafficInput] = useState(readTraffic)
  const monthlyViews = parseTraffic(trafficInput)
  const [priority, setPriority] = useState('Toutes')
  const [impact, setImpact] = useState('Tous')
  const [sort, setSort] = useState<'carbon' | 'weight'>('carbon')
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [methodOpen, setMethodOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview')
  const [autoExpanded, setAutoExpanded] = useState(false)
  const [recsAttention, setRecsAttention] = useState(false)
  const [showAllRecs, setShowAllRecs] = useState(false)
  const [openRecId, setOpenRecId] = useState<string | null>(null)
  const [expandedSites, setExpandedSites] = useState<Set<string>>(() => new Set())
  const [reportBusy, setReportBusy] = useState<null | 'export' | 'share'>(null)
  const [notice, setNotice] = useState<{ tone: 'info' | 'error'; text: string; download?: { href: string; fileName: string } } | null>(null)
  const [lastRun, setLastRun] = useState<{ analysisId: string; outcome: RecordOutcome; changes: number; previousDate: string | null } | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => () => abortRef.current?.abort(), [])
  useEffect(() => { try { localStorage.setItem(TRAFFIC_KEY, trafficInput) } catch { /* storage unavailable */ } }, [trafficInput])
  // Load the PDF library ahead of time so "Share" stays within the click's user activation.
  useEffect(() => { if (analysis) preloadPdfLibrary().catch(() => undefined) }, [analysis?.id])
  useEffect(() => () => { if (notice?.download) URL.revokeObjectURL(notice.download.href) }, [notice])
  useEffect(() => {
    if (!autoExpanded) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setAutoExpanded(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [autoExpanded])

  const sites = useMemo(() => sitesByRecency(store), [store])

  const visiblePages = useMemo(() => !analysis ? [] : sortPages(analysis.pages
    .filter(page => priority === 'Toutes' || page.priority === priority)
    .filter(page => impact === 'Tous' || (page.priority !== null && (impact === 'Fort' ? page.priority === 'Élevée' : page.priority !== 'Élevée'))), sort),
  [analysis, priority, impact, sort])
  const selectedPage = analysis ? analysis.pages.find(p => p.path === selectedPath) ?? analysis.pages[0] : null

  function openTab(tab: ActiveTab) {
    setActiveTab(tab)
    setMobileNav(false)
    setAutoExpanded(false)
    if (tab === 'recommendations') setRecsAttention(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function showAnalysis(id: string) {
    setCurrentId(id)
    setSelectedPath(null)
    setShowAllRecs(false)
    setOpenRecId(null)
    setNotice(null)
    const a = storeRef.current.analyses[id]
    if (a) setUrl(a.url)
    openTab('overview')
  }

  async function analyze(event: FormEvent) {
    event.preventDefault()
    let candidate: string
    try {
      candidate = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`
      const parsed = new URL(candidate)
      if (!parsed.hostname.includes('.')) throw new Error()
    } catch {
      setError('Saisissez une URL valide, par exemple https://votre-site.fr')
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setError('')
    setNotice(null)
    setProgress(null)
    setLoading(true)
    try {
      const result = await runAnalysis(candidate, setProgress, controller.signal)
      const previous = storeRef.current.sites
      const { store: next, outcome, site } = recordAnalysis(storeRef.current, result)
      const prevSite = Object.values(previous).find(s => s.key === site.key)
      saveHistory(next)
      setStore(next)
      setLastRun({ analysisId: result.id, outcome, changes: outcome === 'changed' ? site.entries[site.entries.length - 1].changes.length : 0, previousDate: prevSite?.lastCheckedAt ?? null })
      setCurrentId(result.id)
      setUrl(result.url)
      setSelectedPath(null)
      setShowAllRecs(false)
      setOpenRecId(null)
      setActiveTab('overview')
      window.scrollTo({ top: 0, behavior: 'smooth' })
      if (result.recommendations.length) {
        // Draw attention to the new recommendations: open the sidebar and pulse the button.
        setRecsAttention(true)
        if (window.matchMedia('(max-width: 820px)').matches) setMobileNav(true)
        else setAutoExpanded(true)
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') return
      setError((err as Error).message || 'L’analyse a échoué.')
    } finally {
      if (abortRef.current === controller) setLoading(false)
    }
  }

  function download(blob: Blob, fileName: string) {
    const href = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = href
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(href), 60_000)
  }

  async function exportPdf() {
    if (!analysis) return
    setReportBusy('export')
    setNotice(null)
    try {
      const { blob, fileName } = await buildReport(analysis, monthlyViews)
      download(blob, fileName)
      setNotice({ tone: 'info', text: `Rapport téléchargé : ${fileName}` })
    } catch (err) {
      console.error(err)
      setNotice({ tone: 'error', text: 'Le rapport PDF n’a pas pu être généré.' })
    } finally {
      setReportBusy(null)
    }
  }

  async function sharePdf() {
    if (!analysis) return
    setReportBusy('share')
    setNotice(null)
    try {
      const { blob, fileName } = await buildReport(analysis, monthlyViews)
      const file = new File([blob], fileName, { type: 'application/pdf' })
      const offerDownload = (text: string) => setNotice({ tone: 'info', text, download: { href: URL.createObjectURL(blob), fileName } })
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: `Rapport CarbonScope – ${analysis.host}`, text: `Analyse environnementale de ${analysis.url} du ${formatDateTime(analysis.analyzedAt)}` })
          setNotice({ tone: 'info', text: 'Rapport partagé.' })
        } catch (err) {
          if ((err as DOMException).name === 'AbortError') return
          offerDownload('Le partage n’a pas abouti. Vous pouvez télécharger le PDF pour l’envoyer vous-même.')
        }
      } else {
        offerDownload('Le partage de fichiers n’est pas pris en charge sur cet appareil. Téléchargez le PDF pour l’envoyer vous-même.')
      }
    } catch (err) {
      console.error(err)
      setNotice({ tone: 'error', text: 'Le rapport PDF n’a pas pu être généré.' })
    } finally {
      setReportBusy(null)
    }
  }

  function toggleSite(key: string) {
    setExpandedSites(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const { percent, step } = progressView(progress)
  const recCount = analysis?.recommendations.length ?? 0
  const metric = (key: IndicatorKey) => analysis ? indicatorText(key, analysis, monthlyViews) : UNAVAILABLE
  const breakdown = analysis ? breakdownRows(analysis.breakdown) : null
  const pageRows = selectedPage ? breakdownRows(selectedPage.breakdown)! : []
  const siteEstimate = analysis?.indicators.estimate ?? null
  const coverage = analysis && analysis.pagesDiscovered ? analysis.pagesAnalyzed / analysis.pagesDiscovered : null
  const recs = analysis?.recommendations ?? []
  const shownRecs = showAllRecs ? recs : recs.slice(0, VISIBLE_RECS)
  const sidebarClass = ['sidebar', mobileNav ? 'sidebar-open' : '', autoExpanded ? 'sidebar-expanded' : ''].filter(Boolean).join(' ')

  const emptyState = <section className="history-banner empty-state tab-panel">
    <div className="history-icon"><Icon name="leaf"/></div>
    <div><h3>Aucune analyse pour le moment</h3><p>Saisissez l’adresse d’un site ci-dessus puis lancez l’analyse pour afficher ses résultats.</p></div>
    <button className="secondary-button" onClick={() => inputRef.current?.focus()}>Saisir une adresse <Icon name="arrow" size={15}/></button>
  </section>

  return <div className="app-shell">
    <aside className={sidebarClass}>
      <SidebarBrand/>
      <button className="mobile-close" onClick={() => setMobileNav(false)} aria-label="Fermer la navigation"><Icon name="close"/></button>
      <nav aria-label="Navigation principale">
        <p className="nav-caption">Analyse</p>
        {navItems.slice(0, 4).map((item) => {
          const attention = item.id === 'recommendations' && recsAttention
          return <button key={item.id} className={['nav-item', activeTab === item.id ? 'active' : '', attention ? 'attention' : ''].filter(Boolean).join(' ')} aria-current={activeTab === item.id ? 'page' : undefined} onClick={() => openTab(item.id as ActiveTab)}>
            <Icon name={item.icon}/><span className="nav-item-label">{item.label}</span>
            {attention && <span className="sr-only"> : nouvelles recommandations disponibles</span>}
            {item.id === 'recommendations' && recCount > 0 && <span className="nav-count">{recCount}</span>}
          </button>
        })}
        <p className="nav-caption nav-caption-second">Espace</p>
        <button className={activeTab === 'history' ? 'nav-item active' : 'nav-item'} aria-current={activeTab === 'history' ? 'page' : undefined} onClick={() => openTab('history')}><Icon name="history"/><span className="nav-item-label">Historique des analyses</span></button>
      </nav>
      <div className="sidebar-note">
        <span className="status-dot"/> Méthode co2.js
        <strong>Sustainable Web Design v4</strong>
      </div>
      <div className="sidebar-profile"><span>ML</span><div><strong>Maison Lierre</strong><small>Plan découverte</small></div><Icon name="chevron" size={15}/></div>
    </aside>

    <main className="main" onPointerDown={() => { if (autoExpanded) setAutoExpanded(false) }}>
      <header className="desktop-header"><BrandArtwork/><span>Audit environnemental du web</span></header>
      <header className="mobile-header"><button className={recsAttention ? 'attention' : undefined} onClick={() => setMobileNav(true)} aria-label={recsAttention ? 'Ouvrir la navigation (nouvelles recommandations)' : 'Ouvrir la navigation'}><Icon name="menu"/></button><BrandArtwork/><span className="demo-chip">Estimé</span></header>

      <section className="intro">
        <div className="intro-copy"><p className="eyebrow">Audit environnemental du web</p><h1>Un site plus léger,<br/><em>une empreinte réduite.</em></h1><p>Analysez les pages de votre site et identifiez les éléments à optimiser pour réduire leur impact.</p></div>
        {analysis && <div className="intro-meta"><span className="live-dot"/> Dernière analyse <strong>{formatRelativeDay(analysis.analyzedAt)}</strong></div>}
      </section>

      <form className={`url-form ${error ? 'has-error' : ''}`} onSubmit={analyze}>
        <div className="url-icon"><Icon name="globe"/></div>
        <div className="url-field"><label htmlFor="site-url">Adresse du site</label><input ref={inputRef} id="site-url" value={url} onChange={e => { setUrl(e.target.value); setError('') }} placeholder="https://votre-site.fr" inputMode="url" autoComplete="url" aria-describedby={error ? 'url-error' : undefined}/></div>
        <span className="https-chip">HTTPS</span>
        <button className="primary-button" disabled={loading}>{loading ? 'Analyse en cours…' : 'Analyser le site'}<Icon name="arrow" size={17}/></button>
      </form>
      {error && <p id="url-error" className="form-error" role="alert"><Icon name="warning" size={15}/>{error}</p>}

      {loading ? <section className="analysis-progress" aria-live="polite">
        <div className="progress-head"><div><span className="loading-mark"><Icon name="leaf"/></span><div><p>Analyse complète en cours</p><strong>{step}</strong></div></div><span>{percent}%</span></div>
        <div className="progress-track"><span style={{ width: `${percent}%` }}/></div>
        <div className="progress-grid">
          <div><span>Pages découvertes</span><strong>{progress ? progress.discovered : '…'}</strong></div><div><span>Pages analysées</span><strong>{progress ? `${progress.analyzed} / ${progress.toAnalyze}` : '…'}</strong></div><div><span>Page actuelle</span><strong>{progress?.current ?? '—'}</strong></div><div className="progress-warning"><span>Pages inaccessibles</span><strong>{progress ? progress.excluded + progress.failed : '…'} <small>robots.txt / erreurs</small></strong></div>
        </div>
        <p className="progress-note"><Icon name="info" size={15}/> L’analyse s’exécute sur le serveur. Gardez cette page ouverte jusqu’à la fin.</p>
      </section> : <>
        {activeTab === 'overview' && (!analysis ? emptyState : <section id="overview" className="results-section anchor-section tab-panel">
          <div className="result-heading">
            <div><span className="demo-label">Analyse du {formatDateTime(analysis.analyzedAt)}</span><h2>Vue d’ensemble</h2><p>{pageSummary(analysis)}</p></div>
            <div className="result-actions">
              <button className="text-button" onClick={() => setMethodOpen(true)}><Icon name="info" size={16}/> Comprendre le calcul</button>
              <button className="secondary-button compact-button" onClick={exportPdf} disabled={reportBusy !== null}><Icon name="download" size={15}/>{reportBusy === 'export' ? 'Génération…' : 'Export PDF'}</button>
              <button className="secondary-button compact-button" onClick={sharePdf} disabled={reportBusy !== null}><Icon name="share" size={15}/>{reportBusy === 'share' ? 'Génération…' : 'Share PDF'}</button>
            </div>
          </div>
          {notice && <div className={`report-notice ${notice.tone}`} role="status">
            <Icon name={notice.tone === 'error' ? 'warning' : 'info'} size={15}/><span>{notice.text}</span>
            {notice.download && <a className="secondary-button compact-button" href={notice.download.href} download={notice.download.fileName}><Icon name="download" size={15}/>Télécharger le PDF</a>}
          </div>}
          {lastRun?.analysisId === analysis.id && <p className="run-outcome"><Icon name={lastRun.outcome === 'changed' ? 'trend' : 'check'} size={14}/>{
            lastRun.outcome === 'baseline' ? 'Première analyse de cette adresse : elle sert de référence pour les prochaines comparaisons.'
              : lastRun.outcome === 'method' ? 'Première analyse avec la méthode de calcul 1ClickImpact : elle devient la nouvelle référence. Les valeurs calculées avec l’ancienne méthode ne sont pas comparées.'
              : lastRun.outcome === 'unchanged' ? `Aucun indicateur n’a changé depuis l’analyse du ${formatDateTime(lastRun.previousDate!)}. La date de dernière vérification a été mise à jour.`
              : <>{lastRun.changes} indicateur{lastRun.changes > 1 ? 's ont' : ' a'} changé depuis l’analyse précédente. <button className="inline-link" onClick={() => { openTab('history'); setExpandedSites(prev => new Set(prev).add(siteKey(analysis.url))) }}>Voir l’historique</button></>
          }</p>}

          <div className="metrics-grid">
            <Metric featured nature="Estimé" label="CO₂e par vue" value={metric('co2PerView')} unit="g" hint={siteEstimate === null ? 'Mesure incomplète' : <><span className={`rating-badge rating-${siteEstimate.rating.replace('+', 'plus')}`}>{siteEstimate.rating}</span> {cleanerThanText(siteEstimate)}</>}/>
            <Metric nature="Estimé" label="Émissions annuelles" value={metric('annualEmissions')} unit="kg / an" hint={<label className="traffic-input">pour <input value={trafficInput} inputMode="numeric" onChange={e => setTrafficInput(e.target.value)} aria-label="Nombre de vues mensuelles" aria-invalid={monthlyViews === null}/> vues / mois</label>}/>
            <Metric nature="Mesuré" label="Pages analysées" value={metric('pagesAnalyzed')} unit={`/ ${analysis.pagesDiscovered}`} hint={coverage === null ? UNAVAILABLE : `${formatNumber(coverage * 100, 0)} % de couverture`}/>
            <Metric nature="Mesuré" label="Poids moyen" value={metric('avgPageWeight')} unit="Mo" hint={indicatorValue('energyPerView', analysis, monthlyViews) === null ? 'Énergie : indisponible' : `${metric('energyPerView')} Wh d’énergie par vue`}/>
            <Metric nature="Estimé" label="Réduction potentielle" value={metric('potentialReduction') === UNAVAILABLE ? UNAVAILABLE : `− ${metric('potentialReduction')}`} unit="%" hint={<><span className="positive">{recCount} action{recCount > 1 ? 's' : ''}</span> identifiée{recCount > 1 ? 's' : ''}</>}/>
          </div>

          <div className="insights-grid">
            <article className="panel impact-panel"><div className="panel-heading"><div><span className="section-number">01</span><div><h3>Répartition du poids transféré</h3><p>Moyenne par page · {indicatorValue('avgPageWeight', analysis, monthlyViews) === null ? UNAVAILABLE : `${metric('avgPageWeight')} Mo`}</p></div></div><span className="estimate">Mesuré</span></div>
              {breakdown ? <>
                <div className="stacked-bar" aria-label={breakdown.map(b => `${b.name} ${b.percent}`).join(', ')}>{breakdown.filter(b => b.bytes > 0).map(item => <span key={item.key} style={{ width: `${item.share * 100}%`, background: item.color }}/>)}</div>
                <div className="breakdown-list">{breakdown.map(item => <div key={item.key}><span className="legend-dot" style={{ background: item.color }}/><span>{item.name}</span><strong>{item.size}</strong><small>{item.percent}</small></div>)}</div>
              </> : <p className="unavailable-note">{UNAVAILABLE} : aucune page n’a pu être entièrement mesurée.</p>}
            </article>
            <article className="panel opportunity-panel"><div className="panel-heading"><div><span className="section-number">02</span><div><h3>Potentiel d’amélioration</h3><p>Après les optimisations chiffrées</p></div></div><span className="estimate">Estimé</span></div>
              <div className="potential-visual"><div><span>Actuel</span><strong>{metric('co2PerView')}</strong><small>g CO₂e / vue</small></div><Icon name="arrow"/><div className="future"><span>Objectif</span><strong>{metric('targetCo2PerView')}</strong><small>g CO₂e / vue</small></div></div>
              <div className="saving-row"><span><Icon name="leaf" size={16}/> Gain annuel estimé</span><strong>{metric('annualSaving') === UNAVAILABLE ? UNAVAILABLE : `${metric('annualSaving')} kg CO₂e`}</strong></div>
            </article>
          </div>
        </section>)}

        {activeTab === 'pages' && (!analysis || !selectedPage ? emptyState : <>
        <section id="pages" className="anchor-section content-section tab-panel">
          <div className="section-heading"><div><span className="section-kicker">03 · Diagnostic par page</span><h2>Pages analysées</h2><p>Repérez les pages les plus lourdes et ouvrez leur diagnostic détaillé.</p></div><div className="filters"><span><Icon name="filter" size={15}/> Filtrer</span><select value={impact} onChange={e => setImpact(e.target.value)} aria-label="Filtrer par impact"><option>Tous</option><option>Fort</option><option>Modéré</option></select><select value={priority} onChange={e => setPriority(e.target.value)} aria-label="Filtrer par priorité"><option>Toutes</option><option>Élevée</option><option>Moyenne</option><option>Faible</option></select></div></div>
          <div className="table-panel"><div className="table-scroll"><table><thead><tr><th>Page</th><th><button onClick={() => setSort('weight')}>Poids {sort === 'weight' && '↓'}</button></th><th><button onClick={() => setSort('carbon')}>CO₂e / vue {sort === 'carbon' && '↓'}</button></th><th>Source principale</th><th>Priorité</th><th><span className="sr-only">Action</span></th></tr></thead>
            <tbody>{visiblePages.length === 0 && <tr><td colSpan={6}>Aucune page ne correspond à ces filtres.</td></tr>}{visiblePages.map(page => <tr key={page.path} className={selectedPage.path === page.path ? 'selected-row' : ''}><td><button className="page-name" onClick={() => { setSelectedPath(page.path); scrollTo('page-detail') }}><span>{page.title}</span><small>{analysis.host}{page.path}</small></button></td><td className="mono">{page.bytes === null ? UNAVAILABLE : `${formatNumber(bytesToMo(page.bytes), 2)} Mo`}</td><td className="mono">{page.co2PerView === null ? UNAVAILABLE : `${formatNumber(page.co2PerView, 3)} g`}</td><td>{page.mainSource ?? UNAVAILABLE}</td><td>{page.priority && <span className={`priority priority-${page.priority.toLowerCase().replace('é', 'e')}`}>{page.priority}</span>}{page.unmeasuredResources > 0 && <span className="review-tag" title={`${page.unmeasuredResources} ressource(s) non mesurée(s)`}>À vérifier</span>}</td><td><button className="row-action" aria-label={`Voir le détail de ${page.title}`} onClick={() => { setSelectedPath(page.path); scrollTo('page-detail') }}><Icon name="chevron" size={17}/></button></td></tr>)}</tbody></table></div></div>
        </section>

        <section id="page-detail" className="anchor-section page-detail">
          <div className="detail-top"><div><span className="section-kicker">Page sélectionnée</span><h2>{selectedPage.title}</h2><p>{analysis.host}{selectedPage.path}</p></div><a className="secondary-button" href={selectedPage.url} target="_blank" rel="noopener noreferrer">Ouvrir la page <Icon name="external" size={15}/></a></div>
          <div className="detail-grid"><article className="detail-score"><span>Impact estimé</span><strong>{formatNumber(selectedPage.co2PerView, 3)}{selectedPage.co2PerView !== null && <small> g CO₂e</small>}</strong><p>par consultation</p><div className="score-line"><span style={{ width: `${selectedPage.estimate === null ? 0 : (1 - selectedPage.estimate.cleanerThan.value) * 100}%` }}/></div><small>{selectedPage.estimate === null ? `${selectedPage.unmeasuredResources} ressource(s) n’ont pas pu être mesurées` : ratingText(selectedPage.estimate)}</small></article>
            <article className="resource-card"><div className="donut-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={pageRows.filter(r => r.bytes > 0)} dataKey="bytes" nameKey="name" innerRadius={48} outerRadius={69} paddingAngle={2} stroke="none">{pageRows.filter(r => r.bytes > 0).map(item => <Cell key={item.key} fill={item.color}/>)}</Pie><Tooltip formatter={(value) => formatBytes(Number(value))} contentStyle={{ borderRadius: 8, borderColor: '#dfe6dc', fontSize: 12 }}/></PieChart></ResponsiveContainer><div><strong>{selectedPage.bytes === null ? '—' : formatNumber(bytesToMo(selectedPage.bytes), 2)}</strong><small>{selectedPage.bytes === null ? UNAVAILABLE : 'Mo'}</small></div></div><div className="resource-legend"><h3>Ressources transférées</h3>{pageRows.map(item => <p key={item.key}><span><i style={{ background: item.color }}/>{item.name}</span><strong>{item.size}</strong></p>)}</div></article></div>
        </section>
        </>)}

        {activeTab === 'recommendations' && (!analysis ? emptyState : <section id="recommendations" className="anchor-section recommendations-section tab-panel">
          <div className="recommendations-header"><div><span className="section-kicker">04 · Plan d’action</span><h2>Les améliorations à plus fort impact</h2><p>Chaque recommandation part d’une mesure faite sur {analysis.host} le {formatDateTime(analysis.analyzedAt)}.</p></div><div className="recommendation-summary"><strong>{metric('potentialReduction') === UNAVAILABLE ? UNAVAILABLE : `− ${metric('potentialReduction')} %`}</strong><span>de réduction potentielle</span></div></div>
          {recs.length === 0 && <p className="recommendations-empty">Aucune optimisation n’a été détectée sur les pages analysées.</p>}
          <div className="recommendations-list">{shownRecs.map((rec: Recommendation, index) => {
            const f = recommendationFigures(rec)
            const open = openRecId === rec.id
            return <article className="recommendation" key={rec.id}><div className="recommendation-index">{String(index + 1).padStart(2, '0')}</div><div className="resource-icon"><Icon name={REC_ICON[rec.kind]} size={22}/></div><div className="recommendation-body"><div className="recommendation-meta"><span className={`rec-priority ${rec.tone}`}>{TONE_LABEL[rec.tone]}</span><span>{rec.scope}</span></div><h3>{rec.title}</h3><div className="resource-name">{rec.resource}</div><dl><div><dt>Constat</dt><dd>{rec.finding}</dd></div><div><dt>Action suggérée</dt><dd>{rec.action}</dd></div></dl><div className="recommendation-footer"><div className="before-after"><span><small>Avant</small>{f.before}</span><Icon name="arrow" size={16}/><span><small>Après</small>{f.after}</span></div><div className="saving"><small>Économie estimée</small><strong>{f.saving}</strong><span>{f.carbon}</span></div><div className="effort"><small>Effort</small><strong>{rec.effort}</strong></div><button className="details-button" aria-expanded={open} onClick={() => setOpenRecId(open ? null : rec.id)}>{open ? 'Masquer le détail' : 'Voir le détail'} <Icon name="chevron" size={15}/></button></div>
              {open && <div className="recommendation-details"><p><strong>Pages concernées :</strong> {rec.pagePaths.join(', ') || '—'}</p><p><strong>Hypothèse :</strong> {rec.assumption ?? 'aucune économie chiffrée : l’effet dépend du code du site et doit être mesuré après modification.'}</p></div>}
            </div></article>
          })}</div>
          {recs.length > VISIBLE_RECS && <button className="show-more" onClick={() => setShowAllRecs(v => !v)}>{showAllRecs ? 'Afficher moins de recommandations' : `Afficher les ${recs.length - VISIBLE_RECS} autres recommandations`} <Icon name="arrow" size={16}/></button>}
        </section>)}

        {activeTab === 'live' && (!analysis ? emptyState : <LivePanel key={analysis.host} analysis={analysis}/>)}

        {activeTab === 'history' && <section id="history" className="history-section tab-panel">
          <div className="history-banner"><div className="history-icon"><Icon name="history"/></div><div><h3>Suivez vos progrès dans le temps</h3><p>Relancez une analyse après vos optimisations pour mesurer leur effet réel. La première analyse d’une adresse sert de référence.</p></div><button className="secondary-button" onClick={() => { inputRef.current?.focus(); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Nouvelle analyse <Icon name="arrow" size={15}/></button></div>
          {sites.length === 0 ? <p className="history-empty">Aucune analyse enregistrée pour le moment.</p> : <div className="history-list">{sites.map((site, siteIndex) => {
            const open = expandedSites.has(site.key)
            const changeCount = site.entries.filter(e => e.kind === 'change').length
            const panelId = `history-site-${siteIndex}`
            return <article key={site.key} className={`history-site ${open ? 'open' : ''}`}>
              <h3><button className="history-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => toggleSite(site.key)}>
                <span className="history-url"><strong>{site.url}</strong><small>Dernière vérification : {formatDateTime(site.lastCheckedAt)}</small></span>
                <span className="history-stats"><span>{site.checkCount} analyse{site.checkCount > 1 ? 's' : ''}</span><span>{changeCount} changement{changeCount > 1 ? 's' : ''}</span></span>
                <Icon name="chevron" size={17}/>
              </button></h3>
              {open && <div className="history-body" id={panelId}>
                <div className="history-latest">
                  <p>Valeurs actuelles · vérifiées le {formatDateTime(site.lastCheckedAt)}</p>
                  {store.analyses[site.latestAnalysisId] && <button className="secondary-button compact-button" onClick={() => showAnalysis(site.latestAnalysisId)}>Afficher la dernière analyse <Icon name="arrow" size={15}/></button>}
                </div>
                <ol className="history-timeline">{[...site.entries].reverse().map(entry => <li key={entry.analysisId} className={`history-entry ${entry.kind}`}>
                  <div className="entry-head"><time dateTime={entry.date}>{formatDateTime(entry.date)}</time><span className="entry-kind">{entry.kind === 'baseline' ? 'Analyse de référence' : entry.kind === 'method' ? 'Nouvelle méthode de calcul (1ClickImpact) : nouvelle référence' : `${entry.changes.length} indicateur${entry.changes.length > 1 ? 's' : ''} modifié${entry.changes.length > 1 ? 's' : ''}`}</span>{store.analyses[entry.analysisId] && <button className="inline-link" onClick={() => showAnalysis(entry.analysisId)}>Afficher</button>}</div>
                  {entry.kind !== 'change'
                    ? <dl className="entry-values">{TRACKED.map(def => <div key={def.key}><dt>{def.label}</dt><dd>{formatNumber(entry.snapshot[def.key] ?? null, def.decimals)}{entry.snapshot[def.key] != null && <small> {def.unit}</small>}</dd></div>)}</dl>
                    : <div className="change-scroll"><table className="change-table"><thead><tr><th>Indicateur</th><th>Avant</th><th>Après</th><th>Écart</th></tr></thead><tbody>{entry.changes.map(c => {
                      const unit = (v: number | null) => v === null ? '' : ` ${c.unit}`
                      const tone = c.diff === null || !LOWER_IS_BETTER.includes(c.key) ? '' : c.diff < 0 ? 'positive' : 'negative'
                      return <tr key={c.key}><td>{c.label}</td><td className="mono">{formatNumber(c.previous, c.decimals)}{unit(c.previous)}</td><td className="mono">{formatNumber(c.next, c.decimals)}{unit(c.next)}</td><td className={`mono ${tone}`}>{c.diff === null ? '—' : `${formatSigned(c.diff, c.decimals)} ${c.unit === '%' ? 'pts' : c.unit}`}</td></tr>
                    })}</tbody></table></div>}
                </li>)}</ol>
                <p className="history-footnote">Comparaison à la précision affichée. Les émissions mensuelles et le gain annuel dépendent du trafic saisi et ne sont pas comparés.</p>
              </div>}
            </article>
          })}</div>}
        </section>}
      </>}

      <footer><p>Les résultats sont des estimations basées sur le poids transféré, l’intensité carbone du réseau et le trafic renseigné.</p><span>CarbonScope · co2.js · Sustainable Web Design v4</span></footer>
    </main>

    {methodOpen && analysis && <div className="modal-backdrop" role="presentation" onMouseDown={() => setMethodOpen(false)}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="method-title" onMouseDown={e => e.stopPropagation()}><button className="modal-close" onClick={() => setMethodOpen(false)} aria-label="Fermer"><Icon name="close"/></button><span className="modal-icon"><Icon name="info"/></span><h2 id="method-title">Comprendre le calcul</h2><p>Méthode de calcul de 1ClickImpact (Website Carbon), calculée avec co2.js {analysis.methodology.co2jsVersion} (modèle {analysis.methodology.model}), à partir des octets réellement transférés par chaque page analysée :</p><p className="method-formula">CO₂e par vue = octets ÷ 1 073 741 824 × {formatNumber(analysis.methodology.kWhPerGB, 2)} kWh/Go × {formatNumber(analysis.methodology.gridIntensity, 0)} g CO₂e/kWh</p><h3>Hypothèses de cette analyse</h3><ul><li>Chaque vue est un chargement complet de la page (pas de cache), version bureau.</li><li>Énergie : {formatNumber(analysis.methodology.kWhPerGB, 2)} kWh/Go (centres de données 0,067, réseaux 0,072, appareils 0,161, fabrication comprise).</li><li>Intensité carbone moyenne mondiale : {formatNumber(analysis.methodology.gridIntensity, 0)} g CO₂e/kWh (Ember).</li><li>Hébergement : {greenHostingText(analysis.methodology.greenHosting)} (Green Web Foundation, via co2.js){analysis.methodology.greenHosting ? ` ; énergie opérationnelle du centre de données comptée à ${formatNumber(analysis.methodology.renewableIntensity, 1)} g CO₂e/kWh` : ''}.</li>{siteEstimate && <li>Réseau standard : {formatNumber(siteEstimate.gridGrams, 3)} g CO₂e par vue ; hébergement renouvelable : {formatNumber(siteEstimate.renewableGrams, 3)} g CO₂e par vue.</li>}<li>Note A+ à F et « plus propre que » : échelle de notation SWD v4 de co2.js (Digital Carbon Ratings, HTTP Archive), interpolée dans chaque tranche.</li><li>{monthlyViews === null ? 'Trafic mensuel non renseigné.' : `${formatNumber(monthlyViews, 0)} consultations mensuelles renseignées.`}</li><li>{analysis.pagesAnalyzed} pages analysées sur les {analysis.pagesDiscovered} découvertes (limite : {analysis.methodology.maxPages}) ; 1 Mo = 1 048 576 octets.</li></ul>
      <h3>Indicateurs</h3><dl className="method-list">{INDICATORS.map(def => <div key={def.key}><dt>{def.label} <span>{def.unit} · {def.nature.toLowerCase()}</span></dt><dd><strong>Entrées :</strong> {def.inputs}<br/><strong>Calcul :</strong> {def.calculation}</dd></div>)}</dl>
      <h3>Limites</h3><ul>{analysis.limitations.map(l => <li key={l}>{l}</li>)}</ul>
      <div className="modal-warning"><Icon name="warning" size={17}/><p>Ces valeurs servent à comparer et prioriser. Elles ne constituent pas un bilan carbone réglementaire. « {UNAVAILABLE} » signale une donnée manquante, distincte d’une valeur mesurée à zéro.</p></div><button className="primary-button" onClick={() => setMethodOpen(false)}>J’ai compris</button></section></div>}
  </div>
}

