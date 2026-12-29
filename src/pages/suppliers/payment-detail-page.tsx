import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Banknote,
  Calendar,
  Download,
  Image as ImageIcon,
  Paperclip,
  Printer,
  Receipt,
  Wallet,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { SupplierDocumentView } from '@/components/suppliers/supplier-document-view'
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

  const [receiptOpen, setReceiptOpen] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [reason, setReason] = useState('')

  const payment = useQuery({
    queryKey: ['supplier', 'payment', paymentId],
    queryFn: () => supplierPayableApi.payment(paymentId),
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

  if (payment.isLoading) return <LoadingState rows={5} />
  if (payment.isError || !payment.data) return <ErrorState error={payment.error} onRetry={() => payment.refetch()} />

  const pay = payment.data.data
  const canApprove = can('purchases.approve') || can('finance.payment_approve')
  const docData = receiptDoc.data?.data
    ? toReceiptDocument(receiptDoc.data.data, user?.name, user?.roles[0], business)
    : null

  return (
    <div className="animate-fade-in space-y-5">
      <PageHeader
        eyebrow="Supplier Relations"
        title={pay.reference}
        description={`Payment & receipt · ${pay.supplier_name ?? 'Supplier'}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={pay.status ?? 'confirmed'} />
          <Button variant="outline" size="sm" onClick={() => navigate('/suppliers/payables')}>
            <ArrowLeft className="h-4 w-4" /> Ledger &amp; Payable
          </Button>
          {pay.receipt_id ? (
            <>
              <Button size="sm" onClick={() => setReceiptOpen(true)} loading={receiptDoc.isLoading}>
                <Receipt className="h-4 w-4" /> View receipt
              </Button>
              <Button variant="outline" size="sm" onClick={() => void print()} disabled={!docData}><Printer className="h-4 w-4" /> Print</Button>
              <Button variant="outline" size="sm" onClick={() => docData && downloadSupplierDocumentPdf(docData, pay.reference)} disabled={!docData}><Download className="h-4 w-4" /> PDF</Button>
              <Button variant="outline" size="sm" onClick={async () => { if (docData) { try { await downloadSupplierDocumentImage(docData, pay.reference) } catch { toast.error('Could not export image') } } }} disabled={!docData}><ImageIcon className="h-4 w-4" /> Image</Button>
            </>
          ) : (
            canApprove && (
              <Button size="sm" loading={confirm.isPending} onClick={() => confirm.mutate()}>
                <Receipt className="h-4 w-4" /> Generate receipt
              </Button>
            )
          )}
        </div>
      </PageHeader>

      {/* Premium payment & receipt hero */}
      <Card className="overflow-hidden border-success/25 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
        <div className="h-1 bg-gradient-to-r from-success via-primary to-info" />
        <CardContent className="space-y-5 p-5">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-success/25 to-info/15 text-success ring-1 ring-success/25">
                <Receipt className="h-7 w-7" />
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-bold tracking-tight">{pay.reference}</h2>
                  <Badge variant="success">1 Payment → 1 Receipt</Badge>
                </div>
                <p className="text-sm font-semibold text-foreground">{pay.supplier_name ?? 'Supplier'}</p>
                <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[10px] text-muted-foreground">
                  <span className="flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5 text-success" /> Paid {pay.payment_date ? formatDate(pay.payment_date) : '—'}</span>
                  <span className="flex items-center gap-1.5"><Banknote className="h-3.5 w-3.5 text-primary" /> {(pay.method ?? 'cash').replace(/_/g, ' ')}</span>
                  {pay.bank_reference && <span className="flex items-center gap-1.5"><Wallet className="h-3.5 w-3.5 text-info" /> {pay.bank_reference}</span>}
                </div>
              </div>
            </div>
            <div className="shrink-0 rounded-2xl border border-success/20 bg-success/5 px-5 py-3 text-right">
              <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Payment amount</p>
              <p className="mt-0.5 font-mono text-2xl font-extrabold tracking-tight text-success">{formatCurrency(pay.amount)}</p>
              <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                {pay.receipt_reference ? `Receipt ${pay.receipt_reference}` : 'Receipt pending'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-4 py-3 md:grid-cols-4">
            <Metric label="Amount paid" value={formatCurrency(pay.amount)} tone="text-success" />
            <Metric label="Receipt" value={pay.receipt_reference ?? '—'} tone="text-primary" />
            <Metric label="Method" value={(pay.method ?? '—').replace(/_/g, ' ')} />
            <Metric label="Payment date" value={pay.payment_date ? formatDate(pay.payment_date) : '—'} />
          </div>

          {pay.attachment_path && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3">
              <span className="flex items-center gap-2 text-sm font-medium">
                <Paperclip className="h-4 w-4 text-primary" /> Attached payment document
              </span>
              <a href={pay.attachment_path} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primary underline-offset-2 hover:underline">
                Open document
              </a>
            </div>
          )}

          {pay.notes && <p className="rounded-xl bg-surface-sunken/50 px-3 py-2 text-xs text-muted-foreground">{pay.notes}</p>}

          {pay.status === 'pending_approval' && canApprove && (
            <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-4">
              <Button size="sm" loading={confirm.isPending} onClick={() => confirm.mutate()}>Confirm &amp; generate receipt</Button>
              <Button variant="outline" size="sm" onClick={() => setRejectOpen(true)}>Reject payment</Button>
            </div>
          )}
        </CardContent>
      </Card>

      {docData && <div className="hidden print:block"><SupplierDocumentView document={docData} /></div>}
      {docData && (
        <Dialog open={receiptOpen} onOpenChange={setReceiptOpen}>
          <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
            <DialogHeader><DialogTitle>Receipt document · {docData.reference}</DialogTitle></DialogHeader>
            {receiptDoc.isLoading && <LoadingState rows={3} />}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => void print()}><Printer className="h-4 w-4" /> Print</Button>
              <Button variant="outline" size="sm" onClick={() => downloadSupplierDocumentPdf(docData, docData.reference)}><Download className="h-4 w-4" /> PDF</Button>
              <Button variant="outline" size="sm" onClick={async () => { try { await downloadSupplierDocumentImage(docData, docData.reference) } catch { toast.error('Could not export image') } }}><ImageIcon className="h-4 w-4" /> Image</Button>
            </div>
            <SupplierDocumentView document={docData} />
          </DialogContent>
        </Dialog>
      )}

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Reject payment</DialogTitle>
            <DialogDescription>This payment will not generate a receipt or reduce the supplier balance.</DialogDescription>
          </DialogHeader>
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

function Metric({ label, value, tone = 'text-foreground' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0 px-2 text-center">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-0.5 truncate font-mono text-sm font-bold', tone)}>{value}</p>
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
      { label: 'Payment ref', value: data.payment_reference ?? '—' },
      { label: 'Amount paid', value: data.amount },
      { label: 'Method', value: data.method ?? '—' },
      { label: 'Bank reference', value: data.bank_reference ?? '—' },
      { label: 'Receipt date', value: data.receipt_date },
      { label: 'Status', value: 'Confirmed' },
    ],
    totals: [{ label: 'Amount paid', value: data.amount }],
  }
}
