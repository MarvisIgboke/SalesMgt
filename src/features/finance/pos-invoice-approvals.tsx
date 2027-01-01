import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BadgeCheck, FileText, Printer, XCircle } from 'lucide-react'
import { posInvoicesApi, type PosInvoice, type PosInvoiceDocument } from '@/lib/api/endpoints/pos-invoices'
import { PosInvoiceDocumentView } from '@/features/pos/pos-invoice-document'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { ApiError } from '@/lib/api/errors'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { cn, formatCurrency, formatDateTime, formatNumber } from '@/lib/utils'

type StatusFilter = 'pending_approval' | 'approved' | 'rejected' | 'all'
type ViewMode = 'cards' | 'table'

const PAYMENT_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'card', label: 'Card / POS' },
  { value: 'online', label: 'Online transfer' },
  { value: 'credit', label: 'Credit (customer owes)' },
]

const CardSurface = 'rounded-2xl border border-border/70 bg-gradient-to-b from-card to-surface-elevated/40 p-4 shadow-[0_12px_30px_-24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/20'
const TableSurface = 'overflow-x-auto rounded-2xl border border-border/70 bg-card/90 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]'

export function PosInvoiceApprovals() {
  const queryClient = useQueryClient()
  const { can } = usePermissions()
  const canApprove = can('finance.payment_approve')
  const [status, setStatus] = useState<StatusFilter>('pending_approval')
  const [viewMode, setViewMode] = useState<ViewMode>('cards')
  const [methods, setMethods] = useState<Record<number, string>>({})
  const [doc, setDoc] = useState<PosInvoiceDocument | null>(null)

  const query = useQuery({
    queryKey: ['pos-invoices', status],
    queryFn: () => posInvoicesApi.list({ status: status === 'all' ? undefined : status, per_page: 100 }),
    placeholderData: (prev) => prev,
  })

  const rows = query.data?.data ?? []

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['pos-invoices'] })
    void queryClient.invalidateQueries({ queryKey: ['finance'] })
    void queryClient.invalidateQueries({ queryKey: ['accounting'] })
    void queryClient.invalidateQueries({ queryKey: ['sales'] })
  }

  const approve = useMutation({
    mutationFn: (invoice: PosInvoice) => posInvoicesApi.approve(invoice.id, { payment_method: methods[invoice.id] }),
    onSuccess: () => { toast.success('Invoice approved — stock deducted, sale & payment recorded'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not approve invoice'),
  })

  const reject = useMutation({
    mutationFn: (invoice: PosInvoice) => posInvoicesApi.reject(invoice.id, 'Rejected by finance'),
    onSuccess: () => { toast.success('Invoice rejected — no stock or sale recorded'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not reject invoice'),
  })

  const openDocument = async (invoice: PosInvoice) => {
    try {
      const res = await posInvoicesApi.document(invoice.id)
      setDoc(res.data)
    } catch {
      toast.error('Could not load invoice document')
    }
  }

  return (
    <div className="space-y-4">
      <Card className="border-border/70 bg-gradient-to-b from-surface-elevated to-background shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]">
        <CardContent className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['pending_approval', 'approved', 'rejected', 'all'] as StatusFilter[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatus(s)}
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-xs font-semibold capitalize transition-colors',
                    status === s ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground',
                  )}
                >
                  {s.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <p className="font-mono text-[10px] text-muted-foreground">{formatNumber(rows.length)} invoice{rows.length === 1 ? '' : 's'}</p>
              <div className="inline-flex items-center rounded-xl border border-border/70 bg-background/80 p-1">
                <Button type="button" size="sm" variant={viewMode === 'cards' ? 'default' : 'ghost'} className="h-8 rounded-lg px-3 text-xs" onClick={() => setViewMode('cards')}>Cards</Button>
                <Button type="button" size="sm" variant={viewMode === 'table' ? 'default' : 'ghost'} className="h-8 rounded-lg px-3 text-xs" onClick={() => setViewMode('table')}>Table</Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {query.isLoading && <LoadingState rows={6} />}
      {query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}
      {!query.isLoading && !query.isError && rows.length === 0 && (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No POS invoices"
          description="Invoices issued from the POS sale page appear here for payment confirmation."
        />
      )}

      {!query.isLoading && rows.length > 0 && viewMode === 'cards' && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((inv) => (
            <div key={inv.id} className={CardSurface}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={inv.status === 'approved' ? 'success' : inv.status === 'rejected' ? 'destructive' : 'warning'}>
                      {inv.status.replace(/_/g, ' ')}
                    </Badge>
                    {inv.sale_reference && <Badge variant="outline">{inv.sale_reference}</Badge>}
                  </div>
                  <p className="mt-2 truncate font-mono text-xs font-bold text-primary">{inv.reference}</p>
                  <p className="mt-0.5 truncate text-sm font-semibold text-foreground">{inv.customer_name ?? 'Customer'}</p>
                </div>
                <p className="font-mono text-sm font-bold text-foreground">{formatCurrency(inv.total, inv.currency)}</p>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Issued by</p><p className="mt-1 truncate font-semibold text-foreground">{inv.issued_by_name ?? '—'}</p></div>
                <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Date</p><p className="mt-1 font-semibold text-foreground">{formatDateTime(inv.created_at ?? inv.issue_date)}</p></div>
              </div>

              {inv.rejection_reason && <p className="mt-2 text-[11px] text-destructive">{inv.rejection_reason}</p>}

              {inv.status === 'pending_approval' && canApprove && (
                <div className="mt-3 grid gap-2 border-t border-border/60 pt-3">
                  <select
                    value={methods[inv.id] ?? ''}
                    onChange={(e) => setMethods((p) => ({ ...p, [inv.id]: e.target.value }))}
                    className="h-9 w-full rounded-xl border border-input-border bg-surface-elevated px-3 text-xs text-foreground"
                    aria-label={`Payment method for ${inv.reference}`}
                  >
                    <option value="">Confirm payment method...</option>
                    {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                  <div className="flex items-center gap-2">
                    <Button size="sm" className="flex-1" loading={approve.isPending} disabled={!methods[inv.id]} onClick={() => approve.mutate(inv)}>
                      <BadgeCheck className="h-4 w-4" /> Approve
                    </Button>
                    <Button size="sm" variant="outline" className="flex-1" loading={reject.isPending} onClick={() => reject.mutate(inv)}>
                      <XCircle className="h-4 w-4" /> Reject
                    </Button>
                  </div>
                </div>
              )}

              <div className="mt-3 flex justify-end border-t border-border/60 pt-3">
                <Button size="sm" variant="ghost" onClick={() => void openDocument(inv)}><Printer className="h-3.5 w-3.5" /> Print invoice</Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {!query.isLoading && rows.length > 0 && viewMode === 'table' && (
        <div className={TableSurface}>
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="bg-surface-sunken/70">
              <tr className="border-b border-border/70 text-left font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-3">Reference</th>
                <th className="px-3 py-3">Customer</th>
                <th className="px-3 py-3">Issued by</th>
                <th className="px-3 py-3 text-right">Total</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Payment method</th>
                <th className="px-3 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((inv) => (
                <tr key={inv.id} className="border-b border-border/50 hover:bg-muted/20">
                  <td className="px-3 py-3"><p className="font-mono text-xs font-semibold text-primary">{inv.reference}</p><p className="text-[10px] text-muted-foreground">{formatDateTime(inv.created_at ?? inv.issue_date)}</p></td>
                  <td className="px-3 py-3 text-xs text-foreground">{inv.customer_name ?? '—'}</td>
                  <td className="px-3 py-3 text-xs text-muted-foreground">{inv.issued_by_name ?? '—'}</td>
                  <td className="px-3 py-3 text-right font-mono text-xs font-bold">{formatCurrency(inv.total, inv.currency)}</td>
                  <td className="px-3 py-3"><Badge variant={inv.status === 'approved' ? 'success' : inv.status === 'rejected' ? 'destructive' : 'warning'}>{inv.status.replace(/_/g, ' ')}</Badge></td>
                  <td className="px-3 py-3">
                    {inv.status === 'pending_approval' && canApprove ? (
                      <select
                        value={methods[inv.id] ?? ''}
                        onChange={(e) => setMethods((p) => ({ ...p, [inv.id]: e.target.value }))}
                        className="h-8 rounded-lg border border-input-border bg-surface-elevated px-2 text-xs"
                        aria-label={`Payment method for ${inv.reference}`}
                      >
                        <option value="">Choose method...</option>
                        {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                      </select>
                    ) : <span className="text-xs text-muted-foreground capitalize">{inv.payment_method?.replace(/_/g, ' ') ?? '—'}</span>}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => void openDocument(inv)}><Printer className="h-3.5 w-3.5" /> Print</Button>
                      {inv.status === 'pending_approval' && canApprove && (
                        <>
                          <Button size="sm" variant="outline" loading={approve.isPending} disabled={!methods[inv.id]} onClick={() => approve.mutate(inv)}>Approve</Button>
                          <Button size="sm" variant="ghost" className="text-destructive" loading={reject.isPending} onClick={() => reject.mutate(inv)}>Reject</Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={doc !== null} onOpenChange={(o) => !o && setDoc(null)}>
        <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
          {doc && <PosInvoiceDocumentView doc={doc} onClose={() => setDoc(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}
