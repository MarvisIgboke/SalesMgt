import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Banknote,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Printer,
  Receipt as ReceiptIcon,
  Wallet,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { CardActions } from '@/components/common/card-actions'
import { Pagination } from '@/components/common/pagination'
import { LoadingState } from '@/components/common/loading-state'
import { StatusBadge } from '@/components/common/status-badge'
import { StaffDataPanel } from '@/features/staff/staff-data-panel'
import { usePagedRows } from '@/features/staff/use-paged-rows'
import { exportEngagementExcel, exportEngagementPdf, printEngagementReport, type ExportConfig } from '@/features/staff/engagement-export'
import { staffPaymentsApi, type StaffPaymentRecord } from '@/lib/api/endpoints/staff-payments'
import { posApi } from '@/lib/api/endpoints/pos'
import { cn, formatCurrency, formatDateTime, formatNumber } from '@/lib/utils'

export function StaffPaymentsPanel({
  staffId,
  staffName,
  from,
  to,
  viewMode,
  onViewModeChange,
}: {
  staffId: number
  staffName: string
  from: string
  to: string
  viewMode: 'cards' | 'table'
  onViewModeChange: (mode: 'cards' | 'table') => void
}) {
  const [method, setMethod] = useState('')
  const [status, setStatus] = useState('')
  const [detail, setDetail] = useState<StaffPaymentRecord | null>(null)

  const params = { from: from || undefined, to: to || undefined }
  const list = useQuery({
    queryKey: ['staff', staffId, 'payments', from, to],
    queryFn: () => staffPaymentsApi.list(staffId, params),
    placeholderData: (prev) => prev,
  })

  const allRows = list.data?.data ?? []
  const rows = allRows.filter((r) =>
    (!method || r.method.toLowerCase() === method) &&
    (!status || r.status.toLowerCase() === status),
  )
  const { page, lastPage, pagedRows, onPageChange } = usePagedRows(rows)
  const ribbon = [
    { label: 'Total Received', value: formatCurrency(rows.reduce((s, r) => s + Number(r.amount ?? 0), 0)), hint: `${formatNumber(rows.length)} payments in range`, icon: Wallet, tone: 'text-success' },
    { label: 'Cash Received', value: formatCurrency(rows.filter((r) => r.method === 'cash').reduce((s, r) => s + Number(r.amount ?? 0), 0)), hint: 'Cash tenders documented', icon: Banknote, tone: 'text-primary' },
    { label: 'Digital / Transfer', value: formatCurrency(rows.filter((r) => r.method !== 'cash').reduce((s, r) => s + Number(r.amount ?? 0), 0)), hint: 'Non-cash tenders', icon: FileSpreadsheet, tone: 'text-info' },
    { label: 'Documented Receipts', value: formatNumber(rows.filter((r) => Boolean(r.receipt_reference)).length), hint: 'Official receipt attached', icon: ReceiptIcon, tone: 'text-warning' },
  ]
  const exportConfig: ExportConfig<StaffPaymentRecord> = {
    title: `Payments Received · ${staffName}`,
    filename: `staff-payments-${staffId}`,
    sheetName: 'Payments',
    filters: [
      { label: 'From', value: from || 'Start' },
      { label: 'To', value: to || 'Today' },
      { label: 'Method', value: method || 'All' },
      { label: 'Status', value: status || 'All' },
    ],
    stats: ribbon.map((card) => ({ label: card.label, value: card.value })),
    headers: ['Reference', 'Kind', 'Sale', 'Customer', 'Method', 'Amount', 'Status', 'Receipt', 'Date'],
    rowValues: (row) => [
      row.reference, row.kind, row.sale_reference ?? '', row.customer_name ?? '', row.method,
      formatCurrency(row.amount), row.status, row.receipt_reference ?? '',
      row.created_at ? formatDateTime(row.created_at) : '',
    ],
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {ribbon.map((card) => (
          <div key={card.label} className="relative overflow-hidden rounded-2xl border border-border/70 bg-card p-4 shadow-card">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/45 to-transparent" />
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{card.label}</span>
              <card.icon className={cn('h-4 w-4', card.tone)} />
            </div>
            <p className={cn('mt-2 font-mono text-lg font-bold tracking-tight sm:text-xl', card.tone)}>
              {list.isLoading ? '—' : card.value}
            </p>
            <p className="mt-1 truncate font-mono text-[9px] text-muted-foreground">{card.hint}</p>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-border/70 bg-surface-elevated p-3">
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1">
            <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Method</span>
            <select value={method} onChange={(e) => setMethod(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2 text-xs">
              <option value="">All methods</option>
              {[...new Set(allRows.map((r) => r.method))].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div className="grid gap-1">
            <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2 text-xs">
              <option value="">All statuses</option>
              {[...new Set(allRows.map((r) => r.status))].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="ml-auto">
            <CardActions iconOnly actions={[
              { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => printEngagementReport(rows, exportConfig) },
              { label: 'PDF', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => exportEngagementPdf(rows, exportConfig) },
              { label: 'Excel', icon: <FileSpreadsheet className="h-3.5 w-3.5" />, onClick: () => void exportEngagementExcel(rows, exportConfig) },
            ]} />
          </div>
        </div>
      </div>

      <StaffDataPanel
        title="Payments Received"
        subtitle={`${formatNumber(rows.length)} documented payments for ${staffName}`}
        rows={pagedRows}
        columns={[
          { key: 'ref', label: 'Reference', render: (r) => (
            <button type="button" onClick={() => setDetail(r)} className="font-mono text-xs font-bold text-primary hover:underline">{r.reference}</button>
          ) },
          { key: 'kind', label: 'Kind', render: (r) => <Badge variant="outline">{r.kind}</Badge> },
          { key: 'sale', label: 'Sale', render: (r) => <span className="font-mono text-xs">{r.sale_reference ?? '—'}</span> },
          { key: 'customer', label: 'Customer', render: (r) => r.customer_name ?? '—' },
          { key: 'method', label: 'Method', render: (r) => <span className="uppercase">{r.method}</span> },
          { key: 'amount', label: 'Amount', align: 'right', render: (r) => <span className="font-mono font-bold text-success">{formatCurrency(r.amount)}</span> },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          { key: 'receipt', label: 'Receipt', render: (r) => r.receipt_reference ? (
            <Badge variant="outline" className="gap-1 border-success/30 text-success"><ReceiptIcon className="h-3 w-3" /> {r.receipt_reference}</Badge>
          ) : '—' },
          { key: 'actions', label: 'Actions', align: 'right', render: (r) => (
            <Button variant="ghost" size="sm" onClick={() => setDetail(r)}><Eye className="h-3.5 w-3.5" /> Details</Button>
          ) },
        ]}
        cardTitle={(r) => (
          <button type="button" onClick={() => setDetail(r)} className="font-mono text-xs font-bold text-primary hover:underline">{r.reference}</button>
        )}
        cardSubtitle={(r) => `${r.customer_name ?? 'Customer'} · ${r.method.toUpperCase()}`}
        cardMeta={(r) => <span className="font-mono text-sm font-bold text-success">{formatCurrency(r.amount)}</span>}
        cardFields={(r) => [
          { label: 'Kind', value: r.kind },
          { label: 'Sale', value: r.sale_reference ?? '—' },
          { label: 'Status', value: r.status },
          { label: 'Receipt', value: r.receipt_reference ?? '—' },
        ]}
        cardActions={(r) => <Button variant="ghost" size="sm" onClick={() => setDetail(r)}>Details</Button>}
        viewMode={viewMode} onViewModeChange={onViewModeChange} showSwitch={false}
        loading={list.isLoading}
        emptyTitle="No payments documented"
        emptyDescription="No payments were received by this staff member in the selected date range."
      />
      <Pagination page={page} lastPage={lastPage} total={rows.length} totalLabel="payments" onPageChange={onPageChange} />

      <PaymentDetailsModal record={detail} onClose={() => setDetail(null)} />
    </div>
  )
}

function PaymentDetailsModal({ record, onClose }: { record: StaffPaymentRecord | null; onClose: () => void }) {
  const receipt = useQuery({
    queryKey: ['pos', 'receipt', record?.receipt_reference],
    queryFn: () => posApi.getReceipt(record!.receipt_reference!),
    enabled: Boolean(record?.receipt_reference),
    retry: false,
  })

  return (
    <Dialog open={record !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        {record && (
          <>
            <DialogHeader className="flex-row items-start justify-between gap-3 border-b border-border/70 pb-4 pr-6">
              <div>
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-primary">Payment evidence</span>
                <DialogTitle className="mt-1 font-mono text-lg">{record.reference}</DialogTitle>
                <DialogDescription>
                  {record.kind} · {record.created_at ? formatDateTime(record.created_at) : '—'}
                </DialogDescription>
              </div>
              <StatusBadge status={record.status} />
            </DialogHeader>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-border/70 bg-surface-sunken/40 p-3 sm:grid-cols-4">
              {[
                { label: 'Amount', value: formatCurrency(record.amount) },
                { label: 'Method', value: record.method.toUpperCase() },
                { label: 'Customer', value: record.customer_name ?? '—' },
                { label: 'Sale', value: record.sale_reference ?? '—' },
                { label: 'Cash tendered', value: record.cash_received == null ? '—' : formatCurrency(record.cash_received) },
                { label: 'Change due', value: formatCurrency(record.change_due) },
                { label: 'Bank ref', value: record.bank_reference ?? '—' },
                { label: 'Receipt', value: record.receipt_reference ?? '—' },
              ].map((item) => (
                <div key={item.label} className="min-w-0">
                  <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{item.label}</p>
                  <p className="mt-1 truncate text-xs font-semibold" title={item.value}>{item.value}</p>
                </div>
              ))}
            </div>

            {record.notes && (
              <p className="rounded-xl border border-border/70 bg-surface-sunken/40 p-3 text-xs text-muted-foreground">{record.notes}</p>
            )}

            {record.receipt_reference && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-success" />
                  <h4 className="font-mono text-[10px] font-semibold uppercase tracking-wider text-foreground">
                    Official receipt · {record.receipt_reference}
                  </h4>
                </div>
                {receipt.isLoading && <LoadingState rows={3} />}
                {receipt.data?.data && <ReceiptPreview receipt={receipt.data.data as unknown as Record<string, unknown>} />}
                {receipt.isError && (
                  <p className="rounded-xl border border-border/70 bg-surface-sunken/40 p-3 text-xs text-muted-foreground">
                    Receipt snapshot could not be loaded.
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-border/70 pt-4">
              {record.sale_id && (
                <a href={`/sales/history/${record.sale_id}`} target="_blank" rel="noreferrer">
                  <Button variant="outline" size="sm"><Download className="h-3.5 w-3.5" /> Open sale</Button>
                </a>
              )}
              <Button size="sm" onClick={onClose}>Close</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function ReceiptPreview({ receipt }: { receipt: Record<string, unknown> }) {
  const entries = Object.entries(receipt).filter(([, value]) => value !== null && value !== undefined && typeof value !== 'object')
  const items = Array.isArray(receipt.items)
    ? (receipt.items as Array<Record<string, unknown>>)
    : []
  return (
    <div className="rounded-xl border border-border/70 bg-surface-sunken/30 p-4">
      <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-primary">
        {String(receipt.business_name ?? receipt.receipt_number ?? 'Official Receipt')}
        {receipt.receipt_number ? ` · ${String(receipt.receipt_number)}` : ''}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        {entries.map(([key, value]) => (
          <div key={key} className="min-w-0">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{key.replace(/_/g, ' ')}</p>
            <p className="mt-0.5 truncate text-xs font-medium" title={String(value)}>{String(value)}</p>
          </div>
        ))}
      </div>
      {items.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-lg border border-border/60">
          <table className="w-full text-left">
            <thead><tr className="bg-surface-sunken/70 font-mono text-[9px] uppercase text-muted-foreground">
              <th className="px-2.5 py-1.5">Item</th>
              <th className="px-2.5 py-1.5 text-right">Qty</th>
              <th className="px-2.5 py-1.5 text-right">Total</th>
            </tr></thead>
            <tbody className="divide-y divide-border/40 text-xs">
              {items.map((item, index) => (
                <tr key={index}>
                  <td className="px-2.5 py-1.5">{String(item.product_name ?? item.name ?? '—')}</td>
                  <td className="px-2.5 py-1.5 text-right font-mono">{formatNumber(Number(item.quantity ?? 0))}</td>
                  <td className="px-2.5 py-1.5 text-right font-mono">{formatCurrency(Number(item.line_total ?? 0))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
