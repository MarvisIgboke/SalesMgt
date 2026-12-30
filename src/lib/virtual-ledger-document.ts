import type { CustomerVirtualLedger, VirtualLedgerLine } from '@/lib/api/endpoints/customer-virtual-ledgers'
import {
  downloadBrandedDocumentImage,
  downloadBrandedDocumentPdf,
  renderBrandedDocumentPages,
  type BrandedDocumentData,
  type BrandedDocumentMeta,
  type BrandedDocumentRow,
  type BrandedDocumentTotal,
} from '@/lib/branded-document'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/utils'

/** Customer Ledger document built on the shared branded document template. */
export type VirtualLedgerPrintData = Pick<
  CustomerVirtualLedger,
  | 'reference' | 'title' | 'notes' | 'created_at' | 'created_by_name'
  | 'customer_name' | 'customer_account_code' | 'customer_tier' | 'customer_phone' | 'customer_address'
  | 'lines' | 'total_debit' | 'total_credit' | 'closing_balance' | 'balance_type'
>

const COLORS = {
  success: '#059669',
  warning: '#d97706',
  destructive: '#dc2626',
  ink: '#111827',
}

export function toCustomerLedgerDocument(data: VirtualLedgerPrintData): BrandedDocumentData {
  const rows: BrandedDocumentRow[] = (data.lines ?? []).map((row) => ({
    cells: [
      row.date ? formatDate(row.date) : '—',
      row.description || row.type || '—',
      row.debit > 0 ? formatCurrency(row.debit) : '—',
      row.credit > 0 ? formatCurrency(row.credit) : '—',
      formatCurrency(row.balance_after),
    ],
    tones: [
      undefined,
      undefined,
      row.debit > 0 ? COLORS.warning : undefined,
      row.credit > 0 ? COLORS.success : undefined,
      row.balance_after < 0 ? COLORS.destructive : row.balance_after > 0 ? COLORS.success : COLORS.ink,
    ],
  }))

  const balanceLabel = data.balance_type === 'receivable'
    ? 'RECEIVABLE'
    : data.balance_type === 'deposit' ? 'DEPOSIT BALANCE' : 'SETTLED'
  const balanceTone = data.closing_balance < 0 ? COLORS.destructive : data.closing_balance > 0 ? COLORS.success : COLORS.ink

  const totals: BrandedDocumentTotal[] = [
    { label: 'Total Debit', value: formatCurrency(data.total_debit), tone: COLORS.warning },
    { label: 'Total Credit', value: formatCurrency(data.total_credit), tone: COLORS.success },
    { label: balanceLabel, value: formatCurrency(data.closing_balance), tone: balanceTone, highlight: true },
  ]

  return {
    reference: data.reference,
    title: 'Customer Ledger',
    subtitle: data.title ?? undefined,
    partyLabel: 'Customer',
    party: {
      name: data.customer_name,
      account_code: data.customer_account_code,
      tier: data.customer_tier,
      phone: data.customer_phone,
      address: data.customer_address,
    },
    openingNote: `Opening balance: ₦0.00${data.created_at ? `   ·   Created ${formatDateTime(data.created_at)}` : ''}`,
    columns: [
      { label: 'Date', width: 66 },
      { label: 'Description', width: 246 },
      { label: 'Debit', width: 72, align: 'right', mono: true },
      { label: 'Credit', width: 72, align: 'right', mono: true },
      { label: 'Balance', width: 92, align: 'right', mono: true },
    ],
    rows,
    totals,
    notes: data.notes,
    signatures: ['Prepared by', 'Customer signature'],
    footerNote: 'Informational only; no posting to customer account',
    created_by_name: data.created_by_name,
    created_at: data.created_at,
  }
}

export async function renderVirtualLedgerPages(
  data: VirtualLedgerPrintData,
  meta: BrandedDocumentMeta = {},
): Promise<HTMLCanvasElement[]> {
  return renderBrandedDocumentPages(toCustomerLedgerDocument(data), meta)
}

export async function downloadVirtualLedgerPdf(
  data: VirtualLedgerPrintData,
  meta: BrandedDocumentMeta = {},
): Promise<void> {
  await downloadBrandedDocumentPdf(toCustomerLedgerDocument(data), meta)
}

export async function downloadVirtualLedgerImage(
  data: VirtualLedgerPrintData,
  meta: BrandedDocumentMeta = {},
): Promise<void> {
  await downloadBrandedDocumentImage(toCustomerLedgerDocument(data), meta)
}

/** Build balanced preview lines from selected ledger + manual draft lines. */
export function computeVirtualLines(
  rows: Array<Omit<VirtualLedgerLine, 'balance_after'>>,
): VirtualLedgerLine[] {
  let balance = 0
  return rows.map((row) => {
    balance = Math.round((balance + (row.credit || 0) - (row.debit || 0)) * 100) / 100
    return { ...row, balance_after: balance }
  })
}
