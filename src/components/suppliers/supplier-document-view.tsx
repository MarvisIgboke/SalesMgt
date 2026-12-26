import type { SupplierDocumentData } from '@/features/suppliers/supplier-document'
import { cn, formatCurrency, formatDate, formatNumber } from '@/lib/utils'

function display(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'number') return Number.isInteger(value) ? formatNumber(value) : formatCurrency(value)
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** Clean, print-ready standard supplier document (invoice with item table, or payment receipt). */
export function SupplierDocumentView({ document }: { document: SupplierDocumentData }) {
  const isReceipt = /receipt/i.test(document.document_name)
  const method = isReceipt ? document.fields?.find((f) => f.label === 'Method')?.value : null
  const fields = (document.fields ?? []).filter((f) =>
    isReceipt ? ! ['Method', 'Amount paid'].includes(f.label) : f.label !== 'Total',
  )
  const amount = isReceipt ? (document.totals?.[document.totals.length - 1]?.value ?? 0) : null

  return (
    <div className="supplier-print mx-auto max-w-4xl overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
      <div className={cn('h-1.5 bg-gradient-to-r', isReceipt ? 'from-success via-primary to-info' : 'from-primary via-info to-success')} />

      {/* Plain letterhead */}
      <header className="space-y-1.5 border-b border-border px-8 py-6 text-center">
        <p className="font-mono text-lg font-black uppercase tracking-tight">{document.business_name ?? 'SalesMgt'}</p>
        {document.business_address && <p className="text-xs text-muted-foreground">{document.business_address}</p>}
        <p className={cn(
          'pt-2 font-mono text-xs font-bold uppercase tracking-[0.2em]',
          isReceipt ? 'text-success' : 'text-primary',
        )}>
          {document.document_name}
        </p>
        <p className="font-mono text-xs text-muted-foreground">{document.reference} · {formatDate(document.date)}</p>
      </header>

      {/* Plain key/value details */}
      <div className="space-y-2 px-8 py-5 text-xs">
        <div className="flex justify-between gap-4 border-b border-dashed border-border/70 pb-2">
          <span className="font-mono uppercase tracking-wider text-muted-foreground">Supplier</span>
          <strong className="text-right">{document.supplier.name ?? '—'}</strong>
        </div>
        {isReceipt && (
          <div className="flex justify-between gap-4 border-b border-dashed border-border/70 pb-2">
            <span className="font-mono uppercase tracking-wider text-muted-foreground">Method</span>
            <strong className="font-mono">{display(method)}</strong>
          </div>
        )}
        {fields.map((field, index) => (
          <div key={`${field.label}-${index}`} className="flex justify-between gap-4 border-b border-dashed border-border/70 pb-2">
            <span className="font-mono uppercase tracking-wider text-muted-foreground">{field.label}</span>
            <strong className="text-right font-mono">{display(field.value)}</strong>
          </div>
        ))}
      </div>

      {/* Tabular line items (invoice) */}
      {document.columns && document.columns.length > 0 && (
        <div className="px-8 pb-4">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-y border-border">
                <th className="px-2 py-2.5 font-mono text-[9px] font-bold uppercase tracking-wider text-muted-foreground">#</th>
                {document.columns.map((column) => (
                  <th
                    key={column}
                    className={cn(
                      'px-2 py-2.5 font-mono text-[9px] font-bold uppercase tracking-wider text-muted-foreground',
                      /total|amount|price|cost|paid|balance/i.test(column) ? 'text-right' : '',
                    )}
                  >
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(document.rows ?? []).length === 0 ? (
                <tr>
                  <td colSpan={document.columns.length + 1} className="px-2 py-6 text-center text-xs text-muted-foreground">
                    No line items on this document.
                  </td>
                </tr>
              ) : (
                document.rows!.map((row, index) => (
                  <tr key={index} className="border-b border-dashed border-border/70">
                    <td className="px-2 py-2.5 font-mono text-[10px] text-muted-foreground">{index + 1}</td>
                    {document.columns!.map((column) => (
                      <td
                        key={column}
                        className={cn(
                          'px-2 py-2.5 font-mono',
                          /total|amount|price|cost|paid|balance/i.test(column)
                            ? 'text-right font-bold'
                            : 'text-xs text-foreground/90',
                        )}
                      >
                        {display(row[column])}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Totals (plain rows) */}
      {document.totals && document.totals.length > 0 && (
        isReceipt ? (
          <div className="border-y border-border bg-surface-sunken/30 px-8 py-5 text-center">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">Amount paid</p>
            <p className="mt-1 font-mono text-3xl font-extrabold tracking-tight text-success">{formatCurrency(amount ?? 0)}</p>
          </div>
        ) : (
          <div className="space-y-1.5 border-t border-border px-8 py-4">
            {document.totals.map((total, index) => (
              <div
                key={total.label}
                className={cn(
                  'flex items-center justify-between font-mono',
                  index === document.totals!.length - 1
                    ? 'border-t border-dashed border-border pt-2 text-sm font-extrabold text-primary'
                    : 'text-xs text-muted-foreground',
                )}
              >
                <span className="uppercase tracking-wider">{total.label}</span>
                <strong className={index === document.totals!.length - 1 ? 'text-primary' : 'text-foreground'}>
                  {formatCurrency(total.value)}
                </strong>
              </div>
            ))}
          </div>
        )
      )}

      {document.notes && <p className="px-8 pb-3 text-xs text-muted-foreground">Notes: {document.notes}</p>}

      {isReceipt && (
        <div className="flex flex-wrap items-end justify-between gap-4 px-8 py-6">
          <p className="font-mono text-[10px] text-muted-foreground">Received with thanks · This is a computer-generated receipt.</p>
          <div className="w-44 border-t border-dashed border-border pt-2 text-center font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
            Authorised signature
          </div>
        </div>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 px-8 py-3 font-mono text-[9px] text-muted-foreground">
        <span>{document.document_name} · {document.reference}</span>
        <span>End of document</span>
      </footer>
    </div>
  )
}
