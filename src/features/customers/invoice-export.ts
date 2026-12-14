import type { CustomerInvoiceDocument } from '@/lib/api/endpoints/customer-invoices'
import { downloadPdf } from '@/lib/pdf'
import { formatCurrency, formatDate } from '@/lib/utils'

function pad(label: string, value: string, width = 46): string {
  const padCount = Math.max(1, width - label.length - value.length)
  return `${label}${' '.repeat(padCount)}${value}`
}

function center(text: string, width = 46): string {
  const padCount = Math.max(0, Math.floor((width - text.length) / 2))
  return `${' '.repeat(padCount)}${text}`
}

/** Professional plain-text invoice layout shared by PDF and image exports. */
export function invoiceExportLines(doc: CustomerInvoiceDocument): string[] {
  const lines: string[] = []
  const currency = 'NGN'

  lines.push(center(doc.business.name ?? 'SalesMgt'))
  if (doc.business.address) lines.push(center(doc.business.address))
  if (doc.business.phone) lines.push(center(`Tel: ${doc.business.phone}`))
  if (doc.business.email) lines.push(center(doc.business.email))
  if (doc.branch) lines.push(center(doc.branch))
  lines.push('-'.repeat(46))
  lines.push(center('CREDIT INVOICE'))
  lines.push('-'.repeat(46))
  lines.push(pad('Invoice', doc.reference))
  lines.push(pad('Issue date', formatDate(doc.issue_date)))
  lines.push(pad('Due date', doc.due_date ? formatDate(doc.due_date) : '—'))
  lines.push(pad('Status', doc.status.toUpperCase().replace(/_/g, ' ')))
  lines.push('-'.repeat(46))
  lines.push(`Bill to: ${doc.customer.name ?? '—'} ${doc.customer.account_code ? `(${doc.customer.account_code})` : ''}`)
  if (doc.customer.address) lines.push(`         ${doc.customer.address}`)
  lines.push('-'.repeat(46))
  lines.push(pad('REF', 'DESCRIPTION', 46))
  doc.items.forEach((item) => {
    lines.push(pad(item.source_reference ?? '—', (item.description ?? 'Item').slice(0, 24), 46))
    lines.push(pad(`  x${item.quantity}`, formatCurrency(item.line_total, currency), 46))
  })
  lines.push('-'.repeat(46))
  lines.push(pad('Subtotal', formatCurrency(doc.subtotal, currency)))
  lines.push(pad('Discount', `-${formatCurrency(doc.discount_total, currency)}`))
  lines.push(pad('Tax', formatCurrency(doc.tax_total, currency)))
  lines.push(pad('TOTAL', formatCurrency(doc.total, currency)))
  lines.push(pad('Paid', formatCurrency(doc.amount_paid, currency)))
  lines.push(pad('BALANCE DUE', formatCurrency(doc.balance_due, currency)))
  lines.push('-'.repeat(46))
  if (doc.notes) lines.push(`Notes: ${doc.notes}`)
  if (doc.receipts.length > 0) {
    lines.push('')
    lines.push('Receipts:')
    doc.receipts.forEach((receipt) => {
      lines.push(pad(`  ${receipt.reference}`, formatCurrency(receipt.amount, currency)))
    })
  }
  lines.push('')
  lines.push(center('Thank you for your business'))
  return lines
}

export function downloadInvoicePdf(doc: CustomerInvoiceDocument): void {
  downloadPdf(invoiceExportLines(doc), `${doc.reference}.pdf`, { fontSize: 9, margin: 32 })
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Export the invoice as a PNG using SVG → canvas (no external dependency). */
export async function downloadInvoiceImage(doc: CustomerInvoiceDocument): Promise<void> {
  const lines = invoiceExportLines(doc)
  const fontSize = 14
  const lineHeight = 22
  const width = 900
  const height = 80 + lines.length * lineHeight + 40

  const textNodes = lines.map((line, index) =>
    `<text x="40" y="${60 + index * lineHeight}" font-family="Consolas, 'Courier New', monospace" font-size="${fontSize}" fill="#111">${escapeXml(line)}</text>`,
  ).join('')

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#ffffff"/>${textNodes}</svg>`
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))

  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Could not render invoice image'))
      image.src = url
    })

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas is unavailable')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0)

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Could not encode invoice image')

    const downloadUrl = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = downloadUrl
    anchor.download = `${doc.reference}.png`
    anchor.click()
    URL.revokeObjectURL(downloadUrl)
  } finally {
    URL.revokeObjectURL(url)
  }
}
