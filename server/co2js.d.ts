// co2.js ships no TypeScript declarations; this covers the parts used by the analyzer.
declare module '@tgwf/co2' {
  export class co2 {
    constructor(options?: { model?: 'swd' | '1byte'; version?: 3 | 4; rating?: boolean; results?: 'segment' })
    perVisit(bytes: number, green?: boolean): number | { total: number; rating: string }
    perByte(bytes: number, green?: boolean): number | { total: number; rating: string }
    perVisitTrace(bytes: number, green?: boolean, options?: Record<string, unknown>): { co2: number | { total: number; rating: string }; green: boolean; variables: Record<string, unknown> }
  }
  /** Green Web Foundation check: resolves to true when the domain's host is verified green. */
  export function hosting(domain: string, userAgentIdentifier?: string): Promise<boolean>
  export const averageIntensity: { type: string; data: Record<string, number> }
}
