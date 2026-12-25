import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Banknote,
  Calendar,
  Download,
  FileText,
  Image as ImageIcon,
  Package,
  Printer,
  Receipt,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { supplierPayableApi, type SupplierInvoiceDocument } from '@/lib/api/endpoints/supplier-payables'
import { downloadSupplierDocumentImage, downloadSupplierDocumentPdf } from '@/features/suppliers/supplier-document'
import { SupplierDocumentView } from '@/components/suppliers/supplier-document-view'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { toast } from '@/components/ui/sonner'
import { cn, formatCurrency, formatDate, formatNumber } from '@/lib/utils'

export function SupplierInvoiceDetailPage() {
  const { id } = useParams()
  const invoiceId = Number(id)
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.session?.user)
  const business = useAppStore((s) => s.context?.business)

  const [printPreview, setPrintPreview] = useState(false)

  const invoice = useQuery({
    queryKey: ['supplier', 'invoice', invoiceId],
    queryFn: () => supplierPayableApi.invoice(invoiceId),
  })
  const doc = useQuery({
    queryKey: ['supplier', 'invoice', invoiceId, 'document'],
    queryFn: () => supplierPayableApi.invoiceDocument(invoiceId),
  })

  const print = () => {
    const style = window.document.createElement('style')
    style.id = 'supplier-print-style'
    style.innerHTML = `@media print { body * { visibility: hidden !important; } .supplier-print, .supplier-print * { visibility: visible !important; } .supplier-print { position: absolute !important; left: 0; top: 0; width: 100%; } @page { margin: 12mm; } }`
    window.document.head.appendChild(style)
    window.print()
    window.setTimeout(() => window.document.getElementById('supplier-print-style')?.remove(), 1000)
  }

  const exportPdf = () => {
    if (! doc.data?.data) return
    downloadSupplierDocumentPdf(toDocument(doc.data.data, user?.name, user?.roles[0], business), doc.data.data.reference)
  }
  const exportImage = async () => {
    if (! doc.data?.data) return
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
  const items = inv.items ?? []

  return (
    <div className="animate-fade-in space-y-5">
      <PageHeader
        eyebrow="Supplier Relations"
        title={inv.reference}
        description={`Supplier invoice · ${inv.supplier_name ?? 'Supplier'}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={inv.status} />
          <Button variant="outline" size="sm" onClick={() => navigate('/suppliers/payables')}>
            <ArrowLeft className="h-4 w-4" /> Ledger &amp; Payable
          </Button>
          <Button size="sm" onClick={() => navigate(`/suppliers/payables?supplier_id=${inv.supplier_id}`)}>
            <Banknote className="h-4 w-4" /> Record payment
          </Button>
        </div>
      </PageHeader>

      {/* Premium invoice hero */}
      <Card className="overflow-hidden border-info/25 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
        <div className="h-1 bg-gradient-to-r from-info via-primary to-success" />
        <CardContent className="space-y-5 p-5">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-info/25 to-primary/15 text-info ring-1 ring-info/25">
                <FileText className="h-7 w-7" />
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-bold tracking-tight">{inv.reference}</h2>
                  <Badge variant="success">1 PO → 1 Invoice</Badge>
                  {inv.invoice_number && <span className="font-mono text-[10px] text-muted-foreground">Supplier no. {inv.invoice_number}</span>}
                </div>
                <p className="text-sm font-semibold text-foreground">{inv.supplier_name ?? 'Supplier'}</p>
                <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[10px] text-muted-foreground">
                  {inv.source_reference && <span className="flex items-center gap-1.5"><Package className="h-3.5 w-3.5 text-primary" /> Generated from PO {inv.source_reference}</span>}
                  <span className="flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5 text-info" /> Issued {inv.issue_date ? formatDate(inv.issue_date) : '—'}</span>
                  {inv.due_date && <span className="flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5 text-warning" /> Due {formatDate(inv.due_date)}</span>}
                </div>
              </div>
            </div>
            <div className="shrink-0 rounded-2xl border border-info/20 bg-info/5 px-5 py-3 text-right">
              <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Invoice total</p>
              <p className="mt-0.5 font-mono text-2xl font-extrabold tracking-tight text-info">{formatCurrency(inv.total)}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-4 py-3 md:grid-cols-4">
            <Metric label="Invoice lines" value={formatNumber(items.length)} />
            <Metric label="Subtotal" value={formatCurrency(inv.subtotal)} tone="text-foreground" />
            <Metric label="Tax" value={formatCurrency(inv.tax_total)} />
            <Metric label="PO reference" value={inv.source_reference ?? '—'} tone="text-primary" />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
            <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Approved on generation · posted to the supplier ledger
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setPrintPreview(true)} loading={doc.isLoading}>
                <Receipt className="h-4 w-4" /> View document
              </Button>
              <Button variant="outline" size="sm" onClick={() => void print()} disabled={!doc.data}><Printer className="h-4 w-4" /> Print</Button>
              <Button variant="outline" size="sm" onClick={exportPdf} disabled={!doc.data}><Download className="h-4 w-4" /> PDF</Button>
              <Button variant="outline" size="sm" onClick={() => void exportImage()} disabled={!doc.data}><ImageIcon className="h-4 w-4" /> Image</Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Invoice line items */}
      <Card className="overflow-hidden border-primary/20 shadow-[0_14px_40px_-28px_rgba(0,0,0,0.4)]">
        <div className="h-1 bg-gradient-to-r from-primary via-info to-success" />
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary/12 text-primary">
                <Package className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold">Invoice items</h3>
                <p className="font-mono text-[10px] text-muted-foreground">Mirrors the PO line items 1:1</p>
              </div>
            </div>
            <span className="font-mono text-sm font-bold text-primary">{formatCurrency(inv.total)}</span>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {items.map((item) => (
              <div key={item.id} className="relative overflow-hidden rounded-2xl border border-border/80 bg-surface-elevated p-4 pl-5">
                <div className="absolute inset-y-0 left-0 w-1 bg-info" />
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{item.product_name ?? item.description ?? `Line ${item.line_no}`}</p>
                    <p className="font-mono text-[10px] text-muted-foreground">
                      Line {item.line_no}{item.sku ? ` · ${item.sku}` : ''}{item.source_type ? ` · ${item.source_type.replace(/_/g, ' ')}` : ''}
                    </p>
                  </div>
                  <p className="shrink-0 font-mono text-sm font-bold text-info">{formatCurrency(item.line_total)}</p>
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-surface-sunken/60 px-3 py-2">
                  <div><dt className="font-mono text-[9px] uppercase text-muted-foreground">Qty</dt><dd className="font-mono text-xs font-bold">{formatNumber(item.quantity)}</dd></div>
                  <div><dt className="font-mono text-[9px] uppercase text-muted-foreground">Unit price</dt><dd className="font-mono text-xs font-bold">{formatCurrency(item.unit_price)}</dd></div>
                  <div><dt className="font-mono text-[9px] uppercase text-muted-foreground">Tax</dt><dd className="font-mono text-xs font-bold">{item.tax_rate}%</dd></div>
                </dl>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {! printPreview && doc.data?.data && (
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
    ],
    notes: data.notes,
  }
}
