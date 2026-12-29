import { BadgeCheck, Building2, CalendarDays, CheckCircle2, FileText, ReceiptText } from 'lucide-react'
import type { CustomerInvoiceDocument, CustomerReceiptDocument } from '@/lib/api/endpoints/customer-invoices'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'

/** Premium on-screen and print document for customer credit invoices. */
export function PremiumInvoiceDocument({ doc }: { doc: CustomerInvoiceDocument }) {
  const currency = 'NGN'
  const statusTone =
    doc.status === 'voided' || doc.status === 'void' || doc.status === 'cancelled'
      ? 'bg-destructive/10 text-destructive'
      : doc.balance_due <= 0
        ? 'bg-success/10 text-success'
        : 'bg-warning/10 text-warning'

  return (
    <article className="invoice-print mx-auto max-w-4xl overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-[0_18px_50px_-24px_rgba(0,0,0,0.35)]">
      <div className="h-2 bg-gradient-to-r from-primary via-info to-success" />

      <div className="p-6 sm:p-9">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-border pb-6">
          <div className="flex items-start gap-3">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Building2 className="h-6 w-6" />
            </div>
            <div>
              <p className="text-lg font-extrabold tracking-tight text-foreground">
                {doc.business.name ?? 'SalesMgt'}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {[doc.business.address, doc.business.phone, doc.business.email].filter(Boolean).join(' · ') || 'Business details on file'}
              </p>
              {doc.branch && (
                <p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-primary">{doc.branch}</p>
              )}
            </div>
          </div>

          <div className="text-left sm:text-right">
            <div className="flex items-center gap-2 sm:justify-end">
              <ReceiptText className="h-4 w-4 text-primary" />
              <span className="font-mono text-xs font-bold uppercase tracking-[0.22em] text-primary">Credit Invoice</span>
            </div>
            <p className="mt-1.5 font-mono text-xl font-extrabold tracking-tight text-foreground">{doc.reference}</p>
            <span className={cn('mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider', statusTone)}>
              <BadgeCheck className="h-3 w-3" /> {doc.status.replace(/_/g, ' ')}
            </span>
          </div>
        </header>

        <div className="grid gap-4 py-6 sm:grid-cols-3">
          <div className="rounded-xl bg-surface-sunken p-4">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Bill to</p>
            <p className="mt-1 text-sm font-bold text-foreground">{doc.customer.name ?? 'Customer'}</p>
            {doc.customer.account_code && (
              <p className="font-mono text-[10px] text-primary">{doc.customer.account_code}</p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              {[doc.customer.address, doc.customer.phone, doc.customer.email].filter(Boolean).join(' · ') || '—'}
            </p>
          </div>
          <div className="rounded-xl bg-surface-sunken p-4">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Invoice dates</p>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-foreground">
              <CalendarDays className="h-3.5 w-3.5 text-primary" /> Issued {formatDate(doc.issue_date)}
            </div>
            <p className="mt-1 font-mono text-[11px] text-muted-foreground">
              Due {doc.due_date ? formatDate(doc.due_date) : 'On receipt'}
            </p>
          </div>
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Balance due</p>
            <p className="mt-1 font-mono text-xl font-extrabold text-primary">
              {formatCurrency(doc.balance_due, currency)}
            </p>
            <p className="mt-1 font-mono text-[10px] text-muted-foreground">
              Total {formatCurrency(doc.total, currency)} · Paid {formatCurrency(doc.amount_paid, currency)}
            </p>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-border">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-sunken font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5">Ref</th>
                <th className="px-4 py-2.5">Description</th>
                <th className="px-4 py-2.5 text-right">Qty</th>
                <th className="px-4 py-2.5 text-right">Unit</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {doc.items.map((item) => (
                <tr key={item.id} className="hover:bg-accent/30">
                  <td className="px-4 py-2.5 font-mono text-[10px] text-muted-foreground">{item.source_reference ?? '—'}</td>
                  <td className="px-4 py-2.5 font-medium text-foreground">{item.description ?? 'Invoice line'}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{formatNumber(item.quantity)}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(item.unit_price, currency)}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold text-foreground">{formatCurrency(item.line_total, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-5 flex flex-wrap justify-end">
          <div className="w-full max-w-xs space-y-1.5 rounded-xl bg-surface-sunken p-4 font-mono text-xs">
            <SummaryRow label="Subtotal" value={formatCurrency(doc.subtotal, currency)} />
            <SummaryRow label="Discount" value={`-${formatCurrency(doc.discount_total, currency)}`} />
            <SummaryRow label="Tax" value={formatCurrency(doc.tax_total, currency)} />
            <div className="my-1 border-t border-border" />
            <SummaryRow label="TOTAL" value={formatCurrency(doc.total, currency)} bold />
            <SummaryRow label="Paid" value={formatCurrency(doc.amount_paid, currency)} tone="text-success" />
            <SummaryRow label="BALANCE DUE" value={formatCurrency(doc.balance_due, currency)} bold tone="text-warning" />
          </div>
        </div>

        {doc.receipts.length > 0 && (
          <div className="mt-6 rounded-xl border border-success/20 bg-success/5 p-4">
            <p className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider text-success">
              <CheckCircle2 className="h-3.5 w-3.5" /> Payment receipts
            </p>
            <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {doc.receipts.map((receipt) => (
                <div key={receipt.id} className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-muted-foreground">{receipt.reference} · {formatDate(receipt.receipt_date)}</span>
                  <span className="font-semibold text-success">{formatCurrency(receipt.amount, currency)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {doc.notes && (
          <div className="mt-5 rounded-xl border border-border p-3.5">
            <p className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
              <FileText className="h-3.5 w-3.5" /> Notes &amp; terms
            </p>
            <p className="mt-1 text-xs text-foreground">{doc.notes}</p>
          </div>
        )}

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 font-mono text-[9px] text-muted-foreground">
          <span>Thank you for your business · {doc.business.name ?? 'SalesMgt'}</span>
          <span>{doc.reference} · {formatDateTime(new Date().toISOString())}</span>
        </footer>
      </div>
    </article>
  )
}

/** Premium on-screen and print document for customer payment receipts. */
export function PremiumReceiptDocument({ doc }: { doc: CustomerReceiptDocument }) {
  const business = (doc.snapshot?.business ?? {}) as { name?: string; address?: string; phone?: string; email?: string }
  const payment = (doc.snapshot?.payment ?? {}) as { reference?: string; notes?: string; confirmed_at?: string }
  const deposit = (doc.snapshot?.deposit ?? {}) as {
    reference?: string; type?: string; available_balance?: number; session_reference?: string
  }
  const currency = doc.currency ?? 'NGN'
  const isDeposit = doc.type === 'deposit' || doc.type === 'refund'
  const isRefund = doc.type === 'refund'
  const title = isRefund ? 'Deposit Refund Receipt' : isDeposit ? 'Customer Deposit Receipt' : 'Official Receipt'
  const amountLabel = isRefund ? 'Amount refunded' : isDeposit ? 'Deposit received' : 'Amount received'

  return (
    <article className="receipt-print mx-auto max-w-xl overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-[0_18px_50px_-24px_rgba(0,0,0,0.35)]">
      <div className="h-2 bg-gradient-to-r from-success via-primary to-info" />

      <div className="p-6 sm:p-8">
        <header className="flex items-start justify-between gap-4 border-b border-border pb-5">
          <div className="flex items-start gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-success/10 text-success">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-base font-extrabold tracking-tight text-foreground">{business.name ?? 'SalesMgt'}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {[business.address, business.phone, business.email].filter(Boolean).join(' · ') || 'Business details on file'}
              </p>
            </div>
          </div>
          <div className="text-right">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-success">{title}</p>
            <p className="mt-1 font-mono text-sm font-extrabold text-foreground">{doc.reference}</p>
          </div>
        </header>

        <div className="py-6 text-center">
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">{amountLabel}</p>
          <p className="mt-1 font-mono text-3xl font-extrabold tracking-tight text-success">
            {formatCurrency(doc.amount, currency)}
          </p>
          <p className="mt-1 font-mono text-[10px] capitalize text-muted-foreground">via {doc.method ?? 'payment'}</p>
        </div>

        <dl className="space-y-2 rounded-xl bg-surface-sunken p-4 font-mono text-[11px]">
          <Row label="Receipt date" value={formatDate(doc.receipt_date)} />
          <Row label="Customer" value={doc.customer.name ?? '—'} />
          {doc.customer.account_code && <Row label="Account" value={doc.customer.account_code} />}
          {doc.invoice_reference && <Row label="Invoice" value={doc.invoice_reference} />}
          {(deposit.reference || doc.deposit_reference) && (
            <Row label="Deposit" value={deposit.reference ?? doc.deposit_reference ?? '—'} />
          )}
          {deposit.session_reference && <Row label="Opened session" value={deposit.session_reference} />}
          {isDeposit && deposit.available_balance != null && (
            <Row label="Deposit balance" value={formatCurrency(deposit.available_balance, currency)} />
          )}
          {payment.reference && <Row label="Payment ref" value={payment.reference} />}
          {payment.confirmed_at && <Row label="Confirmed" value={formatDateTime(payment.confirmed_at)} />}
        </dl>

        {payment.notes && (
          <p className="mt-4 rounded-xl border border-border p-3 text-center text-xs text-muted-foreground">{payment.notes}</p>
        )}

        <footer className="mt-7 flex items-center justify-between border-t border-border pt-4 font-mono text-[9px] text-muted-foreground">
          <span>{isDeposit ? 'Prepaid deposit credit — usable in open customer sessions' : doc.type === 'refund' ? 'Deposit refunded to customer' : 'Thank you for your payment'}</span>
          <span>{doc.reference}</span>
        </footer>
      </div>
    </article>
  )
}

function SummaryRow({ label, value, bold, tone }: { label: string; value: string; bold?: boolean; tone?: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className={cn('text-muted-foreground', bold && 'font-bold text-foreground')}>{label}</span>
      <span className={cn(bold ? 'font-extrabold' : 'font-semibold', tone ?? 'text-foreground')}>{value}</span>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-all text-right font-semibold text-foreground">{value}</dd>
    </div>
  )
}
