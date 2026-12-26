import type { ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight, Calendar, Eye, FileText, Receipt } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn, formatCurrency, formatDateTime } from '@/lib/utils'

export interface LedgerEntryView {
  id: number
  date?: string | null
  created_at?: string | null
  type: string
  description?: string | null
  debit: number
  credit: number
  balance: number
  po_reference?: string | null
  invoice_reference?: string | null
  payment_reference?: string | null
  receipt_reference?: string | null
  supplier_invoice_id?: number | null
  supplier_payment_id?: number | null
  supplier_id?: number
  supplier_name?: string
  receipt_id?: number | null
}

interface Props {
  entry: LedgerEntryView
  maxBalance: number
  showSupplier?: boolean
  onViewInvoice?: () => void
  receiptAction?: { label: string; onClick: () => void } | null
}

/** Premium statement card for a single PO/Invoice charge or Payment/Receipt credit. */
export function LedgerEntryCard({
  entry, maxBalance, showSupplier, onViewInvoice, receiptAction,
}: Props) {
  const isCharge = Number(entry.debit ?? 0) > 0
  const positiveBalance = Number(entry.balance ?? 0) > 0.001
  const barWidth = Math.min(100, Math.max(3, (Math.max(Number(entry.balance ?? 0), 0) / Math.max(maxBalance, 1)) * 100))

  return (
    <div className="group relative rounded-2xl border border-border/80 bg-gradient-to-br from-surface-elevated via-surface-elevated to-surface-sunken/40 p-4 pl-6 shadow-[0_12px_34px_-24px_rgba(0,0,0,0.45)] transition-all hover:border-primary/40 hover:shadow-[0_16px_40px_-24px_rgba(0,0,0,0.55)]">
      {/* Timeline node & rail */}
      <div className={cn(
        'absolute left-3 top-5 grid h-7 w-7 place-items-center rounded-full ring-4 ring-surface-elevated',
        isCharge ? 'bg-warning/15 text-warning' : 'bg-success/15 text-success',
      )}>
        {isCharge ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn(
              'rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider',
              isCharge ? 'bg-warning/15 text-warning' : 'bg-success/15 text-success',
            )}>
              {entry.type.replace(/_/g, ' ')}
            </span>
            {showSupplier && entry.supplier_name && (
              <span className="font-mono text-[10px] font-semibold text-primary">{entry.supplier_name}</span>
            )}
            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
              <Calendar className="h-3 w-3" /> {formatDateTime(entry.created_at ?? entry.date ?? '')}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <DocChip icon={<FileText className="h-3 w-3" />} value={entry.po_reference} tone="text-primary" />
            <DocChip icon={<FileText className="h-3 w-3" />} value={entry.invoice_reference} />
            <DocChip icon={<Receipt className="h-3 w-3" />} value={entry.payment_reference} />
            <DocChip icon={<Receipt className="h-3 w-3" />} value={entry.receipt_reference} tone="text-success" />
          </div>

          <p className="text-xs text-muted-foreground">{entry.description ?? '—'}</p>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <div className="text-right">
            <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              {isCharge ? 'Charge (Dr)' : 'Payment (Cr)'}
            </p>
            <p className={cn('mt-0.5 font-mono text-xl font-extrabold tracking-tight', isCharge ? 'text-warning' : 'text-success')}>
              {formatCurrency(isCharge ? entry.debit : entry.credit)}
            </p>
          </div>
          <div className={cn(
            'rounded-xl border px-3 py-1.5 text-right',
            positiveBalance ? 'border-warning/25 bg-warning/5' : 'border-success/25 bg-success/5',
          )}>
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Balance due</p>
            <p className={cn('font-mono text-sm font-bold', positiveBalance ? 'text-warning' : 'text-success')}>
              {formatCurrency(entry.balance)}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-3.5 space-y-3 border-t border-border/60 pt-3">
        <div className="flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-sunken">
            <div
              className={cn('h-full rounded-full transition-all', positiveBalance ? 'bg-gradient-to-r from-warning/70 to-warning' : 'bg-gradient-to-r from-success/70 to-success')}
              style={{ width: `${barWidth}%` }}
            />
          </div>
          <span className="font-mono text-[9px] text-muted-foreground">Running balance</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant="outline" className="font-mono text-[9px]">Entry #{entry.id}</Badge>
          <div className="flex flex-wrap items-center gap-1">
            {onViewInvoice && (
              <Button variant="ghost" size="sm" onClick={onViewInvoice}>
                <Eye className="h-3.5 w-3.5" /> View invoice
              </Button>
            )}
            {receiptAction && (
              <Button variant="ghost" size="sm" onClick={receiptAction.onClick}>
                <Receipt className="h-3.5 w-3.5" /> {receiptAction.label}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function DocChip({ icon, value, tone = 'text-muted-foreground' }: {
  icon: ReactNode
  value?: string | null
  tone?: string
}) {
  if (! value) return null
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-lg bg-surface-sunken/70 px-2 py-0.5 font-mono text-[10px]', tone)}>
      {icon} {value}
    </span>
  )
}
