// French number formatting shared by the dashboard, the PDF report and the server-written recommendation text.
// Binary units: 1 Ko = 1 024 octets, 1 Mo = 1 048 576 octets.

export const UNAVAILABLE = 'Indisponible'

const formatters = new Map<number, Intl.NumberFormat>()
function formatter(decimals: number) {
  let f = formatters.get(decimals)
  if (!f) {
    f = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    formatters.set(decimals, f)
  }
  return f
}

/** Rounds half away from zero at the given precision (the value a user sees). */
export function roundTo(value: number, decimals: number) {
  const factor = 10 ** decimals
  return Math.sign(value) * Math.round(Math.abs(value) * factor + Number.EPSILON) / factor
}

export function formatNumber(value: number | null | undefined, decimals: number): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return UNAVAILABLE
  const rounded = roundTo(value, decimals)
  return formatter(decimals).format(rounded === 0 ? 0 : rounded)
}

/** "+ 0,12" / "− 0,12" / "0,00" */
export function formatSigned(value: number | null, decimals: number): string {
  if (value === null || !Number.isFinite(value)) return UNAVAILABLE
  const rounded = roundTo(value, decimals)
  if (rounded === 0) return formatNumber(0, decimals)
  return `${rounded > 0 ? '+' : '−'} ${formatNumber(Math.abs(rounded), decimals)}`
}

export const KO = 1024
export const MO = 1024 * 1024

export function bytesToMo(bytes: number) {
  return bytes / MO
}

/** Adaptive size for individual resources: "820 o", "653 Ko", "2,38 Mo". */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return UNAVAILABLE
  if (bytes < KO) return `${formatNumber(bytes, 0)} o`
  if (bytes < MO) return `${formatNumber(bytes / KO, 0)} Ko`
  return `${formatNumber(bytes / MO, 2)} Mo`
}

export function formatPercent(ratio: number | null | undefined, decimals = 0): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return UNAVAILABLE
  return `${formatNumber(ratio * 100, decimals)} %`
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function formatRelativeDay(iso: string): string {
  const date = new Date(iso)
  const today = new Date()
  const time = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  const sameDay = date.toDateString() === today.toDateString()
  if (sameDay) return `aujourd’hui, ${time}`
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return `hier, ${time}`
  return `${date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}, ${time}`
}

/** g CO₂e per view: 3 decimals below 0.1 g (light pages), 2 above. */
export function formatGrams(grams: number | null | undefined): string {
  return formatNumber(grams, grams != null && grams < 0.1 ? 3 : 2)
}
