import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowUpRight,
  Calendar,
  Download,
  FileText,
  Image as ImageIcon,
  Printer,
  Receipt,
  Search,
  Wallet,
  X,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { CardActions } from '@/components/common/card-actions'
import { ViewSwitch } from '@/components/common/view-switch'
import { LIST_PAGE_SIZE } from '@/components/common/card-list'
import { Pagination } from '@/components/common/pagination'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { posApi, type SalePaymentRecord } from '@/lib/api/endpoints/pos'
import { downloadAccountingImage, downloadAccountingPdf } from '@/features/accounting/accounting-document'
import { thermalPrint } from './receipt-actions'
import { cn, formatCurrency, formatDateTime, formatNumber, triggerDownload } from '@/lib/utils'
import { toast } from '@/components/ui/sonner'

const PAYMENT_STATUSES = ['confirmed', 'pending', 'voided', 'superseded']
const PAYMENT_METHODS = ['cash', 'bank_transfer', 'card', 'online', 'credit', 'deposit']

function statusVariant(status: string): 'success' | 'warning' | 'destructive' | 'outline' {
  if (status === 'confirmed') return 'success'
  if (status === 'pending') return 'warning'
  if (status === 'voided' || status === 'superseded') return 'destructive'
  return 'outline'
}

export function SalePaymentsPanel({ onViewSale }: { onViewSale: (saleId: number) => void }) {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [method, setMethod] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')

  const params = {
    status: status === 'all' ? undefined : status,
    method: method === 'all' ? undefined : method,
    from: from || undefined,
    to: to || undefined,
  }

  const payments = useQuery({
    queryKey: ['pos', 'payments', page, params],
    queryFn: () => posApi.payments({ ...params, page, per_page: LIST_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  })
  const exportPayments = useQuery({
    queryKey: ['pos', 'payments', 'export', params],
    queryFn: () => posApi.payments({ ...params, per_page: 500 }),
  })

  const allRows = exportPayments.data?.data ?? []
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return payments.data?.data ?? []
    return (payments.data?.data ?? []).filter((row) =>
      [row.reference, row.sale_reference, row.receipt_reference, row.customer_name, row.method]
        .some((value) => (value ?? '').toLowerCase().includes(term)),
    )
  }, [payments.data, search])

  const stats = {
    total: rows.reduce((sum, row) => sum + Number(row.amount ?? 0), 0),
    confirmed: rows.filter((row) => row.status === 'confirmed').length,
    pending: rows.filter((row) => row.status === 'pending').length,
    receipts: rows.filter((row) => row.receipt_reference).length,
  }

  const exportLines = (): string[] => {
    const term = search.trim().toLowerCase()
    const filtered = term
      ? allRows.filter((row) =>
          [row.reference, row.sale_reference, row.receipt_reference, row.customer_name, row.method]
            .some((value) => (value ?? '').toLowerCase().includes(term)))
      : allRows
    return [
      'PAYMENT REF,SALE REF,CUSTOMER,DATE,METHOD,SOURCE,AMOUNT,STATUS,RECEIPT,BANK REF',
      ...filtered.map((row) => [
        row.reference, row.sale_reference ?? '', row.customer_name ?? '',
        row.created_at ? formatDateTime(row.created_at) : '', row.method, row.source,
        row.amount, row.status, row.receipt_reference ?? '', row.bank_reference ?? '',
      ].map((cell) => {
        const text = String(cell ?? '')
        return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
      }).join(',')),
    ]
  }

  const reprint = async (receiptReference: string) => {
    try {
      const res = await posApi.getReceipt(receiptReference)
      if (!thermalPrint(res.data)) toast.error('Allow pop-ups to print the receipt.')
    } catch {
      toast.error('Could not load this receipt.')
    }
  }

  const hasFilters = !!(search || status !== 'all' || method !== 'all' || from || to)
  const clearFilters = () => {
    setPage(1); setSearch(''); setStatus('all'); setMethod('all'); setFrom(''); setTo('')
  }

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden border-success/25 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
        <div className="h-1 bg-gradient-to-r from-success via-primary to-info" />
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-success/12 text-success ring-1 ring-success/25">
                <Receipt className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold tracking-tight text-foreground">POS Payment Records</h2>
                  <span className="rounded-full bg-success/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-success">
                    {formatNumber(payments.data?.meta.total ?? 0)}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  One payment record per tender · 1 payment → 1 receipt · sales are referenced only
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Total payments</p>
              <p className="mt-0.5 font-mono text-2xl font-extrabold tracking-tight text-success">{formatCurrency(stats.total)}</p>
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-4 py-3">
            <div className="text-center">
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Confirmed</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-success">{formatNumber(stats.confirmed)}</p>
            </div>
            <div className="text-center">
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Pending approval</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-warning">{formatNumber(stats.pending)}</p>
            </div>
            <div className="text-center">
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Receipts issued</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-primary">{formatNumber(stats.receipts)}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-52 flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search payment, sale or receipt ref…"
                className="pl-9"
              />
            </div>
            <Select value={status} onValueChange={(value) => { setPage(1); setStatus(value) }}>
              <SelectTrigger className="h-9 w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {PAYMENT_STATUSES.map((item) => (
                  <SelectItem key={item} value={item} className="capitalize">{item}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={method} onValueChange={(value) => { setPage(1); setMethod(value) }}>
              <SelectTrigger className="h-9 w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All methods</SelectItem>
                {PAYMENT_METHODS.map((item) => (
                  <SelectItem key={item} value={item} className="capitalize">{item.replace(/_/g, ' ')}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Calendar className="h-4 w-4 text-muted-foreground" />
            <Input type="date" aria-label="Payments from" value={from} onChange={(e) => { setPage(1); setFrom(e.target.value) }} className="h-9 w-36 text-xs" />
            <span className="text-xs text-muted-foreground">→</span>
            <Input type="date" aria-label="Payments to" value={to} onChange={(e) => { setPage(1); setTo(e.target.value) }} className="h-9 w-36 text-xs" />
            {hasFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters}><X className="h-3.5 w-3.5" /> Clear</Button>
            )}
            <div className="ml-auto flex items-center gap-2">
              <ViewSwitch value={viewMode} onChange={setViewMode} />
              <CardActions actions={[
                { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => window.print() },
                { label: 'PDF', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => downloadAccountingPdf(exportLines(), 'pos-payment-records') },
                { label: 'Image', icon: <ImageIcon className="h-3.5 w-3.5" />, onClick: () => void downloadAccountingImage(exportLines(), 'pos-payment-records') },
              ]} />
            </div>
          </div>
        </CardContent>
      </Card>

      {payments.isLoading && <LoadingState rows={5} />}
      {payments.isError && <ErrorState error={payments.error} onRetry={() => payments.refetch()} />}
      {!payments.isLoading && rows.length === 0 && (
        <EmptyState title="No payment records" description="Adjust filters or take a POS payment." icon={<Wallet className="h-6 w-6" />} />
      )}

      {viewMode === 'cards' ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {rows.map((payment) => (
            <Card key={payment.id}>
              <CardContent className="space-y-3 pt-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-mono font-semibold text-primary">{payment.reference}</p>
                      <Badge variant={statusVariant(payment.status)}>{payment.status}</Badge>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {payment.sale_reference ?? '—'}{payment.customer_name ? ` · ${payment.customer_name}` : ''}
                    </p>
                  </div>
                  <p className={cn('shrink-0 font-mono text-base font-extrabold', payment.status === 'confirmed' ? 'text-success' : 'text-foreground')}>
                    {formatCurrency(payment.amount, payment.currency)}
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-xl bg-surface-sunken/60 px-3 py-2">
                  <div><p className="font-mono text-[9px] uppercase text-muted-foreground">Date</p><p className="font-mono text-xs font-bold">{payment.created_at ? formatDateTime(payment.created_at) : '—'}</p></div>
                  <div><p className="font-mono text-[9px] uppercase text-muted-foreground">Method / Source</p><p className="truncate font-mono text-xs font-bold">{payment.method.replace(/_/g, ' ')}</p></div>
                  <div><p className="font-mono text-[9px] uppercase text-muted-foreground">Receipt</p><p className="truncate font-mono text-xs font-bold">{payment.receipt_reference ?? '—'}</p></div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {payment.source.replace(/_/g, ' ')}{payment.bank_reference ? ` · ${payment.bank_reference}` : ''}
                  </span>
                  <CardActions actions={[
                    ...(payment.receipt_reference ? [{
                      label: 'Print receipt', icon: <Printer className="h-3.5 w-3.5" />,
                      onClick: () => void reprint(payment.receipt_reference!),
                    }] : []),
                    ...(payment.sale_id ? [{
                      label: 'View sale', icon: <ArrowUpRight className="h-3.5 w-3.5" />,
                      onClick: () => onViewSale(payment.sale_id!),
                    }] : []),
                  ]} />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
          <Table>
            <TableHeader><TableRow className="bg-surface-sunken/70">
              <TableHead className="font-mono text-[10px] uppercase">Payment ref</TableHead>
              <TableHead className="font-mono text-[10px] uppercase">Sale ref</TableHead>
              <TableHead className="font-mono text-[10px] uppercase">Customer</TableHead>
              <TableHead className="font-mono text-[10px] uppercase">Date</TableHead>
              <TableHead className="font-mono text-[10px] uppercase">Method</TableHead>
              <TableHead className="font-mono text-[10px] uppercase">Source</TableHead>
              <TableHead className="text-right font-mono text-[10px] uppercase">Amount</TableHead>
              <TableHead className="font-mono text-[10px] uppercase">Status</TableHead>
              <TableHead className="font-mono text-[10px] uppercase">Receipt</TableHead>
              <TableHead className="text-right font-mono text-[10px] uppercase">Actions</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {rows.map((payment: SalePaymentRecord) => (
                <TableRow key={payment.id} className="hover:bg-surface-sunken/40">
                  <TableCell className="whitespace-nowrap font-mono text-xs font-bold text-primary">{payment.reference}</TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{payment.sale_reference ?? '—'}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{payment.customer_name ?? 'Walk-in'}</TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{payment.created_at ? formatDateTime(payment.created_at) : '—'}</TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{payment.method.replace(/_/g, ' ')}</TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{payment.source.replace(/_/g, ' ')}</TableCell>
                  <TableCell className="text-right font-mono text-xs font-bold text-success">{formatCurrency(payment.amount, payment.currency)}</TableCell>
                  <TableCell><Badge variant={statusVariant(payment.status)}>{payment.status}</Badge></TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{payment.receipt_reference ?? '—'}</TableCell>
                  <TableCell className="text-right">
                    <CardActions iconOnly actions={[
                      ...(payment.receipt_reference ? [{
                        label: 'Print receipt', icon: <Printer className="h-3.5 w-3.5" />,
                        onClick: () => void reprint(payment.receipt_reference!),
                      }] : []),
                      ...(payment.sale_id ? [{
                        label: 'View sale', icon: <ArrowUpRight className="h-3.5 w-3.5" />,
                        onClick: () => onViewSale(payment.sale_id!),
                      }] : []),
                    ]} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Pagination
        page={payments.data?.meta.current_page ?? page}
        lastPage={payments.data?.meta.last_page ?? 1}
        total={payments.data?.meta.total}
        totalLabel="payment records"
        isFetching={payments.isFetching}
        onPageChange={setPage}
      />

      <Button variant="outline" size="sm" className="font-mono text-[11px]" disabled={allRows.length === 0} onClick={() => {
        const lines = exportLines()
        triggerDownload(new Blob(['\uFEFF', lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }), `pos-payment-records-${Date.now()}.csv`)
        toast.success('Payment records exported as CSV')
      }}>
        <Download className="h-3.5 w-3.5" /> Export CSV
      </Button>
    </div>
  )
}
