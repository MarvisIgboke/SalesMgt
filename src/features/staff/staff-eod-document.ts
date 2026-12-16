import type { StaffEodDocument } from '@/lib/api/endpoints/staff-eod'
import { downloadPdf } from '@/lib/pdf'
import { triggerDownload } from '@/lib/utils'
import { formatCurrency, formatDate, formatNumber } from '@/lib/utils'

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

/** Header first: business name, address, staff position, report name, date, then details. */
export function staffEodLines(doc: StaffEodDocument): string[] {
  const lines: string[] = []

  lines.push(center(doc.business_name ?? 'SalesMgt'))
  if (doc.business_address) lines.push(center(doc.business_address))
  if (doc.business_phone) lines.push(center(`Tel: ${doc.business_phone}`))
  lines.push('-'.repeat(WIDTH))
  lines.push(center(doc.document_name.toUpperCase()))
  lines.push(center(`${doc.branch_name} · ${formatDate(doc.report_date)}`))
  lines.push('-'.repeat(WIDTH))
  lines.push(row('Staff', doc.staff_name))
  lines.push(row('Position', doc.staff_position))
  lines.push(row('Report', doc.reference))
  lines.push(row('Generated', formatDate(doc.generated_at)))
  lines.push('-'.repeat(WIDTH))

  doc.sections.forEach((section, index) => {
    lines.push('')
    lines.push(section.title.toUpperCase())
    lines.push('-'.repeat(WIDTH))
    section.kpis.forEach((kpi) => lines.push(row(kpi.label, display(kpi.value))));
    if (section.columns.length > 0) {
      lines.push(section.columns.join(' | '))
      section.rows.forEach((record) => lines.push(section.columns.map((column) => display(record[column])).join(' | ')))
    }
    if (index < doc.sections.length - 1) lines.push('')
  })

  lines.push('')
  lines.push('-'.repeat(WIDTH))
  lines.push(row('Audit hash', doc.audit_hash))
  lines.push(center('Submitted by staff signature: ________________'))

  return lines
}

export function downloadStaffEodPdf(doc: StaffEodDocument): void {
  downloadPdf(staffEodLines(doc), `${doc.reference}.pdf`, { fontSize: 8, margin: 28 })
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

export async function downloadStaffEodImage(doc: StaffEodDocument): Promise<void> {
  const lines = staffEodLines(doc)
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
      image.onerror = () => reject(new Error('Could not render report image'))
      image.src = url
    })
    const canvas = window.document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas unavailable')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(image, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Could not encode image')
    triggerDownload(blob, `${doc.reference}.png`)
  } finally {
    URL.revokeObjectURL(url)
  }
}
