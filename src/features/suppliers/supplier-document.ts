import { downloadPdf } from '@/lib/pdf'
import { triggerDownload } from '@/lib/utils'
import { formatCurrency, formatDate, formatNumber } from '@/lib/utils'

export interface SupplierDocumentData {
  document_name: string
  reference: string
  date: string
  business_name?: string | null
  business_address?: string | null
  user_name?: string | null
  user_position?: string | null
  supplier: { name?: string; address?: string; email?: string; phone?: string }
  fields?: Array<{ label: string; value: unknown }>
  columns?: string[]
  rows?: Array<Record<string, unknown>>
  totals?: Array<{ label: string; value: number }>
  notes?: string | null
}

const WIDTH = 64

function center(text: string): string {
  const pad = Math.max(0, Math.floor((WIDTH - text.length) / 2))
  return ' '.repeat(pad) + text
}

function row(label: string, value: string): string {
  const pad = Math.max(1, WIDTH - label.length - value.length)
  return `${label}${' '.repeat(pad)}${value}`
}

function display(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'number') return Number.isInteger(value) ? formatNumber(value) : formatCurrency(value)
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** Header first: business name, address, user position, document name, date, then details. */
export function supplierDocumentLines(doc: SupplierDocumentData): string[] {
  const lines: string[] = []

  lines.push(center(doc.business_name ?? 'SalesMgt'))
  if (doc.business_address) lines.push(center(doc.business_address))
  lines.push('-'.repeat(WIDTH))
  lines.push(center(doc.document_name.toUpperCase()))
  lines.push(center(`${doc.reference} · ${formatDate(doc.date)}`))
  lines.push('-'.repeat(WIDTH))
  lines.push(row('Prepared by', doc.user_name ?? '—'))
  lines.push(row('Position', doc.user_position ?? '—'))
  lines.push(row('Supplier', doc.supplier.name ?? '—'))
  if (doc.supplier.address) lines.push(center(doc.supplier.address))
  lines.push('-'.repeat(WIDTH));

  (doc.fields ?? []).forEach((field) => lines.push(row(field.label, display(field.value))));

  if (doc.columns?.length) {
    lines.push('');
    lines.push(doc.columns.join(' | '));
    (doc.rows ?? []).forEach((record) => lines.push(doc.columns!.map((column) => display(record[column])).join(' | ')))
  }

  if (doc.totals?.length) {
    lines.push('')
    lines.push('-'.repeat(WIDTH))
    doc.totals.forEach((total) => lines.push(row(total.label, formatCurrency(total.value))))
  }

  if (doc.notes) {
    lines.push('')
    lines.push(`Notes: ${doc.notes}`)
  }

  lines.push('')
  lines.push(center('End of document'))
  return lines
}

export function downloadSupplierDocumentPdf(doc: SupplierDocumentData, filename: string): void {
  downloadPdf(supplierDocumentLines(doc), `${filename}.pdf`, { fontSize: 8, margin: 28 })
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

export async function downloadSupplierDocumentImage(doc: SupplierDocumentData, filename: string): Promise<void> {
  const lines = supplierDocumentLines(doc)
  const fontSize = 12
  const lineHeight = 19
  const width = 1040
  const height = 90 + lines.length * lineHeight + 40

  const textNodes = lines.map((line, index) =>
    `<text x="36" y="${52 + index * lineHeight}" font-family="Consolas, 'Courier New', monospace" font-size="${fontSize}" fill="#111">${escapeXml(line)}</text>`,
  ).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#ffffff"/>${textNodes}</svg>`
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))

  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Could not render document image'))
      image.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas unavailable')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(image, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Could not encode image')
    triggerDownload(blob, `${filename}.png`)
  } finally {
    URL.revokeObjectURL(url)
  }
}
