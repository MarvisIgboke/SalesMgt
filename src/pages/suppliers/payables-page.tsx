import { useState } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Banknote, Calendar, Eye, Wallet, X } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { Button } from '@/components/ui/button'
import { CardActions } from '@/components/common/card-actions'
import { ViewSwitch } from '@/components/common/view-switch'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { supplierPayableApi } from '@/lib/api/endpoints/supplier-payables'
import { suppliersApi } from '@/lib/api/endpoints/suppliers'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDateTime } from '@/lib/utils'
import { usePaymentReceiptAction } from '@/features/suppliers/payment-receipt-action'
import { LedgerEntryCard } from '@/features/suppliers/ledger-entry-card'

/** One balance sheet of PO/Invoice charges and Payment/Receipt credits — the ledger IS the payable. */
export function SupplierPayablesPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const scopedSupplierId = searchParams.get('supplier_id') ?? ''
  const openPaymentInitially = searchParams.get('new_payment') === '1'
  const { can } = usePermissions()
  const queryClient = useQueryClient()
  const canRecord = can('suppliers.payment') || can('purchases.create')

  const [supplierFilter, setSupplierFilter] = useState(scopedSupplierId)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')
  const [paymentOpen, setPaymentOpen] = useState(openPaymentInitially)
  const [paySupplier, setPaySupplier] = useState(scopedSupplierId)
  const [payAmount, setPayAmount] = useState('')
  const [payDate, setPayDate] = useState('')
  const [payMethod, setPayMethod] = useState('cash')
  const [payNotes, setPayNotes] = useState('')
  const [payAttachment, setPayAttachment] = useState<File | null>(null)

  const closePayment = () => {
    setPaymentOpen(false)
    if (searchParams.has('new_payment')) {
      const next = new URLSearchParams(searchParams)
      next.delete('new_payment')
      setSearchParams(next, { replace: true })
    }
  }

  const suppliers = useQuery({ queryKey: ['suppliers', 'picker'], queryFn: () => suppliersApi.list({ per_page: 100 }) })
  const receiptAction = usePaymentReceiptAction(() => void queryClient.invalidateQueries({ queryKey: ['supplier'] }))

  const sheets = useQueries({
    queries: (suppliers.data?.data ?? [])
      .filter((s) => !supplierFilter || String(s.id) === supplierFilter)
      .map((s) => ({
        queryKey: ['supplier', 'payable-sheet', s.id, from, to],
        queryFn: () => supplierPayableApi.payableSheet(s.id, { from: from || undefined, to: to || undefined }),
        enabled: !!supplierFilter || (suppliers.data?.data ?? []).length > 0,
      })),
  })

  const allSheets = sheets.map((q) => q.data?.data).filter((s) => s !== undefined)
  const rows = allSheets.flatMap((sheet) => sheet.rows.map((row) => ({
    ...row, supplier_id: sheet.supplier.id, supplier_name: sheet.supplier.name,
  }))).filter((row) => {
    const day = (row.created_at ?? row.date ?? '').slice(0, 10)
    return (!from || day >= from) && (!to || day <= to)
  }).sort((a, b) => String(a.date ?? a.created_at ?? '').localeCompare(String(b.date ?? b.created_at ?? '')) || a.id - b.id)
  const latestBySupplier = new Map<number, number>()
  for (const row of rows) latestBySupplier.set(row.supplier_id, Number(row.balance ?? 0))
  const totals = {
    po_total: allSheets.reduce((s, sheet) => s + sheet.totals.po_total, 0),
    invoiced: rows.reduce((s, row) => s + Number(row.debit ?? 0), 0),
    paid: rows.reduce((s, row) => s + Number(row.credit ?? 0), 0),
    balance_due: [...latestBySupplier.values()].reduce((s, v) => s + v, 0),
  }

  const recordPayment = useMutation({
    mutationFn: () => {
      const base = {
        supplier_id: Number(paySupplier || supplierFilter),
        amount: Number(payAmount),
        payment_date: payDate || undefined,
        method: payMethod,
        notes: payNotes || undefined,
      }
      if (! payAttachment) return supplierPayableApi.recordPayment(base)
      const form = new FormData()
      Object.entries(base).forEach(([key, value]) => {
        if (value !== undefined) form.append(key, String(value))
      })
      form.append('attachment', payAttachment)
      return supplierPayableApi.recordPayment(form)
    },
    onSuccess: (res) => {
      toast.success('receipt_id' in res.data && res.data.receipt_id ? 'Payment recorded and receipt issued' : 'Payment queued for finance approval')
      setPaymentOpen(false); setPayAmount(''); setPayNotes(''); setPayAttachment(null)
      void queryClient.invalidateQueries({ queryKey: ['supplier'] })
      void queryClient.invalidateQueries({ queryKey: ['supplier-hub'] })
      void queryClient.invalidateQueries({ queryKey: ['supplier-profile'] })
      void queryClient.invalidateQueries({ queryKey: ['suppliers-summary'] })
      navigate(`/suppliers/payments/${res.data.id}`)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not record payment'),
  })

  const scopedName = suppliers.data?.data.find((s) => String(s.id) === scopedSupplierId)?.name

  return (
    <div className="animate-fade-in space-y-5">
      <PageHeader
        eyebrow="Supplier Relations"
        title="Ledger & Payable"
        description={scopedSupplierId
          ? `Balance sheet for ${scopedName ?? `supplier #${scopedSupplierId}`} · PO / Invoice vs Payment / Receipt.`
          : 'One balance sheet per supplier from PO / Invoice charges and Payment / Receipt credits.'}
      >
        {scopedSupplierId && (
          <Button variant="outline" size="sm" onClick={() => navigate('/suppliers/payables')}>Show all suppliers</Button>
        )}
        {canRecord && (
          <Button size="sm" onClick={() => { setPaySupplier(supplierFilter); setPaymentOpen(true) }}>
            <Banknote className="h-4 w-4" /> Record payment
          </Button>
        )}
      </PageHeader>

      <Card className="overflow-hidden border-warning/20 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
        <div className="h-1 bg-gradient-to-r from-warning via-primary to-success" />
        <CardContent className="space-y-5 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-warning/12 text-warning ring-1 ring-warning/20">
                <Wallet className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold tracking-tight">Amount payable to supplier</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">Charges (PO → Invoice) minus Payments (Payment → Receipt)</p>
              </div>
            </div>
            <div className="text-right">
              <p className="font-mono text-3xl font-extrabold tracking-tight text-warning">{formatCurrency(totals.balance_due)}</p>
              <p className="font-mono text-[10px] text-muted-foreground">{rows.length} ledger entries</p>
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-4 py-3">
            <div className="min-w-0 px-2 text-center">
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Total POs</p>
              <p className="mt-0.5 truncate font-mono text-base font-bold text-foreground">{formatCurrency(totals.po_total)}</p>
            </div>
            <div className="min-w-0 px-2 text-center">
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Invoiced (Dr)</p>
              <p className="mt-0.5 truncate font-mono text-base font-bold text-info">{formatCurrency(totals.invoiced)}</p>
            </div>
            <div className="min-w-0 px-2 text-center">
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Paid (Cr)</p>
              <p className="mt-0.5 truncate font-mono text-base font-bold text-success">{formatCurrency(totals.paid)}</p>
            </div>
          </div>

          {!scopedSupplierId && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border/70 bg-surface-sunken/50 p-3">
              <Label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Supplier</Label>
              <select
                value={supplierFilter}
                onChange={(e) => setSupplierFilter(e.target.value)}
                className="h-9 w-60 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">All suppliers</option>
                {(suppliers.data?.data ?? []).map((s) => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
              </select>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-border/70 bg-surface-sunken/50 p-3">
            <Calendar className="h-4 w-4 text-primary" />
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Date range</span>
            <Input type="date" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40 text-xs" />
            <span className="text-xs text-muted-foreground">→</span>
            <Input type="date" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40 text-xs" />
            {(from || to) && (
              <Button variant="ghost" size="sm" onClick={() => { setFrom(''); setTo('') }}>
                <X className="h-3.5 w-3.5" /> Clear
              </Button>
            )}
            <div className="ml-auto"><ViewSwitch value={viewMode} onChange={setViewMode} /></div>
          </div>

          {sheets.some((q) => q.isLoading) && <LoadingState rows={4} />}
          {sheets.some((q) => q.isError) && <ErrorState error={sheets.find((q) => q.isError)?.error} />}
          {rows.length === 0 && !sheets.some((q) => q.isLoading) && (
            <div className="rounded-2xl border border-dashed border-border bg-surface-sunken/40 py-8 text-center text-xs text-muted-foreground">
              No ledger entries yet. Generate an invoice from a PO to start the balance sheet.
            </div>
          )}

          {viewMode === 'cards' ? (
          <div className="space-y-3">
            {rows.map((entry) => {
              const receiptBtn = entry.supplier_payment_id ? receiptAction.actionFor(entry) : null
              return (
                <LedgerEntryCard
                  key={`${entry.supplier_id}-${entry.id}`}
                  entry={entry}
                  maxBalance={Math.max(...rows.map((row) => Number(row.balance ?? 0)), 1)}
                  showSupplier={!scopedSupplierId}
                  onViewInvoice={entry.supplier_invoice_id
                    ? () => navigate(`/suppliers/invoices/${entry.supplier_invoice_id}`)
                    : undefined}
                  receiptAction={receiptBtn}
                />
              )
            })}
          </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
              <Table>
                <TableHeader><TableRow className="bg-surface-sunken/70">
                  <TableHead className="font-mono text-[10px] uppercase">Date / Time</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Supplier</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">Type</TableHead>
                  <TableHead className="font-mono text-[10px] uppercase">References</TableHead>
                  <TableHead className="text-right font-mono text-[10px] uppercase">Debit (Dr)</TableHead>
                  <TableHead className="text-right font-mono text-[10px] uppercase">Credit (Cr)</TableHead>
                  <TableHead className="text-right font-mono text-[10px] uppercase">Balance</TableHead>
                  <TableHead className="text-right font-mono text-[10px] uppercase">Actions</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {rows.map((entry) => {
                    const receiptBtn = entry.supplier_payment_id ? receiptAction.actionFor(entry) : null
                    return (
                      <TableRow key={`${entry.supplier_id}-${entry.id}`} className="hover:bg-surface-sunken/40">
                        <TableCell className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{formatDateTime(entry.created_at ?? entry.date ?? '')}</TableCell>
                        <TableCell className="whitespace-nowrap text-xs font-semibold">{entry.supplier_name}</TableCell>
                        <TableCell><span className={cn('rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase', Number(entry.debit) > 0 ? 'bg-warning/15 text-warning' : 'bg-success/15 text-success')}>{entry.type.replace(/_/g, ' ')}</span></TableCell>
                        <TableCell className="font-mono text-[10px] text-muted-foreground">
                          {[entry.po_reference, entry.invoice_reference, entry.payment_reference, entry.receipt_reference].filter(Boolean).join(' · ') || '—'}
                        </TableCell>
                        <TableCell className={cn('text-right font-mono text-xs font-bold', Number(entry.debit) > 0 ? 'text-warning' : 'text-muted-foreground/40')}>
                          {Number(entry.debit) > 0 ? formatCurrency(entry.debit) : '—'}
                        </TableCell>
                        <TableCell className={cn('text-right font-mono text-xs font-bold', Number(entry.credit) > 0 ? 'text-success' : 'text-muted-foreground/40')}>
                          {Number(entry.credit) > 0 ? formatCurrency(entry.credit) : '—'}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs font-bold text-foreground">{formatCurrency(entry.balance)}</TableCell>
                        <TableCell className="text-right">
                          <CardActions iconOnly actions={[
                            ...(entry.supplier_invoice_id ? [{
                              label: 'View invoice', icon: <Eye className="h-3.5 w-3.5" />,
                              onClick: () => navigate(`/suppliers/invoices/${entry.supplier_invoice_id}`),
                            }] : []),
                            ...(receiptBtn ? [receiptBtn] : []),
                          ]} />
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={paymentOpen} onOpenChange={(open) => !open && closePayment()}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record supplier payment</DialogTitle>
            <DialogDescription>Payments are not attached to invoices; one receipt is issued and the supplier balance is reduced.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Supplier</Label>
              <select
                value={paySupplier}
                onChange={(e) => setPaySupplier(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">Select a supplier</option>
                {(suppliers.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label>Amount</Label><Input type="number" min="0.01" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label>Date</Label><Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} /></div>
            </div>
            <div className="grid gap-1.5">
              <Label>Method</Label>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="card">Card</option><option value="wallet">Wallet</option>
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label>Note / description (optional)</Label>
              <Input value={payNotes} onChange={(e) => setPayNotes(e.target.value)} placeholder="e.g. Bank transfer settlement for October" />
            </div>
            <div className="grid gap-1.5">
              <Label>Attach document (optional)</Label>
              <Input type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" onChange={(e) => setPayAttachment(e.target.files?.[0] ?? null)} />
              {payAttachment && <p className="font-mono text-[10px] text-primary">{payAttachment.name}</p>}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closePayment}>Cancel</Button>
            <Button loading={recordPayment.isPending} disabled={!paySupplier || Number(payAmount) <= 0} onClick={() => recordPayment.mutate()}>Record payment</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
