import { useQuery } from '@tanstack/react-query'
import type {
  BrandedDocumentColumn, BrandedDocumentData, BrandedDocumentMeta, BrandedDocumentRow,
} from '@/lib/branded-document'
import { businessApi } from '@/lib/api/endpoints/business'
import type { CustomerInvoiceDocument, CustomerReceiptDocument } from '@/lib/api/endpoints/customer-invoices'
import type { SupplierDocumentData } from '@/features/suppliers/supplier-document'
import { formatCurrency, formatDate, formatNumber } from '@/lib/utils'

let metaPromise: Promise<BrandedDocumentMeta> | null = null

/** Resolve the active business header details (cached for the session). */
export function fetchBusinessDocumentMeta(): Promise<BrandedDocumentMeta> {
  if (!metaPromise) {
    metaPromise = businessApi.getContext()
      .then((res) => ({
        business_name: res.data.business.name,
        business_address: res.data.business.address,
        business_phone: res.data.business.phone,
        business_email: res.data.business.email,
        logo_url: res.data.business.logo_url,
      }))
      .catch(() => ({}))
  }
  return metaPromise
}

export function useBusinessDocumentMeta(): BrandedDocumentMeta {
  const { data } = useQuery({
    queryKey: ['business', 'context'],
    queryFn: () => businessApi.getContext(),
    staleTime: 60_000,
  })
  return {
    business_name: data?.data.business.name,
    business_address: data?.data.business.address,
    business_phone: data?.data.business.phone,
    business_email: data?.data.business.email,
    logo_url: data?.data.business.logo_url ?? undefined,
  }
}

const COLORS = { success: '#059669', warning: '#d97706', destructive: '#dc2626', ink: '#111827' }

export function customerInvoiceBrandedDocument(doc: CustomerInvoiceDocument): BrandedDocumentData {
  const currency = 'NGN'
  const rows: BrandedDocumentRow[] = doc.items.map((item) => ({
    cells: [
      item.source_reference ?? '—',
      item.description ?? 'Item',
      formatNumber(item.quantity),
      formatCurrency(item.unit_price, currency),
      formatCurrency(item.line_total, currency),
    ],
    tones: [undefined, undefined, undefined, COLORS.ink, COLORS.ink],
  }))
  rows.push(
    { cells: ['', 'Subtotal', '', '', formatCurrency(doc.subtotal, currency)] },
    { cells: ['', 'Discount', '', '', `-${formatCurrency(doc.discount_total, currency)}`], tones: [undefined, undefined, undefined, undefined, COLORS.warning] },
    { cells: ['', 'Tax', '', '', formatCurrency(doc.tax_total, currency)] },
  )

  return {
    reference: doc.reference,
    title: 'Credit Invoice',
    partyLabel: 'Customer',
    party: doc.customer,
    meta: [
      { label: 'Issue date', value: formatDate(doc.issue_date) },
      { label: 'Due date', value: doc.due_date ? formatDate(doc.due_date) : '—' },
      { label: 'Status', value: doc.status.replace(/_/g, ' ').toUpperCase() },
      ...(doc.branch ? [{ label: 'Branch', value: doc.branch }] : []),
    ],
    columns: [
      { label: 'Reference', width: 100 },
      { label: 'Description', width: 190 },
      { label: 'Qty', width: 52, align: 'right', mono: true },
      { label: 'Unit price', width: 98, align: 'right', mono: true },
      { label: 'Line total', width: 108, align: 'right', mono: true },
    ],
    rows,
    totals: [
      { label: 'Invoice Total', value: formatCurrency(doc.total, currency), highlight: true },
      { label: 'Amount Paid', value: formatCurrency(doc.amount_paid, currency), tone: COLORS.success },
      { label: 'Balance Due', value: formatCurrency(doc.balance_due, currency), tone: doc.balance_due > 0 ? COLORS.destructive : COLORS.success, highlight: true },
    ],
    notes: doc.notes,
    signatures: ['Prepared by', 'Customer signature'],
    footerNote: 'Thank you for your business',
    created_by_name: doc.branch,
  }
}

export function customerReceiptBrandedDocument(doc: CustomerReceiptDocument): BrandedDocumentData {
  const currency = doc.currency ?? 'NGN'
  const title = doc.type === 'refund'
    ? 'Deposit Refund Receipt'
    : doc.type === 'deposit' ? 'Customer Deposit Receipt' : 'Payment Receipt'
  const snapshot = (doc.snapshot ?? {}) as {
    payment?: { notes?: string; reference?: string }
    business?: BrandedDocumentMeta
  }
  const metaFields = [
    { label: 'Receipt date', value: formatDate(doc.receipt_date) },
    { label: 'Method', value: (doc.method ?? '—').replace(/_/g, ' ') },
    ...(doc.deposit_reference ? [{ label: 'Deposit', value: doc.deposit_reference }] : []),
    ...(doc.invoice_reference ? [{ label: 'Invoice', value: doc.invoice_reference }] : []),
    ...(snapshot.payment?.reference ? [{ label: 'Payment ref', value: snapshot.payment.reference }] : []),
  ]

  return {
    reference: doc.reference,
    title,
    partyLabel: 'Customer',
    party: doc.customer,
    meta: metaFields,
    columns: [
      { label: 'Description', width: 320 },
      { label: 'Amount', width: 228, align: 'right', mono: true },
    ],
    rows: [{ cells: ['Amount received', formatCurrency(doc.amount, currency)], tones: [undefined, COLORS.success] }],
    totals: [{ label: 'Amount Received', value: formatCurrency(doc.amount, currency), tone: COLORS.success, highlight: true }],
    notes: snapshot.payment?.notes,
    signatures: ['Issued by', 'Customer signature'],
    footerNote: 'Thank you for your payment',
  }
}

function display(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'number') return Number.isInteger(value) ? formatNumber(value) : formatCurrency(value)
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

export function supplierDocumentBrandedDocument(doc: SupplierDocumentData): BrandedDocumentData {
  const columns: BrandedDocumentColumn[] = (doc.columns ?? []).map((label) => ({
    label,
    width: /amount|total|price|paid|balance|qty|quantity/i.test(label) ? 100 : 160,
    align: (/amount|total|price|paid|balance|qty|quantity/i.test(label) ? 'right' : 'left') as 'left' | 'right',
    mono: /amount|total|price|paid|balance|qty|quantity|ref/i.test(label),
  }))
  if (columns.length === 0) columns.push({ label: 'Detail', width: 548 })

  return {
    reference: doc.reference,
    title: doc.document_name,
    date: doc.date,
    meta: [
      { label: 'Date', value: formatDate(doc.date) },
      ...(doc.user_name ? [{ label: 'Prepared by', value: doc.user_name }] : []),
      ...(doc.user_position ? [{ label: 'Position', value: doc.user_position }] : []),
    ],
    partyLabel: 'Supplier',
    party: doc.supplier,
    columns,
    rows: (doc.rows ?? []).map((record) => ({
      cells: (doc.columns ?? ['']).map((col) => display(record[col])),
    })),
    totals: (doc.totals ?? []).map((total) => ({
      label: total.label,
      value: formatCurrency(total.value),
      highlight: true,
    })).slice(-3),
    notes: doc.notes,
    signatures: ['Prepared by', 'Supplier signature'],
    footerNote: 'End of document',
  }
}
