import type { ReactNode } from 'react'
import { UNAVAILABLE } from '../shared/format'
import carbonScopeLockup from './assets/carbonscope-logo-lockup.png'
import carbonScopeLockupLight from './assets/carbonscope-logo-lockup-light.png'
import carbonScopeMark from './assets/carbonscope-mark.png'

// Small building blocks shared by every tab: icons, logos, metric cards, panel headings, empty state.

export type IconName =
  | 'leaf' | 'overview' | 'pages' | 'spark' | 'history' | 'arrow' | 'globe' | 'info' | 'trend' | 'check'
  | 'warning' | 'image' | 'code' | 'video' | 'font' | 'chevron' | 'menu' | 'close' | 'external'
  | 'download' | 'zip' | 'plug' | 'refresh' | 'link' | 'trash' | 'calculator'

/** Icon image files: Lucide (ISC licence) and a Google Material Symbols tree (Apache 2.0), see src/assets/icons. */
const FILES = import.meta.glob<string>('./assets/icons/*.svg', { eager: true, import: 'default', query: '?url' })
export const iconUrl = (name: string) => FILES[`./assets/icons/${name}.svg`]

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <span aria-hidden="true" className="icon" style={{ width: size, height: size, ['--icon' as string]: `url("${iconUrl(name)}")` }}/>
}

/** Full logo for light headers. */
export function BrandArtwork() {
  return <span className="brand-artwork" role="img" aria-label="CarbonScope"><img src={carbonScopeLockup} alt="" aria-hidden="true"/></span>
}

/** Sidebar logo: the square mark when collapsed, the light lockup when expanded. */
export function SidebarBrand() {
  return <span className="sidebar-brand" role="img" aria-label="CarbonScope">
    <img className="brand-mark" src={carbonScopeMark} alt="" aria-hidden="true"/>
    <img className="brand-lockup" src={carbonScopeLockupLight} alt="" aria-hidden="true"/>
  </span>
}

export function Metric({ label, value, unit, hint, featured, nature }: { label: string; value: string; unit?: string; hint: ReactNode; featured?: boolean; nature: 'Estimé' | 'Mesuré' }) {
  const unavailable = value === UNAVAILABLE
  return <article className={`metric ${featured ? 'metric-featured' : ''}`}>
    <div className="metric-label">{label} <span className="estimate">{nature}</span></div>
    <div className={`metric-value ${unavailable ? 'metric-unavailable' : ''}`}>{value}{!unavailable && unit && <small>{unit}</small>}</div>
    <div className="metric-hint">{hint}</div>
  </article>
}

export function PanelHeading({ number, title, subtitle, nature }: { number: string; title: string; subtitle: ReactNode; nature?: 'Estimé' | 'Mesuré' }) {
  return <div className="panel-heading">
    <div><span className="section-number">{number}</span><div><h3>{title}</h3><p>{subtitle}</p></div></div>
    {nature && <span className="estimate">{nature}</span>}
  </div>
}

export function EmptyState({ onStart }: { onStart: () => void }) {
  return <section className="history-banner empty-state tab-panel">
    <div className="history-icon"><Icon name="leaf"/></div>
    <div><h3>Aucune analyse pour le moment</h3><p>Saisissez l’adresse d’une page ci-dessus puis lancez l’analyse pour afficher ses résultats.</p></div>
    <button className="secondary-button" onClick={onStart}>Saisir une adresse <Icon name="arrow" size={15}/></button>
  </section>
}
