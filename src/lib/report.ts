import type { jsPDF as JsPDF } from 'jspdf'
import type { Analysis } from '../types/analysis'
import { bytesToMo, formatDateTime, formatNumber, UNAVAILABLE } from './format'
import { INDICATORS, indicatorText } from './indicators'
import { breakdownRows, greenHostingText, pageSummary, ratingText, recommendationFigures, TONE_LABEL } from './view'

/**
 * Builds the PDF report for one analysis. Every value goes through the same formatters as the
 * results view, so the PDF matches the screen.
 */

// jsPDF's built-in fonts use WinAnsi encoding: map the few characters outside it.
function pdfText(value: string): string {
  return value
    .replace(/₂/g, '2')
    .replace(/[   ]/g, ' ')
    .replace(/[−–—]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/≈/g, '~')
    .replace(/…/g, '...')
    .replace(/œ/g, 'oe')
    .replace(/•/g, '-')
    .replace(/[^\x00-\xff]/g, '?')
}

const FOREST: [number, number, number] = [16, 47, 37]
const MUTED: [number, number, number] = [102, 113, 106]
const INK: [number, number, number] = [29, 41, 35]
const LINE: [number, number, number] = [223, 230, 220]
const SAGE: [number, number, number] = [237, 243, 237]

export function reportFileName(analysis: Analysis) {
  const d = new Date(analysis.analyzedAt)
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
  return `carbonscope-${analysis.host.replace(/[^a-z0-9.-]/gi, '_')}-${stamp}.pdf`
}

export function preloadPdfLibrary() {
  return import('jspdf')
}

