import { Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'
import type { PosInvoiceDocument } from '@/lib/api/endpoints/pos-invoices'

export function PosInvoiceDocumentView({
  doc,
  onClose,
}: {
  doc: PosInvoiceDocument
  onClose?: () => void
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex items-center gap-2">
          <Badge variant={doc.status === 'approved' ? 'success' : doc.status === 'rejected' ? 'destructive' : 'warning'}>
            {doc.status.replace(/_/g, ' ')}
          </Badge>
          <span className="text-xs text-muted-foreground">
            {doc.status === 'pending_approval' ? 'Sent to finance for payment confirmation' : 'Finance decision recorded'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print invoice</Button>
          {onClose && <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>}
        </div>
      </div>

      <div className="pos-invoice-print rounded-2xl border border-border/70 bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/70 pb-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-primary">{doc.business.name ?? 'SalesMgt'}</p>
            {doc.business.address && <p className="mt-1 text-xs text-muted-foreground">{doc.business.address}</p>}
            {doc.business.phone && <p className="text-xs text-muted-foreground">{doc.business.phone}</p>}
            {doc.business.email && <p className="text-xs text-muted-foreground">{doc.business.email}</p>}
          </div>
          <div className="text-right">
            <h2 className="text-xl font-black tracking-tight text-foreground">INVOICE</h2>
            <p className="mt-1 font-mono text-xs font-semibold text-primary">{doc.reference}</p>
            <p className="mt-1 font-mono text-[11px] text-muted-foreground">Issued {formatDate(doc.issue_date)}</p>
            {doc.due_date && <p className="font-mono text-[11px] text-muted-foreground">Due {formatDate(doc.due_date)}</p>}
          </div>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-border/60 bg-surface-sunken/40 p-3">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Bill to</p>
            <p className="mt-1 text-sm font-semibold text-foreground">{doc.customer.name ?? 'Customer'}</p>
            {doc.customer.address && <p className="text-xs text-muted-foreground">{doc.customer.address}</p>}
            {doc.customer.phone && <p className="text-xs text-muted-foreground">{doc.customer.phone}</p>}
            {doc.customer.email && <p className="text-xs text-muted-foreground">{doc.customer.email}</p>}
          </div>
          <div className="rounded-xl border border-border/60 bg-surface-sunken/40 p-3 text-xs text-muted-foreground">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Details</p>
            {doc.branch && <p className="mt-1">Branch: <span className="text-foreground">{doc.branch}</span></p>}
            {doc.issued_by && <p>Issued by: <span className="text-foreground">{doc.issued_by}</span></p>}
            {doc.payment_method && <p>Payment method: <span className="text-foreground capitalize">{doc.payment_method.replace(/_/g, ' ')}</span></p>}
            {doc.sale_reference && <p>Sale: <span className="font-mono text-foreground">{doc.sale_reference}</span></p>}
            {doc.approved_at && <p>Approved: <span className="text-foreground">{formatDateTime(doc.approved_at)}</span></p>}
          </div>
        </div>

        <div className="mt-5 overflow-x-auto rounded-xl border border-border/70">
          <table className="w-full text-sm">
            <thead className="bg-surface-sunken/70">
              <tr className="border-b border-border/70 text-left font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2.5">Item</th>
                <th className="px-3 py-2.5">SKU</th>
                <th className="px-3 py-2.5 text-right">Qty</th>
                <th className="px-3 py-2.5 text-right">Unit price</th>
                <th className="px-3 py-2.5 text-right">Discount</th>
                <th className="px-3 py-2.5 text-right">Line total</th>
              </tr>
            </thead>
            <tbody>
              {doc.items.map((item) => (
                <tr key={item.id} className="border-b border-border/50">
                  <td className="px-3 py-2.5">
                    <p className="text-xs font-medium text-foreground">{item.product_name}</p>
                    {item.variant_name && <p className="text-[10px] text-muted-foreground">{item.variant_name}</p>}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-muted-foreground">{item.sku ?? '—'}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs">{formatNumber(item.quantity)}{item.unit_name ? ` ${item.unit_name}` : ''}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs">{formatCurrency(item.unit_price, doc.currency)}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs text-muted-foreground">{item.discount > 0 ? formatCurrency(item.discount, doc.currency) : '—'}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold">{formatCurrency(item.line_total, doc.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-wrap justify-end">
          <div className="w-full max-w-xs space-y-1.5 text-xs">
            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="font-mono text-foreground">{formatCurrency(doc.subtotal, doc.currency)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Discount</span><span className="font-mono text-foreground">-{formatCurrency(doc.discount_total, doc.currency)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Tax</span><span className="font-mono text-foreground">{formatCurrency(doc.tax_total, doc.currency)}</span></div>
            <div className="flex justify-between border-t border-border/70 pt-2 text-base font-bold"><span className="text-foreground">Total</span><span className="font-mono text-primary">{formatCurrency(doc.total, doc.currency)}</span></div>
          </div>
        </div>

        {doc.notes && <p className="mt-4 text-xs text-muted-foreground"><span className="font-semibold text-foreground">Notes:</span> {doc.notes}</p>}
        {doc.rejection_reason && <p className="mt-2 text-xs text-destructive"><span className="font-semibold">Rejection reason:</span> {doc.rejection_reason}</p>}

        <p className="mt-6 border-t border-border/60 pt-3 text-center font-mono text-[9px] uppercase tracking-wider text-muted-foreground print:hidden">
          No stock or sale has been recorded until finance confirms this invoice.
        </p>
      </div>

      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .pos-invoice-print, .pos-invoice-print * { visibility: visible !important; }
          .pos-invoice-print { position: absolute !important; left: 0; top: 0; width: 100%; box-shadow: none !important; }
          @page { margin: 12mm; }
        }
      `}</style>
    </div>
  )
}
