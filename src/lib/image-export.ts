import { triggerDownload } from '@/lib/utils'

export interface TextImageOptions {
  fontSize?: number
  lineHeight?: number
  width?: number
  margin?: number
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Export mono-spaced text lines as a PNG using SVG → canvas (no external dependency). */
export async function downloadTextImage(
  lines: string[],
  filename: string,
  options: TextImageOptions = {},
): Promise<void> {
  const fontSize = options.fontSize ?? 12
  const lineHeight = options.lineHeight ?? 19
  const width = options.width ?? 1040
  const margin = options.margin ?? 36
  const height = margin + 16 + lines.length * lineHeight + 40

  const textNodes = lines.map((line, index) =>
    `<text x="${margin}" y="${margin + 16 + index * lineHeight}" font-family="Consolas, 'Courier New', monospace" font-size="${fontSize}" fill="#111">${escapeXml(line)}</text>`,
  ).join('')

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#ffffff"/>${textNodes}</svg>`
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))

  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Could not render image'))
      image.src = url
    })

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0)

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Could not encode image')

    triggerDownload(blob, `${filename.replace(/\.png$/i, '')}.png`)
  } finally {
    URL.revokeObjectURL(url)
  }
}
