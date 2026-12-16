import type { SupplierDocumentData } from '@/features/suppliers/supplier-document'
import { CardList, ListCard } from '@/components/common/card-list'
import { formatCurrency, formatDate, formatNumber } from '@/lib/utils'

function display(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'number') return Number.isInteger(value) ? formatNumber(value) : formatCurrency(value)
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** Print-ready supplier document with the mandated header, then details. */
export function SupplierDocumentView({ document }: { document: SupplierDocumentData }) {
  return (
    <div className="supplier-print mx-auto max-w-5xl space-y-4 bg-card p-6 text-foreground">
      <header className="border-b-2 border-primary/30 pb-4 text-center">
        <p className="font-mono text-lg font-black uppercase tracking-tight">{document.business_name ?? 'SalesMgt'}</p>
        {document.business_address && <p className="mt-1 text-xs text-muted-foreground">{document.business_address}</p>}
        <p className="mt-3 font-mono text-sm font-bold uppercase tracking-[0.18em] text-primary">
          {document.document_name}
        </p>
        <p className="font-mono text-xs text-muted-foreground">{document.reference} · {formatDate(document.date)}</p>
        <div className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-1 font-mono text-[10px] text-muted-foreground">
          <span>Prepared by: <strong className="text-foreground">{document.user_name ?? '—'}</strong></span>
          <span>Position: <strong className="text-foreground">{document.user_position ?? '—'}</strong></span>
          <span>Supplier: <strong className="text-foreground">{document.supplier.name ?? '—'}</strong></span>
        </div>
      </header>

      {(document.fields?.length ?? 0) > 0 && (
        <dl className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {document.fields!.map((field, index) => (
            <div key={`${field.label}-${index}`} className="rounded-xl border border-border bg-surface-elevated p-2.5">
              <dt className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{field.label}</dt>
              <dd className="mt-0.5 font-mono text-sm font-bold">{display(field.value)}</dd>
            </div>
          ))}
        </dl>
      )}

      {document.columns && document.columns.length > 0 && (
        <CardList className="gap-2">
          {(document.rows ?? []).length === 0 ? (
            <p className="col-span-full text-xs text-muted-foreground">No records</p>
          ) : (
            document.rows!.map((row, index) => (
              <ListCard
                key={index}
                title={display(row[document.columns![0]])}
                subtitle={document.columns![1] ? display(row[document.columns![1]]) : undefined}
                fields={document.columns!.slice(2).map((column) => ({ label: column, value: display(row[column]) }))}
              />
            ))
          )}
        </CardList>
      )}

      {document.totals && document.totals.length > 0 && (
        <div className="space-y-1 rounded-xl border border-border bg-surface-elevated p-3">
          {document.totals.map((total) => (
            <div key={total.label} className="flex justify-between font-mono text-xs">
              <span className="text-muted-foreground">{total.label}</span>
              <strong className="text-foreground">{formatCurrency(total.value)}</strong>
            </div>
          ))}
        </div>
      )}

      {document.notes && <p className="text-xs text-muted-foreground">Notes: {document.notes}</p>}

      <footer className="border-t border-border pt-3 text-center font-mono text-[9px] text-muted-foreground">
        End of document · {document.reference}
      </footer>
    </div>
  )
}
