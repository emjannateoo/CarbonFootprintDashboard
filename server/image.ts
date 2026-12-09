// Reads image format and intrinsic dimensions from the first bytes of the file.

export type ImageFormat = 'jpeg' | 'png' | 'gif' | 'webp' | 'avif' | 'svg' | 'other'

export interface ImageInfo {
  format: ImageFormat
  width: number | null
  height: number | null
}

export function formatFromContentType(contentType: string, url: string): ImageFormat {
  const ct = contentType.split(';')[0].trim()
  if (ct === 'image/jpeg' || ct === 'image/jpg' || ct === 'image/pjpeg') return 'jpeg'
  if (ct === 'image/png') return 'png'
  if (ct === 'image/gif') return 'gif'
  if (ct === 'image/webp') return 'webp'
  if (ct === 'image/avif') return 'avif'
  if (ct === 'image/svg+xml') return 'svg'
  const ext = new URL(url).pathname.toLowerCase().match(/\.(\w+)$/)?.[1]
  if (ext === 'jpg' || ext === 'jpeg') return 'jpeg'
  if (ext === 'png' || ext === 'gif' || ext === 'webp' || ext === 'avif' || ext === 'svg') return ext === 'svg' ? 'svg' : ext
  return 'other'
}

function sniffFormat(b: Buffer): ImageFormat | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47) return 'png'
  if (b.length >= 6 && b.toString('ascii', 0, 3) === 'GIF') return 'gif'
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp'
  if (b.length >= 12 && b.toString('ascii', 4, 8) === 'ftyp' && /avi[fs]/.test(b.toString('ascii', 8, 12))) return 'avif'
  return null
}

function jpegSize(b: Buffer): [number, number] | null {
  let i = 2
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue }
    const marker = b[i + 1]
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue }
    const length = b.readUInt16BE(i + 2)
    // SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]
    }
    i += 2 + length
  }
  return null
}

function webpSize(b: Buffer): [number, number] | null {
  const chunk = b.toString('ascii', 12, 16)
  if (chunk === 'VP8 ' && b.length >= 30) return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
  if (chunk === 'VP8L' && b.length >= 25) {
    const bits = b.readUInt32LE(21)
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]
  }
  if (chunk === 'VP8X' && b.length >= 30) return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
  return null
}

export function inspectImage(head: Buffer | null, contentType: string, url: string): ImageInfo {
  const format = (head && sniffFormat(head)) ?? formatFromContentType(contentType, url)
  let size: [number, number] | null = null
  try {
    if (head) {
      if (format === 'png' && head.length >= 24) size = [head.readUInt32BE(16), head.readUInt32BE(20)]
      else if (format === 'gif' && head.length >= 10) size = [head.readUInt16LE(6), head.readUInt16LE(8)]
      else if (format === 'jpeg') size = jpegSize(head)
      else if (format === 'webp') size = webpSize(head)
    }
  } catch {
    size = null
  }
  return { format, width: size?.[0] ?? null, height: size?.[1] ?? null }
}
