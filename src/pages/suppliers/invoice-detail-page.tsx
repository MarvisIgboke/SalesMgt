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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { supplierPayableApi, type SupplierInvoiceDocument } from '@/lib/api/endpoints/supplier-payables'
import { downloadSupplierDocumentImage, downloadSupplierDocumentPdf } from '@/features/suppliers/supplier-document'
import { usePermissions } from '@/lib/use-permissions'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatNumber } from '@/lib/utils'

export function SupplierInvoiceDetailPage() {
  const { id } = useParams()
  const invoiceId = Number(id)
  const navigate = useNavigate()
  const { can } = usePermissions()
  const user = useAuthStore((s) => s.session?.user)
  const business = useAppStore((s) => s.context?.business)
  const queryClient = useQueryClient()

  const [printPreview, setPrintPreview] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [reason, setReason] = useState('')

  const invoice = useQuery({
    queryKey: ['supplier', 'invoice', invoiceId],
    queryFn: () => supplierPayableApi.invoice(invoiceId),
  })
  const doc = useQuery({
    queryKey: ['supplier', 'invoice', invoiceId, 'document'],
    queryFn: () => supplierPayableApi.invoiceDocument(invoiceId),
  })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['supplier'] })
  const action = (fn: () => Promise<unknown>, msg: string) => ({
    mutationFn: fn,
    onSuccess: () => { toast.success(msg); setRejectOpen(false); reload() },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Action failed'),
  })

  const submit = useMutation(action(() => supplierPayableApi.submitInvoice(invoiceId), 'Invoice submitted'))
  const approve = useMutation(action(() => supplierPayableApi.approveInvoice(invoiceId), 'Invoice approved'))
  const reject = useMutation(action(() => supplierPayableApi.rejectInvoice(invoiceId, reason), 'Invoice returned to draft'))

  const print = () => {
    const style = window.document.createElement('style')
    style.id = 'supplier-print-style'
    style.innerHTML = `@media print { body * { visibility: hidden !important; } .supplier-print, .supplier-print * { visibility: visible !important; } .supplier-print { position: absolute !important; left: 0; top: 0; width: 100%; } @page { margin: 12mm; } }`
    window.document.head.appendChild(style)
    window.print()
    window.setTimeout(() => window.document.getElementById('supplier-print-style')?.remove(), 1000)
  }

  const exportPdf = () => {
    if (!doc.data?.data) return
    downloadSupplierDocumentPdf(toDocument(doc.data.data, user?.name, user?.roles[0], business), doc.data.data.reference)
  }
  const exportImage = async () => {
    if (!doc.data?.data) return
    try {
      await downloadSupplierDocumentImage(toDocument(doc.data.data, user?.name, user?.roles[0], business), doc.data.data.reference)
      toast.success('Invoice image downloaded')
    } catch {
      toast.error('Could not export image')
    }
  }

  if (invoice.isLoading) return <LoadingState rows={5} />
  if (invoice.isError || !invoice.data) return <ErrorState error={invoice.error} onRetry={() => invoice.refetch()} />

  const inv = invoice.data.data
  const canApprove = can('purchases.approve') || can('finance.payment_approve')

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title={inv.reference} description={`${inv.supplier_name ?? 'Supplier'}${inv.invoice_number ? ` · invoice ${inv.invoice_number}` : ''}`}>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={inv.status} />
          <Button variant="outline" size="sm" onClick={() => navigate('/suppliers/payables')}><ArrowLeft className="h-4 w-4" /> Payables</Button>
          <Button variant="outline" size="sm" onClick={() => setPrintPreview(true)} loading={doc.isLoading}><FileText className="h-4 w-4" /> View document</Button>
          <Button variant="outline" size="sm" onClick={() => void print()} disabled={!doc.data}><Printer className="h-4 w-4" /> Print</Button>
          <Button variant="outline" size="sm" onClick={exportPdf} disabled={!doc.data}><Download className="h-4 w-4" /> PDF</Button>
          <Button variant="outline" size="sm" onClick={() => void exportImage()} disabled={!doc.data}><ImageIcon className="h-4 w-4" /> Image</Button>
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Stat label="Total" value={formatCurrency(inv.total)} />
        <Stat label="Allocated" value={formatCurrency(inv.amount_allocated)} tone="text-success" />
        <Stat label="Balance" value={formatCurrency(inv.balance_due)} tone="text-warning" />
        <Stat label="Due date" value={inv.due_date ? formatDate(inv.due_date) : '—'} />
      </div>

      <CardList>
        {(inv.items ?? []).map((item) => (
          <ListCard
            key={item.id}
            title={item.product_name ?? item.description ?? `Line ${item.line_no}`}
            subtitle={`Line ${item.line_no}${item.sku ? ` · ${item.sku}` : ''}${item.source_type ? ` · ${item.source_type.replace(/_/g, ' ')}` : ''}`}
            meta={<span className="font-mono text-sm font-bold">{formatCurrency(item.line_total)}</span>}
            fields={[
              { label: 'Qty', value: formatNumber(item.quantity), mono: true },
              { label: 'Unit price', value: formatCurrency(item.unit_price), mono: true },
              { label: 'Tax', value: `${item.tax_rate}%`, mono: true },
            ]}
          />
        ))}
      </CardList>

      {(inv.payment_history ?? []).length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Payment history</h2>
          <CardList>
            {inv.payment_history!.map((row) => (
              <ListCard
                key={row.id}
                title={row.reference ?? `Payment ${row.payment_id}`}
                subtitle={row.payment_date ? formatDate(row.payment_date) : row.method ?? 'payment'}
                meta={<StatusBadge status={row.status ?? 'confirmed'} />}
                fields={[{ label: 'Applied', value: formatCurrency(row.amount), mono: true }]}
                actions={
                  <Button variant="ghost" size="sm" onClick={() => navigate(`/suppliers/payments/${row.payment_id}`)}>View receipt</Button>
                }
              />
            ))}
          </CardList>
        </section>
      )}

      <div className="flex flex-wrap gap-2">
        {inv.status === 'draft' && can('purchases.create') && (
          <Button size="sm" onClick={() => submit.mutate()} loading={submit.isPending}>Submit for approval</Button>
        )}
        {['draft', 'submitted'].includes(inv.status) && canApprove && (
          <Button size="sm" onClick={() => approve.mutate()} loading={approve.isPending}>Approve invoice</Button>
        )}
        {['draft', 'submitted'].includes(inv.status) && canApprove && (
          <Button variant="outline" size="sm" onClick={() => setRejectOpen(true)}>Return to draft</Button>
        )}
        {['approved', 'partially_paid', 'overdue'].includes(inv.status) && can('purchases.create') && (
          <Button size="sm" onClick={() => navigate(`/suppliers/payables?supplier_id=${inv.supplier_id}`)}>Record payment</Button>
        )}
      </div>

      {!printPreview && doc.data?.data && (
        <div className="hidden print:block">
          <SupplierDocumentView document={toDocument(doc.data.data, user?.name, user?.roles[0], business)} />
        </div>
      )}

      <Dialog open={printPreview} onOpenChange={setPrintPreview}>
        <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
          <DialogHeader><DialogTitle>Invoice document · {inv.reference}</DialogTitle></DialogHeader>
          {doc.isLoading && <LoadingState rows={5} />}
          {doc.isError && <ErrorState error={doc.error} onRetry={() => doc.refetch()} />}
          {doc.data?.data && (
            <>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => void print()}><Printer className="h-4 w-4" /> Print</Button>
                <Button variant="outline" size="sm" onClick={exportPdf}><Download className="h-4 w-4" /> PDF</Button>
                <Button variant="outline" size="sm" onClick={() => void exportImage()}><ImageIcon className="h-4 w-4" /> Image</Button>
              </div>
              <SupplierDocumentView document={toDocument(doc.data.data, user?.name, user?.roles[0], business)} />
            </>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setPrintPreview(false)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Return invoice to draft</DialogTitle></DialogHeader>
          <div className="grid gap-1.5"><Label>Reason</Label><Input value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)}>Cancel</Button>
            <Button variant="destructive" loading={reject.isPending} disabled={!reason.trim()} onClick={() => reject.mutate()}>Return</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function toDocument(
  data: SupplierInvoiceDocument,
  userName?: string,
  position?: string,
  business?: { name?: string | null; address?: string | null } | null,
) {
  return {
    document_name: data.document_name,
    reference: data.reference,
    date: data.issue_date ?? '',
    business_name: business?.name,
    business_address: business?.address,
    user_name: userName,
    user_position: position,
    supplier: data.supplier,
    fields: [
      { label: 'Issue date', value: data.issue_date ?? '—' },
      { label: 'Due date', value: data.due_date ?? '—' },
      { label: 'Status', value: data.status },
      { label: 'Approved by', value: data.approved_by ?? '—' },
      { label: 'Submitted by', value: data.submitted_by ?? '—' },
    ],
    columns: ['Product', 'SKU', 'Qty', 'Unit price', 'Tax', 'Line total'],
    rows: data.items.map((item) => ({
      Product: item.product_name ?? item.description ?? `Line ${item.line_no}`,
      SKU: item.sku ?? '—',
      Qty: item.quantity,
      'Unit price': item.unit_price,
      Tax: `${item.tax_rate}%`,
      'Line total': item.line_total,
    })),
    totals: [
      { label: 'Subtotal', value: data.subtotal },
      { label: 'Tax', value: data.tax_total },
      { label: 'Total', value: data.total },
      { label: 'Allocated', value: data.amount_allocated },
      { label: 'Balance due', value: data.balance_due },
    ],
    notes: data.notes,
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