export async function buildReport(analysis: Analysis, monthlyViews: number | null): Promise<{ blob: Blob; fileName: string }> {
  const { jsPDF } = await import('jspdf')
  const doc: JsPDF = new jsPDF({ unit: 'pt', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const margin = 48
  const width = pageW - margin * 2
  let y = margin

  const ensure = (space: number) => {
    if (y + space > pageH - margin - 20) { doc.addPage(); y = margin }
  }
  const font = (size: number, style: 'normal' | 'bold' = 'normal', color = INK) => {
    doc.setFont('helvetica', style)
    doc.setFontSize(size)
    doc.setTextColor(...color)
  }
  const write = (text: string, x: number, maxWidth: number, lineHeight: number) => {
    const lines = doc.splitTextToSize(pdfText(text), maxWidth) as string[]
    ensure(lines.length * lineHeight)
    doc.text(lines, x, y)
    y += lines.length * lineHeight
    return lines.length
  }
  const heading = (text: string) => {
    ensure(48)
    y += 14
    font(13, 'bold', FOREST)
    doc.text(pdfText(text), margin, y)
    y += 8
    doc.setDrawColor(...LINE)
    doc.line(margin, y, margin + width, y)
    y += 16
  }
  /** Table rows with a wrapping first column. */
  const table = (columns: { label: string; width: number; align?: 'left' | 'right' }[], rows: string[][]) => {
    const lineH = 12
    const drawHeader = () => {
      font(8, 'bold', MUTED)
      let x = margin
      for (const c of columns) {
        doc.text(pdfText(c.label), c.align === 'right' ? x + c.width - 4 : x + 4, y, { align: c.align ?? 'left' })
        x += c.width
      }
      y += 6
      doc.setDrawColor(...LINE)
      doc.line(margin, y, margin + width, y)
      y += 12
    }
    ensure(40)
    drawHeader()
    for (const row of rows) {
      font(9, 'normal', INK)
      const cells = row.map((cell, i) => doc.splitTextToSize(pdfText(cell), columns[i].width - 8) as string[])
      const height = Math.max(...cells.map(c => c.length)) * lineH
      if (y + height > pageH - margin - 20) { doc.addPage(); y = margin; drawHeader(); font(9, 'normal', INK) }
      let x = margin
      cells.forEach((lines, i) => {
        const c = columns[i]
        doc.text(lines, c.align === 'right' ? x + c.width - 4 : x + 4, y, { align: c.align ?? 'left' })
        x += c.width
      })
      y += height - lineH + 8
      doc.setDrawColor(...LINE)
      doc.line(margin, y, margin + width, y)
      y += 12
    }
  }

  // Header band
  doc.setFillColor(...FOREST)
  doc.rect(0, 0, pageW, 86, 'F')
  font(20, 'bold', [255, 255, 255])
  doc.text('CarbonScope', margin, 42)
  font(10, 'normal', [182, 210, 188])
  doc.text(pdfText('Rapport d’analyse environnementale du web'), margin, 62)
  y = 120

  font(9, 'bold', MUTED)
  doc.text(pdfText('SITE ANALYSÉ'), margin, y)
  y += 16
  font(14, 'bold', INK)
  write(analysis.url, margin, width, 17)
  y += 6
  font(10, 'normal', MUTED)
  write(`Analyse du ${formatDateTime(analysis.analyzedAt)} · ${pageSummary(analysis)}`, margin, width, 14)
  write(`Pages découvertes : ${analysis.pagesDiscovered} · Durée : ${formatNumber(analysis.durationMs / 1000, 1)} s`, margin, width, 14)

  heading('Indicateurs')
  const views = monthlyViews === null ? UNAVAILABLE : `${formatNumber(monthlyViews, 0)} vues / mois`
  table(
    [{ label: 'Indicateur', width: 200 }, { label: 'Valeur', width: 95, align: 'right' }, { label: 'Unité', width: 70 }, { label: 'Nature', width: width - 365 }],
    INDICATORS.map(def => {
      const suffix = def.key === 'annualEmissions' || def.key === 'annualSaving' ? ` (pour ${views})` : ''
      const value = indicatorText(def.key, analysis, monthlyViews)
      return [`${def.label}${suffix}`, def.key === 'potentialReduction' && value !== UNAVAILABLE ? `− ${value}` : value, def.unit, def.nature]
    }),
  )
  font(9, 'normal', MUTED)
  const est = analysis.indicators.estimate
  write(`${ratingText(est)}. ${greenHostingText(analysis.methodology.greenHosting).replace(/^./, c => c.toUpperCase())} (Green Web Foundation).${est ? ` Réseau standard : ${formatNumber(est.gridGrams, 3)} g CO₂e par vue ; hébergement renouvelable : ${formatNumber(est.renewableGrams, 3)} g CO₂e par vue.` : ''}`, margin, width, 12)

  heading('Répartition du poids transféré (moyenne par page)')
  const rows = breakdownRows(analysis.breakdown)
  if (rows) table([{ label: 'Type', width: 200 }, { label: 'Poids', width: 120, align: 'right' }, { label: 'Part', width: width - 320, align: 'right' }], rows.map(r => [r.name, r.size, r.percent]))
  else { font(10, 'normal', MUTED); write(UNAVAILABLE, margin, width, 14) }

  heading('Pages analysées')
  table(
    [{ label: 'Page', width: 150 }, { label: 'Poids (Mo)', width: 65, align: 'right' }, { label: 'g CO₂e / vue', width: 75, align: 'right' }, { label: 'Note', width: 40 }, { label: 'Source principale', width: 100 }, { label: 'Priorité', width: width - 430 }],
    analysis.pages.map(p => [
      `${p.title}\n${p.path}`,
      p.bytes === null ? UNAVAILABLE : formatNumber(bytesToMo(p.bytes), 2),
      formatNumber(p.co2PerView, 3),
      p.estimate?.rating ?? UNAVAILABLE,
      p.mainSource ?? UNAVAILABLE,
      p.priority ?? 'À vérifier',
    ]),
  )

  heading(`Recommandations (${analysis.recommendations.length})`)
  if (!analysis.recommendations.length) { font(10, 'normal', MUTED); write('Aucune optimisation détectée sur les pages analysées.', margin, width, 14) }
  analysis.recommendations.forEach((rec, index) => {
    const f = recommendationFigures(rec)
    ensure(110)
    doc.setFillColor(...SAGE)
    doc.rect(margin, y - 11, width, 18, 'F')
    font(11, 'bold', FOREST)
    doc.text(pdfText(`${String(index + 1).padStart(2, '0')}  ${rec.title}`), margin + 6, y + 2)
    font(8, 'bold', MUTED)
    doc.text(pdfText(TONE_LABEL[rec.tone]), margin + width - 6, y + 2, { align: 'right' })
    y += 22
    font(9, 'normal', MUTED)
    write(`${rec.resource} · ${rec.scope}`, margin, width, 12)
    y += 4
    font(9, 'bold', INK); doc.text('Constat', margin, y); y += 12
    font(9, 'normal', INK); write(rec.finding, margin, width, 12)
    y += 4
    font(9, 'bold', INK); doc.text(pdfText('Action suggérée'), margin, y); y += 12
    font(9, 'normal', INK); write(rec.action, margin, width, 12)
    y += 4
    font(9, 'normal', MUTED)
    write(`Avant : ${f.before}  ->  Après : ${f.after}  ·  Économie : ${f.saving}  ·  ${f.carbon}  ·  Effort : ${rec.effort}`, margin, width, 12)
    if (rec.assumption) write(`Hypothèse : ${rec.assumption}.`, margin, width, 12)
    y += 12
  })

  heading('Méthodologie et limites')
  font(9, 'normal', INK)
  const m = analysis.methodology
  write(`Méthode de calcul de 1ClickImpact (Website Carbon), calculée avec co2.js ${m.co2jsVersion} (Green Web Foundation), modèle ${m.model} : CO₂e par vue = octets ÷ 1 073 741 824 × ${formatNumber(m.kWhPerGB, 2)} kWh/Go × ${formatNumber(m.gridIntensity, 0)} g CO₂e/kWh (intensité moyenne mondiale, Ember). Hébergement : ${greenHostingText(m.greenHosting)}${m.greenHosting ? ` ; énergie opérationnelle du centre de données à ${formatNumber(m.renewableIntensity, 1)} g CO₂e/kWh` : ''}. Chaque vue est un chargement complet (pas de cache), version bureau. Note A+ à F : échelle SWD v4 de co2.js (Digital Carbon Ratings). 1 Mo = 1 048 576 octets.`, margin, width, 12)
  y += 6
  for (const def of INDICATORS) {
    font(9, 'bold', INK); write(`${def.label} (${def.unit}, ${def.nature.toLowerCase()})`, margin, width, 12)
    font(9, 'normal', MUTED); write(`Entrées : ${def.inputs} Calcul : ${def.calculation}`, margin + 10, width - 10, 12)
    y += 3
  }
  y += 4
  for (const limit of analysis.limitations) { font(9, 'normal', MUTED); write(`• ${limit}`, margin, width, 12) }
  write('Ces valeurs servent à comparer et prioriser. Elles ne constituent pas un bilan carbone réglementaire.', margin, width, 12)

  const total = doc.getNumberOfPages()
  for (let i = 1; i <= total; i++) {
    doc.setPage(i)
    font(8, 'normal', MUTED)
    doc.text(pdfText(`CarbonScope · ${analysis.host} · ${formatDateTime(analysis.analyzedAt)}`), margin, pageH - 24)
    doc.text(`${i} / ${total}`, pageW - margin, pageH - 24, { align: 'right' })
  }
  doc.setProperties({ title: pdfText(`CarbonScope – ${analysis.host}`), subject: pdfText('Rapport d’analyse environnementale'), creator: 'CarbonScope' })

  return { blob: doc.output('blob'), fileName: reportFileName(analysis) }
}
