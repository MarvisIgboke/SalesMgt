import type { ReportDocument, ReportSection } from '@/lib/api/endpoints/report-runs'
import { CardList, ListCard } from '@/components/common/card-list'
import { cn, formatCurrency, formatDate, formatNumber } from '@/lib/utils'

function valueLabel(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'number') return Number.isInteger(value) ? formatNumber(value) : formatCurrency(value)
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** Uniform, print-ready rendering of any frozen report document. */
export function ReportDocumentView({
  document,
  reference,
  auditHash,
}: {
  document: ReportDocument
  reference?: string
  auditHash?: string
}) {
  return (
    <div className="report-print mx-auto max-w-5xl space-y-4 bg-card p-6 text-foreground">
      <header className="border-b-2 border-primary/30 pb-4 text-center">
        <p className="font-mono text-lg font-black uppercase tracking-tight">{document.business_name ?? 'SalesMgt'}</p>
        {document.business_address && <p className="mt-1 text-xs text-muted-foreground">{document.business_address}</p>}
        <p className="mt-3 font-mono text-sm font-bold uppercase tracking-[0.18em] text-primary">
          {document.report_name}
        </p>
        <p className="font-mono text-xs text-muted-foreground">{document.branch_name}</p>
        <div className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-1 font-mono text-[10px] text-muted-foreground">
          <span>Report date: <strong className="text-foreground">{formatDate(document.report_date)}</strong></span>
          <span>Period: <strong className="text-foreground">{document.period_from} → {document.period_to}</strong></span>
          <span>Prepared by: <strong className="text-foreground">{document.user_name ?? '—'}</strong></span>
          <span>Position: <strong className="text-foreground">{document.user_position ?? '—'}</strong></span>
        </div>
        {reference && <p className="mt-2 font-mono text-[10px] text-muted-foreground">Reference: {reference}</p>}
      </header>

      {document.sections.map((section, index) => (
        <ReportSectionView key={`${section.title}-${index}`} section={section} />
      ))}

      <footer className="border-t border-border pt-3 text-center font-mono text-[9px] text-muted-foreground">
        {auditHash && <p>Audit hash: {auditHash}</p>}
        <p className="mt-1">End of report · Generated {formatDate(document.report_date)}</p>
      </footer>
    </div>
  )
}

function ReportSectionView({ section }: { section: ReportSection }) {
  return (
    <section className="space-y-2 break-inside-avoid">
      <h2 className="border-l-2 border-primary pl-2 text-sm font-bold uppercase tracking-wider text-foreground">
        {section.title}
      </h2>

      {section.kpis.length > 0 && (
        <div className={cn('grid gap-2 sm:grid-cols-3 lg:grid-cols-5')}>
          {section.kpis.map((kpi, index) => (
            <div key={`${kpi.label}-${index}`} className="rounded-xl border border-border bg-surface-elevated p-2.5">
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{kpi.label}</p>
              <p className="mt-0.5 font-mono text-sm font-bold">{valueLabel(kpi.value)}</p>
            </div>
          ))}
        </div>
      )}

      {section.columns.length > 0 && (
        <CardList className="gap-2">
          {section.rows.length === 0 ? (
            <p className="col-span-full text-xs text-muted-foreground">No records</p>
          ) : (
            section.rows.map((row, rowIndex) => (
              <ListCard
                key={rowIndex}
                title={valueLabel(row[section.columns[0]])}
                subtitle={section.columns[1] ? valueLabel(row[section.columns[1]]) : undefined}
                fields={section.columns.slice(2).map((column) => ({
                  label: column,
                  value: valueLabel(row[column]),
                }))}
              />
            ))
          )}
        </CardList>
      )}
    </section>
  )
}
