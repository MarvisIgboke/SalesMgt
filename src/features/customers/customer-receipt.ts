import type { CustomerReceiptDocument } from '@/lib/api/endpoints/customer-invoices'
import { downloadPdf } from '@/lib/pdf'
import { formatCurrency, formatDate } from '@/lib/utils'

const WIDTH = 38

function center(text: string): string {
  const pad = Math.max(0, Math.floor((WIDTH - text.length) / 2))
  return ' '.repeat(pad) + text
}

function row(label: string, value: string): string {
  const pad = Math.max(1, WIDTH - label.length - value.length)
  return label + ' '.repeat(pad) + value
}

/** Monospace thermal-style lines for PDF/print output. */
export function customerReceiptLines(doc: CustomerReceiptDocument): string[] {
  const business = (doc.snapshot?.business ?? {}) as { name?: string; address?: string; phone?: string; email?: string }
  const customer = (doc.snapshot?.customer ?? doc.customer ?? {}) as { name?: string; account_code?: string }
  const payment = (doc.snapshot?.payment ?? {}) as { reference?: string; method?: string; notes?: string }
  const lines: string[] = []

  lines.push(center(business.name ?? 'SalesMgt'))
  if (business.address) lines.push(center(business.address))
  if (business.phone) lines.push(center(`Tel: ${business.phone}`))
  if (business.email) lines.push(center(business.email))
  lines.push('-'.repeat(WIDTH))
  const title = doc.type === 'refund'
    ? 'DEPOSIT REFUND RECEIPT'
    : doc.type === 'deposit'
      ? 'CUSTOMER DEPOSIT RECEIPT'
      : 'PAYMENT RECEIPT'
  lines.push(center(title))
  lines.push('-'.repeat(WIDTH))
  if (doc.deposit_reference) lines.push(row('Deposit', doc.deposit_reference))
  lines.push(row('Receipt', doc.reference))
  lines.push(row('Date', formatDate(doc.receipt_date)))
  lines.push(row('Customer', customer.name ?? '—'))
  if (customer.account_code) lines.push(row('Account', customer.account_code))
  if (doc.invoice_reference) lines.push(row('Invoice', doc.invoice_reference))
  if (payment.reference) lines.push(row('Payment ref', payment.reference))
  lines.push('-'.repeat(WIDTH))
  lines.push(row('AMOUNT PAID', formatCurrency(doc.amount, doc.currency ?? 'NGN')))
  lines.push(row('Method', (doc.method ?? payment.method ?? '—').replace(/_/g, ' ')))
  lines.push('-'.repeat(WIDTH))
  lines.push(center('Thank you for your payment'))
  if (payment.notes) {
    lines.push('')
    lines.push(`Note: ${payment.notes}`)
  }

  return lines
}

export function downloadCustomerReceiptPdf(doc: CustomerReceiptDocument): void {
  downloadPdf(customerReceiptLines(doc), `${doc.reference}.pdf`, { fontSize: 9, margin: 32 })
}
