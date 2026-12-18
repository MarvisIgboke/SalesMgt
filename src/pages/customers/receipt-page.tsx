import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Download, Printer } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { customerReceiptApi } from '@/lib/api/endpoints/customer-invoices'
import { downloadCustomerReceiptPdf } from '@/features/customers/customer-receipt'
import { cn, formatCurrency, formatDate, formatDateTime } from '@/lib/utils'

export function CustomerReceiptPage() {
  const { id } = useParams()
  const receiptId = Number(id)
  const navigate = useNavigate()

  const receipt = useQuery({
    queryKey: ['customer-receipt', receiptId],
    queryFn: () => customerReceiptApi.document(receiptId),
  })

  if (receipt.isLoading) return <LoadingState rows={4} />
  if (receipt.isError || !receipt.data) return <ErrorState error={receipt.error} onRetry={() => receipt.refetch()} />

  const doc = receipt.data.data
  const business = (doc.snapshot?.business ?? {}) as { name?: string; address?: string; phone?: string; email?: string }
  const customer = (doc.snapshot?.customer ?? doc.customer ?? {}) as { name?: string; account_code?: string }
  const payment = (doc.snapshot?.payment ?? {}) as { reference?: string; notes?: string; confirmed_at?: string }

  const printReceipt = () => {
    const style = document.createElement('style')
    style.id = 'receipt-print-style'
    style.innerHTML = `
      @media print {
        body * { visibility: hidden !important; }
        .receipt-print, .receipt-print * { visibility: visible !important; }
        .receipt-print { position: absolute !important; left: 0; top: 0; width: 100%; box-shadow: none !important; border: none !important; }
        @page { margin: 12mm; }
      }
    `
    document.head.appendChild(style)
    window.print()
    window.setTimeout(() => document.getElementById('receipt-print-style')?.remove(), 1000)
  }

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title={`Receipt ${doc.reference}`} description="Payment receipt issued for a customer invoice.">
        <div className="flex flex-wrap gap-2">
          {doc.invoice_reference && (
            <Button variant="outline" size="sm" onClick={() => {
              const match = doc.invoice_reference?.match(/\d+$/)
              navigate(match ? `/customers/invoices/${match[0]}` : '/customers/invoices')
            }}>
              <ArrowLeft className="h-4 w-4" /> Invoice
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => downloadCustomerReceiptPdf(doc)}>
            <Download className="h-4 w-4" /> PDF
          </Button>
          <Button size="sm" onClick={printReceipt}>
            <Printer className="h-4 w-4" /> Print receipt
          </Button>
        </div>
      </PageHeader>

      <Card className="receipt-print mx-auto max-w-sm border-2 border-dashed border-border bg-surface-elevated">
        <CardContent className="p-6 font-mono text-xs">
          <div className="text-center">
            <p className="text-base font-extrabold uppercase tracking-tight text-foreground">
              {business.name ?? 'SalesMgt'}
            </p>
            {business.address && <p className="mt-1 text-[10px] text-muted-foreground">{business.address}</p>}
            {business.phone && <p className="text-[10px] text-muted-foreground">Tel: {business.phone}</p>}
            {business.email && <p className="text-[10px] text-muted-foreground">{business.email}</p>}
          </div>

          <div className="my-4 border-t border-dashed border-border" />

          <p className="text-center text-sm font-bold uppercase tracking-[0.2em] text-foreground">Payment receipt</p>

          <div className="my-4 border-t border-dashed border-border" />

          <dl className="space-y-1.5">
            <Row label="Receipt" value={doc.reference} />
            <Row label="Date" value={formatDate(doc.receipt_date)} />
            <Row label="Customer" value={customer.name ?? '—'} />
            {customer.account_code && <Row label="Account" value={customer.account_code} />}
            {doc.invoice_reference && <Row label="Invoice" value={doc.invoice_reference} />}
            {payment.reference && <Row label="Payment ref" value={payment.reference} />}
            {payment.confirmed_at && <Row label="Confirmed" value={formatDateTime(payment.confirmed_at)} />}
          </dl>

          <div className="my-4 border-t border-dashed border-border" />

          <div className="flex items-center justify-between text-sm font-extrabold text-foreground">
            <span>AMOUNT PAID</span>
            <span>{formatCurrency(doc.amount, doc.currency ?? 'NGN')}</span>
          </div>
          <p className="mt-1 text-right text-[10px] capitalize text-muted-foreground">
            via {doc.method ?? 'payment'}
          </p>

          <div className="my-4 border-t border-dashed border-border" />

          <p className="text-center text-[10px] text-muted-foreground">Thank you for your payment</p>
          {payment.notes && <p className="mt-2 text-center text-[10px] text-muted-foreground">{payment.notes}</p>}

          <div className="mt-6 text-center text-[9px] text-muted-foreground/70">
            Generated {formatDateTime(doc.snapshot?.generated_at as string | undefined)}
          </div>
        </CardContent>
      </Card>

      <p className="mx-auto max-w-sm font-mono text-[9px] text-muted-foreground/60">
        Print view shows the receipt only. Keep this reference for reconciliation.
      </p>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className={cn('min-w-0 break-all text-right font-semibold text-foreground')}>{value}</dd>
    </div>
  )
}
