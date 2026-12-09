import type { ImageInfo } from './image'
import type { ResourceKind } from './extract'
import type { PageResult } from '../src/types/analysis'

export type FontFormat = 'woff2' | 'woff' | 'ttf' | 'otf' | 'eot' | 'other'

export interface MeasuredResource {
  url: string
  kind: ResourceKind
  /** Transferred bytes. 0 when the resource fails for every client; null when it could not be measured. */
  bytes: number | null
  outcome: 'ok' | 'failed' | 'unmeasured'
  status: number | null
  contentType: string
  contentEncoding: string | null
  thirdParty: boolean
  image?: ImageInfo
  fontFormat?: FontFormat
  poster?: string
  /** Decoded body, kept only for stylesheets (to find fonts and imports). */
  cssText?: string
}

export interface MeasuredPage {
  result: PageResult
  /** All resources of the page, including the HTML document itself. */
  resources: MeasuredResource[]
}
