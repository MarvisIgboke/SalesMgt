import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Download, FileText, Image as ImageIcon, Printer } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { StatusBadge } from '@/components/common/status-badge'
import { CardList, ListCard } from '@/components/common/card-list'
import { SupplierDocumentView } from '@/components/suppliers/supplier-document-view'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { supplierPayableApi, type SupplierReceiptDocument } from '@/lib/api/endpoints/supplier-payables'
import { downloadSupplierDocumentImage, downloadSupplierDocumentPdf } from '@/features/suppliers/supplier-document'
import { usePermissions } from '@/lib/use-permissions'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate } from '@/lib/utils'

export function SupplierPaymentDetailPage() {
  const { id } = useParams()
  const paymentId = Number(id)
  const navigate = useNavigate()
  const { can } = usePermissions()
  const user = useAuthStore((s) => s.session?.user)
  const business = useAppStore((s) => s.context?.business)
  const queryClient = useQueryClient()

  const [rows, setRows] = useState<Array<{ supplier_invoice_id: string; amount: string }>>([])
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [rejectOpen, setRejectOpen] = useState(false)

  const payment = useQuery({
    queryKey: ['supplier', 'payment', paymentId],
    queryFn: () => supplierPayableApi.payment(paymentId),
  })
  const invoices = useQuery({
    queryKey: ['supplier', 'invoices', 'allocatable'],
    queryFn: () => supplierPayableApi.invoices({ per_page: 100 }),
    enabled: payment.data?.data.status === 'pending_approval',
  })
  const receiptDoc = useQuery({
    queryKey: ['supplier', 'receipt', 'document', payment.data?.data.receipt_id],
    queryFn: () => supplierPayableApi.receiptDocument(payment.data!.data.receipt_id!),
    enabled: !!payment.data?.data.receipt_id,
  })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['supplier'] })
  const action = (fn: () => Promise<unknown>, msg: string) => ({
    mutationFn: fn,
    onSuccess: () => { toast.success(msg); setRejectOpen(false); reload() },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Action failed'),
  })
  const allocate = useMutation(action(() => supplierPayableApi.allocate(paymentId, rows.map((r) => ({ supplier_invoice_id: Number(r.supplier_invoice_id), amount: Number(r.amount) }))), 'Allocations saved'))
  const confirm = useMutation(action(() => supplierPayableApi.confirmPayment(paymentId), 'Payment confirmed and receipt generated'))
  const reject = useMutation(action(() => supplierPayableApi.rejectPayment(paymentId, reason), 'Payment rejected'))

  const print = () => {
    const style = window.document.createElement('style')
    style.id = 'supplier-print-style'
    style.innerHTML = `@media print { body * { visibility: hidden !important; } .supplier-print, .supplier-print * { visibility: visible !important; } .supplier-print { position: absolute !important; left: 0; top: 0; width: 100%; } @page { margin: 12mm; } }`
    window.document.head.appendChild(style)
    window.print()
    window.setTimeout(() => window.document.getElementById('supplier-print-style')?.remove(), 1000)
  }

  const docData = receiptDoc.data?.data
    ? toReceiptDocument(receiptDoc.data.data, user?.name, user?.roles[0], business)
    : null

  if (payment.isLoading) return <LoadingState rows={4} />
  if (payment.isError || !payment.data) return <ErrorState error={payment.error} onRetry={() => payment.refetch()} />

  const pay = payment.data.data
  const canApprove = can('purchases.approve') || can('finance.payment_approve')
  const allocated = (pay.allocations ?? []).reduce((sum, row) => sum + row.amount, 0)

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title={pay.reference} description={`Payment to ${pay.supplier_name ?? 'supplier'}`}>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={pay.status} />
          <Button variant="outline" size="sm" onClick={() => navigate('/suppliers/payables')}><ArrowLeft className="h-4 w-4" /> Payables</Button>
          {pay.receipt_id && (
            <>
              <Button variant="outline" size="sm" onClick={() => setReceiptOpen(true)}><FileText className="h-4 w-4" /> View receipt</Button>
              <Button variant="outline" size="sm" onClick={() => void print()}><Printer className="h-4 w-4" /> Print</Button>
              <Button variant="outline" size="sm" onClick={() => docData && downloadSupplierDocumentPdf(docData, pay.reference)} disabled={!docData}><Download className="h-4 w-4" /> PDF</Button>
              <Button variant="outline" size="sm" onClick={async () => { if (docData) { try { await downloadSupplierDocumentImage(docData, pay.reference) } catch { toast.error('Could not export image') } } }} disabled={!docData}><ImageIcon className="h-4 w-4" /> Image</Button>
            </>
          )}
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Stat label="Amount" value={formatCurrency(pay.amount)} />
        <Stat label="Allocated" value={formatCurrency(allocated)} tone="text-primary" />
        <Stat label="Unapplied credit" value={formatCurrency(pay.unapplied_amount)} tone="text-success" />
        <Stat label="Date" value={pay.payment_date ? formatDate(pay.payment_date) : '—'} />
      </div>

      {pay.attachment_path && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4">
            <span className="flex items-center gap-2 text-sm font-medium"><FileText className="h-4 w-4 text-primary" /> Attached payment document</span>
            <a href={pay.attachment_path} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primary underline-offset-2 hover:underline">
              Open document
            </a>
          </CardContent>
        </Card>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Allocations</h2>
        {(pay.allocations ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No invoices allocated yet.</p>
        ) : (
          <CardList>
            {pay.allocations!.map((row) => (
              <ListCard
                key={row.id}
                title={row.invoice_reference ?? `Invoice ${row.supplier_invoice_id}`}
                subtitle={row.invoice_number ?? 'Supplier invoice'}
                meta={<span className="font-mono text-sm font-bold">{formatCurrency(row.amount)}</span>}
              />
            ))}
          </CardList>
        )}
      </section>

      {pay.status === 'pending_approval' && (
        <div className="space-y-3 rounded-2xl border border-border bg-surface-elevated p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Allocate to invoices</h2>
            <Button variant="ghost" size="sm" onClick={() => setRows((prev) => [...prev, { supplier_invoice_id: '', amount: '' }])}>Add invoice</Button>
          </div>
          {rows.map((row, index) => (
            <div key={index} className="grid grid-cols-[1fr_140px] gap-2">
              <select
                value={row.supplier_invoice_id}
                onChange={(e) => setRows((prev) => prev.map((r, i) => i === index ? { ...r, supplier_invoice_id: e.target.value } : r))}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">Select invoice</option>
                {(invoices.data?.data ?? []).filter((inv) => inv.balance_due > 0).map((inv) => (
                  <option key={inv.id} value={inv.id}>{inv.reference} · balance {formatCurrency(inv.balance_due)}</option>
                ))}
              </select>
              <Input type="number" min="0.01" step="0.01" placeholder="Amount" value={row.amount} onChange={(e) => setRows((prev) => prev.map((r, i) => i === index ? { ...r, amount: e.target.value } : r))} />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={allocate.isPending} disabled={rows.length === 0 || rows.some((r) => !r.supplier_invoice_id || Number(r.amount) <= 0)} onClick={() => allocate.mutate()}>Save allocations</Button>
            {canApprove && <Button size="sm" variant="secondary" loading={confirm.isPending} onClick={() => confirm.mutate()}>Confirm payment</Button>}
            {canApprove && <Button variant="outline" size="sm" onClick={() => setRejectOpen(true)}>Reject</Button>}
          </div>
        </div>
      )}

      {docData && (
        <Dialog open={receiptOpen} onOpenChange={setReceiptOpen}>
          <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
            <DialogHeader><DialogTitle>{docData.reference}</DialogTitle></DialogHeader>
            {receiptDoc.isLoading && <LoadingState rows={3} />}
            <SupplierDocumentView document={docData} />
            <DialogFooter><Button variant="outline" onClick={() => setReceiptOpen(false)}>Close</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Reject payment</DialogTitle></DialogHeader>
          <div className="grid gap-1.5"><Label>Reason</Label><Input value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)}>Cancel</Button>
            <Button variant="destructive" disabled={!reason.trim()} loading={reject.isPending} onClick={() => reject.mutate()}>Reject</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function toReceiptDocument(
  data: SupplierReceiptDocument,
  userName?: string,
  position?: string,
  business?: { name?: string | null; address?: string | null } | null,
) {
  return {
    document_name: data.document_name,
    reference: data.reference,
    date: data.receipt_date,
    business_name: business?.name,
    business_address: business?.address,
    user_name: userName,
    user_position: position,
    supplier: data.supplier,
    fields: [
      { label: 'Amount paid', value: data.amount },
      { label: 'Method', value: data.method ?? '—' },
    ],
    columns: ['Invoice', 'Supplier no.', 'Applied', 'Balance after'],
    rows: data.allocations.map((row) => ({
      Invoice: row.reference ?? '—',
      'Supplier no.': row.invoice_number ?? '—',
      Applied: row.amount,
      'Balance after': row.balance_after,
    })),
    totals: [
      { label: 'Paid', value: data.amount },
      { label: 'Unapplied credit', value: data.unapplied_amount },
    ],
  }
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone ?? 'text-foreground')}>{value}</p>
    </div>
  )
}
